/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';

import Picture from "../ui/Picture";
import {mainPack, titleOf} from "../../utils/packs";

/** A story of the computer, whatever the number of its files */
export default ({ group, t, selected, onDevice, onSelect, onEdit, onDragStart, onDragEnd }) => {
    const pack = mainPack(group.packs);
    const name = titleOf(pack) || titleOf(group.packs[0]) || t('home.untitled');
    return (
        <div className={`card ${selected ? 'selected' : ''}`} draggable={!pack.official} onDragStart={onDragStart} onDragEnd={onDragEnd}>
            <button type="button" className="card-face" aria-pressed={selected} onClick={onSelect} onDoubleClick={onEdit}>
                <span className="picture">
                    <Picture image={group.packs[0].image || pack.image} name={name}/>
                    {pack.missing > 0 ? <span className="tag alert">{t('home.missing', { count: pack.missing })}</span>
                        : onDevice && <span className="tag">{t('home.onDevice')}</span>}
                </span>
                <span className="name">{name}</span>
                {pack.stories > 0 && <span className="detail">{t('home.stories', { count: pack.stories })}</span>}
            </button>
        </div>
    );
};
