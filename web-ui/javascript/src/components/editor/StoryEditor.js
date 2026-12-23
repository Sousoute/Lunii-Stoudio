/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {connect} from 'react-redux';
import {withTranslation} from "react-i18next";

import {actionSaveStory, actionTry, setDiagramErrors, showLibrary} from "../../actions";
import {AppContext} from "../../AppContext";
import PackEditor from "../diagram/PackEditor";
import Modal from "../Modal";
import Icon from "../ui/Icon";
import Picture from "../ui/Picture";
import ItemCard, {nameOf} from "./ItemCard";
import {CoverSheet, ItemSheet, QuestionSheet} from "./ItemSheet";
import {PlayButton, SoundField} from "./SoundField";
import StoryTitle from "./StoryTitle";
import {addItem, choicesAlong, firstIncomplete, itemsOf, moveItem, opening, startChoice} from "../../utils/story";
import {remember} from "../../utils/history";
import {squareImage} from "../../utils/fitImage";
import {stop} from "../../utils/player";
import {describe, hasUnsavedChanges} from "../../utils/unsaved";
import {verifyDiagram} from "../../utils/verify";


const MAX_UNDO = 100;

/** How long to wait after the last change before saving, in milliseconds: large stories take a while. */
function patience(model) {
    const stages = model.getNodes().flatMap(node => [node.stage, node.questionStage, ...(node.optionsStages || [])]).filter(stage => stage);
    const size = stages.reduce((sum, stage) => sum + (stage.audio || '').length + (stage.image || '').length, 0);
    return Math.min(20000, 1500 + size / 20000);
}

/*
 * A story as images to turn through, the way a child does, and what is behind each of them.
 *
 * What it is made of belongs to utils/story: this shows it, reads it again after each change, saves it by
 * itself, and keeps what is needed to come back. The diagram, for what this cannot show, is one click away.
 */
class StoryEditor extends React.Component {

    state = {
        // The way to the choice on the screen: the item chosen in each of those before it
        path: [],
        // An item, by its index, or `cover` or `question`
        selected: 0,
        // The item that is being dragged, and where it would go
        dragged: null,
        showDiagram: false,
        showLeave: false
    };

    past = [];
    lastKey = null;
    lastChange = 0;
    lastSeen = null;

    componentDidMount() {
        this.timer = setInterval(this.saveIfQuiet, 1000);
        this.goToFirstIncomplete();
    }

    componentDidUpdate(previous) {
        if (previous.editor.diagram !== this.props.editor.diagram) {
            this.past = [];
            this.setState({ path: [], selected: 0, showDiagram: false });
        }
    }

    componentWillUnmount() {
        clearInterval(this.timer);
        stop();
    }

    /** Whatever changed it, this screen or the diagram, and not while it is still changing */
    saveIfQuiet = () => {
        const { diagram, saving } = this.props.editor;
        if (!diagram || saving === 'saving' || !hasUnsavedChanges(diagram)) {
            return;
        }
        const description = describe(diagram);
        if (description !== this.lastSeen) {
            this.lastSeen = description;
            this.lastChange = Date.now();
            this.forceUpdate();
        } else if (this.lastTried !== description && Date.now() - this.lastChange > patience(diagram)) {
            // Once: when it cannot be saved, the next change is the next occasion
            this.lastTried = description;
            this.props.save();
        }
    };

    /** `key` gathers the changes that make one, such as the letters of a name */
    change = (apply, key = null) => {
        const { diagram } = this.props.editor;
        if (!key || key !== this.lastKey) {
            this.past = [...this.past.slice(-MAX_UNDO), { undo: remember(diagram), path: this.state.path, selected: this.state.selected }];
        }
        this.lastKey = key;
        apply();
        this.forceUpdate();
    };

    settle = () => { this.lastKey = null; };

    undo = () => {
        const last = this.past.pop();
        if (last) {
            stop();
            last.undo();
            this.settle();
            this.setState({ path: last.path, selected: last.selected });
        }
    };

    goToFirstIncomplete = () => {
        const way = this.props.editor.diagram && firstIncomplete(this.props.editor.diagram);
        if (way) {
            this.setState({ path: way.slice(0, -1), selected: way[way.length - 1] });
        }
        return !!way;
    };

    leave = async () => {
        stop();
        if (document.activeElement) {
            document.activeElement.blur();
        }
        if (await this.props.save()) {
            this.props.showLibrary();
        } else {
            this.setState({ showLeave: true });
        }
    };

    send = async () => {
        stop();
        if (await this.props.save()) {
            const uuid = this.props.editor.diagram.getEntryPoint().getUuid();
            const group = this.props.library.packs.find(each => each.uuid === uuid);
            if (group) {
                this.context.send(group);
            }
        }
    };

    showDiagram = () => {
        stop();
        this.setState({ showDiagram: true });
    };

    hideDiagram = () => {
        // The diagram has its own ways to change the story: what was remembered no longer applies
        this.past = [];
        this.props.setErrors({});
        this.setState({ showDiagram: false, path: [], selected: 0 });
    };

    changeCover = (image) => {
        const { diagram } = this.props.editor;
        squareImage(image).catch(() => null).then(thumbnail => this.change(() => {
            diagram.getEntryPoint().setImage(image);
            diagram.thumbnail = thumbnail || diagram.thumbnail;
        }));
    };

    startDrag = (index) => (event) => {
        event.dataTransfer.setData('text/plain', '');
        event.dataTransfer.effectAllowed = 'move';
        this.setState({ dragged: { from: index, to: index } });
    };

    drop = (event) => {
        event.preventDefault();
        const { dragged } = this.state;
        const { choice } = this.current();
        if (dragged && dragged.from !== dragged.to) {
            this.change(() => moveItem(this.props.editor.diagram, choice, dragged.from, dragged.to));
            this.setState({ selected: dragged.to });
        }
        this.setState({ dragged: null });
    };

    /** The choice on the screen. The way to it stops earlier when it has just been removed. */
    current = () => {
        const { diagram } = this.props.editor;
        const choices = choicesAlong(diagram, this.state.path);
        const depth = Math.min(this.state.path.length, choices.length - 1);
        return { choices, depth, path: this.state.path.slice(0, Math.max(0, depth)), choice: choices[depth] };
    };

    renderBar() {
        const { t, editor, device } = this.props;
        const { showDiagram } = this.state;
        const saving = editor.saving === 'saving' ? 'saving'
            : editor.saving === 'noStart' ? 'noStart'
                : hasUnsavedChanges(editor.diagram) ? (editor.saving === 'failed' ? 'failed' : 'pending') : 'saved';
        return (
            <header className="bar">
                <button type="button" className="button" onClick={this.leave}><Icon name="back"/>{t('home.title')}</button>
                <StoryTitle value={editor.diagram.title || ''} onChange={title => { this.change(() => { editor.diagram.title = title; }); this.settle(); }}/>
                <div className="spacer"/>
                <span className={`saving ${saving}`} role="status">{t('edit.saving.' + saving)}</span>
                {saving === 'failed' && <button type="button" className="button" onClick={this.props.save}>{t('edit.saving.retry')}</button>}
                {!showDiagram && <button type="button" className="button" disabled={this.past.length === 0} onClick={this.undo}><Icon name="undo"/>{t('edit.undo')}</button>}
                <button type="button" className="button" onClick={showDiagram ? this.hideDiagram : this.showDiagram}>{t(showDiagram ? 'edit.hideDiagram' : 'edit.showDiagram')}</button>
                <button type="button" className="button" onClick={() => { stop(); this.props.tryStory(editor.diagram); }}><Icon name="play"/>{t('edit.try')}</button>
                <button type="button" className="button main" disabled={!device.metadata} title={device.metadata ? undefined : t('send.noDevice')} onClick={this.send}><Icon name="send"/>{t('edit.send')}</button>
            </header>
        );
    }

    renderIncomplete() {
        const { t, editor } = this.props;
        const count = Object.keys(verifyDiagram(editor.diagram, key => key)).length;
        return count > 0 && (
            <p className="notice alert incomplete">
                <b>{t('edit.incomplete', { count })}</b>
                <button type="button" className="button small" onClick={() => { if (!this.goToFirstIncomplete()) { this.showDiagram(); } }}>{t('edit.showIncomplete')}</button>
            </p>
        );
    }

    /** Stories without any choice, or with a structure of their own */
    renderWithoutChoice() {
        const { t, editor } = this.props;
        const { diagram } = editor;
        const cover = diagram.getEntryPoint();
        const next = opening(diagram);
        return (
            <div className="columns">
                <main className="panel items">
                    <h2>{t('edit.single')}</h2>
                    {cover && next.kind !== 'missing' && this.renderIncomplete()}
                    {next.kind === 'story' && next.parts.map((part, idx) =>
                        <SoundField key={part.getID()} label={next.parts.length > 1 ? t('edit.storyPart', { number: idx + 1 }) : t('edit.storySound')} stage={part.stage}
                                    onChange={audio => this.change(() => part.setAudio(audio))}/>)}
                    {next.kind === 'missing' && cover && <>
                        <p>{t('edit.nothingYet')}</p>
                        <button type="button" className="button main big" onClick={() => this.change(() => startChoice(diagram, t('edit.storyNumber', { number: 1 })))}>{t('edit.add')}</button>
                    </>}
                    {(!cover || next.kind === 'other' || next.kind === 'back') && <>
                        <p>{t(cover ? 'edit.onlyDiagram' : 'edit.noStart')}</p>
                        <button type="button" className="button main big" onClick={this.showDiagram}>{t('edit.showDiagram')}</button>
                    </>}
                </main>
                {cover && <CoverSheet model={diagram} change={this.change} settle={this.settle} onImage={this.changeCover}/>}
            </div>
        );
    }

    renderChoice() {
        const { t, editor } = this.props;
        const { diagram } = editor;
        const { choices, depth, path, choice } = this.current();
        const { dragged } = this.state;
        const items = itemsOf(choice);
        const selected = typeof this.state.selected === 'number' ? Math.min(this.state.selected, items.length - 1) : this.state.selected;
        const select = each => this.setState({ selected: each });
        const open = index => { stop(); this.setState({ path: [...path, index], selected: 0 }); };
        const parent = depth > 0 ? itemsOf(choices[depth - 1])[path[depth - 1]] : null;
        const questions = [choice.node.questionStage, ...choice.narration.map(node => node.stage)].filter(stage => stage && stage.audio);
        const question = choice.node.questionStage && choice.node.questionStage.audio ? choice.node.questionStage : questions[questions.length - 1];
        // As they would be if the one being dragged was left here
        const order = items.slice();
        if (dragged) {
            order.splice(dragged.to, 0, ...order.splice(dragged.from, 1));
        }
        return (
            <div className="columns">
                <main className="panel items" onDragOver={event => event.preventDefault()} onDrop={this.drop}>
                    <div className="heading">
                        {parent
                            ? <button type="button" className="button round" title={t('edit.up')} aria-label={t('edit.up')} onClick={() => { stop(); this.setState({ path: path.slice(0, -1), selected: path[depth - 1] }); }}><Icon name="back"/></button>
                            : <button type="button" className={`cover ${selected === 'cover' ? 'selected' : ''}`} aria-pressed={selected === 'cover'} onClick={() => select('cover')}>
                                <span className="picture screen"><Picture image={diagram.getEntryPoint().getImage() || diagram.thumbnail} name={diagram.title}/></span>
                                <span>{t('edit.cover')}</span>
                            </button>}
                        <div className="words">
                            <h2>{parent ? nameOf(parent, t) : t('edit.heading')}</h2>
                            <p className="soft">{t('edit.headingHint')}</p>
                        </div>
                        <div className="spacer"/>
                        <div className={`question ${selected === 'question' ? 'selected' : ''}`}>
                            {question && <PlayButton stage={question} label={t('edit.question')} className="dark"/>}
                            <button type="button" className="button" aria-pressed={selected === 'question'} onClick={() => select('question')}>{t(question ? 'edit.question' : 'edit.addQuestion')}</button>
                        </div>
                    </div>
                    {this.renderIncomplete()}
                    <div className="cards">
                        {order.map((item, place) => <ItemCard key={item.out ? item.out.getID() : 'item' + item.index} item={item}
                                                              selected={!dragged && item.index === selected}
                                                              dragged={!!dragged && dragged.from === item.index}
                                                              onSelect={() => select(item.index)}
                                                              onOpen={() => open(item.index)}
                                                              onDragStart={this.startDrag(item.index)}
                                                              onDragEnter={() => dragged && dragged.to !== place && this.setState({ dragged: { ...dragged, to: place } })}
                                                              onDragEnd={() => this.setState({ dragged: null })}/>)}
                        <button type="button" className="card empty" onClick={() => {
                            this.change(() => select(addItem(diagram, choice, t('edit.storyNumber', { number: items.length + 1 }))));
                        }}><span><b aria-hidden="true">+</b>{t('edit.add')}</span></button>
                    </div>
                </main>
                {selected === 'cover' && <CoverSheet model={diagram} change={this.change} settle={this.settle} onImage={this.changeCover}/>}
                {selected === 'question' && <QuestionSheet choice={choice} change={this.change}/>}
                {typeof selected === 'number' && <ItemSheet key={`${path.join()}-${selected}`} model={diagram} choice={choice} items={items} item={items[selected]}
                                                            change={this.change} settle={this.settle} onOpen={open} onSelect={select}/>}
            </div>
        );
    }

    render() {
        const { t, editor } = this.props;
        const { showDiagram, showLeave } = this.state;
        if (!editor.diagram) {
            return null;
        }
        return (
            <div className="editor">
                {showLeave && <Modal id="leave"
                                     title={t('edit.leave.title')}
                                     content={<p>{t(editor.saving === 'noStart' ? 'edit.leave.noStart' : 'edit.leave.failed')}</p>}
                                     buttons={[
                                         { label: t('edit.leave.leave'), onClick: this.props.showLibrary },
                                         { label: t('edit.leave.stay'), onClick: () => this.setState({ showLeave: false }) }
                                     ]}
                                     onClose={() => this.setState({ showLeave: false })}/>}
                {this.renderBar()}
                {showDiagram
                    ? <div className="panel diagram"><PackEditor/></div>
                    : this.current().choice ? this.renderChoice() : this.renderWithoutChoice()}
            </div>
        );
    }
}

StoryEditor.contextType = AppContext;

const mapStateToProps = (state) => ({
    device: state.device,
    editor: state.editor,
    library: state.library
});

const mapDispatchToProps = (dispatch, { t }) => ({
    save: () => dispatch(actionSaveStory(t)),
    setErrors: (errors) => dispatch(setDiagramErrors(errors)),
    showLibrary: () => dispatch(showLibrary()),
    tryStory: (model) => dispatch(actionTry(model, t))
});

export default withTranslation()(connect(mapStateToProps, mapDispatchToProps)(StoryEditor));
