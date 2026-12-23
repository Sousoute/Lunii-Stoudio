/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * Whether the story in the editor holds work that is saved nowhere.
 *
 * The editor changes its model in place, from many places, so changes are not counted as they happen:
 * what the story is made of is written down when it is opened and when it is saved, and compared when
 * the question comes up.
 */

const saved = new WeakMap();

/** Images and sounds are data URLs of up to several megabytes: their length and ends tell them apart. */
function brief(value) {
    return typeof value === 'string' && value.length > 256
        ? [value.length, value.slice(0, 128), value.slice(-128)]
        : value;
}

function describeNode(node) {
    return [
        node.getType(),
        node.getID(),
        node.getName(),
        node.uuid,
        Math.round(node.getX()),
        Math.round(node.getY()),
        node.squareOne,
        node.defaultOption,
        node.customOkTransition,
        node.customHomeTransition,
        node.disableHome,
        (node.optionsOut || []).length,
        [node.stage, node.questionStage].concat(node.optionsStages || [])
            .filter(stage => stage)
            .map(stage => [stage.name, brief(stage.image), brief(stage.audio), stage.controls])
    ];
}

/** Everything that gets saved, and nothing that does not, such as the selection or the zoom. */
export function describe(model) {
    return JSON.stringify([
        model.title,
        model.version,
        model.description,
        model.nightModeAvailable,
        brief(model.thumbnail),
        model.getNodes().map(describeNode),
        model.getLinks()
            // A link being drawn has no target yet
            .filter(link => link.getSourcePort() && link.getTargetPort())
            .map(link => [link.getSourcePort().getID(), link.getTargetPort().getID()])
    ]);
}

/** `description` is what was saved, when the model may have changed while it was being written. */
export function markSaved(model, description) {
    if (model) {
        saved.set(model, description || describe(model));
    }
}

/** For a story that has just been put in the editor, unless it already was there. */
export function markOpened(model) {
    if (model && !saved.has(model)) {
        markSaved(model);
    }
}

export function hasUnsavedChanges(model) {
    return !!model && saved.has(model) && saved.get(model) !== describe(model);
}
