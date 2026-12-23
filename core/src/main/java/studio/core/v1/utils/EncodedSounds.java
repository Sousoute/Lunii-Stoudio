/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.FileTime;
import java.util.Comparator;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Sounds that were already encoded for a device, by the digest of what they were made from. Encoding is what
 * takes minutes, and changing one image of a story must not encode all its sounds again.
 *
 * Only ever a shortcut: whatever goes wrong here, the sound is encoded as if it had not been kept.
 */
public class EncodedSounds {

    private static final Logger LOGGER = Logger.getLogger(EncodedSounds.class.getName());
    // To change whenever sounds are encoded differently
    private static final String SUFFIX = ".v1.mp3";

    private final Path folder;
    private final long maxSize;

    public EncodedSounds(Path folder, long maxSize) {
        this.folder = folder;
        this.maxSize = maxSize;
    }

    /** @return the encoded sound, or null */
    byte[] get(String digest) {
        Path file = folder.resolve(digest + SUFFIX);
        try {
            if (!Files.isRegularFile(file) || Files.size(file) == 0) {
                return null;
            }
            byte[] sound = Files.readAllBytes(file);
            Files.setLastModifiedTime(file, FileTime.fromMillis(System.currentTimeMillis()));
            return sound;
        } catch (IOException e) {
            LOGGER.log(Level.WARNING, "Could not read a sound that was kept", e);
            return null;
        }
    }

    void put(String digest, byte[] sound) {
        Path temporary = null;
        try {
            Files.createDirectories(folder);
            temporary = Files.createTempFile(folder, digest, ".tmp");
            Files.write(temporary, sound);
            Files.move(temporary, folder.resolve(digest + SUFFIX), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            LOGGER.log(Level.WARNING, "Could not keep an encoded sound", e);
            if (temporary != null) {
                temporary.toFile().delete();
            }
        }
    }

    /** Forgets those that have not been used for the longest time, down to the size that is allowed */
    void prune() {
        if (!Files.isDirectory(folder)) {
            return;
        }
        try (Stream<Path> files = Files.list(folder)) {
            List<Path> latestFirst = files.filter(file -> file.toString().endsWith(SUFFIX))
                    .sorted(Comparator.comparingLong((Path file) -> file.toFile().lastModified()).reversed())
                    .collect(Collectors.toList());
            long size = 0;
            for (Path file : latestFirst) {
                size += file.toFile().length();
                if (size > maxSize) {
                    Files.deleteIfExists(file);
                }
            }
        } catch (IOException e) {
            LOGGER.log(Level.WARNING, "Could not tidy the sounds that were kept", e);
        }
    }
}
