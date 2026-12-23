/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import studio.core.v1.model.StoryPack;
import studio.core.v1.reader.archive.ArchiveStoryPackReader;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertSame;

/**
 * Some packs found on the web carry identifiers that are not UUIDs, "FAC5562D" for one. Nothing
 * could be done with them: every conversion ended in "Invalid UUID string".
 */
@DisplayName("Packs whose identifiers are not UUIDs")
class InvalidPackUuidTest {

    @TempDir
    Path folder;

    @Test
    @DisplayName("get a valid one, always the same, and the same everywhere")
    void aStableIdentifierIsDerived() throws Exception {
        Path pack = archive("FAC5562D", "menu 1");

        StoryPack read = read(pack);
        String uuid = read.getUuid();

        assertEquals(uuid, UUID.fromString(uuid).toString());
        assertEquals(uuid, read(pack).getUuid());
        assertEquals(uuid, new ArchiveStoryPackReader().readMetadata(pack).getUuid());
        try (InputStream in = Files.newInputStream(pack)) {
            assertEquals(uuid, new ArchiveStoryPackReader().readMetadata(in).getUuid());
        }
        assertNotEquals(uuid, read(archive("FAC5562E", "menu 1")).getUuid());
    }

    @Test
    @DisplayName("keep their links between scenes")
    void linksSurvive() throws Exception {
        StoryPack read = read(archive("FAC5562D", "menu 1"));

        assertEquals(2, read.getStageNodes().size());
        UUID.fromString(read.getStageNodes().get(1).getUuid());
        assertSame(read.getStageNodes().get(1),
                read.getStageNodes().get(0).getOkTransition().getActionNode().getOptions().get(0));
    }

    @Test
    @DisplayName("while valid identifiers are left exactly as they are")
    void validIdentifiersAreUntouched() throws Exception {
        String cover = "C4139D59-872A-4D15-8CF1-76D34CDF38C6";
        String scene = "3712a01c-1111-4d15-8cf1-76d34cdf38c6";
        StoryPack read = read(archive(cover, scene));
        assertEquals(cover, read.getUuid());
        assertEquals(scene, read.getStageNodes().get(1).getUuid());
    }

    private StoryPack read(Path pack) throws IOException {
        try (InputStream in = Files.newInputStream(pack)) {
            return new ArchiveStoryPackReader().read(in);
        }
    }

    private Path archive(String cover, String scene) throws IOException {
        String controls = "\"controlSettings\":{\"wheel\":true,\"ok\":true,\"home\":false,\"pause\":false,\"autoplay\":false}";
        String json = "{\"format\":\"v1\",\"title\":\"T\",\"version\":1,\"stageNodes\":["
                + "{\"uuid\":\"" + cover + "\",\"squareOne\":true,\"image\":null,\"audio\":null,"
                + "\"okTransition\":{\"actionNode\":\"a1\",\"optionIndex\":0},\"homeTransition\":null," + controls + "},"
                + "{\"uuid\":\"" + scene + "\",\"image\":null,\"audio\":null,\"okTransition\":null,\"homeTransition\":null," + controls + "}"
                + "],\"actionNodes\":[{\"id\":\"a1\",\"options\":[\"" + scene + "\"]}]}";
        Path file = Files.createTempFile(folder, "pack", ".zip");
        try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(file))) {
            zip.putNextEntry(new ZipEntry("story.json"));
            zip.write(json.getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        return file;
    }
}
