/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import studio.core.v1.model.StoryPack;
import studio.core.v1.reader.archive.ArchiveStoryPackReader;
import studio.core.v1.reader.archive.IncompleteStoryException;
import studio.core.v1.writer.archive.ArchiveStoryPackWriter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.function.UnaryOperator;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@DisplayName("Archives as people make them, not only as the application writes them")
class ArchiveInTheWildTest {

    private static byte[] archive(StoryPack pack) throws Exception {
        ByteArrayOutputStream archive = new ByteArrayOutputStream();
        new ArchiveStoryPackWriter().write(pack, archive);
        return archive.toByteArray();
    }

    /** The same archive, with other names, another descriptor, and what macOS adds. */
    private static byte[] rewrite(byte[] archive, UnaryOperator<String> name, UnaryOperator<String> descriptor) throws Exception {
        ByteArrayOutputStream rewritten = new ByteArrayOutputStream();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(archive));
             ZipOutputStream out = new ZipOutputStream(rewritten)) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                if (entry.isDirectory()) {
                    continue;
                }
                byte[] content = in.readAllBytes();
                if (entry.getName().equals("story.json")) {
                    content = descriptor.apply(new String(content, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
                    out.putNextEntry(new ZipEntry("__MACOSX/Mon histoire/story.json"));
                    out.write(new byte[]{0, 5, 22, 7});
                }
                out.putNextEntry(new ZipEntry(name.apply(entry.getName())));
                out.write(content);
            }
        }
        return rewritten.toByteArray();
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({
            "at the root, '', /",
            "in a folder, Mon histoire/, /",
            "in a folder in a folder, Téléchargements/Mon histoire/, /",
            "with the separators of Windows, Mon histoire\\, \\"
    })
    void isFoundWhereverItIs(String where, String folder, String separator, @TempDir Path tmp) throws Exception {
        byte[] archive = rewrite(archive(PackFixtures.twoStagePack()),
                name -> folder + name.replace("/", separator), json -> json);

        StoryPack read = new ArchiveStoryPackReader().read(new ByteArrayInputStream(archive));

        assertEquals(2, read.getStageNodes().size());
        for (int i = 0; i < 2; i++) {
            assertArrayEquals(PackFixtures.twoStagePack().getStageNodes().get(i).getAudio().getRawData(),
                    read.getStageNodes().get(i).getAudio().getRawData());
        }
        String uuid = read.getUuid();
        assertEquals(uuid, new ArchiveStoryPackReader().readMetadata(Files.write(tmp.resolve("a.zip"), archive)).getUuid());
        assertEquals(uuid, new ArchiveStoryPackReader().readMetadata(new ByteArrayInputStream(archive)).getUuid());
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({
            "a scene that is not there, '\"22222222-2222-2222-2222-222222222222\"', '\"99999999-9999-9999-9999-999999999999\"'",
            "nothing at all, '\"22222222-2222-2222-2222-222222222222\"', null"
    })
    @DisplayName("an option leading nowhere is refused, naming the node to repair")
    void optionLeadingNowhere(String where, String from, String to) throws Exception {
        byte[] archive = rewrite(archive(PackFixtures.twoStagePack()), name -> name, json -> {
            int options = json.indexOf("\"options\"");
            return json.substring(0, options)
                    + json.substring(options).replace(from, to).replace("\"options\"", "\"name\": \"Quel animal ?\", \"options\"");
        });

        IncompleteStoryException e = assertThrows(IncompleteStoryException.class,
                () -> new ArchiveStoryPackReader().read(new ByteArrayInputStream(archive)));
        assertEquals("Quel animal ?", e.getNodeName());
    }

    @Test
    @DisplayName("a transition to an action that is not there is refused too")
    void transitionLeadingNowhere() throws Exception {
        byte[] archive = rewrite(archive(PackFixtures.twoStagePack()), name -> name,
                json -> json.replaceAll("\"id\": \"[^\"]+\"", "\"id\": \"another\""));

        assertEquals("11111111-1111-1111-1111-111111111111", assertThrows(IncompleteStoryException.class,
                () -> new ArchiveStoryPackReader().read(new ByteArrayInputStream(archive))).getNodeName());
    }
}
