/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.condition.EnabledOnOs;
import org.junit.jupiter.api.condition.OS;
import org.junit.jupiter.api.io.TempDir;

import javax.sound.sampled.AudioFileFormat;
import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioInputStream;
import javax.sound.sampled.AudioSystem;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("The native encoder")
@EnabledOnOs(OS.LINUX)
@Timeout(60)
class NativeEncoderTest {

    @TempDir
    Path root;
    private byte[] sound;
    private byte[] inJava;

    @BeforeEach
    void setUp() throws Exception {
        sound = silence(20);
        inJava = AudioConversion.anyToMp3(sound);
    }

    @AfterEach
    void tearDown() {
        System.clearProperty(NativeEncoder.PROPERTY);
    }

    @Test
    @DisplayName("is given the whole sound, and its answer is the one that is used")
    void isUsed() throws Exception {
        Path answer = Files.write(root.resolve("answer"), AudioConversion.anyToMp3(silence(1)));
        use("cat > '" + root.resolve("received") + "'; cat '" + answer + "'");
        assertArrayEquals(Files.readAllBytes(answer), AudioConversion.anyToMp3(sound));
        assertArrayEquals(sound, Files.readAllBytes(root.resolve("received")));
    }

    @Test
    @DisplayName("is done without when it is missing, fails, stops early or answers nonsense")
    void isNotNeeded() throws Exception {
        System.setProperty(NativeEncoder.PROPERTY, root.resolve("missing").toString());
        assertArrayEquals(inJava, AudioConversion.anyToMp3(sound));
        for (String script : new String[]{"cat > /dev/null; exit 1", "exit 0", "cat > /dev/null", "cat > /dev/null; echo hello", "cat"}) {
            use(script);
            assertArrayEquals(inJava, AudioConversion.anyToMp3(sound), script);
        }
    }

    @Test
    @DisplayName("is not waited for forever")
    void isStopped() throws Exception {
        long limit = NativeEncoder.limitInSeconds;
        NativeEncoder.limitInSeconds = 1;
        try {
            use("exec sleep 60");
            assertTimeoutPreemptively(Duration.ofSeconds(20), () -> assertArrayEquals(inJava, AudioConversion.anyToMp3(sound)));
        } finally {
            NativeEncoder.limitInSeconds = limit;
        }
    }

    @Test
    @DisplayName("does not hide what is wrong with a sound")
    void stillFails() throws Exception {
        use("exit 1");
        assertThrows(Exception.class, () -> AudioConversion.anyToMp3(new byte[5000]));
    }

    private void use(String script) throws Exception {
        Path program = root.resolve("encoder.sh");
        Files.writeString(program, "#!/bin/sh\n" + script + "\n");
        assertTrue(program.toFile().setExecutable(true));
        System.setProperty(NativeEncoder.PROPERTY, program.toString());
    }

    private static byte[] silence(int seconds) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        AudioSystem.write(new AudioInputStream(new ByteArrayInputStream(new byte[2 * 32000 * seconds]),
                new AudioFormat(32000, 16, 1, true, false), 32000L * seconds), AudioFileFormat.Type.WAVE, out);
        return out.toByteArray();
    }
}
