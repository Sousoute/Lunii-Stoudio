/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveInputStream;
import studio.core.v1.model.StageNode;
import studio.core.v1.model.StoryPack;
import studio.core.v1.reader.binary.BinaryStoryPackReader;
import studio.core.v1.reader.fs.FsStoryPackReader;
import studio.core.v1.utils.PackAssetsCompression;
import studio.core.v1.writer.archive.ArchiveStoryPackWriter;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/**
 * Turns any pack into an archive the editor can open, which is the one format it knows.
 *
 * <p>Whoever wants to edit a story may well want to because something is wrong with it. So what is
 * damaged does not stop anything here, contrary to a conversion: it is left out, and the editor shows
 * what is missing.
 */
final class EditableArchive {

    private static final Logger LOGGER = LoggerFactory.getLogger(EditableArchive.class);

    private EditableArchive() {
    }

    static void write(Path pack, Path archive) throws Exception {
        if (Files.isDirectory(pack)) {
            write(new FsStoryPackReader().readDamaged(pack), archive);
        } else if (pack.toString().endsWith(".pack")) {
            try (InputStream in = new BufferedInputStream(Files.newInputStream(pack))) {
                StoryPack story = new BinaryStoryPackReader().read(in);
                compressAssets(story);
                write(story, archive);
            }
        } else if (isComplete(pack)) {
            Files.copy(pack, archive, StandardCopyOption.REPLACE_EXISTING);
        } else {
            copyWhatIsReadable(pack, archive);
        }
    }

    private static void write(StoryPack story, Path archive) throws IOException {
        try (OutputStream out = Files.newOutputStream(archive)) {
            new ArchiveStoryPackWriter().write(story, out);
        }
    }

    /** One scene at a time, so that an image or a sound that cannot be read only costs itself. */
    private static void compressAssets(StoryPack story) {
        for (StageNode node : story.getStageNodes()) {
            StageNode image = new StageNode();
            image.setImage(node.getImage());
            StageNode audio = new StageNode();
            audio.setAudio(node.getAudio());
            if (!compress(image)) {
                node.getImage().setRawData(null);
            }
            if (!compress(audio)) {
                node.getAudio().setRawData(null);
            }
        }
    }

    private static boolean compress(StageNode node) {
        if ((node.getImage() != null && node.getImage().getRawData() == null)
                || (node.getAudio() != null && node.getAudio().getRawData() == null)) {
            // Shared with a scene that has already failed
            return true;
        }
        StoryPack alone = new StoryPack();
        alone.setStageNodes(List.of(node));
        try {
            PackAssetsCompression.withCompressedAssets(alone);
            return true;
        } catch (Exception e) {
            LOGGER.warn("Left out of the story to edit: " + e.getMessage(), e);
            return false;
        }
    }

    /** The directory of an archive is at its end: a download that was cut short does not have it. */
    private static boolean isComplete(Path archive) {
        try (ZipFile zip = new ZipFile(archive.toFile())) {
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** The files of an archive, up to where it is cut or damaged. */
    static void copyWhatIsReadable(Path pack, Path archive) throws IOException {
        int copied = 0;
        try (ZipArchiveInputStream in = new ZipArchiveInputStream(new BufferedInputStream(Files.newInputStream(pack)));
             ZipOutputStream out = new ZipOutputStream(Files.newOutputStream(archive))) {
            try {
                for (ZipArchiveEntry entry = in.getNextZipEntry(); entry != null; entry = in.getNextZipEntry()) {
                    // Read whole before it is added: the last one may be cut
                    byte[] content = in.readAllBytes();
                    if (!entry.isDirectory()) {
                        out.putNextEntry(new ZipEntry(entry.getName()));
                        out.write(content);
                        out.closeEntry();
                        copied++;
                    }
                }
            } catch (IOException e) {
                LOGGER.warn("Only the first " + copied + " files of " + pack + " can be read", e);
            }
            if (copied == 0) {
                throw new IOException("Nothing can be read from " + pack);
            }
        }
    }
}
