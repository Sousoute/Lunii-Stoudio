/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.api;

import io.vertx.core.Vertx;
import io.vertx.core.json.Json;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import io.vertx.ext.web.Router;
import org.apache.commons.io.FileUtils;
import studio.core.v1.Constants;
import studio.webui.service.LibraryService;
import studio.webui.service.LibraryService.Received;
import studio.webui.service.OperationFailure;
import studio.webui.service.OperationFailure.Code;
import studio.webui.service.ProvenanceVerdict;

import java.io.File;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.DoubleConsumer;
import java.util.function.Supplier;

public class LibraryController {

    private static final Logger LOGGER = LoggerFactory.getLogger(LibraryController.class);

    private static final ExecutorService conversions = Executors.newCachedThreadPool(task -> {
        Thread thread = new Thread(task, "conversion");
        // Must not keep the application alive once it is asked to stop
        thread.setDaemon(true);
        return thread;
    });

    public static Router apiRouter(Vertx vertx, LibraryService libraryService) {
        Router router = Router.router(vertx);

        // Local library device metadata
        router.get("/infos").blockingHandler(ctx -> {
            ctx.response()
                    .putHeader("content-type", "application/json")
                    .end(Json.encode(libraryService.libraryInfos()));
        });

        // Local library packs list
        router.get("/packs").blockingHandler(ctx -> {
            JsonArray libraryPacks = libraryService.packs();
            ctx.response()
                    .putHeader("content-type", "application/json")
                    .end(Json.encode(libraryPacks));
        });

        // Local library pack download
        router.post("/download").blockingHandler(ctx -> {
            String uuid = ctx.getBodyAsJson().getString("uuid");
            String packPath = ctx.getBodyAsJson().getString("path");
            libraryService.getRawPackFile(packPath)
                    .filter(File::isFile)
                    .ifPresentOrElse(
                            file -> ctx.response()
                                    .putHeader("Content-Length", "" + file.length())
                                    .sendFile(file.getAbsolutePath()),
                            () -> {
                                LOGGER.error("Failed to download pack from library");
                                ctx.fail(500, new OperationFailure(Code.PACK_FILE_MISSING, "Not in the library: " + packPath));
                            }
                    );
        });

        // Local library pack, whatever its format and its condition, as an archive for the editor
        router.post("/edit").handler(ctx -> {
            String packPath = ctx.getBodyAsJson().getString("path");
            CompletableFuture.supplyAsync(() -> libraryService.editableArchive(packPath), conversions).whenComplete((archive, e) -> {
                if (e != null) {
                    LOGGER.error("Failed to open pack for the editor", e);
                    ctx.fail(500, e);
                    return;
                }
                ctx.response()
                        .putHeader("content-type", "application/zip")
                        .putHeader("Content-Length", "" + archive.toFile().length())
                        .sendFile(archive.toString(), sent -> FileUtils.deleteQuietly(archive.toFile()));
            });
        });

        // Local library pack upload
        router.post("/upload").blockingHandler(ctx -> {
            String uuid = ctx.request().getFormAttribute("uuid");
            String packPath = ctx.request().getFormAttribute("path");
            String uploaded = ctx.fileUploads().iterator().next().uploadedFileName();
            Received received = libraryService.examine(Paths.get(uploaded), packPath);
            if (received == Received.NOT_A_PACK) {
                ctx.fail(500, new OperationFailure(Code.PACK_UNREADABLE, "Not a pack: " + packPath));
                return;
            }
            boolean added = libraryService.addPackFile(packPath, uploaded);
            if (added) {
                ctx.response()
                        .putHeader("content-type", "application/json")
                        .end(Json.encode(new JsonObject()
                                .put("success", true)
                                .put("damaged", received == Received.DAMAGED_PACK)));
            } else {
                LOGGER.error("Pack was not added to library");
                ctx.fail(500, new OperationFailure(Code.PERMISSION_DENIED, "Pack was not added to library", packPath, null));
            }
        });

        // Local library pack conversion
        router.post("/convert").blockingHandler(ctx -> {
            String uuid = ctx.getBodyAsJson().getString("uuid");
            String packPath = ctx.getBodyAsJson().getString("path");
            Boolean allowEnriched = ctx.getBodyAsJson().getBoolean("allowEnriched", false);
            String format = ctx.getBodyAsJson().getString("format");
            // Chosen by the page, which listens to it
            String transferId = ctx.getBodyAsJson().getString("transferId");
            DoubleConsumer progress = done -> {
                if (transferId != null) {
                    vertx.eventBus().send("storyteller.transfer." + transferId + ".progress", new JsonObject().put("progress", done));
                }
            };
            Supplier<Optional<Path>> conversion;
            if (Constants.PACK_FORMAT_RAW.equalsIgnoreCase(format)) {
                conversion = () -> libraryService.addConvertedRawPackFile(packPath, allowEnriched);
            } else if (Constants.PACK_FORMAT_FS.equalsIgnoreCase(format)) {
                conversion = () -> libraryService.addConvertedFsPackFile(packPath, allowEnriched, progress);
            } else if (Constants.PACK_FORMAT_ARCHIVE.equalsIgnoreCase(format)) {
                conversion = () -> libraryService.addConvertedArchivePackFile(packPath);
            } else {
                ctx.fail(400);
                return;
            }
            // A conversion takes minutes and must not hold up the other requests of the page. Whatever
            // happens to it, the request is answered: it used to run in a timer, where an exception
            // went nowhere and left the page waiting forever.
            CompletableFuture.supplyAsync(conversion, conversions).whenComplete((converted, e) -> {
                if (e == null && converted.isPresent()) {
                    // Return path to converted file within library
                    ctx.response()
                            .putHeader("content-type", "application/json")
                            .end(Json.encode(new JsonObject()
                                    .put("success", true)
                                    .put("path", converted.get().toString())
                            ));
                } else {
                    LOGGER.error("Failed to read or convert pack", e);
                    ctx.fail(500, e);
                }
            });
        });

        // Whether a converted pack still corresponds to the source it was made from. Only ever
        // asked when a pack is dropped on a device, never while listing: it reads both artefacts.
        // The answer is a verdict and nothing else — no digest, no record, no path — because the
        // client has no use for them and no business deciding this for itself.
        router.post("/verify-conversion").blockingHandler(ctx -> {
            String sourcePath = ctx.getBodyAsJson().getString("sourcePath");
            String convertedPath = ctx.getBodyAsJson().getString("convertedPath");
            try {
                ProvenanceVerdict verdict = libraryService.verifyConversion(sourcePath, convertedPath);
                ctx.response()
                        .putHeader("content-type", "application/json")
                        .end(Json.encode(new JsonObject().put("verdict", verdict.name())));
            } catch (IllegalArgumentException e) {
                // Naming something outside the library is a malformed request, not an uncertainty.
                // Answering UNKNOWN here would quietly accept a question that should be refused.
                LOGGER.error("Refused a conversion verification request", e);
                ctx.fail(400, e);
            }
        });

        // Remove pack from device
        router.post("/remove").blockingHandler(ctx -> {
            String packPath = ctx.getBodyAsJson().getString("path");
            boolean removed = libraryService.deletePack(packPath);
            if (removed) {
                ctx.response()
                        .putHeader("content-type", "application/json")
                        .end(Json.encode(new JsonObject().put("success", true)));
            } else {
                LOGGER.error("Pack was not removed from library");
                ctx.fail(500, new OperationFailure(Code.PACK_FILE_MISSING, "Pack was not removed from library"));
            }
        });

        return router;
    }
}
