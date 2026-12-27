/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioSystem;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * The encoder that comes with the AppImage (see packaging/encoder), several times faster than the one in
 * Java. Only ever a shortcut: without it, or when it cannot do with a sound, the one in Java does.
 */
class NativeEncoder {

    private static final Logger LOGGER = Logger.getLogger(NativeEncoder.class.getName());

    static final String PROPERTY = "studio.encoder";
    private static final String VARIABLE = "STUDIO_ENCODER";

    // Hours of listening take less than this
    static long limitInSeconds = 300;

    /** @return the sound in MP3, mono, 44100 Hz, or null */
    static byte[] encode(byte[] sound) {
        String program = System.getProperty(PROPERTY, System.getenv(VARIABLE));
        if (program == null || program.isEmpty()) {
            return null;
        }
        Process process = null;
        try {
            process = new ProcessBuilder(program).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            // Rather than an application that waits forever
            CompletableFuture.delayedExecutor(limitInSeconds, TimeUnit.SECONDS).execute(process::destroyForcibly);
            // On its own: each side would wait for the other if the answer came before the end of the sound
            OutputStream in = process.getOutputStream();
            Thread writer = new Thread(() -> {
                try (in) {
                    in.write(sound);
                } catch (IOException e) {
                    LOGGER.log(Level.FINE, "The native encoder stopped reading", e);
                }
            }, "native-encoder-input");
            writer.setDaemon(true);
            writer.start();
            byte[] mp3 = process.getInputStream().readAllBytes();
            int code = process.waitFor();
            if (code != 0) {
                LOGGER.info("The native encoder refused a sound: " + code);
                return null;
            }
            AudioFormat format = AudioSystem.getAudioFileFormat(new ByteArrayInputStream(mp3)).getFormat();
            if (format.getChannels() != AudioConversion.CHANNELS || format.getSampleRate() != AudioConversion.MP3_SAMPLE_RATE) {
                LOGGER.warning("The native encoder gave another format: " + format);
                return null;
            }
            return mp3;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception e) {
            LOGGER.log(Level.WARNING, "The native encoder failed", e);
            return null;
        } finally {
            if (process != null) {
                process.destroy();
            }
        }
    }
}
