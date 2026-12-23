/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React, {useEffect, useRef} from 'react';
import PropTypes from "prop-types";


/** The last button is what most people want. Escape closes. */
const Modal = ({ id, className = '', title, content, buttons, onClose }) => {
    const box = useRef(null);
    useEffect(() => {
        const before = document.activeElement;
        // In a form, straight to what there is to fill in
        (box.current.querySelector('.modal-body input') || box.current.querySelector('.modal-footer button:last-child')).focus();
        return () => { before && before.focus && before.focus(); };
    }, []);
    const onKeyDown = event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
        } else if (event.key === 'Tab') {
            // Not under the dialog
            const reachable = Array.from(box.current.querySelectorAll('button, input, a[href], select, textarea, summary'));
            const edge = event.shiftKey ? reachable[0] : reachable[reachable.length - 1];
            if (document.activeElement === edge) {
                event.preventDefault();
                (event.shiftKey ? reachable[reachable.length - 1] : reachable[0]).focus();
            }
        }
    };
    return (
        <div className={`dialog-veil ${className}`} id={`modal-${id}`} onKeyDown={onKeyDown}>
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={`title-${id}`} ref={box}>
                <h2 id={`title-${id}`} className="modal-title">{title}</h2>
                <div className="modal-body">{content}</div>
                <div className="modal-footer">
                    {buttons.map((button, idx) => <button key={idx} type="button" className={`button ${idx === buttons.length - 1 ? 'main' : ''} ${button.danger ? 'danger' : ''}`} onClick={button.onClick}>{button.label}</button>)}
                </div>
            </div>
        </div>
    );
};

Modal.propTypes = {
    id: PropTypes.string.isRequired,
    title: PropTypes.node.isRequired,
    content: PropTypes.element.isRequired,
    buttons: PropTypes.array.isRequired,
    onClose: PropTypes.func.isRequired,
    className: PropTypes.string
};

export default Modal;
