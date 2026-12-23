/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';

import Icon from "../ui/Icon";
import Picture from "../ui/Picture";
import {isConversionOutput, mainPack, titleOf} from "../../utils/packs";

/** What can be done with the story chosen on the computer */
export const StorySheet = ({ group, t, device, onEdit, onListen, onSend, onExport, onDuplicate, onRemove, onRemoveFile, onConvert }) => {
    const pack = mainPack(group.packs);
    const name = titleOf(pack) || titleOf(group.packs[0]) || t('home.untitled');
    const incomplete = pack.missing > 0;
    return (
        <aside className="panel sheet" aria-label={name}>
            <div className="picture large"><Picture image={group.packs[0].image || pack.image} name={name}/></div>
            <h2>{name}</h2>
            {pack.stories > 0 && <p className="soft">{t('home.stories', { count: pack.stories })}</p>}
            {pack.description && <p className="description">{pack.description}</p>}
            {incomplete && <p className="notice alert"><b>{t('home.missing', { count: pack.missing })}</b><br/>{t('home.missingHint')}</p>}
            <button type="button" className="button main big" onClick={() => onEdit(pack)}>{t(incomplete ? 'home.complete' : 'home.edit')}</button>
            <button type="button" className="button" onClick={() => onListen(pack)}><Icon name="play"/>{t('home.listen')}</button>
            <button type="button" className="button" disabled={!device || pack.official} title={device ? undefined : t('send.noDevice')} onClick={onSend}><Icon name="send"/>{t('home.send')}</button>
            <div className="spacer"/>
            <div className="row">
                <button type="button" className="button" onClick={() => onExport(pack)}>{t('home.export')}</button>
                <button type="button" className="button" onClick={onRemove}>{t('home.remove')}</button>
            </div>
            <details className="soft">
                <summary>{t('home.more')}</summary>
                <button type="button" className="button" onClick={() => onDuplicate(pack)}>{t('home.duplicate')}</button>
                <p className="files-title">{t('home.files', { count: group.packs.length })}</p>
                <ul className="files">
                    {group.packs.map(file => <li key={file.path}>
                        <span className="file-name" title={file.path}>{file.path}</span>
                        <span>{t('library.format.' + file.format)}{isConversionOutput(file) ? ' · ' + t('home.converted') : ''}, v{file.version}</span>
                        <span className="links">
                            <button type="button" onClick={() => onEdit(file)}>{t('home.edit')}</button>
                            {(file.format === 'archive' ? ['fs', 'raw'] : ['archive']).map(format =>
                                <button type="button" key={format} onClick={() => onConvert(file, format)}>{t('home.convertTo.' + format)}</button>)}
                            {group.packs.length > 1 && <button type="button" onClick={() => onRemoveFile(file)}>{t('home.remove')}</button>}
                        </span>
                    </li>)}
                </ul>
            </details>
        </aside>
    );
};

/** What can be done with the story chosen on the device */
export const DeviceStorySheet = ({ pack, t, index, count, onComputer, onCopy, onMove, onRemove }) => {
    const name = titleOf(pack) || t('home.untitled');
    return (
        <aside className="panel sheet" aria-label={name}>
            <div className="picture large"><Picture image={pack.image} name={name}/></div>
            <h2>{name}</h2>
            <p className="soft">{t('home.onDevice')}</p>
            {onComputer
                ? <p className="notice">{t('home.device.onComputer')}</p>
                : <button type="button" className="button main big" onClick={onCopy}>{t('home.device.copy')}</button>}
            <div className="row">
                <button type="button" className="button" disabled={index === 0} onClick={() => onMove(index - 1)}>{t('home.device.up')}</button>
                <button type="button" className="button" disabled={index === count - 1} onClick={() => onMove(index + 1)}>{t('home.device.down')}</button>
            </div>
            <div className="spacer"/>
            <button type="button" className="button danger-text" onClick={onRemove}>{t('home.device.remove')}</button>
        </aside>
    );
};
