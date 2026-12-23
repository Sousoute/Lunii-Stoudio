/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {formatDuration, isWhatItSays, wavOf} from './sound';

const bytes = (...parts) => new Uint8Array([].concat(...parts.map(part => typeof part === 'string' ? Array.from(part).map(c => c.charCodeAt(0)) : part)));

describe('a sound file', () => {
    it('is only given to the device as it is when it is what its name says', () => {
        expect(isWhatItSays(bytes('ID3', [4, 0, 0, 0, 0, 0, 0, 0, 0]), 'audio/mpeg')).toBe(true);
        expect(isWhatItSays(bytes([0xff, 0xfb, 0x90, 0]), 'audio/mpeg')).toBe(true);
        expect(isWhatItSays(bytes('OggS'), 'audio/ogg')).toBe(true);
        expect(isWhatItSays(bytes('RIFF', [1, 2, 3, 4], 'WAVE'), 'audio/wav')).toBe(true);
        // AAC and MP4 that were renamed
        expect(isWhatItSays(bytes([0xff, 0xf1, 0x50, 0x80]), 'audio/mpeg')).toBe(false);
        expect(isWhatItSays(bytes([0, 0, 0, 32], 'ftypM4A '), 'audio/mpeg')).toBe(false);
        expect(isWhatItSays(bytes('RIFF', [1, 2, 3, 4], 'AVI '), 'audio/wav')).toBe(false);
    });

    it('is written so that it can be read again, without going over the limits', () => {
        const buffer = wavOf(new Float32Array([0, 1, -1, 2]), 32000);
        const view = new DataView(buffer);
        expect(isWhatItSays(new Uint8Array(buffer.slice(0, 12)), 'audio/wav')).toBe(true);
        expect(buffer.byteLength).toBe(52);
        expect(view.getUint32(4, true)).toBe(44);
        expect(view.getUint32(24, true)).toBe(32000);
        expect(view.getUint32(40, true)).toBe(8);
        expect([0, 1, 2, 3].map(i => view.getInt16(44 + 2 * i, true))).toEqual([0, 32767, -32768, 32767]);
    });

    it('has a length anyone can read', () => {
        expect(formatDuration(65.4)).toMatch(/1.*05/);
    });
});
