/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * A story holds hundreds of megabytes of sound. Going through it one character at a time in a script
 * froze the editor for minutes: the browser does it by itself, far quicker and with less memory.
 */

export function toDataUrl(bytes, mimeType) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(new Blob([bytes], { type: mimeType }));
    });
}

export function bytesOf(dataUrl) {
    const decoded = atob(dataUrl.substring(dataUrl.indexOf(',') + 1));
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) {
        bytes[i] = decoded.charCodeAt(i);
    }
    return bytes;
}
