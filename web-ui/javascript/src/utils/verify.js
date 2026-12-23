/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

const linksOf = port => Object.values(port.getLinks());

/*
 * What prevents a story from working, by identifier of the node it is about: for each, its errors
 * by the part of the node that shows them.
 */
export function verifyDiagram(model, t) {
    const errors = {};
    const report = (node, key, message) => {
        errors[node.getID()] = { ...errors[node.getID()], [key]: message };
    };

    model.getNodes().forEach(node => {
        // What the story named and did not hold when it was opened, until something takes its place
        const verifyLost = (stage, key, image, audio) => {
            const isLost = kind => !!stage.lost[kind] && !stage[kind];
            if (isLost('audio')) {
                report(node, key + 'LostAudio', audio);
            }
            if (isLost('image')) {
                report(node, key + 'LostImage', image);
            }
            return isLost('audio') || isLost('image');
        };

        if (node.fromPort && linksOf(node.fromPort).length < 1) {
            report(node, 'fromPort', t('editor.verify.errors.fromPort'));
        }

        switch (node.getType()) {
            case 'stage':
            case 'cover':
            case 'story':
                const lost = verifyLost(node.stage, 'stage', t('editor.verify.errors.lostImage'), t('editor.verify.errors.lostAudio'));
                if (!lost && !node.getImage() && !node.getAudio()) {
                    report(node, 'assets', t('editor.verify.errors.assets'));
                }
                // A story may be the end of it: this is how those that hold a single one are made
                const isEnding = node.getType() === 'stage' && node.getControls().pause && !node.getControls().ok;
                if (node.okPort && linksOf(node.okPort).length !== 1 && !isEnding) {
                    report(node, 'okPort', t('editor.verify.errors.okPort'));
                }
                // Without a start, there is nowhere to go back to
                if (!model.getEntryPoint()) {
                    break;
                }
                // OK and HOME transitions cannot link to the same stage node
                if ((node.getControls().ok || node.getControls().autoplay) && node.onOk(model)[0] === node) {
                    report(node, 'okPort', t('editor.verify.errors.invalidOkPort'));
                }
                if (node.getControls().home && node.onHome(model)[0] === node) {
                    report(node, 'homePort', t('editor.verify.errors.invalidHomePort'));
                }
                break;
            case 'action':
                if (node.optionsIn.concat(node.randomOptionIn).every(port => linksOf(port).length === 0)) {
                    report(node, 'optionsIn', t('editor.verify.errors.optionsIn'));
                }
                node.optionsOut.forEach((out, idx) => {
                    if (linksOf(out).length !== 1) {
                        report(node, 'optionsOut_' + idx, t('editor.verify.errors.optionsOut', { index: idx + 1 }));
                    }
                });
                break;
            case 'menu':
                verifyLost(node.questionStage, 'question', t('editor.verify.errors.lostImage'), t('editor.verify.errors.lostQuestionAudio'));
                node.optionsOut.forEach((out, idx) => {
                    if (linksOf(out).length !== 1) {
                        report(node, 'optionsOut_' + idx, t('editor.verify.errors.optionsOut', { index: idx + 1 }));
                    }
                    const lostOption = verifyLost(node.optionsStages[idx], 'option_' + idx + '_',
                        t('editor.verify.errors.lostOptionImage', { index: idx + 1 }), t('editor.verify.errors.lostOptionAudio', { index: idx + 1 }));
                    if (!lostOption && !node.getOptionImage(idx) && !node.getOptionAudio(idx)) {
                        report(node, 'assets_' + idx, t('editor.verify.errors.optionAssets', { index: idx + 1 }));
                    }
                });
                break;
            default:
                break;
        }
    });

    return errors;
}
