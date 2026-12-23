/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {bytesOf, toDataUrl} from "./dataUrl";

describe('sounds and images as data URLs', () => {

    it('come back as they were', async () => {
        const bytes = Uint8Array.from({ length: 1000 }, (_, i) => i % 256);

        const url = await toDataUrl(bytes, 'audio/mpeg');

        expect(url).toBe('data:audio/mpeg;base64,' + Buffer.from(bytes).toString('base64'));
        expect(Array.from(bytesOf(url))).toEqual(Array.from(bytes));
    });
});
