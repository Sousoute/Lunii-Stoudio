/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import crypto from 'crypto';
import JSZip from 'jszip';

import {readFromArchive} from "./reader";
import {writeToArchive} from "./writer";
import {verifyDiagram} from "./verify";
import {simplifiedSample} from "./sample";

// Not in the browser of the tests
window.crypto = { subtle: { digest: (algorithm, bytes) => Promise.resolve(crypto.createHash('sha1').update(Buffer.from(bytes)).digest().buffer) } };

const t = (key, params) => key.split('.').pop() + (params ? ' ' + Object.values(params).join(' ') : '');

const SOUND = 'data:audio/mpeg;base64,AAAA';

const names = { stage: number => 'Scène ' + number, action: number => 'Choix ' + number };

/** Three scenes: the first leads to the second, and the last two to each other, through choices with a single option. */
const story = () => ({
    format: 'v1', version: 3, title: 'Une histoire',
    stageNodes: [
        { uuid: 'a', name: 'Début', squareOne: true, audio: 'one.mp3', image: null, controlSettings: { wheel: true, ok: true, home: false, pause: false, autoplay: false }, okTransition: { actionNode: 'x', optionIndex: 0 }, homeTransition: null },
        { uuid: 'b', name: 'Fin', audio: 'two.mp3', image: null, controlSettings: { wheel: false, ok: true, home: true, pause: true, autoplay: true }, okTransition: { actionNode: 'y', optionIndex: 0 }, homeTransition: { actionNode: 'y', optionIndex: 0 } },
        { uuid: 'c', name: 'Encore', audio: 'one.mp3', image: null, controlSettings: { wheel: false, ok: true, home: false, pause: true, autoplay: true }, okTransition: { actionNode: 'x', optionIndex: 0 }, homeTransition: null }
    ],
    actionNodes: [{ id: 'x', name: 'Que faire ?', options: ['b'] }, { id: 'y', name: 'Et après ?', options: ['c'] }]
});

const archive = (descriptor, { folder = '', separator = '/', files = { 'one.mp3': 'one', 'two.mp3': 'two' } } = {}) => {
    const zip = new JSZip();
    zip.file(folder + 'story.json', typeof descriptor === 'string' ? descriptor : JSON.stringify(descriptor));
    Object.entries(files).forEach(([name, content]) => zip.file(folder + 'assets' + separator + name, content, { createFolders: false }));
    return zip.generateAsync({ type: 'uint8array' });
};

const read = async (descriptor, options) => readFromArchive(await archive(descriptor, options), names);
const named = (model, name) => model.getNodes().find(node => node.getName() === name);
const errorsOf = (model, name) => (verifyDiagram(model, t)[named(model, name).getID()] || {});

describe('a story opened in the editor', () => {

    beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
    afterEach(() => jest.restoreAllMocks());

    it('tells how far it is, one file at a time', async () => {
        const seen = [];

        await readFromArchive(await archive(story()), { ...names, onProgress: (done, total) => seen.push([done, total]) });

        // The three sounds and the thumbnail
        expect(seen).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
    });

    it('has nothing to repair when nothing is missing', async () => {
        const { model, damaged } = await read(story());

        expect(damaged).toBe(false);
        expect(verifyDiagram(model, t)).toEqual({});
        expect(model.title).toBe('Une histoire');
        expect(model.version).toBe(3);
        expect(model.getLinks()).toHaveLength(6);
        expect(model.getEntryPoint().getName()).toBe('Début');
    });

    it('is the same after it is saved and opened again', async () => {
        const model = simplifiedSample();
        model.getNodes().forEach(node => {
            if (node.setAudio) {
                node.setAudio(SOUND);
            } else {
                node.setQuestionAudio(SOUND);
                node.optionsStages.forEach((stage, idx) => node.setOptionAudio(idx, SOUND));
            }
        });
        const shape = m => m.getNodes().map(node => [node.getType(), node.getName()]).sort();

        const reopened = await readFromArchive(await zipOf(model), names);

        expect(reopened.damaged).toBe(false);
        expect(shape(reopened.model)).toEqual(shape(model));
        expect(reopened.model.getLinks()).toHaveLength(model.getLinks().length);
        expect(verifyDiagram(reopened.model, t)).toEqual({});
    });

    it.each([
        ['in a folder', { folder: 'Mon histoire/' }],
        ['with the separators of Windows', { separator: '\\' }],
        ['in another case', { files: { 'ONE.mp3': 'one', 'Two.MP3': 'two' } }]
    ])('is found %s', async (_, options) => {
        const { model, damaged } = await read(story(), options);
        expect(damaged).toBe(false);
        expect(named(model, 'Fin').getAudio()).toBe('data:audio/mpeg;base64,dHdv');
    });

    it('shows which sound is missing, until another takes its place', async () => {
        const { model, damaged } = await read(story(), { files: { 'one.mp3': 'one', 'two.mp3': '' } });

        expect(damaged).toBe(true);
        expect(Object.keys(verifyDiagram(model, t))).toEqual([named(model, 'Fin').getID()]);
        expect(errorsOf(model, 'Fin')).toEqual({ stageLostAudio: 'lostAudio' });

        named(model, 'Fin').setAudio(SOUND);
        expect(verifyDiagram(model, t)).toEqual({});
    });

    it('keeps the place of a story that is not there', async () => {
        const broken = story();
        broken.actionNodes[0].options = ['b', 'gone', null];

        const { model, damaged } = await read(broken);

        expect(damaged).toBe(true);
        expect(errorsOf(model, 'Que faire ?')).toEqual({ optionsOut_1: 'optionsOut 2', optionsOut_2: 'optionsOut 3' });
    });

    it.each([
        ['leads to a choice that is not there', { actionNode: 'gone', optionIndex: 0 }, 'Début', 'okPort'],
        ['leads to an option that is not there', { actionNode: 'x', optionIndex: 2 }, 'Que faire ?', 'optionsOut_2']
    ])('opens when a scene %s', async (_, okTransition, name, part) => {
        const broken = story();
        broken.stageNodes[0].okTransition = okTransition;

        const { model, damaged } = await read(broken);

        expect(damaged).toBe(true);
        expect(Object.keys(errorsOf(model, name))).toContain(part);
    });

    it('does not follow an absurd option number', async () => {
        const broken = story();
        broken.stageNodes[0].okTransition.optionIndex = 1e9;
        const { model, damaged } = await read(broken);
        expect(damaged).toBe(true);
        expect(named(model, 'Que faire ?').optionsOut.length).toBeLessThan(1000);
    });

    it('starts with its first scene when no start is told, and names what has no name', async () => {
        const bare = story();
        bare.stageNodes.forEach(node => { delete node.name; delete node.squareOne; });
        delete bare.stageNodes[1].controlSettings;
        bare.actionNodes[0].name = 'MISSING_NAME';
        bare.title = 'MISSING_PACK_TITLE';

        const { model } = await readFromArchive(await archive(bare), { ...names, title: 'Titre de la bibliothèque', thumbnail: 'data:image/png;base64,AAAA' });

        expect(model.getNodes().map(node => node.getName()).sort()).toEqual(['Choix 1', 'Et après ?', 'Scène 1', 'Scène 2', 'Scène 3']);
        expect(model.getEntryPoint().getName()).toBe('Scène 1');
        expect(model.title).toBe('Titre de la bibliothèque');
        expect(model.thumbnail).toBe('data:image/png;base64,AAAA');
    });

    it('opens with a story and an option of a menu lost', async () => {
        const model = simplifiedSample();
        const descriptor = JSON.parse(await (await JSZip.loadAsync(await zipOf(model))).file('story.json').async('string'));
        const option = descriptor.stageNodes.find(node => node.type === 'menu.optionstage');
        const lostStory = descriptor.stageNodes.find(node => node.type === 'story');
        descriptor.stageNodes = descriptor.stageNodes.filter(node => node !== option && node !== lostStory);

        const { model: opened, damaged } = await read(descriptor, { files: {} });

        expect(damaged).toBe(true);
        expect(opened.getNodes().map(node => node.getType()).sort()).toEqual(model.getNodes().map(node => node.getType()).sort());
        const messages = Object.values(verifyDiagram(opened, t)).map(Object.keys).reduce((all, keys) => all.concat(keys), []);
        expect(messages).toEqual(expect.arrayContaining(['stageLostAudio', 'option_0_LostAudio']));
    });

    it.each([
        ['is not an archive', () => new Uint8Array([1, 2, 3])],
        ['holds no story', () => new JSZip().file('notes.txt', 'nothing').generateAsync({ type: 'uint8array' })],
        ['holds a cut description', () => archive('{"stageNodes": [')],
        ['holds an empty story', () => archive({ stageNodes: [], actionNodes: [] })]
    ])('is refused, with a reason, when the file %s', async (_, file) => {
        await expect(readFromArchive(await file(), names)).rejects.toMatchObject({ code: 'PACK_UNREADABLE' });
    });
});

/** What the editor saves, in a form that can be read here */
async function zipOf(model) {
    const blob = await writeToArchive(model);
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
    });
}
