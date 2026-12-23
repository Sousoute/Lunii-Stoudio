/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/** The screen of the device. */
export const SCREEN_WIDTH = 320;
export const SCREEN_HEIGHT = 240;

/** Where to draw an image so that it is as large as possible on the screen, whole and undistorted. */
export function fitBox(width, height) {
    const scale = Math.min(SCREEN_WIDTH / width, SCREEN_HEIGHT / height);
    const fittedWidth = Math.max(1, Math.round(width * scale));
    const fittedHeight = Math.max(1, Math.round(height * scale));
    return {
        x: Math.floor((SCREEN_WIDTH - fittedWidth) / 2),
        y: Math.floor((SCREEN_HEIGHT - fittedHeight) / 2),
        width: fittedWidth,
        height: fittedHeight
    };
}

/**
 * Reads an image file and makes it the size of the screen, with black bands where it does not reach
 * the edges. An image that already has the right size is returned byte for byte.
 */
export function fitImage(file) {
    return readAsDataUrl(file)
        .then(dataUrl => loadImage(dataUrl)
            .then(image => {
                if (image.width === SCREEN_WIDTH && image.height === SCREEN_HEIGHT) {
                    return {dataUrl, resized: false};
                }
                return {dataUrl: draw(image), resized: true};
            }));
}

function draw(image) {
    const box = fitBox(image.width, image.height);
    // Drawing a photo straight to a tenth of its size skips most of its pixels. Halving it on the
    // way takes them all into account.
    let source = image;
    while (source.width >= 2 * box.width && source.height >= 2 * box.height) {
        const width = Math.floor(source.width / 2);
        const height = Math.floor(source.height / 2);
        source = paint(source, width, height, {x: 0, y: 0, width, height});
    }
    return paint(source, SCREEN_WIDTH, SCREEN_HEIGHT, box).toDataURL('image/png');
}

function paint(source, width, height, box) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, box.x, box.y, box.width, box.height);
    return canvas;
}

function readAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Not an image, or not in a supported format'));
        image.src = dataUrl;
    });
}

/** A square one, for the cover of a story on the computer: its middle, without bands. */
export function squareImage(dataUrl, size = 300) {
    return loadImage(dataUrl).then(image => {
        const scale = size / Math.min(image.width, image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        return paint(image, size, size, { x: (size - width) / 2, y: (size - height) / 2, width, height }).toDataURL('image/png');
    });
}
