/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React, {useEffect, useRef, useState} from 'react';
import {useTranslation} from "react-i18next";
import {toast} from "react-toastify";

import Icon from "../ui/Icon";
import {seek, stop, toggle, usePlayed} from "../../utils/player";
import {durationOf, formatDuration, readSound, record, shapeOf} from "../../utils/sound";

const STEPS = 36;

/** The length of the sound a stage holds, or nothing until it is known */
export function useDuration(stage) {
    const [known, setKnown] = useState({});
    const audio = stage && stage.audio;
    useEffect(() => {
        let isCurrent = true;
        if (audio) {
            Promise.resolve(durationOf(stage)).then(seconds => isCurrent && setKnown({ audio, seconds }));
        }
        return () => { isCurrent = false; };
    }, [stage, audio]);
    return audio && known.audio === audio && known.seconds ? formatDuration(known.seconds) : null;
}

export const PlayButton = ({ stage, label, className = '' }) => {
    const played = usePlayed(stage);
    const { t } = useTranslation();
    return (
        <button type="button" className={`play ${className}`} aria-label={t(played === null ? 'edit.play' : 'edit.stop', { name: label })}
                onClick={event => { event.stopPropagation(); toggle(stage, stage.audio); }}>
            <Icon name={played === null ? 'play' : 'stop'}/>
        </button>
    );
};

const Wave = ({ stage }) => {
    const [shape, setShape] = useState(null);
    const played = usePlayed(stage);
    const { audio } = stage;
    useEffect(() => {
        let isCurrent = true;
        setShape(null);
        // After the page has been drawn: this takes a moment for a long story
        const timer = setTimeout(() => shapeOf(audio, STEPS).then(peaks => isCurrent && setShape(peaks), () => {}), 50);
        return () => { isCurrent = false; clearTimeout(timer); };
    }, [audio]);
    return (
        <span className="wave" aria-hidden="true" onClick={event => {
            const { left, width } = event.currentTarget.getBoundingClientRect();
            seek(stage, (event.clientX - left) / width);
        }}>
            {Array.from({ length: STEPS }, (_, idx) =>
                <i key={idx} className={played !== null && idx / STEPS < played ? 'played' : ''} style={{ height: `${shape ? Math.max(8, 100 * shape[idx]) : 8}%` }}/>)}
        </span>
    );
};

/** A sound to listen to, to replace with a file, or to record. `onChange` is given the new one. */
export const SoundField = ({ label, stage, hint, onChange }) => {
    const { t } = useTranslation();
    const [recorder, setRecorder] = useState(null);
    const [seconds, setSeconds] = useState(0);
    const [isReading, setReading] = useState(false);
    const [isOver, setOver] = useState(false);
    const input = useRef(null);
    const duration = useDuration(stage);
    const audio = stage && stage.audio;

    useEffect(() => {
        if (!recorder) {
            return undefined;
        }
        setSeconds(0);
        const timer = setInterval(() => setSeconds(count => count + 1), 1000);
        return () => {
            clearInterval(timer);
            // Leaving the page, or another story, while recording. Without effect once it is finished.
            recorder.abandon();
        };
    }, [recorder]);

    const read = file => {
        if (!file) {
            return;
        }
        stop();
        setReading(true);
        readSound(file)
            .then(onChange)
            .catch(e => {
                console.error('unreadable sound', e);
                toast.error(t('edit.soundUnreadable'));
            })
            .then(() => setReading(false));
    };

    const startRecording = () => {
        stop();
        record()
            .then(started => {
                let isOpen = true;
                setRecorder({
                    abandon: () => { if (isOpen) { isOpen = false; started.cancel(); } },
                    finish: () => { isOpen = false; return started.finish(); }
                });
            })
            .catch(e => {
                console.error('cannot record', e);
                toast.error(t(e.name === 'NotFoundError' ? 'edit.noMicrophone' : 'edit.microphoneRefused'));
            });
    };

    const finishRecording = () => {
        const finished = recorder.finish();
        setRecorder(null);
        setReading(true);
        finished.then(onChange)
            .catch(e => {
                console.error('cannot use the recording', e);
                toast.error(t('edit.soundUnreadable'));
            })
            .then(() => setReading(false));
    };

    return (
        <section className={`sound ${audio ? '' : 'absent'} ${isOver ? 'target' : ''}`} aria-label={label}
                 onDragOver={event => { event.preventDefault(); setOver(true); }}
                 onDragLeave={() => setOver(false)}
                 onDrop={event => { event.preventDefault(); event.stopPropagation(); setOver(false); read(event.dataTransfer.files[0]); }}>
            <h3>{label}</h3>
            {recorder
                ? <p className="recording" role="status"><span className="dot"/>{t('edit.recording')} {formatDuration(seconds)}</p>
                : isReading
                    ? <p role="status">{t('edit.readingSound')}</p>
                    : audio
                        ? <div className="player"><PlayButton stage={stage} label={label} className="dark"/><Wave stage={stage}/><span>{duration}</span></div>
                        : <p>{hint || t('edit.noSound')}</p>}
            <input ref={input} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac" hidden onChange={event => { read(event.target.files[0]); event.target.value = ''; }}/>
            <div className="row">
                {recorder
                    ? <>
                        <button type="button" className="button small" onClick={() => { recorder.abandon(); setRecorder(null); }}>{t('dialogs.shared.cancel')}</button>
                        <button type="button" className="button small main" onClick={finishRecording}>{t('edit.finishRecording')}</button>
                    </>
                    : <>
                        <button type="button" className="button small" disabled={isReading} onClick={() => input.current.click()}>{t(audio ? 'edit.changeSound' : 'edit.addSound')}</button>
                        <button type="button" className="button small" disabled={isReading} onClick={startRecording}><Icon name="mic"/>{t('edit.record')}</button>
                    </>}
            </div>
        </section>
    );
};
