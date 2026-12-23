/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import studio.core.v1.model.ControlSettings;
import studio.core.v1.model.StageNode;
import studio.core.v1.model.StoryPack;
import studio.core.v1.model.AudioAsset;
import studio.core.v1.model.ImageAsset;
import studio.core.v1.model.enriched.EnrichedNodeMetadata;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Images of any size end up on a 320x240 screen, whole and undistorted, on a black background.
 */
@DisplayName("Images are fitted to the device screen")
class ScreenImageTest {

    private static final String UUID = "11111111-2222-3333-4444-555555555555";

    @ParameterizedTest(name = "{0}x{1} is drawn from {2},{3} to {4},{5}")
    @CsvSource({
            // width, height, then the box the image must fill once fitted
            "640, 480, 0, 0, 320, 240",     // same shape, larger
            "160, 120, 0, 0, 320, 240",     // same shape, smaller
            "800, 400, 0, 40, 320, 200",    // wide: bands above and below
            "300, 600, 100, 0, 220, 240",   // tall: bands on both sides
            "3000, 40, 0, 118, 320, 122"    // extreme, still visible
    })
    void fitsWithoutDistortion(int width, int height, int left, int top, int right, int bottom) throws Exception {
        BufferedImage fitted = decode(ImageConversion.anyToBitmap(plain(width, height, Color.WHITE)));

        assertEquals(320, fitted.getWidth());
        assertEquals(240, fitted.getHeight());
        int middleX = (left + right) / 2;
        int middleY = (top + bottom) / 2;
        assertTrue(isWhite(fitted, middleX, middleY), "the image is in the middle");
        assertTrue(isWhite(fitted, left + 1, middleY) && isWhite(fitted, right - 2, middleY), "it reaches both sides");
        assertTrue(isWhite(fitted, middleX, top + 1) && isWhite(fitted, middleX, bottom - 2), "and the top and bottom");
        if (left > 2) {
            assertTrue(isBlack(fitted, left - 2, middleY) && isBlack(fitted, right + 2, middleY), "black bands on the sides");
        }
        if (top > 2) {
            assertTrue(isBlack(fitted, middleX, top - 2) && isBlack(fitted, middleX, bottom + 2), "black bands above and below");
        }
    }

    @Test
    @DisplayName("an image of the right size keeps its exact pixels")
    void leavesTheRightSizeAlone() throws Exception {
        BufferedImage source = new BufferedImage(320, 240, BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < 320; x++) {
            for (int y = 0; y < 240; y++) {
                source.setRGB(x, y, (x * 7 % 256) << 16 | (y * 5 % 256) << 8 | (x ^ y) % 256);
            }
        }
        BufferedImage result = decode(ImageConversion.anyToBitmap(encode(source, "png")));
        assertArrayEquals(source.getRGB(0, 0, 320, 240, null, 0, 320), result.getRGB(0, 0, 320, 240, null, 0, 320));
    }

    @Test
    @DisplayName("transparency becomes black, in the format of recent devices too")
    void transparencyIsBlack() throws Exception {
        BufferedImage transparent = new BufferedImage(500, 500, BufferedImage.TYPE_INT_ARGB);
        BufferedImage fitted = decode(ImageConversion.anyToRLECompressedBitmap(encode(transparent, "png")));
        assertEquals(320, fitted.getWidth());
        assertEquals(240, fitted.getHeight());
        assertTrue(isBlack(fitted, 160, 120));
    }

    @Test
    @DisplayName("every pack prepared for a recent device has images it accepts")
    void preparesAnyImageForRecentDevices() throws Exception {
        byte[] alreadyCompressedButTooLarge = largeCompressedBitmap();
        for (ImageAsset image : List.of(
                new ImageAsset("image/jpeg", encode(decode(plain(1024, 768, Color.RED)), "jpg"), "photo.jpg"),
                new ImageAsset("image/bmp", encode(decode(plain(400, 300, Color.RED)), "bmp"), "large.bmp"),
                new ImageAsset("image/bmp", alreadyCompressedButTooLarge, "compressed.bmp"))) {
            StoryPack prepared = PackAssetsCompression.withPreparedAssetsFirmware2dot4(pack(image, null));
            byte[] data = prepared.getStageNodes().get(0).getImage().getRawData();
            assertEquals(320, littleEndianInt(data, 18), image.getName());
            assertEquals(240, littleEndianInt(data, 22), image.getName());
            assertEquals(4, data[28], image.getName());
            assertEquals(2, data[30], image.getName());
        }
    }

    @Test
    @DisplayName("and so does every pack prepared for a first generation device")
    void preparesAnyImageForOldDevices() throws Exception {
        for (byte[] bitmap : List.of(encode(decode(plain(400, 300, Color.RED)), "bmp"), largeCompressedBitmap())) {
            StoryPack pack = pack(new ImageAsset("image/bmp", bitmap, "large.bmp"), null);
            assertTrue(PackAssetsCompression.hasCompressedAssets(pack), "it needs work before it can be written");
            byte[] data = PackAssetsCompression.withUncompressedAssets(pack).getStageNodes().get(0).getImage().getRawData();
            assertEquals(320, littleEndianInt(data, 18));
            assertEquals(240, littleEndianInt(data, 22));
            assertEquals(0, data[30], "not compressed");
        }
    }

    @Test
    @DisplayName("an image that cannot be read is named, with the scene it belongs to")
    void namesTheUnreadableImage() {
        StoryPack pack = pack(new ImageAsset("image/png", "RIFF....WEBPVP8 ".getBytes(), "0123.png"), null);
        AssetConversionException failure = assertThrows(AssetConversionException.class,
                () -> PackAssetsCompression.withPreparedAssetsFirmware2dot4(pack));
        assertEquals(AssetConversionException.Kind.IMAGE, failure.getKind());
        assertEquals("Le dragon", failure.getAssetLabel());
    }

    @Test
    @DisplayName("so is a sound")
    void namesTheUnreadableSound() {
        StoryPack pack = pack(null, new AudioAsset("audio/ogg", new byte[]{1, 2, 3}, "4567.ogg"));
        AssetConversionException failure = assertThrows(AssetConversionException.class,
                () -> PackAssetsCompression.withPreparedAssetsFirmware2dot4(pack));
        assertEquals(AssetConversionException.Kind.AUDIO, failure.getKind());
        assertEquals("Le dragon", failure.getAssetLabel());
    }

    // ---------------------------------------------------------- fixtures

    private static StoryPack pack(ImageAsset image, AudioAsset audio) {
        StageNode node = new StageNode(UUID, image, audio, null, null,
                new ControlSettings(true, true, false, false, false),
                new EnrichedNodeMetadata("Le dragon", null, null, null));
        return new StoryPack(UUID, false, (short) 1, List.of(node), null, false);
    }

    private static byte[] plain(int width, int height, Color color) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setColor(color);
        g.fillRect(0, 0, width, height);
        g.dispose();
        return encode(image, "png");
    }

    /** What ImageIO writes when asked for a 4-bit run-length encoded bitmap of the wrong size. */
    private static byte[] largeCompressedBitmap() throws IOException {
        java.awt.image.IndexColorModel palette = new java.awt.image.IndexColorModel(4, 16,
                new byte[16], new byte[16], new byte[16]);
        BufferedImage image = new BufferedImage(400, 300, BufferedImage.TYPE_BYTE_INDEXED, palette);
        javax.imageio.ImageWriter writer = ImageIO.getImageWritersByFormatName("bmp").next();
        javax.imageio.ImageWriteParam param = writer.getDefaultWriteParam();
        param.setCompressionMode(javax.imageio.ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionType("BI_RLE4");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (javax.imageio.stream.ImageOutputStream ios = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(ios);
            writer.write(null, new javax.imageio.IIOImage(image, null, null), param);
        }
        writer.dispose();
        byte[] bitmap = out.toByteArray();
        assertEquals(4, bitmap[28], "precondition: 4 bits per pixel");
        assertEquals(2, bitmap[30], "precondition: run-length encoded");
        return bitmap;
    }

    private static byte[] encode(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, format, out));
        return out.toByteArray();
    }

    private static BufferedImage decode(byte[] data) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(data));
    }

    private static boolean isWhite(BufferedImage image, int x, int y) {
        return luminance(image, x, y) > 200;
    }

    private static boolean isBlack(BufferedImage image, int x, int y) {
        return luminance(image, x, y) < 20;
    }

    private static int luminance(BufferedImage image, int x, int y) {
        Color color = new Color(image.getRGB(x, y));
        return (color.getRed() + color.getGreen() + color.getBlue()) / 3;
    }

    private static int littleEndianInt(byte[] data, int offset) {
        return java.nio.ByteBuffer.wrap(data).order(java.nio.ByteOrder.LITTLE_ENDIAN).getInt(offset);
    }
}
