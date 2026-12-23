/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {useEffect, useState} from 'react';

/** One sound at a time in the whole application: playing one stops the other. */
let audio = null;
let playing = null;
const listeners = new Set();
const tell = () => listeners.forEach(listener => listener());

export function stop() {
    if (audio) {
        audio.pause();
        audio.onended = audio.ontimeupdate = null;
        audio = null;
        playing = null;
        tell();
    }
}

/** `key` tells which sound it is: two items may have the same one */
export function toggle(key, source) {
    const wasPlaying = playing === key;
    stop();
    if (wasPlaying || !source) {
        return;
    }
    const started = new Audio(source);
    audio = started;
    playing = key;
    started.onended = stop;
    started.ontimeupdate = tell;
    started.play().catch(e => {
        console.error('failed to play', e);
        if (audio === started) {
            stop();
        }
    });
    tell();
}

export function seek(key, fraction) {
    if (playing === key && isFinite(audio.duration)) {
        audio.currentTime = fraction * audio.duration;
        tell();
    }
}

/** How far a sound is, from 0 to 1, or null when it is not playing */
export function usePlayed(key) {
    const [, update] = useState(0);
    useEffect(() => {
        const listener = () => update(count => count + 1);
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }, []);
    return playing === key && key ? (audio.duration ? audio.currentTime / audio.duration : 0) : null;
}
