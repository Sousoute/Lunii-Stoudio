/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {connect} from 'react-redux';
import {withTranslation} from "react-i18next";

import {
    actionAddFiles,
    actionAddToLibrary,
    actionConvertInLibrary,
    actionCreatePackInEditor,
    actionDuplicate,
    actionEditLibraryPack,
    actionExport,
    actionListen,
    actionLoadSampleInEditor,
    actionRemoveFromDevice,
    actionRemoveStory,
    actionReorderOnDevice
} from "../actions";
import {AppContext} from "../AppContext";
import Modal from "./Modal";
import DevicePanel from "./library/DevicePanel";
import StoryCard from "./library/StoryCard";
import {DeviceStorySheet, StorySheet} from "./library/StorySheet";
import Icon from "./ui/Icon";
import {mainPack, titleOf} from "../utils/packs";


const withoutAccents = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The stories of the computer, and those of the device */
class PackLibrary extends React.Component {

    state = {
        search: '',
        // `library` or `device`, and the identifier of the story
        selected: null,
        // What is being dragged: a `group` of the library, or a `pack` of the device
        dragged: null,
        // Files coming from outside the window
        filesOver: false,
        dialog: null,
        title: ''
    };

    componentDidMount() {
        const { lastEdited, library } = this.props;
        // Back from the editor, on the story that was there
        const group = library.packs.find(each => each.uuid === lastEdited);
        if (group) {
            this.select('library', group.uuid);
        }
    }

    componentDidUpdate(previous) {
        const { library, device } = this.props;
        if (library.packs !== previous.library.packs && previous.library.metadata) {
            // The one that has just been added
            const known = new Set(previous.library.packs.map(group => group.uuid));
            const added = library.packs.filter(group => !known.has(group.uuid));
            if (added.length === 1) {
                this.select('library', added[0].uuid);
            }
        }
        if (this.state.selected && this.state.selected.where === 'device' && !device.metadata) {
            this.setState({ selected: null });
        }
    }

    select = (where, uuid) => this.setState({ selected: { where, uuid } });

    /** Always something on the right, unless there is nothing at all */
    selection = () => {
        const { library, device } = this.props;
        const { selected } = this.state;
        if (selected && selected.where === 'device') {
            const pack = device.packs.find(each => each.uuid === selected.uuid);
            if (pack) {
                return { where: 'device', pack };
            }
        }
        const group = library.packs.find(each => selected && each.uuid === selected.uuid) || this.visible()[0];
        return group ? { where: 'library', group } : null;
    };

    visible = () => {
        const words = withoutAccents(this.state.search).split(/\s+/).filter(word => word);
        return this.props.library.packs.filter(group => {
            const text = withoutAccents(group.packs.map(pack => `${titleOf(pack)} ${pack.description || ''}`).join(' '));
            return words.every(word => text.includes(word));
        });
    };

    close = () => this.setState({ dialog: null });

    /** Asks before something that cannot be undone */
    confirm = (dialog) => this.setState({ dialog });

    onDrop = (event) => {
        event.preventDefault();
        this.setState({ filesOver: false });
        const { dragged } = this.state;
        if (dragged) {
            if (dragged.pack && event.target.closest('.stories') && !this.isOnComputer(dragged.pack.uuid)) {
                this.copy(dragged.pack);
            }
            this.setState({ dragged: null });
            return;
        }
        this.props.addFiles(Array.from(event.dataTransfer.files));
    };

    onDragOver = (event) => {
        event.preventDefault();
        if (!this.state.dragged && !this.state.filesOver && Array.from(event.dataTransfer.types).includes('Files')) {
            this.setState({ filesOver: true });
        }
    };

    onDragLeave = (event) => {
        // Not between two elements of the page
        if (!event.relatedTarget) {
            this.setState({ filesOver: false });
        }
    };

    chooseFiles = () => document.getElementById('upload').click();

    filesChosen = (event) => {
        this.props.addFiles(Array.from(event.target.files));
        // The same file may be chosen again, once repaired for instance
        event.target.value = '';
    };

    isOnComputer = (uuid) => this.props.library.packs.some(group => group.uuid === uuid);

    copy = (pack) => this.props.addToLibrary(pack.uuid, this.props.device.metadata.driver, this.context);

    copyAll = async () => {
        const missing = this.props.device.packs.filter(pack => !this.isOnComputer(pack.uuid));
        for (const pack of missing) {
            // Unplugged, or something is wrong: it has been said once, which is enough
            if (!this.props.device.metadata || !await this.copy(pack)) {
                return;
            }
        }
    };

    moveOnDevice = (from, to) => {
        const uuids = this.props.device.packs.map(pack => pack.uuid);
        uuids.splice(to, 0, ...uuids.splice(from, 1));
        this.props.reorderOnDevice(uuids);
    };

    create = () => {
        this.close();
        this.props.createStory(this.state.title.trim());
    };

    renderDialog() {
        const { t } = this.props;
        const { dialog } = this.state;
        if (dialog.type === 'create') {
            return <Modal id="create"
                          title={t('home.create.title')}
                          content={<>
                              <form onSubmit={event => { event.preventDefault(); this.create(); }}>
                                  <label htmlFor="new-title">{t('home.create.name')}</label>
                                  <input id="new-title" type="text" className="field" value={this.state.title} onChange={event => this.setState({ title: event.target.value })}/>
                              </form>
                              <p className="soft">{t('home.create.hint')}</p>
                              <button type="button" className="link" onClick={() => { this.close(); this.props.loadSample(); }}>{t('home.create.sample')}</button>
                          </>}
                          buttons={[
                              { label: t('dialogs.shared.cancel'), onClick: this.close },
                              { label: t('home.create.create'), onClick: this.create }
                          ]}
                          onClose={this.close}/>;
        }
        return <Modal id={'confirm-' + dialog.type}
                      title={dialog.title}
                      content={<p>{dialog.content}</p>}
                      buttons={[
                          { label: t('dialogs.shared.cancel'), onClick: this.close },
                          { label: dialog.label, danger: true, onClick: () => { this.close(); dialog.action(); } }
                      ]}
                      onClose={this.close}/>;
    }

    renderSheet() {
        const { t, device } = this.props;
        const selection = this.selection();
        if (!selection) {
            return null;
        }
        if (selection.where === 'device') {
            const { pack } = selection;
            const index = device.packs.indexOf(pack);
            const name = titleOf(pack) || t('home.untitled');
            const onComputer = this.isOnComputer(pack.uuid);
            return <DeviceStorySheet key={pack.uuid} t={t} pack={pack} index={index} count={device.packs.length} onComputer={onComputer}
                                     onCopy={() => this.copy(pack)}
                                     onMove={to => this.moveOnDevice(index, to)}
                                     onRemove={() => this.confirm({
                                         type: 'remove-from-device',
                                         title: t('home.device.removeTitle', { title: name }),
                                         content: t(onComputer ? 'home.device.removeKept' : 'home.device.removeLost'),
                                         label: t('home.device.remove'),
                                         action: () => this.props.removeFromDevice(pack.uuid)
                                     })}/>;
        }
        const { group } = selection;
        const name = titleOf(mainPack(group.packs)) || t('home.untitled');
        const onDevice = device.packs.some(pack => pack.uuid === group.uuid);
        const askToRemove = (packs) => this.confirm({
            type: 'remove',
            title: packs.length === group.packs.length ? t('home.removeTitle', { title: name }) : t('home.removeFileTitle'),
            content: packs.length === group.packs.length ? t(onDevice ? 'home.removeKept' : 'home.removeLost') : packs[0].path,
            label: t('home.remove'),
            action: () => this.props.removeStory(packs)
        });
        return <StorySheet key={group.uuid} t={t} group={group} device={device.metadata}
                           onEdit={this.props.edit}
                           onListen={this.props.listen}
                           onSend={() => this.context.send(group)}
                           onExport={this.props.exportStory}
                           onDuplicate={this.props.duplicate}
                           onRemove={() => askToRemove(group.packs)}
                           onRemoveFile={file => askToRemove([file])}
                           onConvert={(file, format) => this.props.convert(file.uuid, file.path, format, this.props.settings.allowEnriched, this.context)}/>;
    }

    render() {
        const { t, library, device } = this.props;
        const { dragged, filesOver, dialog, search } = this.state;
        const selection = this.selection();
        const visible = this.visible();
        const onDevice = new Set(device.packs.map(pack => pack.uuid));
        const isEmpty = library.metadata && library.packs.length === 0;
        return (
            <div className="home" onDrop={this.onDrop} onDragOver={this.onDragOver} onDragLeave={this.onDragLeave}>
                {dialog && this.renderDialog()}
                <header className="bar">
                    <h1>Lunii Stoudio</h1>
                    <div className="spacer"/>
                    <label className="search">
                        <Icon name="search"/>
                        <input type="search" value={search} placeholder={t('home.search')} aria-label={t('home.search')} onChange={event => this.setState({ search: event.target.value })}/>
                    </label>
                    <input type="file" id="upload" multiple accept=".zip,.pack" hidden onChange={this.filesChosen}/>
                    <button type="button" className="button" onClick={this.chooseFiles}>{t('home.addFile')}</button>
                    <button type="button" className="button main" onClick={() => this.setState({ dialog: { type: 'create' }, title: '' })}>{t('home.createStory')}</button>
                    <button type="button" className="button round" title={t('dialogs.settings.title')} aria-label={t('dialogs.settings.title')} onClick={this.context.openSettings}><Icon name="settings"/></button>
                </header>
                <div className={`columns ${selection ? '' : 'without-sheet'}`}>
                    <DevicePanel dragged={dragged}
                                 onDrag={each => this.setState({ dragged: each })}
                                 onSend={group => { this.setState({ dragged: null }); this.context.send(group); }}
                                 selected={selection && selection.pack && selection.pack.uuid}
                                 onSelect={uuid => this.select('device', uuid)}
                                 missingOnComputer={device.packs.filter(pack => !this.isOnComputer(pack.uuid)).length}
                                 onCopyAll={this.copyAll}/>
                    <main className={`panel stories ${filesOver || (dragged && dragged.pack) ? 'target' : ''}`}>
                        <h2>{t('home.title')}</h2>
                        {isEmpty && <p className="soft">{t('home.empty')}</p>}
                        {search && visible.length === 0 && <p className="soft">{t('home.notFound')}</p>}
                        <div className="cards">
                            {visible.map(group => <StoryCard key={group.uuid} t={t} group={group}
                                                             selected={!!selection && selection.group === group}
                                                             onDevice={onDevice.has(group.uuid)}
                                                             onSelect={() => this.select('library', group.uuid)}
                                                             onEdit={() => this.props.edit(mainPack(group.packs))}
                                                             onDragStart={event => { event.dataTransfer.setData('text/plain', titleOf(group.packs[0])); this.setState({ dragged: { group } }); }}
                                                             onDragEnd={() => this.setState({ dragged: null })}/>)}
                            {!search && <button type="button" className="card empty" onClick={this.chooseFiles}><span><b aria-hidden="true">+</b>{t('home.dropFile')}</span></button>}
                        </div>
                    </main>
                    {this.renderSheet()}
                </div>
            </div>
        );
    }
}

PackLibrary.contextType = AppContext;

const mapStateToProps = (state) => ({
    device: state.device,
    library: state.library,
    settings: state.settings,
    lastEdited: state.editor.diagram && state.editor.diagram.getEntryPoint() && state.editor.diagram.getEntryPoint().getUuid()
});

const mapDispatchToProps = (dispatch, { t }) => ({
    addFiles: (files) => dispatch(actionAddFiles(files, t)),
    addToLibrary: (uuid, driver, context) => dispatch(actionAddToLibrary(uuid, driver, context, t)),
    convert: (uuid, path, format, allowEnriched, context) => dispatch(actionConvertInLibrary(uuid, path, format, allowEnriched, context, t)),
    createStory: (title) => dispatch(actionCreatePackInEditor(title, t)),
    duplicate: (pack) => dispatch(actionDuplicate(pack, t)),
    edit: (pack) => dispatch(actionEditLibraryPack(pack, t)),
    exportStory: (pack) => dispatch(actionExport(pack, t)),
    listen: (pack) => dispatch(actionListen(pack, t)),
    loadSample: () => dispatch(actionLoadSampleInEditor(t)),
    removeFromDevice: (uuid) => dispatch(actionRemoveFromDevice(uuid, t)),
    removeStory: (packs) => dispatch(actionRemoveStory(packs, t)),
    reorderOnDevice: (uuids) => dispatch(actionReorderOnDevice(uuids, t))
});

export default withTranslation()(connect(mapStateToProps, mapDispatchToProps)(PackLibrary));
