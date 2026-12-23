/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import studio.core.v1.model.ActionNode;
import studio.core.v1.model.AudioAsset;
import studio.core.v1.model.ControlSettings;
import studio.core.v1.model.ImageAsset;
import studio.core.v1.model.StageNode;
import studio.core.v1.model.StoryPack;
import studio.core.v1.model.Transition;
import studio.core.v1.writer.archive.ArchiveStoryPackWriter;
import studio.core.v1.writer.binary.BinaryStoryPackWriter;
import studio.metadata.DatabaseMetadataService;
import studio.webui.service.LibraryService.Received;
import studio.webui.service.OperationFailure.Code;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.zip.ZipFile;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("Any story of the library can be opened in the editor")
class EditableArchiveTest {

    private static final String FIRST = "11111111-1111-1111-1111-111111111111";
    private static final String SECOND = "22222222-2222-2222-2222-222222222222";

    @TempDir
    Path root;

    private Path library;
    private Path workFolder;
    private LibraryService service;
    private final Map<String, String> previousProperties = new HashMap<>();

    @BeforeEach
    void setUp() throws IOException {
        library = Files.createDirectories(root.resolve("library"));
        workFolder = Files.createDirectories(root.resolve("work"));
        setProperty(LibraryService.LOCAL_LIBRARY_PROP, library + File.separator);
        setProperty(LibraryService.TMP_DIR_PROP, workFolder + File.separator);
        setProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP, root.resolve("unofficial.json").toString());
        service = new LibraryService(new DatabaseMetadataService(true));
    }

    @AfterEach
    void tearDown() {
        previousProperties.forEach((key, value) -> {
            if (value == null) {
                System.clearProperty(key);
            } else {
                System.setProperty(key, value);
            }
        });
    }

    @Test
    @DisplayName("an archive, as it is, and without touching the library")
    void archive() throws Exception {
        writeArchive(story(sound(1), sound(2)), library.resolve("story.zip"));

        Path editable = service.editableArchive("story.zip");

        assertArrayEquals(Files.readAllBytes(library.resolve("story.zip")), Files.readAllBytes(editable));
        assertEquals(1, library.toFile().list().length);
    }

    @Test
    @DisplayName("a binary pack, where a sound that cannot be read only costs itself")
    void raw() throws Exception {
        try (OutputStream out = Files.newOutputStream(library.resolve("story.pack"))) {
            new BinaryStoryPackWriter().write(story(wave(), new byte[512]), out, false);
        }

        Path editable = service.editableArchive("story.pack");

        JsonArray scenes = descriptor(editable).getJsonArray("stageNodes");
        assertTrue(contains(editable, scenes.getJsonObject(0).getString("audio")), "the readable one is there");
        String lost = scenes.getJsonObject(1).getString("audio");
        assertNotNull(lost, "the editor is told there was one");
        assertFalse(contains(editable, lost), "and that it is missing");
        assertEquals(1, library.toFile().list().length);
    }

    @Test
    @DisplayName("a pack from a device with a sound, a picture and an end missing")
    void damagedFolder() throws Exception {
        Path pack = Files.createDirectories(library.resolve(FIRST));
        ByteBuffer ni = ByteBuffer.allocate(512 + 2 * 44).order(ByteOrder.LITTLE_ENDIAN);
        ni.putShort((short) 1).putShort((short) 3).putInt(512).putInt(44).putInt(2).putInt(1).putInt(1);
        for (int i = 0; i < 2; i++) {
            ni.position(512 + i * 44);
            // image, sound, then the transitions: option, number of options, choice
            ni.putInt(0).putInt(0).putInt(0).putInt(2).putInt(0).putInt(-1).putInt(-1).putInt(-1);
        }
        Files.write(pack.resolve("ni"), ni.array());
        Files.write(pack.resolve("ri"), "000\\AAAAAAAA".getBytes());
        Files.write(pack.resolve("si"), new byte[0]);
        // Two options, the second of which is not there
        Files.write(pack.resolve("li"), ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(1).array());

        JsonObject story = descriptor(service.editableArchive(FIRST));

        assertEquals(3, story.getInteger("version"));
        assertEquals(2, story.getJsonArray("stageNodes").size());
        assertEquals("missing.bmp", story.getJsonArray("stageNodes").getJsonObject(0).getString("image"));
        assertEquals("missing.mp3", story.getJsonArray("stageNodes").getJsonObject(0).getString("audio"));
        JsonArray options = story.getJsonArray("actionNodes").getJsonObject(0).getJsonArray("options");
        assertEquals(story.getJsonArray("stageNodes").getJsonObject(1).getString("uuid"), options.getString(0));
        assertNull(options.getValue(1));
    }

    @Test
    @DisplayName("an archive whose download was cut short, with what had arrived")
    void truncatedArchive() throws Exception {
        Path complete = root.resolve("complete.zip");
        writeArchive(story(sound(1), sound(2)), complete);
        byte[] whole = Files.readAllBytes(complete);
        Files.write(library.resolve("story.zip"), Arrays.copyOf(whole, whole.length * 2 / 3));

        Path editable = service.editableArchive("story.zip");

        JsonArray scenes = descriptor(editable).getJsonArray("stageNodes");
        long arrived = scenes.stream().filter(scene -> contains(editable, ((JsonObject) scene).getString("audio"))).count();
        assertEquals(2, scenes.size());
        assertEquals(1, arrived);
    }

    @Test
    @DisplayName("what is not a story, or not there, is explained and leaves nothing behind")
    void notAStory() throws Exception {
        Files.write(library.resolve("notes.zip"), new byte[]{1, 2, 3});

        assertEquals(Code.PACK_UNREADABLE, failure("notes.zip").getCode());
        assertEquals(Code.PACK_FILE_MISSING, failure("elsewhere.zip").getCode());
        assertEquals(0, workFolder.toFile().list().length);

    }

    @Test
    @DisplayName("what is received is only added when it is a story, even cut short")
    void received() throws Exception {
        Path received = root.resolve("file-uploads-1234");
        writeArchive(story(sound(1), sound(2)), received);
        assertEquals(Received.PACK, service.examine(received, "story.zip"));

        byte[] whole = Files.readAllBytes(received);
        Files.write(received, Arrays.copyOf(whole, whole.length * 2 / 3));
        assertEquals(Received.DAMAGED_PACK, service.examine(received, "story.zip"));
        assertEquals(Received.PACK, service.examine(received, "story.zip"), "what is left of it is an archive again");
        assertEquals(2, descriptor(received).getJsonArray("stageNodes").size());

        Files.write(received, new byte[]{1, 2, 3});
        assertEquals(Received.NOT_A_PACK, service.examine(received, "story.zip"));
        assertEquals(0, workFolder.toFile().list().length);
    }

    @Test
    @DisplayName("a story whose sound is not in the archive is not sent silent to a device")
    void missingSound() throws Exception {
        writeArchive(story(sound(1), null), library.resolve("story.zip"));

        OperationFailure failure = OperationFailure.of(assertThrows(RuntimeException.class,
                () -> service.addConvertedFsPackFile("story.zip", false)));

        assertEquals(Code.STORY_INCOMPLETE, failure.getCode());
        assertEquals(SECOND, failure.toJson().getString("detail"));
    }

    @Test
    @DisplayName("a story with a dead end is not converted for a device: it is said where to repair it")
    void deadEnd() throws Exception {
        StoryPack story = story(sound(1), sound(2));
        story.getStageNodes().get(0).getOkTransition().getActionNode().setOptions(Arrays.asList(story.getStageNodes().get(1), null));
        writeArchive(story, library.resolve("story.zip"));

        OperationFailure failure = OperationFailure.of(assertThrows(RuntimeException.class,
                () -> service.addConvertedFsPackFile("story.zip", false)));

        assertEquals(Code.STORY_INCOMPLETE, failure.getCode());
        assertNotNull(failure.toJson().getString("detail"));
    }

    private OperationFailure failure(String pack) {
        return assertThrows(OperationFailure.class, () -> service.editableArchive(pack));
    }

    private static StoryPack story(byte[] firstSound, byte[] secondSound) {
        StageNode first = scene(FIRST, firstSound);
        StageNode second = scene(SECOND, secondSound);
        first.setOkTransition(new Transition(new ActionNode(List.of(second), null), (short) 0));
        return new StoryPack(FIRST, false, (short) 1, List.of(first, second), null, false);
    }

    private static StageNode scene(String uuid, byte[] sound) {
        return new StageNode(uuid, (ImageAsset) null, new AudioAsset("audio/x-wav", sound, "sound"), null, null,
                new ControlSettings(true, true, false, false, false), null);
    }

    /** Never decoded, and not compressible, so that cutting the archive cuts it. */
    private static byte[] sound(int seed) {
        byte[] sound = new byte[5000];
        new Random(seed).nextBytes(sound);
        return sound;
    }

    /** A second of silence. */
    private static byte[] wave() {
        ByteBuffer wave = ByteBuffer.allocate(512 * 128).order(ByteOrder.LITTLE_ENDIAN);
        wave.put("RIFF".getBytes()).putInt(wave.capacity() - 8).put("WAVEfmt ".getBytes()).putInt(16)
                .putShort((short) 1).putShort((short) 1).putInt(32000).putInt(64000).putShort((short) 2).putShort((short) 16)
                .put("data".getBytes()).putInt(wave.capacity() - 44);
        return wave.array();
    }

    private static void writeArchive(StoryPack story, Path archive) throws IOException {
        try (OutputStream out = Files.newOutputStream(archive)) {
            new ArchiveStoryPackWriter().write(story, out);
        }
    }

    private static JsonObject descriptor(Path archive) throws IOException {
        try (ZipFile zip = new ZipFile(archive.toFile()); InputStream in = zip.getInputStream(zip.getEntry("story.json"))) {
            return new JsonObject(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    private static boolean contains(Path archive, String asset) {
        try (ZipFile zip = new ZipFile(archive.toFile())) {
            return zip.getEntry("assets/" + asset) != null;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private void setProperty(String name, String value) {
        previousProperties.put(name, System.getProperty(name));
        System.setProperty(name, value);
    }
}
