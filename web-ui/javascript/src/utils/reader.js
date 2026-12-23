/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import * as dagre from 'dagre';
import JSZip from 'jszip';

import StageNodeModel from "../components/diagram/models/StageNodeModel";
import ActionNodeModel from "../components/diagram/models/ActionNodeModel";
import CoverNodeModel from "../components/diagram/models/CoverNodeModel";
import MenuNodeModel from "../components/diagram/models/MenuNodeModel";
import StoryNodeModel from "../components/diagram/models/StoryNodeModel";
import PackDiagramModel from "../components/diagram/models/PackDiagramModel";
import {toDataUrl} from "./dataUrl";


/** More than what any format of the device holds: beyond, it is not a number of choices */
const MAX_OPTIONS = 256;

/*
 * Reads a story into the model of the editor.
 *
 * Whoever opens a story here may well do so because something is wrong with it. So what is missing
 * stops nothing: an image or a sound that is named but not there is remembered as lost (see Stage), a
 * link that leads nowhere is left out, and `damaged` tells that there is something to repair.
 *
 * `defaults` names what the story does not: its `title` and `thumbnail`, and its nodes, from their
 * number, with `stage` and `action`. Stories that come from a device have no names.
 * `defaults.onProgress` is told how many images and sounds were read, and out of how many.
 */
export async function readFromArchive(file, defaults = {}) {
    let archive, json;
    try {
        archive = await openArchive(file);
        json = JSON.parse((await archive.descriptor.async('string')).replace(/^\uFEFF/, ''));
    } catch (e) {
        throw unreadable(e);
    }
    const stages = (json.stageNodes || []).filter(node => node);
    const actions = (json.actionNodes || []).filter(node => node);
    if (stages.length === 0) {
        throw unreadable(new Error('no stage node'));
    }

    const known = (value, placeholder) => value && value !== placeholder ? value : undefined;
    const loadedModel = new PackDiagramModel(
        known(json.title, 'MISSING_PACK_TITLE') || defaults.title,
        json.version || 1,
        json.description || '',
        json.nightModeAvailable || false
    );

    let damaged = false;
    const links = [];
    const assets = [];

    // Async load from asset files
    const load = (fileName, stage, kind, set) => {
        if (fileName) {
            assets.push(() => archive.asset(fileName).then(content => {
                if (content) {
                    set(content);
                } else {
                    stage.lost[kind] = true;
                    damaged = true;
                }
            }));
        }
    };
    const link = (port, target) => {
        if (port && target) {
            links.push(port.link(target));
        } else if (port) {
            damaged = true;
        }
    };
    const place = (node, position) => {
        if (position) {
            node.setPosition(position.x, position.y);
        }
    };

    assets.push(() => archive.thumbnail().then(content => {
        loadedModel.thumbnail = content || defaults.thumbnail || null;
    }));


    // First, load nodes ignoring transitions

    // There is only one cover: another one is a stage like any other
    const cover = stages.find(node => node.type === 'cover');
    const isVirtual = node => node === cover || /^(story|menu)(\.|$)/.test(node.type || '');

    // Actual action nodes
    const actionNodes = new Map();
    actions.filter(node => !isVirtual(node)).forEach((node, idx) => {
        let actionNode = new ActionNodeModel({ name: known(node.name, 'MISSING_NAME') || nameOf(defaults.action, idx) });
        place(actionNode, node.position);
        actionNodes.set(node.id, actionNode);
    });

    // Group 'virtual' action and stage nodes
    const groups = new Map();
    actions.concat(stages).filter(isVirtual).forEach(node => {
        const id = node.groupId || node.uuid || node.id;
        groups.set(id, (groups.get(id) || []).concat(node));
    });

    // Build simplified nodes from 'virtual' nodes. Transitions lead to them through the identifier of
    // their incoming action node.
    const simplifiedNodes = new Map();
    const stories = [];
    const menus = [];
    let coverNode = null;
    groups.forEach((group, groupId) => {
        // Cover node
        if (group[0] === cover) {
            coverNode = new CoverNodeModel({ name: cover.name, uuid: cover.uuid });
            load(cover.image, coverNode.stage, 'image', image => coverNode.setImage(image));
            load(cover.audio, coverNode.stage, 'audio', audio => coverNode.setAudio(audio));
            place(coverNode, cover.position);
            return;
        }
        const named = suffix => group.find(node => node.type === suffix);
        const nameFrom = (stage, action) => (stage && stage.name) || (action && action.name && action.name.replace(/\.[a-z]+$/, ''));
        // Story node
        if (group[0].type.startsWith('story')) {
            const stage = named('story');
            const action = named('story.storyaction');
            const node = new StoryNodeModel({ name: nameFrom(stage, action), uuid: groupId });
            if (stage) {
                if (stage.controlSettings && stage.controlSettings.home === false) {
                    node.setDisableHome(true);
                }
                load(stage.audio, node.stage, 'audio', audio => node.setAudio(audio));
            } else {
                // Its place is there, and it is not
                node.stage.lost.audio = true;
                damaged = true;
            }
            place(node, action && action.position);
            simplifiedNodes.set(action ? action.id : groupId, node);
            stories.push({ node, stage });
        }
        // Menu node
        else {
            const question = named('menu.questionstage');
            const questionAction = named('menu.questionaction');
            const optionsAction = named('menu.optionsaction');
            const node = new MenuNodeModel({ name: nameFrom(question, questionAction), uuid: groupId });
            if (question) {
                load(question.audio, node.questionStage, 'audio', audio => node.setQuestionAudio(audio));
            } else {
                node.questionStage.lost.audio = true;
                damaged = true;
            }
            // Options, including those the menu announces and that are not there
            const found = group.filter(stage => stage.type === 'menu.optionstage');
            const announced = ((optionsAction && optionsAction.options) || []).map(uuid => found.find(stage => stage.uuid === uuid));
            const options = announced.concat(found.filter(stage => announced.indexOf(stage) === -1));
            (options.length > 0 ? options : [undefined]).forEach((option, idx) => {
                node.addOption();
                if (option) {
                    node.setOptionName(idx, option.name || node.getOptionName(idx));
                    load(option.image, node.optionsStages[idx], 'image', image => node.setOptionImage(idx, image));
                    load(option.audio, node.optionsStages[idx], 'audio', audio => node.setOptionAudio(idx, audio));
                } else {
                    node.optionsStages[idx].lost.audio = true;
                    damaged = true;
                }
            });
            // Default option policy
            const defaultOption = question && question.okTransition ? question.okTransition.optionIndex : 0;
            node.setDefaultOption(defaultOption >= -1 && defaultOption < node.optionsStages.length ? defaultOption : 0);
            place(node, questionAction && questionAction.position);
            simplifiedNodes.set(questionAction ? questionAction.id : groupId, node);
            menus.push({ node, options });
        }
    });

    // Actual stage nodes
    const stageNodes = new Map();
    const actualStages = stages.filter(node => !isVirtual(node));
    // A story starts somewhere: with its first scene, unless told otherwise
    const squareOne = cover ? null : (actualStages.find(node => node.squareOne) || actualStages[0]);
    actualStages.forEach((node, idx) => {
        let stageNode = new StageNodeModel({ name: known(node.name, 'MISSING_NAME') || nameOf(defaults.stage, idx), uuid: node.uuid });
        stageNode.setSquareOne(node === squareOne);
        load(node.image, stageNode.stage, 'image', image => stageNode.setImage(image));
        load(node.audio, stageNode.stage, 'audio', audio => stageNode.setAudio(audio));
        const controls = node.controlSettings || { ok: !!node.okTransition, home: !!node.homeTransition };
        ['wheel', 'ok', 'home', 'pause', 'autoplay'].forEach(control => stageNode.setControl(control, controls[control] || false));
        place(stageNode, node.position);
        stageNodes.set(node.uuid, stageNode);
    });


    // Then, add links / transitions between nodes

    // Add options links from actual action nodes to actual stage nodes
    actions.filter(node => !isVirtual(node)).forEach(node => {
        const actionNode = actionNodes.get(node.id);
        (node.options || []).forEach((uuid, idx) => {
            actionNode.addOption();
            const target = stageNodes.get(uuid);
            // Nothing leads to the start of the story, which has no such port
            link(actionNode.optionsOut[idx], target && target.fromPort);
        });
        if (actionNode.optionsOut.length === 0) {
            actionNode.addOption();
            damaged = true;
        }
    });

    const targetOf = transition => {
        // A choice that the list of choices does not have: it is missing, and here is its place
        const actionNode = actionNodes.get(transition.actionNode);
        while (actionNode && actionNode.optionsIn.length <= transition.optionIndex && transition.optionIndex < MAX_OPTIONS) {
            actionNode.addOption();
            damaged = true;
        }
        return getTransitionTarget(transition, actionNodes, simplifiedNodes);
    };

    // Add links from actual stage nodes to actual action nodes or simplified nodes
    actualStages.forEach(node => {
        const stageNode = stageNodes.get(node.uuid);
        // There is no port when the button is disabled: whatever the transition, it is never followed (#100)
        if (node.okTransition) {
            link(stageNode.okPort, targetOf(node.okTransition));
        }
        if (node.homeTransition) {
            link(stageNode.homePort, targetOf(node.homeTransition));
        }
    });

    // Add links from simplified nodes
    if (cover && cover.okTransition) {
        link(coverNode.okPort, targetOf(cover.okTransition));
    }
    menus.forEach(({ node, options }) => options.forEach((option, idx) => {
        if (option && option.okTransition) {
            link(node.optionsOut[idx], targetOf(option.okTransition));
        }
    }));
    // Story node: 'ok' and 'home' transitions if they do not point to the 'first useful node' (default behaviour)
    const start = cover || squareOne;
    const firstUsefulNode = start && start.okTransition ? start.okTransition.actionNode : null;
    stories.filter(({ stage }) => stage).forEach(({ node, stage }) => {
        if (stage.okTransition && stage.okTransition.actionNode !== firstUsefulNode) {
            // Creates OK port
            node.setCustomOkTransition(true);
            link(node.okPort, targetOf(stage.okTransition));
        }
        // Home transition may be disabled
        if (!node.disableHome && stage.homeTransition && stage.homeTransition.actionNode !== firstUsefulNode) {
            // Creates Home port
            node.setCustomHomeTransition(true);
            link(node.homePort, targetOf(stage.homeTransition));
        }
    });


    // Read assets one at a time: all the sounds of a story at once do not fit in memory
    for (let i = 0; i < assets.length; i++) {
        await assets[i]();
        if (defaults.onProgress) {
            defaults.onProgress(i + 1, assets.length);
        }
    }

    stageNodes.forEach(node => loadedModel.addNode(node));
    actionNodes.forEach(node => loadedModel.addNode(node));
    if (coverNode) {
        loadedModel.addNode(coverNode);
    }
    simplifiedNodes.forEach(node => loadedModel.addNode(node));
    links.forEach(each => loadedModel.addLink(each));

    // Auto distribute nodes if positions are missing
    if (loadedModel.getNodes().some(node => node.getX() === 0 && node.getY() === 0)) {
        distributeGraph(loadedModel).forEach(node => {
            let modelNode = loadedModel.getNode(node.id);
            modelNode.setPosition(node.x - node.width / 2, node.y - node.height / 2);
        });
    }

    return { model: loadedModel, damaged };
}

function unreadable(cause) {
    console.error('not a story', cause);
    const error = new Error('Not a story: ' + cause.message);
    error.code = 'PACK_UNREADABLE';
    return error;
}

function nameOf(name, idx) {
    return name ? name(idx + 1) : undefined;
}

/*
 * The files of a story, wherever they are in the archive: people compress the folder instead of its
 * content, some Windows tools separate folders their own way, and macOS adds copies of its own.
 */
async function openArchive(file) {
    const archive = await new JSZip().loadAsync(file);
    const files = new Map();
    Object.values(archive.files)
        .filter(entry => !entry.dir)
        .map(entry => [entry.name.replace(/\\/g, '/').toLowerCase(), entry])
        .filter(([path]) => !path.startsWith('__macosx/'))
        .forEach(([path, entry]) => files.set(path, entry));
    const [descriptor] = Array.from(files.keys())
        .filter(path => /(^|\/)story\.json$/.test(path))
        .sort((a, b) => a.length - b.length);
    if (!descriptor) {
        throw new Error('no story.json');
    }
    const folder = descriptor.slice(0, -'story.json'.length);
    // Nothing, rather than a failure, when a file is missing, empty or damaged
    const read = async path => {
        const entry = files.get(folder + path.toLowerCase());
        try {
            const bytes = entry && await entry.async('uint8array');
            return bytes && bytes.length > 0 ? await toDataUrl(bytes, mimeTypeOf(path)) : null;
        } catch (e) {
            console.error('unreadable file in the archive: ' + path, e);
            return null;
        }
    };
    return {
        descriptor: files.get(descriptor),
        asset: name => read('assets/' + name),
        thumbnail: () => read('thumbnail.png')
    };
}

function mimeTypeOf(assetFileName) {
    let extension = assetFileName.substring(assetFileName.lastIndexOf('.')).toLowerCase();
    switch (extension) {
        case '.bmp':
            return 'image/bmp';
        case '.png':
            return 'image/png';
        case '.jpg':
        case '.jpeg':
            return 'image/jpeg';
        case '.wav':
            return 'audio/x-wav';
        case '.mp3':
            return 'audio/mpeg';
        case '.ogg':
        case '.oga':
            return 'audio/ogg';
        default:
            return 'application/octet-stream';
    }
}

/** The port a transition leads to, or nothing if there is no such place. */
function getTransitionTarget(transition, actionNodes, simplifiedNodes) {
    // Try to find an actual action node
    const actionNode = actionNodes.get(transition.actionNode);
    if (actionNode) {
        return transition.optionIndex === -1 ? actionNode.randomOptionIn : actionNode.optionsIn[transition.optionIndex];
    }
    // Otherwise, target must be a simplified node
    const simplifiedNode = simplifiedNodes.get(transition.actionNode);
    return simplifiedNode && simplifiedNode.fromPort;
}

function nodeSize(node) {
    switch (node.getType()) {
        case 'stage':
            return { width: 185, height: 132 };
        case 'action':
            return { width: 150, height: 77 + 22*node.optionsIn.length };
        case 'cover':
            return { width: 150, height: 132 };
        case 'menu':
            return { width: 250, height: 141 + 74*node.optionsStages.length };
        case 'story':
            return { width: 150, height: 132 };
        default:
            // Unsupported node type
            return {};
    }
}

function distributeGraph(model) {
    let graph = new dagre.graphlib.Graph();
    // Configure graph layout
    graph.setGraph({
        rankdir: 'LR',  // Left-to-right
        marginx: 30,
        marginy: 30
    });
    graph.setDefaultEdgeLabel(() => ({}));

    model.getNodes()
        .forEach(node => {
            graph.setNode(node.getID(), { ...nodeSize(node), id: node.getID() });
        });

    model.getLinks()
        .map(link => {
            return {
                source: link.sourcePort.getNode().getID(),
                target: link.targetPort.getNode().getID()
            }
        })
        .filter(link => link.source && link.target && model.getNode(link.source) && model.getNode(link.target))
        .forEach(link => {
            graph.setEdge(link.source, link.target);
        });

    //auto-distribute
    dagre.layout(graph);
    return graph.nodes().map(node => graph.node(node));
}
