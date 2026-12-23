/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import studio.core.v1.model.metadata.StoryPackMetadata;
import studio.core.v1.reader.archive.ArchiveStoryPackReader;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * Reading what the library displays about an archive, without reading the archive.
 *
 * <p>A pack is mostly audio. Listing the library went through all of it, for every pack, to reach a
 * title and a thumbnail that together are a few kilobytes.
 */
@DisplayName("The metadata of an archive pack")
class ArchiveMetadataReadTest {

    private static final String PACK_UUID = "11111111-2222-4333-8444-555555555555";
    private static final byte[] THUMBNAIL = {1, 2, 3, 4};
    private static final String AUDIO_ENTRY = "assets/a.mp3";

    @TempDir
    Path root;

    @Test
    @DisplayName("is the same read from the file as from a stream")
    void sameFromFileAndStream() throws IOException {
        Path pack = writePack("story.json", new byte[]{9, 9, 9});

        StoryPackMetadata fromFile = new ArchiveStoryPackReader().readMetadata(pack);
        StoryPackMetadata fromStream;
        try (java.io.InputStream in = Files.newInputStream(pack)) {
            fromStream = new ArchiveStoryPackReader().readMetadata(in);
        }

        assertEquals(PACK_UUID, fromFile.getUuid());
        assertEquals("Éléphant", fromFile.getTitle());
        assertEquals(fromStream.getTitle(), fromFile.getTitle());
        assertEquals(fromStream.getUuid(), fromFile.getUuid());
        assertEquals(fromStream.getVersion(), fromFile.getVersion());
        assertArrayEquals(THUMBNAIL, fromFile.getThumbnail());
    }

    @Test
    @DisplayName("does not depend on the audio, which is never read")
    void assetsAreNotRead() throws IOException {
        byte[] audio = new byte[50_000];
        Arrays.fill(audio, (byte) 0x55);
        Path pack = writePack("story.json", audio);
        scribbleOverTheAudioEntry(pack);

        // The thumbnail is stored after the audio. A reader that walks through the audio to get there
        // stops on the damaged entry; one that goes straight to the thumbnail never meets it.
        StoryPackMetadata metadata = new ArchiveStoryPackReader().readMetadata(pack);

        assertEquals("Éléphant", metadata.getTitle());
        assertArrayEquals(THUMBNAIL, metadata.getThumbnail());
    }

    @Test
    @DisplayName("is still readable when a file name is not in UTF-8, as older zip tools write them")
    void legacyFileNames() throws IOException {
        Path pack = writePack("story.json", "assets/\u00e9l\u00e9phant.mp3", new byte[]{9}, StandardCharsets.ISO_8859_1);

        // java.util.zip refuses the whole archive over that one name, so this one is read in sequence.
        StoryPackMetadata metadata = new ArchiveStoryPackReader().readMetadata(pack);

        assertEquals("Éléphant", metadata.getTitle());
        assertArrayEquals(THUMBNAIL, metadata.getThumbnail());
    }

    @Test
    @DisplayName("is null for a zip that is not a story pack")
    void notAStoryPack() throws IOException {
        assertNull(new ArchiveStoryPackReader().readMetadata(writePack("other.json", new byte[]{1})));
    }

    private Path writePack(String jsonName, byte[] audio) throws IOException {
        return writePack(jsonName, AUDIO_ENTRY, audio, StandardCharsets.UTF_8);
    }

    private Path writePack(String jsonName, String audioName, byte[] audio, Charset names) throws IOException {
        Path pack = root.resolve("pack.zip");
        String json = "{\"format\":\"v1\",\"title\":\"\\u00c9l\\u00e9phant\",\"version\":3,\"stageNodes\":[{\"uuid\":\""
                + PACK_UUID + "\"}],\"actionNodes\":[]}";
        try (OutputStream out = Files.newOutputStream(pack); ZipOutputStream zip = new ZipOutputStream(out, names)) {
            put(zip, jsonName, json.getBytes(StandardCharsets.UTF_8));
            put(zip, audioName, audio);
            put(zip, "thumbnail.png", THUMBNAIL);
        }
        return pack;
    }

    private static void put(ZipOutputStream zip, String name, byte[] content) throws IOException {
        ZipEntry entry = new ZipEntry(name);
        entry.setMethod(ZipEntry.STORED);
        entry.setSize(content.length);
        CRC32 crc = new CRC32();
        crc.update(content);
        entry.setCrc(crc.getValue());
        zip.putNextEntry(entry);
        zip.write(content);
        zip.closeEntry();
    }

    /** Wipes the header that introduces the audio; the table of contents at the end is untouched. */
    private static void scribbleOverTheAudioEntry(Path pack) throws IOException {
        String content = new String(Files.readAllBytes(pack), StandardCharsets.ISO_8859_1);
        int localHeader = content.indexOf(AUDIO_ENTRY) - 30;
        try (FileChannel channel = FileChannel.open(pack, StandardOpenOption.WRITE)) {
            channel.write(ByteBuffer.wrap(new byte[4]), localHeader);
        }
    }
}
