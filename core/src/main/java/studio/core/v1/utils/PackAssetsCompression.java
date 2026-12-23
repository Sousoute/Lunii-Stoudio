/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import org.apache.commons.codec.digest.DigestUtils;
import studio.core.v1.model.StageNode;
import studio.core.v1.model.StoryPack;

import javax.sound.sampled.AudioFileFormat;
import javax.sound.sampled.AudioSystem;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.DoubleConsumer;
import java.util.logging.Logger;

public class PackAssetsCompression {

    private static final Logger LOGGER = Logger.getLogger(PackAssetsCompression.class.getName());

    /** Whether anything in this pack has to be converted before it can be written for an old device. */
    public static boolean hasCompressedAssets(StoryPack pack) {
        for (int i = 0; i < pack.getStageNodes().size(); i++) {
            StageNode node = pack.getStageNodes().get(i);

            if (node.getImage() != null && (!"image/bmp".equals(node.getImage().getMimeType())
                    || needsUncompressing(node.getImage().getRawData()))) {
                return true;
            }

            if (node.getAudio() != null && !"audio/x-wav".equals(node.getAudio().getMimeType())) {
                return true;
            }
        }

        return false;
    }

    /** A bitmap an old device cannot display as it is: compressed, or not the size of its screen. */
    private static boolean needsUncompressing(byte[] bmpData) {
        return ImageConversion.isRLECompressedBitmap(bmpData) || !ImageConversion.isScreenSizedBitmap(bmpData);
    }

    public static StoryPack withCompressedAssets(StoryPack pack) throws Exception {
        // Store compressed assets bytes
        TreeMap<String, byte[]> assets = new TreeMap<>();

        for (int i = 0; i < pack.getStageNodes().size(); i++) {
            StageNode node = pack.getStageNodes().get(i);

            if (node.getImage() != null) {
                try {
                    LOGGER.fine("Processing image asset `" + node.getImage().getName() + "`");
                    byte[] imageData = node.getImage().getRawData();
                    String assetHash = DigestUtils.sha1Hex(imageData);
                    if (assets.get(assetHash) == null) {
                        if ("image/bmp".equals(node.getImage().getMimeType())) {
                            LOGGER.fine("Compressing BMP image asset `" + node.getImage().getName() + "` into PNG");
                            imageData = ImageConversion.bitmapToPng(imageData);
                        }
                        assets.put(assetHash, imageData);
                    }
                    // Use asset (already compressed) bytes from map
                    node.getImage().setRawData(assets.get(assetHash));
                    if ("image/bmp".equals(node.getImage().getMimeType())) {
                        node.getImage().setMimeType("image/png");
                    }
                } catch (Exception e) {
                    throw AssetConversionException.ofImage(node, e);
                }
            }

            if (node.getAudio() != null) {
                try {
                    LOGGER.fine("Processing audio asset `" + node.getAudio().getName() + "`");
                    byte[] audioData = node.getAudio().getRawData();
                    String assetHash = DigestUtils.sha1Hex(audioData);
                    if (assets.get(assetHash) == null) {
                        if ("audio/x-wav".equals(node.getAudio().getMimeType())) {
                            LOGGER.fine("Compressing WAV audio asset `" + node.getAudio().getName() + "` into OGG");
                            audioData = AudioConversion.waveToOgg(audioData);
                            node.getAudio().setMimeType("audio/ogg");
                        }
                        assets.put(assetHash, audioData);
                    }
                    // Use asset (already compressed) bytes from map
                    node.getAudio().setRawData(assets.get(assetHash));
                    if ("audio/x-wav".equals(node.getAudio().getMimeType())) {
                        node.getAudio().setMimeType("audio/ogg");
                    }
                } catch (Exception e) {
                    throw AssetConversionException.ofAudio(node, e);
                }
            }
        }

        return pack;
    }

    public static StoryPack withUncompressedAssets(StoryPack pack) throws Exception {
        // Store uncompressed assets bytes
        TreeMap<String, byte[]> assets = new TreeMap<>();

        for (int i = 0; i < pack.getStageNodes().size(); i++) {
            StageNode node = pack.getStageNodes().get(i);

            if (node.getImage() != null) {
                try {
                    LOGGER.fine("Processing image asset `" + node.getImage().getName() + "`");
                    byte[] imageData = node.getImage().getRawData();
                    String assetHash = DigestUtils.sha1Hex(imageData);
                    if (assets.get(assetHash) == null) {
                        switch (node.getImage().getMimeType()) {
                            case "image/png":
                                LOGGER.fine("Uncompressing PNG image asset `" + node.getImage().getName() + "` into BMP");
                                imageData = ImageConversion.anyToBitmap(imageData);
                                break;
                            case "image/jpeg":
                                LOGGER.fine("Uncompressing JPG image asset `" + node.getImage().getName() + "` into BMP");
                                imageData = ImageConversion.anyToBitmap(imageData);
                                break;
                            case "image/bmp":
                                // Convert from 4-bits depth / RLE encoding BMP, or from another size
                                if (needsUncompressing(imageData)) {
                                    LOGGER.fine("Uncompressing or resizing BMP image asset `" + node.getImage().getName() + "` into BMP");
                                    imageData = ImageConversion.anyToBitmap(imageData);
                                }
                                break;
                        }
                        assets.put(assetHash, imageData);
                    }
                    // Use asset (already uncompressed) bytes from map
                    node.getImage().setRawData(assets.get(assetHash));
                    node.getImage().setMimeType("image/bmp");
                } catch (Exception e) {
                    throw AssetConversionException.ofImage(node, e);
                }
            }

            if (node.getAudio() != null) {
                try {
                    LOGGER.fine("Processing audio asset `" + node.getAudio().getName() + "`");
                    byte[] audioData = node.getAudio().getRawData();
                    String assetHash = DigestUtils.sha1Hex(audioData);
                    if (assets.get(assetHash) == null) {
                        if (!"audio/x-wav".equals(node.getAudio().getMimeType())) {
                            switch (node.getAudio().getMimeType()) {
                                case "audio/ogg":
                                    LOGGER.fine("Uncompressing OGG audio asset `" + node.getAudio().getName() + "` into WAV");
                                    audioData = AudioConversion.oggToWave(audioData);
                                    break;
                                case "audio/mpeg":
                                    LOGGER.fine("Uncompressing MP3 audio asset `" + node.getAudio().getName() + "` into WAV");
                                    audioData = AudioConversion.mp3ToWave(audioData);
                                    break;
                            }
                        }
                        assets.put(assetHash, audioData);
                    }
                    // Use asset (already uncompressed) bytes from map
                    node.getAudio().setRawData(assets.get(assetHash));
                    node.getAudio().setMimeType("audio/x-wav");
                } catch (Exception e) {
                    throw AssetConversionException.ofAudio(node, e);
                }
            }
        }

        return pack;
    }

    public static StoryPack withPreparedAssetsFirmware2dot4(StoryPack pack) throws Exception {
        return withPreparedAssetsFirmware2dot4(pack, null, progress -> { });
    }

    /**
     * Several at a time, as encoding sounds takes about a second per minute of listening.
     *
     * @param encoded  the sounds that were encoded before, or null
     * @param progress told how far this is, from 0 to 1, from any thread but never by two at once
     */
    public static StoryPack withPreparedAssetsFirmware2dot4(StoryPack pack, EncodedSounds encoded, DoubleConsumer progress) throws Exception {
        // What there is to do, once for all the nodes that hold the same image or the same sound
        Map<String, Callable<byte[]>> tasks = new LinkedHashMap<>();
        Map<String, Integer> sizes = new HashMap<>();
        for (StageNode node : pack.getStageNodes()) {
            if (node.getImage() != null) {
                String key = imageKey(node);
                sizes.put(key, node.getImage().getRawData().length);
                tasks.putIfAbsent(key, () -> {
                    try {
                        return preparedImage(node);
                    } catch (Exception e) {
                        throw AssetConversionException.ofImage(node, e);
                    }
                });
            }
            if (node.getAudio() != null) {
                String key = audioKey(node);
                sizes.put(key, node.getAudio().getRawData().length);
                tasks.putIfAbsent(key, () -> {
                    try {
                        return preparedAudio(node, encoded);
                    } catch (Exception e) {
                        throw AssetConversionException.ofAudio(node, e);
                    }
                });
            }
        }

        long total = Math.max(1, sizes.values().stream().mapToLong(Integer::longValue).sum());
        long[] done = {0};
        Map<String, Future<byte[]>> prepared = new HashMap<>();
        ExecutorService workers = Executors.newFixedThreadPool(Runtime.getRuntime().availableProcessors(), task -> {
            Thread thread = new Thread(task, "asset-preparation");
            // Must not keep the application alive, nor slow down the rest of the computer
            thread.setDaemon(true);
            thread.setPriority(Thread.MIN_PRIORITY);
            return thread;
        });
        try {
            // The longest first, so that none is left alone at the end
            tasks.keySet().stream().sorted(Comparator.comparing((String key) -> sizes.get(key)).reversed()).forEach(key ->
                    prepared.put(key, workers.submit(() -> {
                        byte[] data = tasks.get(key).call();
                        synchronized (done) {
                            done[0] += sizes.get(key);
                            progress.accept((double) done[0] / total);
                        }
                        return data;
                    })));
            // In the order of the story: the first that fails is the one to talk about
            Map<String, byte[]> assets = new HashMap<>();
            for (String key : tasks.keySet()) {
                assets.put(key, prepared.get(key).get());
            }
            // All the keys first: they depend on the data that is about to be replaced, which nodes may share
            List<Runnable> replacements = new ArrayList<>();
            for (StageNode node : pack.getStageNodes()) {
                if (node.getImage() != null) {
                    byte[] data = assets.get(imageKey(node));
                    replacements.add(() -> {
                        node.getImage().setRawData(data);
                        node.getImage().setMimeType("image/bmp");
                    });
                }
                if (node.getAudio() != null) {
                    byte[] data = assets.get(audioKey(node));
                    replacements.add(() -> {
                        node.getAudio().setRawData(data);
                        node.getAudio().setMimeType("audio/mpeg");
                    });
                }
            }
            replacements.forEach(Runnable::run);
        } catch (ExecutionException e) {
            throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
        } finally {
            workers.shutdownNow();
            if (encoded != null) {
                encoded.prune();
            }
        }
        return pack;
    }

    private static String imageKey(StageNode node) {
        return "image " + DigestUtils.sha1Hex(node.getImage().getRawData());
    }

    private static String audioKey(StageNode node) {
        return "audio " + DigestUtils.sha1Hex(node.getAudio().getRawData());
    }

    private static byte[] preparedImage(StageNode node) throws Exception {
        byte[] imageData = node.getImage().getRawData();
        // Convert to 4-bits depth / RLE encoding BMP
        if (!"image/bmp".equals(node.getImage().getMimeType()) || !ImageConversion.isRLECompressedBitmap(imageData) || !ImageConversion.isScreenSizedBitmap(imageData)) {
            LOGGER.fine("Converting image asset `" + node.getImage().getName() + "` into 4-bits/RLE BMP");
            return ImageConversion.anyToRLECompressedBitmap(imageData);
        }
        return imageData;
    }

    private static byte[] preparedAudio(StageNode node, EncodedSounds encoded) throws Exception {
        byte[] audioData = node.getAudio().getRawData();
        if ("audio/mp3".equals(node.getAudio().getMimeType()) || "audio/mpeg".equals(node.getAudio().getMimeType())) {
            // Remove potential ID3 tags
            audioData = ID3Tags.removeID3v1Tag(audioData);
            audioData = ID3Tags.removeID3v2Tag(audioData);
            // Check that the file is MONO / 44100Hz
            AudioFileFormat audioFileFormat = AudioSystem.getAudioFileFormat(new ByteArrayInputStream(audioData));
            if (audioFileFormat.getFormat().getChannels() == AudioConversion.CHANNELS
                    && audioFileFormat.getFormat().getSampleRate() == AudioConversion.MP3_SAMPLE_RATE) {
                return audioData;
            }
        }
        String digest = DigestUtils.sha1Hex(audioData);
        byte[] known = encoded == null ? null : encoded.get(digest);
        if (known != null) {
            return known;
        }
        LOGGER.fine("Encoding audio asset `" + node.getAudio().getName() + "` into MP3");
        byte[] mp3 = AudioConversion.anyToMp3(audioData);
        if (encoded != null) {
            encoded.put(digest, mp3);
        }
        return mp3;
    }
}
