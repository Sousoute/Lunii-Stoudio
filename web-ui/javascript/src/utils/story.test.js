/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import crypto from 'crypto';
import JSZip from 'jszip';

import {addItem, afterStory, canGoOn, choicesAlong, ensureStory, firstIncomplete, itemsOf, lacks, moveItem, newStory, opening, partsOf, removeItem, renameItem, setAfterStory, turnIntoChoice} from "./story";
import {remember} from "./history";
import {readFromArchive} from "./reader";
import {writeToArchive} from "./writer";
import {verifyDiagram} from "./verify";
import {simplifiedSample} from "./sample";
import {describe as describeStory} from "./unsaved";

// Not in the browser of the tests
window.crypto = { subtle: { digest: (algorithm, bytes) => Promise.resolve(crypto.createHash('sha1').update(Buffer.from(bytes)).digest().buffer) } };

const t = key => key;
const SOUND = 'data:audio/mpeg;base64,AAAA';
const IMAGE = 'data:image/png;base64,AAAA';

const scene = (uuid, controls, ok, extra = {}) => ({
    uuid, name: uuid, image: null, audio: 'a.mp3', okTransition: ok ? { actionNode: ok[0], optionIndex: ok[1] } : null, homeTransition: null,
    controlSettings: { wheel: false, ok: false, home: false, pause: false, autoplay: false, ...controls }, ...extra
});
const image = (uuid, ok) => scene(uuid, { wheel: true, ok: true, home: true }, ok, { image: 'i.png' });
const story = (uuid, ok) => scene(uuid, { home: true, pause: true, autoplay: true }, ok);

/** As copied from a device: scenes and actions only. Three stories; `ends` says where each leads. */
const fromDevice = (ends = [['pick', 0], ['pick', 1], ['pick', 2]]) => ({
    format: 'v1', version: 1, title: 'Trois histoires',
    stageNodes: [
        { ...scene('cover', { wheel: true, ok: true }, ['ask', 0], { image: 'i.png' }), squareOne: true },
        scene('question', { autoplay: true }, ['pick', 0]),
        ...[1, 2, 3].map(n => image('image' + n, ['tell' + n, 0])),
        ...[1, 2, 3].map(n => story('story' + n, ends[n - 1]))
    ],
    actionNodes: [
        { id: 'ask', options: ['question'] },
        { id: 'pick', options: ['image1', 'image2', 'image3'] },
        ...[1, 2, 3].map(n => ({ id: 'tell' + n, options: ['story' + n] }))
    ]
});

const open = async (descriptor, files = { 'a.mp3': 'a', 'i.png': 'i' }) => {
    const zip = new JSZip();
    zip.file('story.json', JSON.stringify(descriptor));
    Object.entries(files).forEach(([name, content]) => zip.file('assets/' + name, content));
    return (await readFromArchive(await zip.generateAsync({ type: 'uint8array' }))).model;
};
const reopen = async model => {
    const zip = await writeToArchive(model);
    const bytes = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.readAsArrayBuffer(zip);
    });
    return readFromArchive(bytes);
};

const choiceOf = (model, path = []) => choicesAlong(model, path)[path.length];
const names = (model, path) => itemsOf(choiceOf(model, path)).map(item => item.stage && item.stage.name);
const stories = (model, path) => itemsOf(choiceOf(model, path)).map(item => partsOf(item).map(part => part.getName()).join('+'));
const ends = (model, path) => { const choice = choiceOf(model, path); const items = itemsOf(choice); return items.map(item => afterStory(model, choice, item, items)); };
/** Listens to the story, up to the choice, then turns the wheel: what the child sees first, and next */
const played = model => {
    let [place, action] = model.getEntryPoint().onOk(model);
    while (place.getControls().autoplay) {
        [place, action] = place.onOk(model);
    }
    const seen = [place.stage.name];
    while (true) {
        [place, action] = action.node.onWheelRight(action.index, model);
        if (place.stage.name === seen[0]) {
            return seen;
        }
        seen.push(place.stage.name);
    }
};

describe('a story the way a child goes through it', () => {

    beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
    afterEach(() => jest.restoreAllMocks());

    it('is read from menus', () => {
        const model = simplifiedSample();

        expect(names(model)).toEqual(['Alice', 'Bob']);
        expect(itemsOf(choiceOf(model)).map(item => item.next.kind)).toEqual(['choice', 'choice']);
        expect(names(model, [0])).toEqual(['Jungle (Alice)', 'City (Alice)']);
        expect(stories(model, [0])).toEqual(['Story: Alice + Jungle', 'Story: Alice + City']);
        expect(ends(model, [0])).toEqual(['start', 'start']);
        expect(choicesAlong(model, [0, 1])).toHaveLength(2);
        expect(choicesAlong(model, [7])).toHaveLength(1);
        expect(firstIncomplete(model)).toBe(null);
    });

    it('is read from scenes and actions, whatever the stories go back to', async () => {
        const model = await open(fromDevice([['pick', 0], ['ask', 0], ['pick', 2]]));
        const choice = choiceOf(model);

        expect(choice.narration.map(node => node.getName())).toEqual(['question']);
        expect(names(model)).toEqual(['image1', 'image2', 'image3']);
        expect(stories(model)).toEqual(['story1', 'story2', 'story3']);
        expect(ends(model)).toEqual(['choice', 'choice', 'choice']);
        expect(canGoOn(itemsOf(choice), itemsOf(choice)[2])).toBe(false);
    });

    it('does not take the next story for the end of the previous one', async () => {
        const model = await open(fromDevice([['tell2', 0], ['tell3', 0], ['pick', 0]]));

        expect(stories(model)).toEqual(['story1', 'story2', 'story3']);
        expect(ends(model)).toEqual(['next', 'next', 'choice']);
    });

    it('may have a story in several parts, or without an end', async () => {
        const descriptor = fromDevice([['more', 0], null, ['pick', 0]]);
        descriptor.stageNodes.push(story('part2', ['pick', 0]));
        descriptor.actionNodes.push({ id: 'more', options: ['part2'] });
        const model = await open(descriptor);

        expect(stories(model)).toEqual(['story1+part2', 'story2', 'story3']);
        expect(ends(model)).toEqual(['choice', 'nothing', 'choice']);
    });

    it('may ask something once a story is over', async () => {
        const descriptor = fromDevice([['again', 0], ['pick', 0], ['pick', 0]]);
        descriptor.stageNodes.push(image('yes', ['pick', 0]), image('no', ['tell2', 0]));
        descriptor.actionNodes.push({ id: 'again', options: ['yes', 'no'] });
        const model = await open(descriptor);

        expect(ends(model)[0]).toBe('more');
        expect(names(model, [0])).toEqual(['yes', 'no']);
    });

    it('tells what is missing, and where', async () => {
        const descriptor = fromDevice();
        descriptor.stageNodes = descriptor.stageNodes.filter(node => node.uuid !== 'story2' && node.uuid !== 'image3');
        const model = await open(descriptor);
        const items = itemsOf(choiceOf(model));

        expect(items.map(lacks)).toEqual([
            { image: false, title: false, story: false },
            { image: false, title: false, story: true },
            { image: true, title: false, story: true }
        ]);
        expect(firstIncomplete(model)).toEqual([1]);
        expect(firstIncomplete(await open(fromDevice(), { 'i.png': 'i' }))).toEqual([0]);
    });

    it.each([['menus', async () => simplifiedSample(), [0]], ['scenes', () => open(fromDevice()), []]])('is completed, from %s', async (_, make, path) => {
        const model = await make();
        const index = addItem(model, choiceOf(model, path), 'Encore une');
        const item = () => itemsOf(choiceOf(model, path))[index];

        expect(names(model, path)[index]).toBe('Encore une');
        expect(lacks(item()).story).toBe(true);
        item().stage.image = IMAGE;
        item().stage.audio = SOUND;
        partsOf(item())[0].setAudio(SOUND);

        expect(lacks(item())).toEqual({ image: false, title: false, story: false });
        expect(verifyDiagram(model, t)).toEqual({});
        const reopened = (await reopen(model)).model;
        expect(names(reopened, path)).toEqual(names(model, path));
        expect(stories(reopened, path)).toEqual(stories(model, path));
        expect(ends(reopened, path)).toEqual(ends(model, path));
    });

    it('is repaired where an image and its story are missing', async () => {
        const descriptor = fromDevice();
        descriptor.stageNodes = descriptor.stageNodes.filter(node => node.uuid !== 'story3' && node.uuid !== 'image3');
        const model = await open(descriptor);

        const item = ensureStory(model, choiceOf(model), itemsOf(choiceOf(model))[2]);
        item.stage.image = IMAGE;
        partsOf(item)[0].setAudio(SOUND);
        renameItem(item, 'Trois');

        expect(names(model)).toEqual(['image1', 'image2', 'Trois']);
        expect(stories(model)).toEqual(['story1', 'story2', 'Trois']);
        expect(firstIncomplete(model)).toBe(null);
        expect(verifyDiagram(model, t)).toEqual({});
    });

    it.each([
        ['its own image', [['pick', 0], ['pick', 1], ['pick', 2]]],
        ['the question', [['ask', 0], ['ask', 0], ['ask', 0]]],
        ['the first image', [['pick', 0], ['pick', 0], ['pick', 0]]]
    ])('is put in another order, when stories go back to %s', async (_, destinations) => {
        const model = await open(fromDevice(destinations));
        const nodes = model.getNodes().length;

        moveItem(model, choiceOf(model), 0, 2);

        expect(names(model)).toEqual(['image2', 'image3', 'image1']);
        expect(stories(model)).toEqual(['story2', 'story3', 'story1']);
        expect(ends(model)).toEqual(['choice', 'choice', 'choice']);
        expect(played(model)).toEqual(['image2', 'image3', 'image1']);
        expect(model.getNodes()).toHaveLength(nodes);
        expect(verifyDiagram(model, t)).toEqual({});
    });

    it('goes on to the next story, whichever it is after a change', async () => {
        const model = await open(fromDevice([['tell2', 0], ['tell3', 0], ['pick', 0]]));

        moveItem(model, choiceOf(model), 2, 0);
        expect(stories(model)).toEqual(['story3', 'story1', 'story2']);
        expect(ends(model)).toEqual(['choice', 'next', 'choice']);

        removeItem(model, choiceOf(model), 1);
        expect(stories(model)).toEqual(['story3', 'story2']);
        expect(ends(model)).toEqual(['choice', 'choice']);
        expect(verifyDiagram(model, t)).toEqual({});
    });

    it('loses an item with all that was behind it, and nothing else', async () => {
        const model = await open(fromDevice());

        removeItem(model, choiceOf(model), 0);

        expect(names(model)).toEqual(['image2', 'image3']);
        expect(model.getNodes().map(node => node.getName()).filter(name => /1$/.test(name))).toEqual([]);
        expect(played(model)).toEqual(['image2', 'image3']);
        expect(verifyDiagram(model, t)).toEqual({});

        const sample = simplifiedSample();
        removeItem(sample, choiceOf(sample), 0);
        expect(names(sample)).toEqual(['Bob']);
        expect(sample.getNodes()).toHaveLength(simplifiedSample().getNodes().length - 3);
        removeItem(sample, choiceOf(sample), 0);
        expect(names(sample)).toEqual(['Bob']);
    });

    it('is told where to go when it ends', async () => {
        for (const [model, path] of [[simplifiedSample(), [1]], [await open(fromDevice()), []]]) {
            const change = destination => {
                const choice = choiceOf(model, path);
                setAfterStory(model, choice, itemsOf(choice)[0], destination);
                return ends(model, path)[0];
            };
            expect(change('next')).toBe('next');
            expect(change('choice')).toBe('choice');
            expect(change('start')).toBe(path.length ? 'start' : 'choice');
            expect(verifyDiagram(model, t)).toEqual({});
        }
    });

    it('leaves the menu it comes back to where it was', () => {
        const model = simplifiedSample();
        const choice = choiceOf(model, [1]);
        setAfterStory(model, choice, itemsOf(choice)[0], 'choice');

        const [option] = choice.node.onEnter(null, model)[0].onOk(model);
        // Out of the second menu, and not out of the story
        expect(option.onHome(model)[0].stage.name).toMatch(/questionstage$/);
    });

    it('starts with nothing but a place for each thing', async () => {
        const model = newStory('Mes histoires', 'Histoire 1');
        turnIntoChoice(model, choiceOf(model), itemsOf(choiceOf(model))[0], 'Histoire 1');
        expect(firstIncomplete(model)).toEqual([0]);

        expect(names(model)).toEqual(['Histoire 1']);
        expect(names(model, [0])).toEqual(['Histoire 1']);
        expect(model.getNodes()).toHaveLength(4);
        expect((await reopen(model)).model.title).toBe('Mes histoires');
    });

    it('comes back to what it was', async () => {
        for (const model of [simplifiedSample(), await open(fromDevice([['tell2', 0], ['pick', 0], ['pick', 0]]))]) {
            const before = describeStory(model);
            const seen = [names(model), ends(model)];
            const undo = remember(model);

            const item = itemsOf(choiceOf(model))[0];
            item.stage.image = IMAGE;
            renameItem(item, 'Autre');
            addItem(model, choiceOf(model), 'Encore');
            moveItem(model, choiceOf(model), 0, 1);
            removeItem(model, choiceOf(model), 0);
            removeItem(model, choiceOf(model), 0);
            model.title = 'Autre titre';
            expect(describeStory(model)).not.toBe(before);
            undo();

            expect(JSON.parse(describeStory(model)).map(part => (Array.isArray(part) ? part.map(each => JSON.stringify(each)).sort() : part)))
                .toEqual(JSON.parse(before).map(part => (Array.isArray(part) ? part.map(each => JSON.stringify(each)).sort() : part)));
            expect([names(model), ends(model)]).toEqual(seen);
            // And it can be done again
            removeItem(model, choiceOf(model), 0);
            undo();
            expect(names(model)).toEqual(seen[0]);
            expect(verifyDiagram(model, t)).toEqual({});
        }
    });

    it('is read quickly however long it is', async () => {
        const count = 400;
        const ids = Array.from({ length: count }, (_, idx) => idx + 1);
        const descriptor = {
            ...fromDevice(),
            stageNodes: [
                fromDevice().stageNodes[0], fromDevice().stageNodes[1],
                ...ids.map(n => image('image' + n, ['tell' + n, 0])),
                ...ids.map(n => story('story' + n, n < count ? ['tell' + (n + 1), 0] : ['pick', 0]))
            ],
            actionNodes: [{ id: 'ask', options: ['question'] }, { id: 'pick', options: ids.map(n => 'image' + n) }, ...ids.map(n => ({ id: 'tell' + n, options: ['story' + n] }))]
        };
        const model = await open(descriptor);

        const start = Date.now();
        expect(new Set(stories(model)).size).toBe(count);
        expect(firstIncomplete(model)).toBe(null);
        expect(Date.now() - start).toBeLessThan(1500);
        moveItem(model, choiceOf(model), 0, 10);
        expect(ends(model).filter(end => end === 'next')).toHaveLength(count - 1);
        expect(Date.now() - start).toBeLessThan(5000);
    });

    it('is nothing when it has no start', () => {
        const model = simplifiedSample();
        model.getEntryPoint().remove();
        expect(opening(model)).toEqual({ kind: 'missing' });
        expect(choicesAlong(model, [0])).toEqual([]);
        expect(firstIncomplete(model)).toBe(null);
    });

    it('may end with a story, but not with a question', async () => {
        const single = await open({
            ...fromDevice(), actionNodes: [{ id: 'only', options: ['story1'] }],
            stageNodes: [{ ...scene('cover', { wheel: true, ok: true }, ['only', 0]), squareOne: true }, story('story1', null)]
        });
        expect(opening(single).kind).toBe('story');
        expect(verifyDiagram(single, t)).toEqual({});

        single.getNodes().find(node => node.getName() === 'story1').setControl('pause', false);
        expect(Object.keys(verifyDiagram(single, t))).toHaveLength(1);
    });
});
