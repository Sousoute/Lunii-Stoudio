/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {hasUnsavedChanges, markOpened, markSaved} from "./unsaved";
import {simplifiedSample} from "./sample";
import StoryNodeModel from "../components/diagram/models/StoryNodeModel";

const nodeOfType = (model, type) => model.getNodes().find(node => node.getType() === type);

describe('unsaved work in the editor', () => {

    let model;

    beforeEach(() => {
        model = simplifiedSample();
        markOpened(model);
    });

    it('is not seen in a story that was only opened and looked at', () => {
        model.getNodes()[0].setSelected(true);
        model.setZoomLevel(50);
        model.setOffset(10, 20);

        expect(hasUnsavedChanges(model)).toBe(false);
        expect(hasUnsavedChanges(null)).toBe(false);
    });

    it.each([
        ['the title', m => { m.title = 'Another'; }],
        ['a name', m => nodeOfType(m, 'story').setName('Another')],
        ['a sound', m => nodeOfType(m, 'story').setAudio('data:audio/mpeg;base64,AAAA')],
        ['the name of a choice', m => nodeOfType(m, 'menu').setOptionName(0, 'Another')],
        ['a new choice', m => nodeOfType(m, 'menu').addOption()],
        ['a new story', m => m.addNode(new StoryNodeModel({name: 'Another'}))],
        ['a removed link', m => m.getLinks()[0].remove()],
        ['a moved node', m => m.getNodes()[0].setPosition(1234, 567)]
    ])('is seen in %s, until it is saved', (_, change) => {
        change(model);
        expect(hasUnsavedChanges(model)).toBe(true);

        markOpened(model);
        expect(hasUnsavedChanges(model)).toBe(true);

        markSaved(model);
        expect(hasUnsavedChanges(model)).toBe(false);
    });

    it('is seen when a large sound is replaced by another of the same size', () => {
        const sound = last => 'data:audio/mpeg;base64,' + 'A'.repeat(5000) + last;
        nodeOfType(model, 'story').setAudio(sound('B'));
        markSaved(model);

        nodeOfType(model, 'story').setAudio(sound('C'));

        expect(hasUnsavedChanges(model)).toBe(true);
    });
});
