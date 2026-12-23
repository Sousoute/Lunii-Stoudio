/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.Vertx;
import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.usb4java.Device;
import studio.driver.fs.FsStoryTellerAsyncDriver;
import studio.metadata.DatabaseMetadataService;
import studio.webui.service.OperationFailure.Code;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import java.util.UUID;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Transfers as the page sees them, down to the files, on a folder standing in for a recent device.
 */
@DisplayName("Transferring packs")
class DeviceTransferTest {

    private static final String PACK = "66666666-7777-8888-9999-aaaaccccdddd";
    private static final String FOLDER = "CCCCDDDD";

    @TempDir
    Path partition;
    @TempDir
    Path library;

    private String previousDatabase;
    private Vertx vertx;
    private StoryTellerService service;

    @BeforeEach
    void plugADevice() throws Exception {
        previousDatabase = System.getProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP);
        System.setProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP, library.resolve("unofficial.json").toString());
        vertx = Vertx.vertx();
        service = new StoryTellerService(vertx.eventBus(), new DatabaseMetadataService(true));
        Constructor<Device> constructor = Device.class.getDeclaredConstructor();
        constructor.setAccessible(true);
        Device device = constructor.newInstance();
        Object driver = get(service, "fsDriver");
        set(FsStoryTellerAsyncDriver.class, driver, "device", device);
        set(FsStoryTellerAsyncDriver.class, driver, "partitionMountPoint", partition.toString());
        set(StoryTellerService.class, service, "fsDevice", device);

        ByteArrayOutputStream metadata = new ByteArrayOutputStream();
        metadata.write(new byte[]{7, 0, '3', '.', '3'});
        metadata.write(new byte[21]);
        metadata.write("SN0123456789ABCDEF012345".getBytes(StandardCharsets.US_ASCII));
        metadata.write(new byte[14 + 32]);
        Files.write(partition.resolve(".md"), metadata.toByteArray());
        Files.write(partition.resolve(".pi"), new byte[0]);
    }

    @AfterEach
    void close() throws Exception {
        if (previousDatabase == null) {
            System.clearProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP);
        } else {
            System.setProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP, previousDatabase);
        }
        CompletableFuture<Void> closed = new CompletableFuture<>();
        vertx.close(ar -> closed.complete(null));
        closed.get(10, TimeUnit.SECONDS);
    }

    @Test
    @DisplayName("a transfer reports its success, however fast it was")
    void success() throws Exception {
        JsonObject outcome = outcomeOf(service.addPack(PACK, pack().toFile(), false).join());

        assertTrue(outcome.getBoolean("success"));
        assertEquals(16, Files.size(partition.resolve(".pi")));
    }

    @Test
    @DisplayName("leftovers stop it before anything is touched, until told to clean them")
    void leftovers() throws Exception {
        Path leftover = partition.resolve(".content").resolve(FOLDER).resolve("stale");
        Files.createDirectories(leftover.getParent());
        Files.write(leftover, new byte[3]);

        assertEquals(Code.LEFTOVERS, codeOf(service.addPack(PACK, pack().toFile(), false)));
        assertTrue(Files.exists(leftover));

        JsonObject outcome = outcomeOf(service.addPack(PACK, pack().toFile(), true).join());

        assertTrue(outcome.getBoolean("success"));
        assertFalse(Files.exists(leftover));
        assertTrue(Files.exists(leftover.resolveSibling("ni")));
    }

    @Test
    @DisplayName("a pack already on the device is refused, and stays")
    void alreadyThere() throws Exception {
        outcomeOf(service.addPack(PACK, pack().toFile(), false).join());

        assertEquals(Code.PACK_ALREADY_ON_DEVICE, codeOf(service.addPack(PACK, pack().toFile(), true)));
        assertTrue(Files.exists(partition.resolve(".content").resolve(FOLDER).resolve("ni")));
    }

    @Test
    @DisplayName("a transfer refused at once is answered at once: nobody listens for its outcome yet")
    void refusedAtOnce() throws Exception {
        Files.write(partition.resolve(".md"), new byte[]{99, 0});

        assertEquals(Code.UNSUPPORTED_DEVICE, codeOf(service.addPack(PACK, pack().toFile(), false)));
        assertFalse(Files.exists(partition.resolve(".content").resolve(FOLDER)));
    }

    @Test
    @DisplayName("a transfer that fails on its way reports it, and leaves nothing on the device")
    void failureOnTheWay() throws Exception {
        Path pack = pack();
        // Takes the name of the boot file, which can then not be written
        Files.createDirectory(pack.resolve("bt"));

        JsonObject outcome = outcomeOf(service.addPack(PACK, pack.toFile(), false).join());

        assertFalse(outcome.getBoolean("success"));
        // Writing to a file that is a folder: Windows calls it a denied access, Linux nothing in particular
        assertTrue(Set.of("UNKNOWN", "PERMISSION_DENIED").contains(outcome.getString("code")), outcome.encode());
        assertFalse(outcome.getString("message").isEmpty());
        assertFalse(Files.exists(partition.resolve(".content").resolve(FOLDER)));
    }

    @Test
    @DisplayName("losing the device is called by its name")
    void unplugged() throws Exception {
        Path pack = pack();
        // The boot file cannot be written, which stands in for a write to a device that is gone
        Files.createDirectory(pack.resolve("bt"));
        CompletableFuture<Optional<String>> transfer = service.addPack(PACK, pack.toFile(), false);
        set(StoryTellerService.class, service, "fsDevice", null);

        assertEquals("DEVICE_DISCONNECTED", outcomeOf(transfer.join()).getString("code"));
        assertEquals(Code.NO_DEVICE, codeOf(service.addPack(PACK, pack.toFile(), false)));
        assertEquals(Code.NO_DEVICE, codeOf(service.deletePack(PACK)));
    }

    @Test
    @DisplayName("a pack that left the library is reported as such")
    void missingPack() {
        assertEquals(Code.PACK_FILE_MISSING, codeOf(service.addPack(PACK, library.resolve("gone").toFile(), false)));
    }

    @Test
    @DisplayName("a pack goes back to the library, once")
    void extraction() throws Exception {
        outcomeOf(service.addPack(PACK, pack().toFile(), false).join());
        Path destination = Files.createDirectory(library.resolve("extracted"));

        assertTrue(outcomeOf(service.extractPack(PACK, destination.toFile()).join()).getBoolean("success"));
        assertTrue(Files.exists(destination.resolve(PACK).resolve("ni")));
        assertEquals(Code.PACK_ALREADY_IN_LIBRARY, codeOf(service.extractPack(PACK, destination.toFile())));
        assertTrue(Files.exists(destination.resolve(PACK).resolve("ni")), "what was already there is kept");
    }

    @Test
    @DisplayName("half an extracted pack is not left in the library")
    void failedExtraction() throws Exception {
        outcomeOf(service.addPack(PACK, pack().toFile(), false).join());
        // An empty ciphered file cannot be deciphered: the copy fails once it has begun
        Path ciphered = partition.resolve(".content").resolve(FOLDER).resolve("ri");
        Files.delete(ciphered);
        Files.createSymbolicLink(ciphered, partition.resolve("nowhere"));
        Path destination = Files.createDirectory(library.resolve("extracted"));

        assertFalse(outcomeOf(service.extractPack(PACK, destination.toFile()).join()).getBoolean("success"));
        assertFalse(Files.exists(destination.resolve(PACK)));
    }

    // ---------------------------------------------------------- fixtures

    /** Waits for the outcome the way the page does: by subscribing only once the identifier is known. */
    private JsonObject outcomeOf(Optional<String> transferId) throws Exception {
        CompletableFuture<JsonObject> outcome = new CompletableFuture<>();
        vertx.eventBus().<JsonObject>consumer("storyteller.transfer." + transferId.orElseThrow() + ".done",
                message -> outcome.complete(message.body()));
        return outcome.get(10, TimeUnit.SECONDS);
    }

    private static Code codeOf(CompletableFuture<?> failed) {
        return OperationFailure.of(assertThrows(CompletionException.class, failed::join)).getCode();
    }

    private Path pack() throws IOException {
        Path pack = library.resolve("pack");
        Files.createDirectories(pack);
        Files.write(pack.resolve(".cleartext"), new byte[0]);
        ByteBuffer nodes = ByteBuffer.allocate(600);
        Files.write(pack.resolve("ni"), nodes.array());
        for (String name : new String[]{"ri", "si", "li"}) {
            Files.write(pack.resolve(name), new byte[64]);
        }
        return pack;
    }

    private static Object get(Object target, String name) throws ReflectiveOperationException {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field.get(target);
    }

    private static void set(Class<?> type, Object target, String name, Object value) throws ReflectiveOperationException {
        Field field = type.getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }
}
