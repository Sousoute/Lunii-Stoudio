/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * A story as it is now, to come back to it later: returns a function that does so.
 *
 * The images and sounds are not copied, only what refers to them, so this costs next to nothing. The
 * story remains the same object, with the same nodes: others hold on to them.
 */
const OWN = ['title', 'version', 'description', 'nightModeAvailable', 'thumbnail'];
const OF_NODES = ['name', 'uuid', 'squareOne', 'defaultOption', 'customOkTransition', 'customHomeTransition', 'disableHome', 'fromPort', 'okPort', 'homePort'];
const LISTS = ['optionsIn', 'optionsOut'];

export function remember(model) {
    const own = OWN.map(key => model[key]);
    const nodes = model.getNodes().map(node => ({
        node,
        x: node.getX(),
        y: node.getY(),
        values: OF_NODES.filter(key => key in node).map(key => [key, node[key]]),
        lists: LISTS.filter(key => node[key]).map(key => [key, [...node[key]]]),
        ports: { ...node.getPorts() },
        stages: [['stage', node.stage], ['questionStage', node.questionStage]].filter(([, stage]) => stage).map(([key, stage]) => [key, stage, stage.clone()]),
        options: node.optionsStages && node.optionsStages.map(stage => [stage, stage.clone()])
    }));
    const links = model.getLinks()
        .filter(link => link.getSourcePort() && link.getTargetPort())
        .map(link => ({ link, source: link.getSourcePort(), target: link.getTargetPort() }));

    return () => {
        OWN.forEach((key, idx) => { model[key] = own[idx]; });
        model.getLinks().forEach(link => link.remove());
        const kept = new Set(nodes.map(({ node }) => node));
        const present = new Set(model.getNodes());
        present.forEach(node => {
            if (!kept.has(node)) {
                node.remove();
            }
        });
        const restore = (stage, copy) => Object.assign(stage, copy.clone());
        nodes.forEach(({ node, x, y, values, lists, ports, stages, options }) => {
            values.forEach(([key, value]) => { node[key] = value; });
            lists.forEach(([key, list]) => { node[key] = [...list]; });
            stages.forEach(([key, stage, copy]) => { node[key] = restore(stage, copy); });
            if (options) {
                node.optionsStages = options.map(([stage, copy]) => restore(stage, copy));
            }
            Object.values(node.getPorts()).filter(port => !ports[port.getName()]).forEach(port => node.removePort(port));
            Object.values(ports).forEach(port => node.addPort(port));
            node.setPosition(x, y);
            if (!present.has(node)) {
                model.addNode(node);
            }
        });
        links.forEach(({ link, source, target }) => {
            // Set again, a port would lose the link instead of getting it back
            link.sourcePort = null;
            link.targetPort = null;
            link.setSourcePort(source);
            link.setTargetPort(target);
            model.addLink(link);
        });
    };
}
