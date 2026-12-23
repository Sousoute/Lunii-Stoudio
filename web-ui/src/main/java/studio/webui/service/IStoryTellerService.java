/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;

import java.io.File;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;

public interface IStoryTellerService {


    CompletableFuture<Optional<JsonObject>> deviceInfos();

    CompletableFuture<JsonArray> packs();

    /**
     * Starts transferring a pack to the device.
     *
     * @param cleanLeftovers whether to first remove what an interrupted transfer of this pack left on
     *                       the device. Without it, finding such leftovers is a failure whose code is
     *                       {@link OperationFailure.Code#LEFTOVERS}, and nothing is touched.
     */
    CompletableFuture<Optional<String>> addPack(String uuid, File packFile, boolean cleanLeftovers);

    CompletableFuture<Boolean> deletePack(String uuid);

    CompletableFuture<Boolean> reorderPacks(List<String> uuids);

    CompletableFuture<Optional<String>> extractPack(String uuid, File destFile);

    CompletableFuture<Void> dump(String outputPath);

    /** Whether a pack is on its way to or from the device, which quitting would leave half done. */
    boolean isTransferring();
}
