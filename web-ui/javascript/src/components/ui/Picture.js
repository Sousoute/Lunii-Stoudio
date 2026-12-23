/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';

const COLORS = ['#7a55b8', '#1f8a86', '#d8574b', '#2f6fbf', '#c2577a', '#3d8a5c', '#b4602a', '#40398a'];

/** An image, or a color and an initial that are always the same for the same thing */
export default ({ image, name = '' }) => {
    if (image) {
        return <img src={image} alt="" draggable={false}/>;
    }
    const letters = Array.from(name.trim() || '?');
    const color = COLORS[letters.reduce((sum, letter) => sum + letter.codePointAt(0), 0) % COLORS.length];
    return <span className="initial" style={{ backgroundColor: color }} aria-hidden="true">{letters[0].toUpperCase()}</span>;
};
