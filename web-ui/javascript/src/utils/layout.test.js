/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {distribute} from "./layout";

const box = id => ({ id, width: 100, height: 50 });
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('the places given to the elements of a story', () => {

    it('follow the story from left to right, without overlap', () => {
        const nodes = ['cover', 'menu', 'a', 'b', 'end', 'alone'].map(box);
        nodes[1].height = 400;

        const places = distribute(nodes, [['cover', 'menu'], ['menu', 'a'], ['menu', 'b'], ['a', 'end'], ['b', 'end'], ['end', 'menu']], 'cover');

        const placed = nodes.map(node => ({ ...node, ...places.get(node.id) }));
        const x = id => places.get(id).x;
        expect(x('cover')).toBeLessThan(x('menu'));
        expect(x('menu')).toBeLessThan(x('a'));
        expect(x('a')).toBe(x('b'));
        expect(x('b')).toBeLessThan(x('end'));
        placed.forEach((a, i) => placed.slice(i + 1).forEach(b => expect(overlap(a, b)).toBe(false)));
        // (0, 0) stands for "no place yet"
        placed.forEach(node => expect(node.x > 0 && node.y > 0).toBe(true));
    });

    it('are found at once for a thousand stories that lead to one another', () => {
        const nodes = [box('menu')], links = [];
        for (let i = 0; i < 1000; i++) {
            nodes.push(box('title' + i), box('choice' + i), box('story' + i));
            links.push(['menu', 'title' + i], ['title' + i, 'choice' + i], ['choice' + i, 'story' + i],
                ['story' + i, 'choice' + (i + 1) % 1000], ['story' + i, 'menu']);
        }
        const start = Date.now();

        expect(distribute(nodes, links, 'menu').size).toBe(3001);

        expect(Date.now() - start).toBeLessThan(1000);
    });
});
