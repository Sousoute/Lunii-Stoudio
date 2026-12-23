/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {useTranslation} from "react-i18next";

import Icon from "../ui/Icon";

/** The title of the whole story, changed where it is read. Enter or a click elsewhere keeps it, Escape does not. */
export default ({ value, onChange }) => {
    const { t } = useTranslation();
    const [draft, setDraft] = React.useState(null);
    const dropped = React.useRef(false);

    const leave = () => {
        const title = draft.trim();
        // Without any title there is nothing left to click on, nor to recognize the story by
        if (!dropped.current && title && title !== value) {
            onChange(title);
        }
        setDraft(null);
    };

    const onKeyDown = event => {
        if (event.key === 'Enter' || event.key === 'Escape') {
            event.stopPropagation();
            dropped.current = event.key === 'Escape';
            event.target.blur();
        }
    };

    if (draft !== null) {
        return <input className="field story-title" aria-label={t('edit.title')} value={draft} autoFocus
                      onFocus={event => event.target.select()} onBlur={leave} onKeyDown={onKeyDown}
                      onChange={event => setDraft(event.target.value)}/>;
    }
    return (
        <h1>
            <button type="button" className="story-title" title={t('edit.rename')} onClick={() => { dropped.current = false; setDraft(value); }}>
                <span>{value || t('editor.unnamed.title')}</span><Icon name="pencil"/>
            </button>
        </h1>
    );
};
