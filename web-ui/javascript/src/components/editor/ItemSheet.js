/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {useTranslation} from "react-i18next";

import ImageField from "./ImageField";
import {nameOf} from "./ItemCard";
import {SoundField} from "./SoundField";
import Icon from "../ui/Icon";
import {afterStory, canGoOn, ensureStory, itemsOf, moveItem, partsOf, removeItem, renameItem, setAfterStory, turnIntoChoice} from "../../utils/story";

const NameField = ({ id, label, value, onChange, onLeave }) => (
    <div className="name-field">
        <label htmlFor={id}>{label}</label>
        <input id={id} type="text" className="field" value={value} onChange={event => onChange(event.target.value)} onBlur={onLeave}/>
    </div>
);

/** All about one image and what is behind it. `change` applies a change that can be undone. */
export const ItemSheet = ({ model, choice, items, item, change, settle, onOpen, onSelect }) => {
    const { t } = useTranslation();
    const { next } = item;
    const parts = partsOf(item);
    const name = nameOf(item, t);
    // Read again: the item may just have been given what it lacked
    const fresh = () => itemsOf(choice)[item.index];
    const setStorySound = audio => change(() => {
        partsOf(ensureStory(model, choice, item))[0].setAudio(audio);
    });
    const after = afterStory(model, choice, item, items);
    const destinations = [
        ['choice', 'edit.after.choice', true],
        ['next', 'edit.after.next', canGoOn(items, item)],
        ['start', 'edit.after.start', !choice.isFirst]
    ].filter(([key, , isPossible]) => isPossible || key === after);
    return (
        <aside className="panel sheet edit" aria-label={name}>
            <div className="who">
                <ImageField image={item.stage && item.stage.image} name={name} onChange={image => change(() => {
                    ensureStage(model, choice, item, fresh).stage.image = image;
                })}/>
                <NameField id="item-name" label={t('edit.name')} value={item.stage ? item.stage.name : ''} onLeave={settle}
                           onChange={value => change(() => renameItem(ensureStage(model, choice, item, fresh), value), 'name' + item.index)}/>
            </div>
            <SoundField key={'title' + item.index} label={t('edit.titleSound')} stage={item.stage} hint={t('edit.titleHint')}
                        onChange={audio => change(() => { ensureStage(model, choice, item, fresh).stage.audio = audio; })}/>
            {next.kind === 'choice' && <button type="button" className="button main big" onClick={() => onOpen(item.index)}><Icon name="folder"/>{t('edit.openChoice', { count: next.choice.size })}</button>}
            {parts.map((part, idx) => <SoundField key={part.getID()} stage={part.stage} hint={t('edit.storyHint')}
                                                  label={parts.length > 1 ? t('edit.storyPart', { number: idx + 1 }) : t('edit.storySound')}
                                                  onChange={audio => change(() => part.setAudio(audio))}/>)}
            {next.kind === 'missing' && <SoundField key="story" stage={null} label={t('edit.storySound')} hint={t('edit.storyHint')} onChange={setStorySound}/>}
            {(next.kind === 'missing' || (parts.length === 1 && !parts[0].getAudio())) &&
                <button type="button" className="link" onClick={() => change(() => turnIntoChoice(model, choice, item, t('edit.storyNumber', { number: 1 })))}>{t('edit.turnIntoChoice')}</button>}
            {(next.kind === 'other' || next.kind === 'back') && <p className="notice">{t('edit.onlyDiagram')}</p>}
            {after && <section className="after" aria-label={t('edit.after.title')}>
                <h3>{t('edit.after.title')}</h3>
                {after === 'more' && <button type="button" className="button small" onClick={() => onOpen(item.index)}>{t('edit.after.more')}</button>}
                {after === 'other' && <p>{t('edit.after.other')}</p>}
                {after === 'nothing' && <p>{t('edit.after.nothing')}</p>}
                {after !== 'more' && <div className="row wrap" role="group">
                    {destinations.map(([key, label]) =>
                        <button type="button" key={key} className={`button small ${after === key ? 'chosen' : ''}`} aria-pressed={after === key}
                                onClick={() => after !== key && change(() => setAfterStory(model, choice, item, key))}>{t(label)}</button>)}
                </div>}
            </section>}
            <div className="spacer"/>
            {items.length > 1 && <>
                <div className="row">
                    <button type="button" className="button small" disabled={item.index === 0} onClick={() => { change(() => moveItem(model, choice, item.index, item.index - 1)); onSelect(item.index - 1); }}>{t('edit.moveBefore')}</button>
                    <button type="button" className="button small" disabled={item.index === items.length - 1} onClick={() => { change(() => moveItem(model, choice, item.index, item.index + 1)); onSelect(item.index + 1); }}>{t('edit.moveAfter')}</button>
                </div>
                <button type="button" className="button danger-text" onClick={() => {
                    change(() => removeItem(model, choice, item.index));
                    onSelect(Math.max(0, item.index - 1));
                }}>{t(next.kind === 'choice' ? 'edit.removeChoice' : 'edit.remove')}</button>
            </>}
        </aside>
    );
};

/** An item that has no image nor title has no place for them either, until it is needed */
function ensureStage(model, choice, item, fresh) {
    if (!item.stage) {
        ensureStory(model, choice, item);
        return fresh();
    }
    return item;
}

/** What is seen and heard before the story is chosen on the device */
export const CoverSheet = ({ model, change, settle, onImage }) => {
    const { t } = useTranslation();
    const cover = model.getEntryPoint();
    return (
        <aside className="panel sheet edit" aria-label={t('edit.cover')}>
            <h2>{t('edit.cover')}</h2>
            <div className="who">
                <ImageField image={cover.getImage()} name={model.title} onChange={onImage}/>
                <NameField id="story-title" label={t('edit.title')} value={model.title || ''} onLeave={settle}
                           onChange={value => change(() => { model.title = value; }, 'title')}/>
            </div>
            <p className="soft">{t('edit.coverHint')}</p>
            <SoundField label={t('edit.titleSound')} stage={cover.stage} hint={t('edit.titleHint')} onChange={audio => change(() => cover.setAudio(audio))}/>
            <div className="name-field">
                <label htmlFor="description">{t('edit.description')}</label>
                <textarea id="description" className="field" rows="4" value={model.description || ''} onBlur={settle}
                          onChange={event => { const { value } = event.target; change(() => { model.description = value; }, 'description'); }}/>
            </div>
        </aside>
    );
};

/** What is said when the child arrives in front of the images */
export const QuestionSheet = ({ choice, change }) => {
    const { t } = useTranslation();
    const stages = choice.node.questionStage ? [choice.node.questionStage] : choice.narration.map(node => node.stage);
    return (
        <aside className="panel sheet edit" aria-label={t('edit.question')}>
            <h2>{t('edit.question')}</h2>
            <p className="soft">{t('edit.questionHint')}</p>
            {choice.node.questionStage && choice.narration.map((node, idx) =>
                <SoundField key={node.getID()} label={t('edit.before', { number: idx + 1 })} stage={node.stage} onChange={audio => change(() => node.setAudio(audio))}/>)}
            {stages.map((stage, idx) => <SoundField key={idx} label={stages.length > 1 && idx < stages.length - 1 ? t('edit.before', { number: idx + 1 }) : t('edit.questionSound')}
                                                    stage={stage} onChange={audio => change(() => { stage.audio = audio; })}/>)}
            {stages.length === 0 && <p className="notice">{t('edit.noQuestion')}</p>}
        </aside>
    );
};
