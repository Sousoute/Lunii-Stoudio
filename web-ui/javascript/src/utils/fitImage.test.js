/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {fitBox} from './fitImage';

describe('fitBox', () => {
    it.each([
        // The same boxes as ScreenImageTest on the backend: both must show the same thing
        [640, 480, {x: 0, y: 0, width: 320, height: 240}],
        [160, 120, {x: 0, y: 0, width: 320, height: 240}],
        [800, 400, {x: 0, y: 40, width: 320, height: 160}],
        [300, 600, {x: 100, y: 0, width: 120, height: 240}],
        [3000, 40, {x: 0, y: 118, width: 320, height: 4}],
        [10000, 1, {x: 0, y: 119, width: 320, height: 1}]
    ])('%ix%i', (width, height, box) => {
        expect(fitBox(width, height)).toEqual(box);
    });
});
