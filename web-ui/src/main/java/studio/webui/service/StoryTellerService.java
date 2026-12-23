/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.eventbus.EventBus;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import org.apache.commons.codec.binary.Hex;
import org.apache.commons.io.FileUtils;
import org.usb4java.Device;
import studio.core.v1.Constants;
import studio.driver.model.fs.FsStoryPackInfos;
import studio.driver.model.raw.RawStoryPackInfos;
import studio.driver.raw.LibUsbMassStorageHelper;
import studio.driver.raw.RawStoryTellerAsyncDriver;
import studio.driver.event.DeviceHotplugEventListener;
import studio.driver.fs.FsStoryTellerAsyncDriver;
import studio.driver.model.TransferStatus;
import studio.metadata.DatabaseMetadataService;
import studio.webui.service.OperationFailure.Code;

import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

public class StoryTellerService implements IStoryTellerService {

    private final Logger LOGGER = LoggerFactory.getLogger(StoryTellerService.class);

    private final EventBus eventBus;

    private final DatabaseMetadataService databaseMetadataService;

    private RawStoryTellerAsyncDriver driver;
    private FsStoryTellerAsyncDriver fsDriver;
    // Set by the USB detection threads, read by those serving requests and running transfers
    private volatile Device device;
    private volatile Device fsDevice;


    public StoryTellerService(EventBus eventBus, DatabaseMetadataService databaseMetadataService) {
        this.eventBus = eventBus;
        this.databaseMetadataService = databaseMetadataService;

        LOGGER.info("Setting up story teller driver");
        driver = new RawStoryTellerAsyncDriver();
        fsDriver = new FsStoryTellerAsyncDriver();

        // React when a device with firmware 1.x is plugged or unplugged
        driver.registerDeviceListener(new DeviceHotplugEventListener() {
            @Override
            public void onDevicePlugged(Device device) {
                if (device == null) {
                    LOGGER.error("Device 1.x plugged but got null device");
                    // Send 'failure' event on bus
                    eventBus.send("storyteller.failure", null);
                } else {
                    LOGGER.info("Device 1.x plugged");
                    StoryTellerService.this.device = device;
                    CompletableFuture.runAsync(() -> driver.getDeviceInfos()
                            .handle((infos, e) -> {
                                if (e != null) {
                                    LOGGER.error("Failed to plug device 1.x", e);
                                    // Send 'failure' event on bus
                                    eventBus.send("storyteller.failure", null);
                                } else {
                                    JsonObject eventData = new JsonObject()
                                            .put("uuid", infos.getUuid().toString())
                                            .put("serial", infos.getSerialNumber())
                                            .put("firmware", infos.getFirmwareMajor() == -1 ? null : infos.getFirmwareMajor() + "." + infos.getFirmwareMinor())
                                            .put("storage", new JsonObject()
                                                    .put("size", infos.getSdCardSizeInSectors() * (long) LibUsbMassStorageHelper.SECTOR_SIZE)
                                                    .put("free", (infos.getSdCardSizeInSectors() - infos.getUsedSpaceInSectors()) * (long) LibUsbMassStorageHelper.SECTOR_SIZE)
                                                    .put("taken", infos.getUsedSpaceInSectors() * (long) LibUsbMassStorageHelper.SECTOR_SIZE)
                                            )
                                            .put("error", infos.isInError())
                                            .put("driver", "raw");
                                    // Send 'plugged' event on bus
                                    eventBus.send("storyteller.plugged", eventData);
                                }
                                return null;
                            })
                    );
                }
            }

            @Override
            public void onDeviceUnplugged(Device device) {
                LOGGER.info("Device 1.x unplugged");
                StoryTellerService.this.device = null;
                // Send 'unplugged' event on bus
                eventBus.send("storyteller.unplugged", null);
            }
        });

        // React when a device with firmware 2.x is plugged or unplugged
        fsDriver.registerDeviceListener(new DeviceHotplugEventListener() {
            @Override
            public void onDevicePlugged(Device device) {
                if (device == null) {
                    LOGGER.error("Device 2.x plugged but got null device");
                    // Send 'failure' event on bus
                    eventBus.send("storyteller.failure", null);
                } else {
                    LOGGER.info("Device 2.x plugged");
                    StoryTellerService.this.fsDevice = device;
                    CompletableFuture.runAsync(() -> fsDriver.getDeviceInfos()
                            .handle((infos, e) -> {
                                if (e != null) {
                                    LOGGER.error("Failed to plug device 2.x", e);
                                    // Send 'failure' event on bus
                                    eventBus.send("storyteller.failure", null);
                                } else {
                                    JsonObject eventData = new JsonObject()
                                            .put("uuid", Hex.encodeHexString(infos.getUuid()))
                                            .put("serial", infos.getSerialNumber())
                                            .put("firmware", infos.getFirmwareMajor() + "." + infos.getFirmwareMinor())
                                            .put("storage", new JsonObject()
                                                    .put("size", infos.getSdCardSizeInBytes())
                                                    .put("free", infos.getSdCardSizeInBytes() - infos.getUsedSpaceInBytes())
                                                    .put("taken", infos.getUsedSpaceInBytes())
                                            )
                                            .put("error", false)
                                            .put("driver", "fs");
                                    // Send 'plugged' event on bus
                                    eventBus.send("storyteller.plugged", eventData);
                                }
                                return null;
                            })
                    );
                }
            }

            @Override
            public void onDeviceUnplugged(Device device) {
                LOGGER.info("Device 2.x unplugged");
                StoryTellerService.this.fsDevice = null;
                // Send 'unplugged' event on bus
                eventBus.send("storyteller.unplugged", null);
            }
        });
    }

    public CompletableFuture<Optional<JsonObject>> deviceInfos() {
        if (device != null) {
            return deviceInfosV1();
        } else if (fsDevice != null) {
            return deviceInfosV2();
        } else {
            return CompletableFuture.completedFuture(Optional.empty());
        }
    }
    private CompletableFuture<Optional<JsonObject>> deviceInfosV1() {
        return driver.getDeviceInfos()
                .thenApply(infos -> Optional.of(
                        new JsonObject()
                                .put("uuid", infos.getUuid().toString())
                                .put("serial", infos.getSerialNumber())
                                .put("firmware", infos.getFirmwareMajor() == -1 ? null : infos.getFirmwareMajor() + "." + infos.getFirmwareMinor())
                                .put("storage", new JsonObject()
                                        .put("size", infos.getSdCardSizeInSectors() * (long) LibUsbMassStorageHelper.SECTOR_SIZE)
                                        .put("free", (infos.getSdCardSizeInSectors() - infos.getUsedSpaceInSectors()) * (long) LibUsbMassStorageHelper.SECTOR_SIZE)
                                        .put("taken", infos.getUsedSpaceInSectors() * (long) LibUsbMassStorageHelper.SECTOR_SIZE)
                                )
                                .put("error", infos.isInError())
                                .put("driver", "raw")
                        )
                );
    }
    private CompletableFuture<Optional<JsonObject>> deviceInfosV2() {
        return fsDriver.getDeviceInfos()
                .thenApply(infos -> Optional.of(
                        new JsonObject()
                                .put("uuid", Hex.encodeHexString(infos.getUuid()))
                                .put("serial", infos.getSerialNumber())
                                .put("firmware", infos.getFirmwareMajor() + "." + infos.getFirmwareMinor())
                                .put("storage", new JsonObject()
                                        .put("size", infos.getSdCardSizeInBytes())
                                        .put("free", infos.getSdCardSizeInBytes() - infos.getUsedSpaceInBytes())
                                        .put("taken", infos.getUsedSpaceInBytes())
                                )
                                .put("error", false)
                                .put("driver", "fs")
                        )
                );
    }

    public CompletableFuture<JsonArray> packs() {
        if (device != null) {
            return packsV1();
        } else if (fsDevice != null) {
            return packsV2();
        } else {
            return CompletableFuture.completedFuture(new JsonArray());
        }
    }
    private CompletableFuture<JsonArray> packsV1() {
        return driver.getPacksList()
                .thenApply(packs ->
                        new JsonArray(
                                packs.stream()
                                        .map(this::getRawPackMetadata)
                                        .collect(Collectors.toList())
                        )
                );
    }
    private CompletableFuture<JsonArray> packsV2() {
        return fsDriver.getPacksList()
                .thenApply(packs ->
                        new JsonArray(
                                packs.stream()
                                        .map(this::getFsPackMetadata)
                                        .collect(Collectors.toList())
                        )
                );
    }

    public CompletableFuture<Optional<String>> addPack(String uuid, File packFile, boolean cleanLeftovers) {
        if (!packFile.exists()) {
            return CompletableFuture.failedFuture(new OperationFailure(Code.PACK_FILE_MISSING, "No such pack file: " + packFile));
        }
        if (device != null) {
            return addPackV1(uuid, packFile);
        } else if (fsDevice != null) {
            return addPackV2(uuid, packFile, cleanLeftovers);
        } else {
            return noDevice();
        }
    }
    private CompletableFuture<Optional<String>> addPackV1(String uuid, File packFile) {
        return driver.getPacksList().thenCompose(packs -> {
            requireNotOnDevice(uuid, packs.stream().map(RawStoryPackInfos::getUuid));
            FileInputStream fis;
            try {
                fis = new FileInputStream(packFile);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            int fileSizeInSectors = (int) (packFile.length() / LibUsbMassStorageHelper.SECTOR_SIZE);
            LOGGER.info("Transferring pack to device: " + packFile.length() + " bytes, " + fileSizeInSectors + " sectors");
            TransferReporter reporter = new TransferReporter(eventBus);
            CompletableFuture<TransferStatus> transfer = started(() -> driver.uploadPack(fis, fileSizeInSectors, reporter));
            // Close source file in all cases
            transfer.whenComplete((status, t) -> closeQuietly(fis));
            return reporter.follow(transfer, this::explain);
        });
    }
    private CompletableFuture<Optional<String>> addPackV2(String uuid, File packFile, boolean cleanLeftovers) {
        return fsDriver.getPacksList().thenCompose(packs -> {
            requireNotOnDevice(uuid, packs.stream().map(FsStoryPackInfos::getUuid));
            return cleanLeftovers
                    ? fsDriver.removeLeftovers(uuid)
                    : fsDriver.hasLeftovers(uuid).thenAccept(found -> {
                        if (found) {
                            throw new OperationFailure(Code.LEFTOVERS, "An interrupted transfer left files on the device");
                        }
                    });
        }).thenCompose(ready -> {
            LOGGER.info("Transferring pack folder to device: " + packFile.getAbsolutePath());
            TransferReporter reporter = new TransferReporter(eventBus);
            return reporter.follow(started(() -> fsDriver.uploadPack(uuid, packFile.getAbsolutePath(), reporter)), this::explain);
        });
    }

    private static void requireNotOnDevice(String uuid, Stream<UUID> packsOnDevice) {
        if (packsOnDevice.anyMatch(UUID.fromString(uuid)::equals)) {
            throw new OperationFailure(Code.PACK_ALREADY_ON_DEVICE, "The pack is already on the device: " + uuid);
        }
    }

    /** Drivers refuse some transfers by throwing and others by a failed future. This is always a future. */
    private static CompletableFuture<TransferStatus> started(Supplier<CompletableFuture<TransferStatus>> transfer) {
        try {
            return transfer.get();
        } catch (RuntimeException e) {
            return CompletableFuture.failedFuture(e);
        }
    }

    /** Losing the device makes a transfer fail in many ways, none of which mentions a cable. */
    private Throwable explain(Throwable failure) {
        if (device == null && fsDevice == null) {
            return new OperationFailure(Code.DEVICE_DISCONNECTED, "The device was disconnected during the transfer", failure);
        }
        return failure;
    }

    private static <T> CompletableFuture<T> noDevice() {
        return CompletableFuture.failedFuture(new OperationFailure(Code.NO_DEVICE, "No device plugged"));
    }

    private void closeQuietly(Closeable file) {
        try {
            file.close();
        } catch (IOException e) {
            LOGGER.error("Failed to close file", e);
        }
    }

    public CompletableFuture<Boolean> deletePack(String uuid) {
        if (device != null) {
            return driver.deletePack(uuid);
        } else if (fsDevice != null) {
            return fsDriver.deletePack(uuid);
        } else {
            return noDevice();
        }
    }

    public CompletableFuture<Boolean> reorderPacks(List<String> uuids) {
        if (device != null) {
            return driver.reorderPacks(uuids);
        } else if (fsDevice != null) {
            return fsDriver.reorderPacks(uuids);
        } else {
            return noDevice();
        }
    }

    public CompletableFuture<Optional<String>> extractPack(String uuid, File packFile) {
        if (device != null) {
            return extractPackV1(uuid, packFile);
        } else if (fsDevice != null) {
            return extractPackV2(uuid, packFile);
        } else {
            return noDevice();
        }
    }
    private CompletableFuture<Optional<String>> extractPackV1(String uuid, File destFile) {
        return extract(destFile, reporter -> {
            FileOutputStream fos;
            try {
                fos = new FileOutputStream(destFile);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            // Close destination file in all cases
            return started(() -> driver.downloadPack(uuid, fos, reporter)).whenComplete((status, t) -> closeQuietly(fos));
        });
    }
    private CompletableFuture<Optional<String>> extractPackV2(String uuid, File destFolder) {
        // The driver creates a folder named after the pack. Parsed only to refuse anything else.
        UUID.fromString(uuid);
        return extract(new File(destFolder, uuid),
                reporter -> fsDriver.downloadPack(uuid, destFolder.getAbsolutePath(), reporter));
    }

    /**
     * Runs an extraction into a place that must be free.
     *
     * <p>What an extraction that fails has written is removed: half a pack shows in the library as if
     * it were whole, and stands in the way of the next attempt.
     */
    private CompletableFuture<Optional<String>> extract(File destination, Function<TransferReporter, CompletableFuture<TransferStatus>> extraction) {
        if (destination.exists()) {
            return CompletableFuture.failedFuture(new OperationFailure(Code.PACK_ALREADY_IN_LIBRARY,
                    "Cannot extract pack from device because the destination already exists: " + destination));
        }
        TransferReporter reporter = new TransferReporter(eventBus);
        CompletableFuture<TransferStatus> transfer = started(() -> extraction.apply(reporter))
                .whenComplete((status, t) -> {
                    if (t != null) {
                        FileUtils.deleteQuietly(destination);
                    }
                });
        return reporter.follow(transfer, this::explain);
    }

    public CompletableFuture<Void> dump(String outputPath) {
        if (this.device == null) {
            return CompletableFuture.completedFuture(null);
        } else {
            new File(outputPath).mkdirs();
            return driver.dump(outputPath);
        }
    }

    private JsonObject getRawPackMetadata(RawStoryPackInfos pack) {
        return databaseMetadataService.getPackMetadata(pack.getUuid().toString())
                .map(metadata -> new JsonObject()
                        .put("uuid", pack.getUuid().toString())
                        .put("format", Constants.PACK_FORMAT_RAW)
                        .put("version", pack.getVersion())
                        .put("title", metadata.getTitle())
                        .put("description", metadata.getDescription())
                        .put("image", metadata.getThumbnail())
                        .put("sectorSize", pack.getSizeInSectors())
                        .put("official", metadata.isOfficial())
                )
                .orElse(new JsonObject()
                        .put("uuid", pack.getUuid().toString())
                        .put("format", Constants.PACK_FORMAT_RAW)
                        .put("version", pack.getVersion())
                        .put("sectorSize", pack.getSizeInSectors())
                );
    }
    private JsonObject getFsPackMetadata(FsStoryPackInfos pack) {
        return databaseMetadataService.getPackMetadata(pack.getUuid().toString())
                .map(metadata -> new JsonObject()
                        .put("uuid", pack.getUuid().toString())
                        .put("format", Constants.PACK_FORMAT_FS)
                        .put("version", pack.getVersion())
                        .put("title", metadata.getTitle())
                        .put("description", metadata.getDescription())
                        .put("image", metadata.getThumbnail())
                        .put("folderName", pack.getFolderName())
                        .put("sizeInBytes", pack.getSizeInBytes())
                        .put("official", metadata.isOfficial())
                        .put("nightModeAvailable", pack.isNightModeAvailable())
                )
                .orElse(new JsonObject()
                        .put("uuid", pack.getUuid().toString())
                        .put("format", Constants.PACK_FORMAT_FS)
                        .put("version", pack.getVersion())
                        .put("folderName", pack.getFolderName())
                        .put("sizeInBytes", pack.getSizeInBytes())
                );
    }

    @Override
    public boolean isTransferring() {
        return TransferReporter.isAnyUnderWay();
    }
}
