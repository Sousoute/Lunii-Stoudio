/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import ActionNodeModel from "../components/diagram/models/ActionNodeModel";
import CoverNodeModel from "../components/diagram/models/CoverNodeModel";
import MenuNodeModel from "../components/diagram/models/MenuNodeModel";
import PackDiagramModel from "../components/diagram/models/PackDiagramModel";
import StageNodeModel from "../components/diagram/models/StageNodeModel";
import StoryNodeModel from "../components/diagram/models/StoryNodeModel";

/*
 * A story the way a child goes through it, on top of the diagram it is made of.
 *
 * What a child meets is a choice: images one after the other, each with its title said aloud, and
 * behind each of them a story, or another choice. Diagrams say this in two ways, with a `menu` or with
 * scenes and actions, and stories copied from a device only have the latter. This reads both, and
 * changes each in its own terms: nothing is converted, and what it does not understand is left alone
 * for the diagram to show.
 *
 * Nothing here is kept: a choice and its items are read again from the diagram after every change.
 */

const first = links => Object.values(links)[0];
const targetOf = port => {
    const link = port && first(port.getLinks());
    return (link && link.getForwardTargetPort()) || null;
};
const isAction = node => node instanceof ActionNodeModel;
const isMenu = node => node instanceof MenuNodeModel;
const isStory = node => node instanceof StoryNodeModel;

/** A scene that waits for the child, which makes it one of the images of a choice */
const waits = node => {
    const controls = node && node.getControls && node.getControls();
    return !!controls && (controls.wheel || (controls.ok && !controls.autoplay));
};

/** The scene, story or choice that is behind an incoming port */
function arrival(entry) {
    const node = entry && entry.getParent();
    if (!isAction(node) || entry === node.randomOptionIn) {
        return node || null;
    }
    const scene = targetOf(node.optionsOut[node.optionsIn.indexOf(entry)]);
    return scene ? scene.getParent() : node;
}

/*
 * What follows an outgoing port:
 *   missing  nothing does
 *   story    `parts`, the scenes that are listened to one after the other, and `then`, the choice
 *            that comes after them, if there is one that was not seen before
 *   choice   `choice`
 *   back     somewhere the child has already been
 *   other    something only the diagram can show
 *
 * `seen` are the nodes on the way here, and `isOther` tells the stories of the other items: when a story
 * leads to one of these, it is not a part of it.
 */
function follow(out, seen, isOther = () => false) {
    const entry = targetOf(out);
    if (!entry) {
        return { kind: 'missing' };
    }
    const node = entry.getParent();
    if (seen.has(node)) {
        return { kind: 'back' };
    }
    if (isMenu(node)) {
        return { kind: 'choice', choice: { node, entry, narration: [], size: node.optionsOut.length } };
    }
    let scene = node;
    if (isAction(node)) {
        const scenes = node.optionsOut.map(option => targetOf(option)).map(port => port && port.getParent());
        if (scenes.some(waits)) {
            return { kind: 'choice', choice: { node, entry, narration: [], size: scenes.length } };
        }
        if (entry === node.randomOptionIn && scenes.length > 1) {
            return { kind: 'other' };
        }
        scene = scenes[Math.max(0, node.optionsIn.indexOf(entry))];
        if (!scene) {
            return { kind: 'missing' };
        }
    }
    if (seen.has(scene) || isOther(scene)) {
        return { kind: 'back' };
    }
    const next = scene.okPort ? follow(scene.okPort, new Set([...seen, node, scene]), isOther) : { kind: 'missing' };
    // A question, or what introduces it. A story can be paused: these cannot.
    if (next.kind === 'choice' && !isStory(scene) && !scene.getControls().pause) {
        return { kind: 'choice', choice: { ...next.choice, entry, narration: [scene, ...next.choice.narration] } };
    }
    return {
        kind: 'story',
        parts: [scene, ...(next.kind === 'story' ? next.parts : [])],
        then: next.kind === 'choice' ? next.choice : (next.kind === 'story' ? next.then : null)
    };
}

/** What the child hears and sees once the story is chosen on the device */
export function opening(model) {
    const cover = model.getEntryPoint();
    return cover ? follow(cover.okPort, new Set([cover])) : { kind: 'missing' };
}

/*
 * The choices on the way to an item, from the first one: `path` holds the index of the item chosen in
 * each. Stops where there is no further choice, which happens when one has just been removed.
 */
export function choicesAlong(model, path) {
    let step = opening(model);
    const choices = [];
    const seen = new Set([model.getEntryPoint()]);
    for (let depth = 0; step.kind === 'choice' || step.then; depth++) {
        const choice = { ...(step.kind === 'choice' ? step.choice : step.then), seen: new Set(seen), isFirst: depth === 0 };
        choices.push(choice);
        [choice.node, ...choice.narration].forEach(node => seen.add(node));
        const item = itemsOf(choice)[path[depth]];
        if (!item) {
            break;
        }
        if (item.scene) {
            seen.add(item.scene);
        }
        (item.next.parts || []).forEach(part => seen.add(part));
        step = item.next;
    }
    return choices;
}

/*
 * The items of a choice, in the order the child goes through them. For each, `stage` holds its image
 * and its title said aloud, or is null when even that is missing, and `next` is what it leads to.
 */
export function itemsOf(choice) {
    const { node } = choice;
    const seen = new Set([...choice.seen, node, ...choice.narration]);
    const items = isMenu(node)
        ? node.optionsStages.map((stage, index) => ({ index, stage, scene: null, out: node.optionsOut[index] }))
        : node.optionsOut.map((option, index) => {
            const port = targetOf(option);
            const scene = port ? port.getParent() : null;
            return { index, stage: scene && scene.stage, scene, out: scene && scene.okPort };
        });
    const starts = items.map(item => arrival(targetOf(item.out)));
    const allStarts = new Set(starts);
    return items.map((item, index) => ({
        ...item,
        next: follow(item.out, new Set([...seen, item.scene]), scene => allStarts.has(scene) && scene !== starts[index])
    }));
}

/** The scenes a story is made of, one most of the time */
export const partsOf = item => (item.next.kind === 'story' ? item.next.parts : []);

/** What an item lacks, for someone who listens to it */
export function lacks(item) {
    const lost = (stage, kind) => !!(stage && stage.lost[kind]) && !stage[kind];
    return {
        image: !item.stage || lost(item.stage, 'image') || (!item.stage.image && !item.stage.audio),
        title: lost(item.stage, 'audio'),
        story: item.next.kind === 'missing' || partsOf(item).some(part => !part.getAudio() && !part.getImage())
            || partsOf(item).some(part => lost(part.stage, 'audio'))
    };
}

/** The way to the first item that lacks something: the index of the item in each choice, or nothing */
export function firstIncomplete(model) {
    const visited = new Set();
    const search = path => {
        const choices = choicesAlong(model, path);
        const choice = choices[path.length];
        if (!choice || visited.has(choice.node)) {
            return null;
        }
        visited.add(choice.node);
        const items = itemsOf(choice);
        const incomplete = items.find(item => Object.values(lacks(item)).some(lack => lack));
        if (incomplete) {
            return [...path, incomplete.index];
        }
        return items.filter(item => item.next.kind === 'choice' || item.next.then)
            .reduce((found, item) => found || search([...path, item.index]), null);
    };
    return search([]);
}

/*
 * Where the child goes when a story ends: `choice`, back to the images it was chosen from; `start`, to
 * the first ones; `next`, on to the story of the next item; `more`, to a choice that only comes then;
 * `other`, somewhere else; or `nothing`.
 */
export function afterStory(model, choice, item, items = itemsOf(choice)) {
    const last = partsOf(item).slice(-1)[0];
    const start = choice.isFirst ? 'choice' : 'start';
    if (!last) {
        return null;
    }
    if (item.next.then) {
        return 'more';
    }
    if (isStory(last) && !last.customOkTransition) {
        return start;
    }
    const entry = targetOf(last.okPort);
    if (!entry) {
        return isStory(last) ? start : 'nothing';
    }
    const place = arrival(entry);
    const following = items[item.index + 1];
    if (following && place && place === arrival(targetOf(following.out))) {
        return 'next';
    }
    if ([choice.node, ...choice.narration].some(node => node === place || node === entry.getParent())) {
        return 'choice';
    }
    // One of the images of the choice, which some stories go back to directly
    if (items.some(each => each.scene && each.scene === place)) {
        return 'choice';
    }
    const beginning = targetOf(model.getEntryPoint().okPort);
    return beginning && place === arrival(beginning) ? start : 'other';
}


/* Changes */

function unlink(port) {
    Object.values(port.getLinks()).forEach(link => link.remove());
}

function relink(model, from, to) {
    unlink(from);
    model.addLink(from.link(to));
}

function discard(node) {
    Object.values(node.getPorts()).forEach(unlink);
    node.remove();
}

/** In the diagram, to the right of a node and below everything */
function placeAfter(model, node, previous) {
    const bottom = Math.max(...model.getNodes().map(each => each.getY() + (each.height || 200)));
    node.setPosition(previous.getX() + (previous.width || 250) + 80, bottom + 30);
    model.addNode(node);
}

/** The nodes that can be reached, without going through one port */
function reachable(model, without) {
    const reached = new Set([model.getEntryPoint()]);
    const queue = [...reached];
    for (let i = 0; i < queue.length; i++) {
        Object.values(queue[i].getPorts())
            .filter(port => !port.inbound && port !== without)
            .map(targetOf)
            .forEach(port => {
                const node = port && port.getParent();
                if (node && !reached.has(node)) {
                    reached.add(node);
                    queue.push(node);
                }
            });
    }
    return reached;
}

/** What only exists because of this port, and goes away with it */
function behind(model, port) {
    const without = reachable(model, port);
    return new Set([...reachable(model)].filter(node => !without.has(node)));
}

/*
 * Applies a change to the order of a choice. "Go on to the next one" is about a place, not about a
 * story: the stories that did still go on to the next one afterwards, whichever that is.
 */
function keepingSequence(model, choice, change) {
    const before = itemsOf(choice);
    const sequence = before
        .filter(item => afterStory(model, choice, item, before) === 'next')
        .map(item => partsOf(item).slice(-1)[0]);
    sequence.forEach(last => unlink(last.okPort));
    // The way in is a place too, when it is one of the images
    const { node } = choice;
    const place = isAction(node) ? node.optionsIn.indexOf(choice.entry) : -1;
    change();
    if (place >= 0) {
        choice = { ...choice, entry: node.optionsIn[Math.min(place, node.optionsIn.length - 1)] };
    }
    sequence.forEach(last => {
        const items = itemsOf(choice);
        const item = items.find(each => partsOf(each).slice(-1)[0] === last);
        if (item) {
            setAfterStory(model, choice, item, canGoOn(items, item) ? 'next' : 'choice');
        }
    });
}

/** Whether there is a story after this one to go on to */
export function canGoOn(items, item) {
    const following = items[item.index + 1];
    return !!following && following.next.kind !== 'missing' && !!targetOf(following.out);
}

export function setAfterStory(model, choice, item, destination) {
    const last = partsOf(item).slice(-1)[0];
    const beginning = model.getEntryPoint().okPort;
    if (isStory(last)) {
        // Going back to the first choice is what these do by themselves
        const isDefault = destination === 'start' || (destination === 'choice' && choice.isFirst);
        last.setCustomOkTransition(!isDefault);
        if (isDefault) {
            return;
        }
    } else if (!last.okPort) {
        last.setControl('autoplay', true);
    }
    const target = {
        choice: () => choice.entry,
        start: () => targetOf(beginning),
        next: () => targetOf(itemsOf(choice)[item.index + 1].out)
    }[destination]();
    relink(model, last.okPort, target);
}

/** Gives an item without any image or title the place for them */
function ensureStage(model, choice, item) {
    if (item.stage) {
        return item;
    }
    const { node } = choice;
    const sibling = itemsOf(choice).map(each => each.scene).find(scene => scene);
    const scene = new StageNodeModel({ name: `${item.index + 1}` });
    ['wheel', 'ok', 'home'].forEach(control => scene.setControl(control, control === 'home' && sibling ? sibling.getControls().home : true));
    placeAfter(model, scene, node);
    relink(model, node.optionsOut[item.index], scene.fromPort);
    const home = sibling && targetOf(sibling.homePort);
    if (home && scene.homePort) {
        relink(model, scene.homePort, home);
    }
    return itemsOf(choice)[item.index];
}

/** What led to something that was missing, and now leads nowhere from nowhere */
function discardUnused(model) {
    model.getNodes()
        .filter(node => isAction(node) && Object.values(node.getPorts()).every(port => !targetOf(port)))
        .forEach(discard);
}

/** Puts a story, or a choice, behind an item: what was there and leads nowhere else is discarded */
function putBehind(model, choice, item, node) {
    if (!item.out) {
        // An image that could not be chosen
        item.scene.setControl('ok', true);
        item = itemsOf(choice)[item.index];
    }
    behind(model, item.out).forEach(discard);
    placeAfter(model, node, item.scene || choice.node);
    relink(model, item.out, node.fromPort);
    discardUnused(model);
}

/** An item without a story gets one, which has no sound yet. Returns the item as it now is. */
export function ensureStory(model, choice, item) {
    item = ensureStage(model, choice, item);
    if (partsOf(item).length === 0) {
        const siblings = itemsOf(choice);
        const goesBackHere = siblings.some(each => afterStory(model, choice, each, siblings) === 'choice');
        putBehind(model, choice, item, new StoryNodeModel({ name: item.stage.name }));
        item = itemsOf(choice)[item.index];
        if (goesBackHere) {
            setAfterStory(model, choice, item, 'choice');
        }
    }
    return itemsOf(choice)[item.index];
}

/** Returns the index of the new item, last */
export function addItem(model, choice, name) {
    const { node } = choice;
    const index = itemsOf(choice).length;
    node.addOption();
    if (isMenu(node)) {
        node.setOptionName(index, name);
    } else {
        ensureStage(model, choice, itemsOf(choice)[index]).stage.name = name;
    }
    ensureStory(model, choice, itemsOf(choice)[index]);
    return index;
}

/** Behind an item, a choice instead of a story, with a first item to fill in */
export function turnIntoChoice(model, choice, item, name) {
    item = ensureStage(model, choice, item);
    const menu = new MenuNodeModel({ name: item.stage.name });
    menu.addOption();
    menu.setOptionName(0, name);
    putBehind(model, choice, item, menu);
    const story = new StoryNodeModel({ name });
    placeAfter(model, story, menu);
    relink(model, menu.optionsOut[0], story.fromPort);
}

/** A choice keeps one item at least */
export function removeItem(model, choice, index) {
    const { node } = choice;
    keepingSequence(model, choice, () => {
        const doomed = behind(model, node.optionsOut[index]);
        const arriving = isAction(node)
            ? Object.values(node.optionsIn[index].getLinks()).map(link => link.getForwardSourcePort()).filter(port => !doomed.has(port.getParent()))
            : [];
        node.removeOption(index);
        doomed.forEach(discard);
        arriving.forEach(port => relink(model, port, node.optionsIn[Math.min(index, node.optionsIn.length - 1)]));
    });
}

export function moveItem(model, choice, from, to) {
    const { node } = choice;
    const move = list => list.splice(to, 0, ...list.splice(from, 1));
    keepingSequence(model, choice, () => {
        if (isMenu(node)) {
            move(node.optionsStages);
            move(node.optionsOut);
            return;
        }
        // What leads to an image follows it when it comes from its own story. The rest leads to a place,
        // the first one most of the time.
        const toPlaces = node.optionsIn.map((port, index) => {
            const links = Object.values(port.getLinks());
            const own = links.length > 0 ? behind(model, node.optionsOut[index]) : new Set();
            return links.map(link => link.getForwardSourcePort()).filter(source => !own.has(source.getParent()));
        });
        move(node.optionsIn);
        move(node.optionsOut);
        toPlaces.forEach((sources, index) => sources.forEach(source => relink(model, source, node.optionsIn[index])));
    });
}

/** Names an item, and its story: this is what an error message calls it */
export function renameItem(item, name) {
    item.stage.name = name;
    if (partsOf(item).length === 1) {
        partsOf(item)[0].setName(name);
    }
}

/** A new story: a cover, and a choice with a first item to fill in */
export function newStory(title, itemName) {
    const model = new PackDiagramModel(title);
    const cover = new CoverNodeModel({ name: title });
    cover.setPosition(50, 150);
    model.addNode(cover);
    startChoice(model, itemName);
    return model;
}

/** For a cover that leads nowhere: a choice, with a first item to fill in */
export function startChoice(model, name) {
    const cover = model.getEntryPoint();
    if (!cover.okPort) {
        cover.setControl('ok', true);
    }
    const menu = new MenuNodeModel({ name: model.title });
    menu.addOption();
    menu.setOptionName(0, name);
    behind(model, cover.okPort).forEach(discard);
    placeAfter(model, menu, cover);
    relink(model, cover.okPort, menu.fromPort);
    const story = new StoryNodeModel({ name });
    placeAfter(model, story, menu);
    relink(model, menu.optionsOut[0], story.fromPort);
    discardUnused(model);
}
