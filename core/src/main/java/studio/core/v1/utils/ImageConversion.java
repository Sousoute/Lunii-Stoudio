/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import com.jhlabs.image.QuantizeFilter;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.awt.image.IndexColorModel;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

public class ImageConversion {

    /** The screen of the device. Every image it is given has to be exactly that size. */
    public static final int SCREEN_WIDTH = 320;
    public static final int SCREEN_HEIGHT = 240;

    private static final String BITMAP_FORMAT = "BMP";
    private static final String PNG_FORMAT = "PNG";

    private static final String BITMAP_RLE4_COMPRESSION = "BI_RLE4";

    public static byte[] anyToBitmap(byte[] data) throws IOException {
        return write(fitToScreen(read(data)), BITMAP_FORMAT);
    }

    public static byte[] bitmapToPng(byte[] bmpData) throws IOException {
        return convertImage(bmpData, PNG_FORMAT);
    }

    public static byte[] convertImage(byte[] data, String format) throws IOException {
        // Redraw image to remove potential alpha channel
        return write(redrawImage(read(data)), format);
    }

    /** Whether a bitmap already has the size of the screen, judging by its header alone. */
    static boolean isScreenSizedBitmap(byte[] bmpData) {
        ByteBuffer header = ByteBuffer.wrap(bmpData).order(ByteOrder.LITTLE_ENDIAN);
        return bmpData.length > 0x36 && header.getInt(18) == SCREEN_WIDTH && header.getInt(22) == SCREEN_HEIGHT;
    }

    /** Whether a bitmap uses 4 bits per pixel and run-length encoding, as recent devices require. */
    static boolean isRLECompressedBitmap(byte[] bmpData) {
        return bmpData.length > 0x36 && bmpData[28] == 0x04 && bmpData[30] == 0x02;
    }

    private static BufferedImage read(byte[] data) throws IOException {
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(data));
        if (image == null) {
            throw new IOException("Not an image, or not in a supported format");
        }
        return image;
    }

    private static byte[] write(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ImageIO.write(image, format, output);
        if (output.size() == 0) {
            throw new IOException("Failed to convert image");
        }
        return output.toByteArray();
    }

    /**
     * Makes an image exactly as large as the screen: scaled to be as big as possible while staying
     * whole and keeping its proportions, and centred on black.
     */
    private static BufferedImage fitToScreen(BufferedImage inputImage) {
        BufferedImage opaque = redrawImage(inputImage);
        if (opaque.getWidth() == SCREEN_WIDTH && opaque.getHeight() == SCREEN_HEIGHT) {
            return opaque;
        }
        double scale = Math.min((double) SCREEN_WIDTH / opaque.getWidth(), (double) SCREEN_HEIGHT / opaque.getHeight());
        int width = Math.max(1, (int) Math.round(opaque.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(opaque.getHeight() * scale));
        // Interpolation only looks at the closest pixels, so a photo reduced in one go comes out
        // jagged. Halving it until it is close to its final size takes every pixel into account.
        BufferedImage current = opaque;
        while (current.getWidth() / 2 >= width && current.getHeight() / 2 >= height) {
            current = scale(current, current.getWidth() / 2, current.getHeight() / 2);
        }
        current = scale(current, width, height);
        BufferedImage screen = new BufferedImage(SCREEN_WIDTH, SCREEN_HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g2d = screen.createGraphics();
        g2d.drawImage(current, (SCREEN_WIDTH - width) / 2, (SCREEN_HEIGHT - height) / 2, null);
        g2d.dispose();
        return screen;
    }

    private static BufferedImage scale(BufferedImage image, int width, int height) {
        BufferedImage scaled = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g2d = scaled.createGraphics();
        g2d.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g2d.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g2d.drawImage(image, 0, 0, width, height, null);
        g2d.dispose();
        return scaled;
    }

    private static BufferedImage redrawImage(BufferedImage inputImage) {
        BufferedImage redrawn = new BufferedImage(inputImage.getWidth(), inputImage.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g2d = redrawn.createGraphics();
        g2d.setColor(Color.BLACK);
        g2d.fillRect(0, 0, redrawn.getWidth(), redrawn.getHeight());
        g2d.drawImage(inputImage, 0, 0, null);
        g2d.dispose();
        return redrawn;
    }

    public static byte[] anyToRLECompressedBitmap(byte[] data) throws IOException {
        // Redraw image to remove potential alpha channel, to fit the screen, and to use indexed colors
        BufferedImage redrawn = redrawIndexedImage(fitToScreen(read(data)));
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ImageWriter writer = ImageIO.getImageWritersByFormatName(BITMAP_FORMAT).next();
        ImageWriteParam writeParam = writer.getDefaultWriteParam();
        writeParam.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        writeParam.setCompressionType(BITMAP_RLE4_COMPRESSION);
        writer.setOutput(ImageIO.createImageOutputStream(output));
        writer.write(null, new IIOImage(redrawn, null, null), writeParam);
        if (output.size() == 0) {
            throw new IOException("Failed to convert image");
        }
        // BMPImageWriter outputs wrong padding on absolute-mode chunks that needs to be fixed
        return fixRLE4Padding(output.toByteArray());
    }

    private static byte[] fixRLE4Padding(byte[] image) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ByteBuffer bb = ByteBuffer.wrap(image);
        // Copy header
        for (int i=0; i<0x76; i++) {
            baos.write(bb.get());
        }
        do {
            // Copy 2-bytes chunk
            byte b1 = bb.get();
            byte b2 = bb.get();
            baos.write(b1);
            baos.write(b2);
            // Handle absolute mode
            if (b1 == 0x00 && (b2 & 0xff) > 0x02) {
                int length = b2 & 0xff;
                byte lengthInBytes = (byte) Math.ceil(length / 2.0);
                // Copy pixels
                for (int i=0; i<lengthInBytes; i++) {
                    baos.write(bb.get());
                }
                // Fix wrong alignment
                int wrongByteLength = (int) Math.ceil(length/2);
                if (wrongByteLength % 2 == 0 && lengthInBytes % 2 == 1) {
                    // Fix: Add missing padding byte
                    baos.write(0x00);
                } else if (wrongByteLength % 2 == 1 && lengthInBytes % 2 == 0) {
                    // Fix: Remove unneeded padding byte
                    bb.get();
                } else if (lengthInBytes % 2 == 1) {
                    // Copy legit padding byte
                    baos.write(bb.get());
                }
            }
        } while (bb.hasRemaining());

        baos.close();

        return baos.toByteArray();
    }

    private static BufferedImage redrawIndexedImage(BufferedImage inputImage) {
        // Quantize image to 16 colors max
        QuantizeFilter quantizeFilter = new QuantizeFilter();
        quantizeFilter.setNumColors(16);
        quantizeFilter.setDither(true);
        quantizeFilter.setSerpentine(true);
        BufferedImage outputImage = quantizeFilter.filter(inputImage, null);

        // Extract palette from quantized image
        int[] rgb = outputImage.getRGB(0, 0, outputImage.getWidth(), outputImage.getHeight(), null, 0, outputImage.getWidth());
        int[] cmap = Arrays.stream(rgb).distinct().toArray();

        // Force 16-colors palette
        int[] cmap16 = Arrays.copyOf(cmap, 16);

        // Create indexed image with palette
        BufferedImage redrawn = new BufferedImage(outputImage.getWidth(), outputImage.getHeight(), BufferedImage.TYPE_BYTE_INDEXED, new IndexColorModel(4, cmap16.length, cmap16, 0, false, -1, 0));
        Graphics2D g2d = redrawn.createGraphics();
        g2d.fillRect(0, 0, redrawn.getWidth(), redrawn.getHeight());
        g2d.drawImage(outputImage, 0, 0, null);
        g2d.dispose();
        return redrawn;
    }
}
