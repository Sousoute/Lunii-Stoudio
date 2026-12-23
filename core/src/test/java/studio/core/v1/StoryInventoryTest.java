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
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

@DisplayName("What the library tells about the content of a story")
class StoryInventoryTest {

    private static final String COVER = stage("cover", "'image':'I.png','audio':'a.mp3'", "false", "{'actionNode':'x','optionIndex':0}");
    private static final String STORY = stage("one", "'image':null,'audio':'b.mp3'", "true", "null");
    private static final String CHOICE = "{'id':'x','options':['one']}";

    @TempDir
    Path root;

    @Test
    @DisplayName("counts its stories, and nothing is missing when all is there")
    void complete() throws IOException {
        StoryPackMetadata metadata = read(COVER + "," + STORY, CHOICE, "i.png", "a.mp3", "b.mp3");

        assertEquals(1, metadata.getStoryCount());
        assertEquals(0, metadata.getMissingCount());
        // Children see it, so it is what stands for the story when there is no thumbnail
        assertArrayEquals("i.png".getBytes(StandardCharsets.UTF_8), metadata.getThumbnail());
    }

    @Test
    @DisplayName("counts the files that are named and not there")
    void missingFiles() throws IOException {
        StoryPackMetadata metadata = read(COVER + "," + STORY, CHOICE, "a.mp3");

        assertEquals(2, metadata.getMissingCount());
        assertNull(metadata.getThumbnail());
    }

    @Test
    @DisplayName("counts what leads to nothing")
    void missingLinks() throws IOException {
        String lost = stage("two", "'image':'i.png'", "false", "{'actionNode':'nowhere','optionIndex':0}");
        String beyond = stage("three", "'image':'i.png'", "false", "{'actionNode':'x','optionIndex':5}");
        String option = "{'uuid':'four','type':'menu.optionstage','image':'i.png','okTransition':null}";
        String empty = "{'uuid':'five','type':'story'}";
        String picked = "{'uuid':'six','image':'i.png','controlSettings':{'ok':true},'okTransition':null}";

        assertEquals(6, read(String.join(",", COVER, STORY, lost, beyond, option, empty, picked),
                "{'id':'x','options':['one','gone']}", "i.png", "a.mp3", "b.mp3").getMissingCount());
    }

    private static String stage(String uuid, String assets, String pause, String next) {
        return "{'uuid':'" + uuid + "'," + assets + ",'controlSettings':{'pause':" + pause + "},'okTransition':" + next + "}";
    }

    /** The same from the file and from a stream, except for the image that stands in for the thumbnail */
    private StoryPackMetadata read(String stages, String actions, String... assets) throws IOException {
        Path pack = root.resolve("pack.zip");
        try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(pack))) {
            zip.putNextEntry(new ZipEntry("story.json"));
            zip.write(("{'format':'v1','version':1,'stageNodes':[" + stages + "],'actionNodes':[" + actions + "]}").replace('\'', '"').getBytes(StandardCharsets.UTF_8));
            for (String asset : assets) {
                zip.putNextEntry(new ZipEntry("assets/" + asset));
                zip.write(asset.getBytes(StandardCharsets.UTF_8));
            }
        }
        StoryPackMetadata metadata = new ArchiveStoryPackReader().readMetadata(pack);
        try (InputStream stream = Files.newInputStream(pack)) {
            StoryPackMetadata same = new ArchiveStoryPackReader().readMetadata(stream);
            assertEquals(metadata.getStoryCount(), same.getStoryCount());
            assertEquals(metadata.getMissingCount(), same.getMissingCount());
        }
        return metadata;
    }
}
