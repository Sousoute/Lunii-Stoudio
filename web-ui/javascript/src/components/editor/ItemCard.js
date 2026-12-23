/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {useTranslation} from "react-i18next";

import {PlayButton, useDuration} from "./SoundField";
import Picture from "../ui/Picture";
import {lacks, partsOf} from "../../utils/story";

/** Its name, or its number when all it has is the one the software gave it */
export function nameOf(item, t) {
    const name = item.stage ? item.stage.name : '';
    return name && !/^(Option #\d+|Stage title|Story title)$/.test(name) ? name : t('edit.storyNumber', { number: item.index + 1 });
}

/** An image the child stops on, and what is behind it */
const ItemCard = ({ item, selected, dragged, onSelect, onOpen, onDragStart, onDragEnter, onDragEnd }) => {
    const { t } = useTranslation();
    const name = nameOf(item, t);
    const lacking = lacks(item);
    const [part] = partsOf(item);
    const duration = useDuration(part && part.stage);
    // The title when there is one: this is what the child hears while turning the wheel
    const heard = item.stage && item.stage.audio ? item.stage : (part && part.getAudio() ? part.stage : null);
    const image = item.stage && item.stage.image;
    const isChoice = item.next.kind === 'choice';
    const isEmpty = lacking.story && !image;
    const detail = isChoice ? t('edit.choices', { count: item.next.choice.size }) : lacking.story ? t('edit.noSound') : duration;
    return (
        <div className={`card ${selected ? 'selected' : ''} ${dragged ? 'dragged' : ''} ${isChoice ? 'folder' : ''}`} draggable={!!onDragStart}
             onDragStart={onDragStart} onDragEnter={onDragEnter} onDragEnd={onDragEnd}>
            <button type="button" className="card-face" aria-pressed={selected} onClick={onSelect} onDoubleClick={isChoice ? onOpen : undefined}>
                <span className={`picture screen ${isEmpty ? 'absent' : ''}`}>
                    {isEmpty
                        ? <span><b aria-hidden="true">?</b>{t('edit.storyMissing')}</span>
                        : <Picture image={image} name={name}/>}
                    {!isEmpty && (lacking.story || lacking.image || lacking.title) &&
                        <span className="tag alert">{t(lacking.story ? 'edit.storyMissing' : lacking.image ? 'edit.imageMissing' : 'edit.titleMissing')}</span>}
                </span>
                <span className="number">{item.index + 1}</span>
                <span className="name">{name}</span>
                <span className="detail">{detail || '\u00a0'}</span>
            </button>
            {heard && <PlayButton stage={heard} label={name}/>}
        </div>
    );
};

export default ItemCard;
