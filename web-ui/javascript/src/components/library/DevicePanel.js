/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {connect} from 'react-redux';
import {withTranslation} from "react-i18next";

import {actionReorderOnDevice} from "../../actions";
import Picture from "../ui/Picture";
import {titleOf} from "../../utils/packs";

const GIGABYTE = 1073741824;

/*
 * The device: what it holds, in the order children go through it, and the place to drop a story on.
 *
 * `dragged` is what is being dragged in the whole page: a `group` of the library, or a `pack` from here.
 */
class DevicePanel extends React.Component {

    // While one of the stories is dragged, the order it would give
    state = { order: null };

    componentDidUpdate(previous) {
        if (previous.device.packs !== this.props.device.packs && this.state.order) {
            this.setState({ order: null });
        }
    }

    packs = () => this.state.order || this.props.device.packs;

    onDragOverPack = (over) => {
        const { dragged } = this.props;
        if (dragged && dragged.pack && dragged.pack.uuid !== over.uuid) {
            const order = this.packs().filter(pack => pack.uuid !== dragged.pack.uuid);
            const before = this.packs();
            const goesDown = before.findIndex(pack => pack.uuid === dragged.pack.uuid) < before.indexOf(over);
            order.splice(order.indexOf(over) + (goesDown ? 1 : 0), 0, dragged.pack);
            this.setState({ order });
        }
    };

    onDrop = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const { dragged, onSend, reorder, device } = this.props;
        if (dragged && dragged.group) {
            onSend(dragged.group);
        } else if (this.state.order) {
            const uuids = this.state.order.map(pack => pack.uuid);
            if (uuids.join() !== device.packs.map(pack => pack.uuid).join()) {
                // As it will be, until the device tells what it is
                reorder(uuids).then(() => setTimeout(() => this.setState({ order: null }), 1500));
                return;
            }
        }
        this.setState({ order: null });
    };

    /** Dropped somewhere else: nothing moved */
    onDragEnd = (event) => {
        if (event.dataTransfer.dropEffect === 'none') {
            this.setState({ order: null });
        }
        this.props.onDrag(null);
    };

    render() {
        const { t, device, dragged, selected, onSelect, onDrag, onCopyAll, missingOnComputer } = this.props;
        if (!device.metadata) {
            return (
                <section className="panel device">
                    <h2>{t('home.device.title')}</h2>
                    <div className="unplugged">
                        <svg viewBox="0 0 120 80" aria-hidden="true">
                            <rect x="4" y="8" width="112" height="64" rx="14" fill="#7a55b8"/>
                            <circle cx="34" cy="40" r="17" fill="#ffcf6b"/>
                            <rect x="58" y="22" width="34" height="27" rx="4" fill="#241f57"/>
                            <circle cx="104" cy="24" r="4" fill="#ffcf6b"/><circle cx="104" cy="56" r="7" fill="#ffcf6b"/>
                        </svg>
                        <p>{t('home.device.unplugged')}</p>
                    </div>
                </section>
            );
        }
        const { storage, error, serial, firmware, uuid } = device.metadata;
        const taken = Math.min(100, Math.round(100 * storage.taken / storage.size));
        const gigabytes = value => (value / GIGABYTE).toLocaleString(undefined, { maximumFractionDigits: 1 });
        return (
            <section className={`panel device ${dragged && dragged.group ? 'target' : ''}`} onDrop={this.onDrop} onDragOver={event => event.preventDefault()}>
                <h2>{t('home.device.title')}</h2>
                <div className="storage">
                    <div className="gauge" role="progressbar" aria-label={t('home.device.title')} aria-valuenow={taken} aria-valuemin="0" aria-valuemax="100"><div className={taken > 90 ? 'full' : ''} style={{ width: `${taken}%` }}/></div>
                    <p className="soft">{t('home.device.free', { free: gigabytes(Math.max(0, storage.size - storage.taken)), size: gigabytes(storage.size) })}</p>
                </div>
                {error && <p className="notice alert">{t('home.device.error')}</p>}
                <ul className="on-device">
                    {this.packs().map(pack => {
                        const name = titleOf(pack) || t('home.untitled');
                        return <li key={pack.uuid} draggable className={dragged && dragged.pack && dragged.pack.uuid === pack.uuid ? 'dragged' : ''}
                                   onDragStart={event => { event.dataTransfer.setData('text/plain', name); onDrag({ pack }); }}
                                   onDragEnter={() => this.onDragOverPack(pack)}
                                   onDragEnd={this.onDragEnd}>
                            <button type="button" className={selected === pack.uuid ? 'selected' : ''} aria-pressed={selected === pack.uuid} onClick={() => onSelect(pack.uuid)}>
                                <span className="picture"><Picture image={pack.image} name={name}/></span>
                                <span className="name">{name}</span>
                            </button>
                        </li>;
                    })}
                </ul>
                <div className="drop-here"><b aria-hidden="true">+</b>{t('home.device.dropHere')}</div>
                {missingOnComputer > 0 && <button type="button" className="button" onClick={onCopyAll}>{t('home.device.copyAll')}</button>}
                <details className="soft">
                    <summary>{t('home.device.details')}</summary>
                    <p>{t('library.device.serial')} {serial || '-'}<br/>{t('library.device.firmware')} {firmware || '-'}<br/>{t('library.device.uuid')} <span className="uuid">{uuid}</span></p>
                </details>
            </section>
        );
    }
}

const mapStateToProps = (state) => ({
    device: state.device
});

const mapDispatchToProps = (dispatch, ownProps) => ({
    reorder: (uuids) => dispatch(actionReorderOnDevice(uuids, ownProps.t))
});

export default withTranslation()(connect(mapStateToProps, mapDispatchToProps)(DevicePanel));
