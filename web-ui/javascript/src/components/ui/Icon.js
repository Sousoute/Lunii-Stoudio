/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';

const SHAPES = {
    play: 'M7 4v16l13-8z',
    stop: 'M6 6h12v12H6z',
    send: 'M9 3h6v9h5l-8 9-8-9h5z',
    search: 'M10 3a7 7 0 1 0 4.2 12.6l5 5 1.5-1.5-5-5A7 7 0 0 0 10 3zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
    mic: 'M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 6 6.900V22h2v-4.100A7 7 0 0 0 19 11h-2a5 5 0 0 1-10 0z',
    back: 'M14.500 4 6.500 12l8 8 2-2-6-6 6-6z',
    settings: 'M3 6h9.200a3 3 0 0 1 5.600 0H21v2h-3.200a3 3 0 0 1-5.600 0H3zm0 10h3.200a3 3 0 0 1 5.600 0H21v2h-9.200a3 3 0 0 1-5.600 0H3z',
    undo: 'M9 4 3 9.500 9 15v-4h5a4 4 0 0 1 0 8H8v2h6a6 6 0 0 0 0-12H9z',
    home: 'M12 3 2 12h3v9h5v-6h4v6h5v-9h3z',
    pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
    folder: 'M3 5h7l2 3h9v11H3z',
    pencil: 'M4 20v-4L15 5l4 4L8 20zM16.500 3.500l1-1 4 4-1 1z'
};

export default ({ name }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={SHAPES[name]}/></svg>;
