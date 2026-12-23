/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React, {useRef} from 'react';
import {useTranslation} from "react-i18next";
import {toast} from "react-toastify";

import Picture from "../ui/Picture";
import {fitImage} from "../../utils/fitImage";

/** An image of the device, 4:3, to replace with a file. `onChange` is given the new one, once it fits. */
const ImageField = ({ image, name, onChange }) => {
    const { t } = useTranslation();
    const input = useRef(null);
    const read = file => {
        if (!file) {
            return;
        }
        fitImage(file).then(({ dataUrl }) => onChange(dataUrl)).catch(e => {
            console.error('unreadable image', e);
            toast.error(t('toasts.editor.imageAssetUnreadable'));
        });
    };
    return (
        <div className="image-field" onDragOver={event => event.preventDefault()}
             onDrop={event => { event.preventDefault(); event.stopPropagation(); read(event.dataTransfer.files[0]); }}>
            <button type="button" className="picture screen" title={t(image ? 'edit.changeImage' : 'edit.addImage')} aria-label={t(image ? 'edit.changeImage' : 'edit.addImage')} onClick={() => input.current.click()}>
                <Picture image={image} name={name}/>
            </button>
            <button type="button" className="button small" onClick={() => input.current.click()}>{t(image ? 'edit.changeSound' : 'edit.addImage')}</button>
            <input ref={input} type="file" accept="image/*" hidden onChange={event => { read(event.target.files[0]); event.target.value = ''; }}/>
        </div>
    );
};

export default ImageField;
