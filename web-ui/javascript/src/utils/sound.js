/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {toDataUrl} from "./dataUrl";

/** What the device can be given, once converted: anything else goes through the browser first */
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg' };
/** Enough for a voice, and what the oldest devices play */
const RATE = 32000;

const extensionOf = name => (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1];

/** Reads a sound file, whatever its format as long as the browser can play it. */
export async function readSound(file) {
    const type = TYPES[(extensionOf(file.name) || '').toLowerCase()];
    const bytes = await bytesOfFile(file);
    if (type && isWhatItSays(new Uint8Array(bytes.slice(0, 12)), type)) {
        return toDataUrl(bytes, type);
    }
    return toWav(bytes);
}

/** Some files are named after a format they are not in, and the device would be silent. */
export function isWhatItSays(start, type) {
    const text = String.fromCharCode(...start);
    switch (type) {
        case 'audio/wav':
            return text.startsWith('RIFF') && text.slice(8) === 'WAVE';
        case 'audio/ogg':
            return text.startsWith('OggS');
        default:
            // Tags, or straight to the sound: eleven bits set, and a layer that is not that of AAC
            return text.startsWith('ID3') || (start[0] === 0xff && (start[1] & 0xe0) === 0xe0 && (start[1] & 0x06) !== 0);
    }
}

function bytesOfFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

const decode = (bytes, rate) => new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);

async function toWav(bytes) {
    const sound = await decode(bytes, RATE);
    const channels = Array.from({ length: sound.numberOfChannels }, (_, idx) => sound.getChannelData(idx));
    const mono = channels.length === 1 ? channels[0] : channels[0].map((_, idx) => channels.reduce((sum, channel) => sum + channel[idx], 0) / channels.length);
    return toDataUrl(wavOf(mono, RATE), 'audio/wav');
}

/** 16 bits, one channel */
export function wavOf(samples, rate) {
    const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const text = (offset, value) => Array.from(value).forEach((letter, idx) => view.setUint8(offset + idx, letter.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const sample = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return view.buffer;
}

/** The loudness of a sound along time, from 0 to 1, in `count` steps */
export async function shapeOf(dataUrl, count) {
    const sound = await decode(await (await fetch(dataUrl)).arrayBuffer(), 8000);
    const samples = sound.getChannelData(0);
    const step = Math.max(1, Math.floor(samples.length / count));
    const peaks = Array.from({ length: count }, (_, idx) => {
        let peak = 0;
        for (let i = idx * step; i < (idx + 1) * step && i < samples.length; i += 4) {
            peak = Math.max(peak, Math.abs(samples[i]));
        }
        return peak;
    });
    const highest = Math.max(...peaks) || 1;
    return peaks.map(peak => peak / highest);
}

// One at a time: a long list of stories must not ask for all its sounds at once
let measuring = Promise.resolve();
const measured = new WeakMap();

/** In seconds, or nothing when it cannot be told. `stage` holds the sound, and remembers the answer. */
export function durationOf(stage) {
    const known = measured.get(stage);
    if (known && known.audio === stage.audio) {
        return known.duration;
    }
    const { audio } = stage;
    const duration = measuring.then(() => new Promise(resolve => {
        const element = new Audio();
        element.preload = 'metadata';
        const done = value => {
            clearTimeout(timer);
            element.onloadedmetadata = element.onerror = null;
            element.removeAttribute('src');
            resolve(value);
        };
        const timer = setTimeout(() => done(null), 5000);
        element.onloadedmetadata = () => done(isFinite(element.duration) ? element.duration : null);
        element.onerror = () => done(null);
        element.src = audio;
    }));
    measuring = duration;
    measured.set(stage, { audio, duration });
    return duration;
}

export function formatDuration(seconds) {
    const total = Math.round(seconds);
    const pad = value => value.toString().padStart(2, '0');
    const minutes = Math.floor(total / 60) % 60;
    return total >= 3600 ? `${Math.floor(total / 3600)}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

/** Starts recording. `finish` resolves to the sound, `cancel` forgets it. */
export async function record() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    const close = () => stream.getTracks().forEach(track => track.stop());
    recorder.start();
    return {
        finish: () => new Promise((resolve, reject) => {
            recorder.onerror = event => { close(); reject(event.error); };
            recorder.onstop = () => {
                close();
                bytesOfFile(new Blob(chunks)).then(toWav).then(resolve, reject);
            };
            recorder.stop();
        }),
        cancel: () => {
            recorder.onstop = null;
            recorder.stop();
            close();
        }
    };
}
