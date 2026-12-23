/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import studio.core.v1.model.AudioAsset;
import studio.core.v1.model.ControlSettings;
import studio.core.v1.model.StageNode;
import studio.core.v1.model.StoryPack;
import studio.core.v1.model.enriched.EnrichedNodeMetadata;

import javax.sound.sampled.AudioFileFormat;
import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioInputStream;
import javax.sound.sampled.AudioSystem;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("Sounds prepared for a recent device")
class SoundPreparationTest {

    @TempDir
    Path root;

    @Test
    @DisplayName("are each given back to their own scene, exactly as when encoded alone")
    void severalAtATime() throws Exception {
        List<byte[]> sounds = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            sounds.add(wave(200 + 50 * i, 1 + i % 3));
        }
        // The same twice
        sounds.add(sounds.get(3).clone());
        List<Double> steps = new ArrayList<>();

        StoryPack prepared = PackAssetsCompression.withPreparedAssetsFirmware2dot4(pack(sounds), null, steps::add);

        for (int i = 0; i < sounds.size(); i++) {
            AudioAsset audio = prepared.getStageNodes().get(i).getAudio();
            assertArrayEquals(AudioConversion.anyToMp3(sounds.get(i)), audio.getRawData(), "sound " + i);
            assertEquals("audio/mpeg", audio.getMimeType());
        }
        assertEquals(12, steps.size());
        for (int i = 1; i < steps.size(); i++) {
            assertTrue(steps.get(i) > steps.get(i - 1));
        }
        assertEquals(1.0, steps.get(11), 0.0001);
    }

    @Test
    @DisplayName("are encoded once, however many times the story is sent")
    void keepsWhatWasEncoded() throws Exception {
        EncodedSounds encoded = new EncodedSounds(root.resolve("sounds"), 1_000_000);
        byte[] first = prepare(wave(300, 1), encoded);
        File[] kept = root.resolve("sounds").toFile().listFiles();
        assertEquals(1, kept.length);

        // Told apart from an encoding by what is in the file
        Files.write(kept[0].toPath(), new byte[]{1, 2, 3});
        assertArrayEquals(new byte[]{1, 2, 3}, prepare(wave(300, 1), encoded));
        assertTrue(prepare(wave(301, 1), encoded).length > 100, "another sound is another matter");

        // A file that was cut short to nothing is not a sound
        Files.write(kept[0].toPath(), new byte[0]);
        assertArrayEquals(first, prepare(wave(300, 1), encoded));
    }

    @Test
    @DisplayName("are only kept up to a size, and never prevent the story from being prepared")
    void keepsWithinLimits() throws Exception {
        prepare(wave(300, 1), new EncodedSounds(root.resolve("small"), 10));
        assertEquals(0, root.resolve("small").toFile().listFiles().length);

        Path notAFolder = Files.write(root.resolve("file"), new byte[1]);
        assertTrue(prepare(wave(300, 1), new EncodedSounds(notAFolder, 1000)).length > 100);
    }

    @Test
    @DisplayName("name the first of the story that cannot be read")
    void saysWhichOne() throws Exception {
        List<byte[]> sounds = List.of(wave(300, 2), new byte[5000], new byte[9000]);
        AssetConversionException e = assertThrows(AssetConversionException.class,
                () -> PackAssetsCompression.withPreparedAssetsFirmware2dot4(pack(sounds)));
        assertEquals("Scene 1", e.getAssetLabel());
    }

    private static byte[] prepare(byte[] sound, EncodedSounds encoded) throws Exception {
        return PackAssetsCompression.withPreparedAssetsFirmware2dot4(pack(List.of(sound)), encoded, progress -> { })
                .getStageNodes().get(0).getAudio().getRawData();
    }

    private static StoryPack pack(List<byte[]> sounds) {
        List<StageNode> nodes = new ArrayList<>();
        for (int i = 0; i < sounds.size(); i++) {
            nodes.add(new StageNode(UUID.randomUUID().toString(), null, new AudioAsset("audio/x-wav", sounds.get(i), "s" + i),
                    null, null, new ControlSettings(true, true, false, false, false),
                    new EnrichedNodeMetadata("Scene " + i, null, null, null)));
        }
        return new StoryPack(UUID.randomUUID().toString(), false, (short) 1, nodes, null, false);
    }

    private static byte[] wave(int frequency, int seconds) throws Exception {
        byte[] samples = new byte[2 * 32000 * seconds];
        for (int i = 0; i < samples.length / 2; i++) {
            int value = (int) (8000 * Math.sin(2 * Math.PI * frequency * i / 32000));
            samples[2 * i] = (byte) value;
            samples[2 * i + 1] = (byte) (value >> 8);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        AudioSystem.write(new AudioInputStream(new ByteArrayInputStream(samples), new AudioFormat(32000, 16, 1, true, false), samples.length / 2),
                AudioFileFormat.Type.WAVE, out);
        return out.toByteArray();
    }
}
