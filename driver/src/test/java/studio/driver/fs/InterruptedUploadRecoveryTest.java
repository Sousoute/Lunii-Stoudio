/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.driver.fs;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import studio.driver.StoryTellerException;
import studio.driver.StoryTellerException.Reason;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Getting out of an interrupted transfer.
 *
 * <p>Two situations, treated differently. When STUdio itself sees its transfer fail, it removes the
 * folder it created: it knows where every byte came from. When it finds a folder left by something it
 * did not witness, a cable pulled out for instance, it refuses to touch it <em>until asked</em>; and
 * even then it removes only what no pack of the index refers to.
 */
@DisplayName("After an interrupted transfer")
class InterruptedUploadRecoveryTest {

    private static final UUID PACK_A = UUID.fromString("11111111-2222-3333-4444-5555aaaabbbb");
    private static final UUID PACK_B = UUID.fromString("66666666-7777-8888-9999-aaaaccccdddd");
    /** Shares its last eight digits, hence its folder on the device, with PACK_B. */
    private static final UUID PACK_B_TWIN = UUID.fromString("00000000-7777-8888-9999-0000ccccdddd");

    @TempDir
    Path partition;

    @TempDir
    Path library;

    private FsStoryTellerAsyncDriver driver;
    private Path folderB;

    @BeforeEach
    void setUp() throws IOException {
        writeDeviceMetadata();
        driver = DriverTestSupport.pluggedDriverMountedOn(partition);
        folderB = partition.resolve(".content").resolve(driver.computePackFolderName(PACK_B.toString()));
    }

    // ---------------------------------------------------------- our own failures

    @Test
    @DisplayName("a transfer that fails part-way leaves nothing behind, and can be tried again")
    void aFailedCopyCleansUpAfterItself() throws Exception {
        writeIndex(PACK_A);
        Path source = sourcePack();
        // Every file is copied, then the boot file cannot be written: its name is taken by a folder.
        Files.createDirectory(source.resolve("bt"));

        assertThrows(CompletionException.class, () -> upload(source));

        assertFalse(Files.exists(folderB), "the folder this transfer created must be gone");
        assertEquals(List.of(PACK_A), index());

        Files.delete(source.resolve("bt"));
        upload(source);
        assertEquals(List.of(PACK_A, PACK_B), index());
    }

    @Test
    @DisplayName("a device that cannot be read leaves nothing behind")
    void anUnreadableDeviceCleansUpToo() throws Exception {
        writeIndex(PACK_A);
        Files.write(partition.resolve(".md"), new byte[]{99, 0});

        assertThrows(CompletionException.class, () -> upload(sourcePack()));

        assertFalse(Files.exists(folderB));
    }

    @Test
    @DisplayName("a transfer still running is neither leftovers nor removable")
    void aRunningTransferIsNotLeftovers() throws Exception {
        writeIndex(PACK_A);
        java.util.concurrent.CountDownLatch writing = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch resume = new java.util.concurrent.CountDownLatch(1);
        driver = DriverTestSupport.pluggedDriverMountedOn(partition, (path, uuids) -> {
            writing.countDown();
            try {
                resume.await();
            } catch (InterruptedException e) {
                throw new IOException(e);
            }
            new TemporaryFilePackIndexWriter().write(path, uuids);
        });
        Path source = sourcePack();
        CompletableFuture<?> running = CompletableFuture.supplyAsync(
                () -> driver.uploadPack(PACK_B.toString(), source.toString(), null).join());
        try {
            assertTrue(writing.await(10, java.util.concurrent.TimeUnit.SECONDS));

            assertFalse(driver.hasLeftovers(PACK_B.toString()).join());
            assertThrows(CompletionException.class, () -> driver.removeLeftovers(PACK_B.toString()).join());
            assertEquals(Reason.TRANSFER_IN_PROGRESS, reasonOf(() -> upload(source)));
        } finally {
            resume.countDown();
        }
        running.join();
        assertEquals(List.of(PACK_A, PACK_B), index());
    }

    @Test
    @DisplayName("a transfer whose registration fails leaves nothing behind either")
    void aFailedIndexWriteCleansUpToo() throws Exception {
        writeIndex(PACK_A);
        driver = DriverTestSupport.pluggedDriverMountedOn(partition, (path, uuids) -> {
            throw new IOException("card full");
        });

        assertThrows(CompletionException.class, () -> upload(sourcePack()));

        assertFalse(Files.exists(folderB));
        assertEquals(List.of(PACK_A), index());
    }

    @Test
    @DisplayName("a failure after the pack was registered does not remove the pack")
    void aRegisteredPackIsNeverRemoved() throws Exception {
        writeIndex(PACK_A);

        assertThrows(CompletionException.class, () -> driver.uploadPack(PACK_B.toString(), sourcePack().toString(),
                new studio.driver.event.TransferProgressListener() {
                    @Override
                    public void onProgress(studio.driver.model.TransferStatus status) {
                    }

                    @Override
                    public void onComplete(studio.driver.model.TransferStatus status) {
                        throw new IllegalStateException("listener failure, long after the pack was written");
                    }
                }).join());

        assertTrue(Files.exists(folderB.resolve("ni")));
        assertEquals(List.of(PACK_A, PACK_B), index());
    }

    // ---------------------------------------------------------- leftovers from elsewhere

    @Test
    @DisplayName("leftovers are reported with a reason the interface can act on")
    void leftoversAreRecognisable() throws Exception {
        writeIndex(PACK_A);
        assertFalse(driver.hasLeftovers(PACK_B.toString()).join());

        leaveHalfAPack();

        assertTrue(driver.hasLeftovers(PACK_B.toString()).join());
        assertEquals(Reason.LEFTOVERS, reasonOf(() -> upload(sourcePack())));
    }

    @Test
    @DisplayName("once removed, the transfer goes through")
    void removeThenUpload() throws Exception {
        writeIndex(PACK_A);
        leaveHalfAPack();

        driver.removeLeftovers(PACK_B.toString()).join();

        assertFalse(Files.exists(folderB));
        upload(sourcePack());
        assertEquals(List.of(PACK_A, PACK_B), index());
        assertFalse(Files.exists(folderB.resolve("stale")));
    }

    @Test
    @DisplayName("removing leftovers never removes a pack the device knows")
    void neverRemovesAnIndexedPack() throws Exception {
        writeIndex(PACK_A, PACK_B);
        leaveHalfAPack();

        assertThrows(CompletionException.class, () -> driver.removeLeftovers(PACK_B.toString()).join());

        assertTrue(Files.exists(folderB.resolve("stale")));
    }

    @Test
    @DisplayName("nor the pack of another story that happens to use the same folder")
    void neverRemovesAnotherPackSharingTheFolder() throws Exception {
        writeIndex(PACK_B_TWIN);
        leaveHalfAPack();

        assertFalse(driver.hasLeftovers(PACK_B.toString()).join(), "that folder is in use, not left over");
        assertThrows(CompletionException.class, () -> driver.removeLeftovers(PACK_B.toString()).join());
        assertEquals(Reason.FOLDER_IN_USE, reasonOf(() -> upload(sourcePack())));

        assertTrue(Files.exists(folderB.resolve("stale")));
    }

    @Test
    @DisplayName("nothing is removed when the index cannot be trusted")
    void refusesWithAnUnreadableIndex() throws Exception {
        Files.write(partition.resolve(".pi"), new byte[17]);
        leaveHalfAPack();

        assertThrows(CompletionException.class, () -> driver.removeLeftovers(PACK_B.toString()).join());

        assertTrue(Files.exists(folderB.resolve("stale")));
    }

    @Test
    @DisplayName("an index left half-written is a leftover too, and is removed when the real one is there")
    void removesAnAbandonedIndexTemporary() throws Exception {
        writeIndex(PACK_A);
        Path temporary = partition.resolve(".pi.new");
        Files.write(temporary, new byte[16]);

        assertTrue(driver.hasLeftovers(PACK_B.toString()).join());
        driver.removeLeftovers(PACK_B.toString()).join();

        assertFalse(Files.exists(temporary));
        assertEquals(List.of(PACK_A), index());
    }

    @Test
    @DisplayName("but it is kept when the real index is empty: it may be the only list of packs left")
    void keepsTheTemporaryWhenTheIndexIsEmpty() throws Exception {
        writeIndex();
        Path temporary = partition.resolve(".pi.new");
        Files.write(temporary, new byte[32]);

        assertThrows(CompletionException.class, () -> driver.removeLeftovers(PACK_B.toString()).join());

        assertArrayEquals(new byte[32], Files.readAllBytes(temporary));
    }

    // ---------------------------------------------------------- fixtures

    private void upload(Path source) {
        driver.uploadPack(PACK_B.toString(), source.toString(), null).join();
    }

    private void leaveHalfAPack() throws IOException {
        Files.createDirectories(folderB.resolve("rf"));
        Files.write(folderB.resolve("stale"), new byte[]{1, 2, 3});
        Files.write(folderB.resolve("rf").resolve("0"), new byte[]{4});
    }

    @SuppressWarnings("unchecked")
    private List<UUID> index() throws Exception {
        try {
            return ((CompletableFuture<List<UUID>>) DriverTestSupport.invokePrivate(driver, "readPackIndex")).join();
        } catch (Throwable t) {
            throw new IllegalStateException(t);
        }
    }

    private static Reason reasonOf(org.junit.jupiter.api.function.Executable action) {
        Throwable thrown = assertThrows(CompletionException.class, action);
        return StoryTellerException.reasonOf(thrown);
    }

    private Path sourcePack() throws IOException {
        Path pack = library.resolve("source-pack");
        Files.createDirectories(pack);
        Files.write(pack.resolve(".cleartext"), new byte[0]);
        Files.write(pack.resolve("ni"), new byte[600]);
        Files.write(pack.resolve("ri"), new byte[100]);
        Files.write(pack.resolve("si"), new byte[50]);
        Files.write(pack.resolve("li"), new byte[30]);
        return pack;
    }

    private void writeIndex(UUID... uuids) throws IOException {
        ByteBuffer buffer = ByteBuffer.allocate(uuids.length * 16);
        for (UUID uuid : uuids) {
            buffer.putLong(uuid.getMostSignificantBits());
            buffer.putLong(uuid.getLeastSignificantBits());
        }
        Files.write(partition.resolve(".pi"), buffer.array());
    }

    /** What the driver reads from a V3 device, metadata format 7. */
    private void writeDeviceMetadata() throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[]{7, 0, '3', '.', '3'});
        out.write(new byte[21]);
        out.write("SN0123456789ABCDEF012345".getBytes(StandardCharsets.US_ASCII));
        out.write(new byte[14]);
        out.write(new byte[32]);
        Files.write(partition.resolve(".md"), out.toByteArray());
    }
}
