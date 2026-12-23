/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

const MARGIN = 30;
const COLUMN_GAP = 80;
const ROW_GAP = 30;

/*
 * Gives a place to every element of a story: a tree that grows from left to right, where each element
 * is next to the first one that leads to it. Other links, back to a menu or on to the next story, do
 * not move anything. The time it takes is in proportion to the story: a general graph layout never
 * finished on stories that lead to one another.
 *
 * `nodes` have an `id`, a `width` and a `height`; `links` are pairs of identifiers. Resolves to the top
 * left corner of each, by identifier.
 */
export function distribute(nodes, links, startId) {
    const byId = new Map(nodes.map(node => [node.id, node]));
    const next = new Map(nodes.map(node => [node.id, []]));
    links.filter(([from, to]) => byId.has(from) && byId.has(to)).forEach(([from, to]) => next.get(from).push(to));

    // The tree, or several when some elements cannot be reached
    const reached = new Map();
    const order = [];
    const roots = [];
    const targets = new Set(links.map(([, to]) => to));
    const candidates = [startId, ...nodes.filter(node => !targets.has(node.id)).map(node => node.id), ...nodes.map(node => node.id)];
    candidates.filter(id => byId.has(id)).forEach(root => {
        if (reached.has(root)) {
            return;
        }
        reached.set(root, { depth: 0, children: [] });
        roots.push(root);
        const queue = [root];
        for (let i = 0; i < queue.length; i++) {
            const id = queue[i];
            order.push(id);
            next.get(id).filter(child => !reached.has(child)).forEach(child => {
                // The same element may be there twice among the choices
                if (!reached.has(child)) {
                    reached.set(child, { depth: reached.get(id).depth + 1, children: [] });
                    reached.get(id).children.push(child);
                    queue.push(child);
                }
            });
        }
    });

    // The height of each branch, from the leaves up
    const branch = new Map();
    const childrenHeight = id => {
        const children = reached.get(id).children;
        return children.reduce((sum, child) => sum + branch.get(child), 0) + ROW_GAP * Math.max(0, children.length - 1);
    };
    order.slice().reverse().forEach(id => branch.set(id, Math.max(byId.get(id).height, childrenHeight(id))));

    // Each branch has a band of its own, and each depth a column of its own
    const columns = [];
    order.forEach(id => {
        const { depth } = reached.get(id);
        columns[depth] = Math.max(columns[depth] || 0, byId.get(id).width);
    });
    const lefts = [];
    columns.reduce((left, width, depth) => {
        lefts[depth] = left;
        return left + width + COLUMN_GAP;
    }, MARGIN);
    const tops = new Map();
    roots.reduce((top, root) => {
        tops.set(root, top);
        return top + branch.get(root) + ROW_GAP;
    }, MARGIN);
    const places = new Map();
    order.forEach(id => {
        const { depth, children } = reached.get(id);
        // In the middle of its branch when that is short; at its top, where it is seen, when it is not
        places.set(id, { x: lefts[depth], y: tops.get(id) + Math.min((branch.get(id) - byId.get(id).height) / 2, 300) });
        let top = tops.get(id) + (branch.get(id) - childrenHeight(id)) / 2;
        children.forEach(child => {
            tops.set(child, top);
            top += branch.get(child) + ROW_GAP;
        });
    });
    return places;
}
