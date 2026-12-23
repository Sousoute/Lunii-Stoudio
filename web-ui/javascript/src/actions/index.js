/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import { toast } from 'react-toastify';
import uuidv4 from 'uuid/v4';
import {Mutex, withTimeout} from 'async-mutex';

import IssueReportToast from "../components/IssueReportToast";
import {fetchDeviceInfos, fetchDevicePacks, addFromLibrary, removeFromDevice, reorderPacks, addToLibrary} from '../services/device';
import {SUBSCRIBED} from '../services/eventBusChannel';
import {fetchLibraryInfos, fetchLibraryPacks, editableFromLibrary, uploadToLibrary, convertInLibrary, removeFromLibrary} from '../services/library';
import {fetchEvergreenInfos, fetchEvergreenLatestRelease, fetchEvergreenAnnounce} from '../services/evergreen';
import {generateFilename, isConversionOutput, sortPacks, titleOf} from "../utils/packs";
import {describe, hasUnsavedChanges, markOpened, markSaved} from "../utils/unsaved";
import {failure, LEFTOVERS} from "../utils/failures";
import {readFromArchive} from "../utils/reader";
import {simplifiedSample} from "../utils/sample";
import {newStory} from "../utils/story";
import {writeToArchive} from "../utils/writer";


const mutex = withTimeout(new Mutex(), 100);

export const actionLoadLibrary = (t) => {
    return dispatch => {
        let toastId = toast(t('toasts.library.loading'), { autoClose: false });
        return fetchLibraryInfos()
            .then(metadata => {
                console.log("fetching library packs...");
                return fetchLibraryPacks()
                    .then(packs => {
                        toast.dismiss(toastId);
                        dispatch(setLibrary(metadata, packs));
                    })
                    .catch(e => {
                        console.error('failed to fetch library packs', e);
                        toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.fetchingFailed')}</>} error={e} />, autoClose: false });
                    });
            })
            .catch(e => {
                console.error('failed to fetch library infos', e);
                toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.loadingFailed')}</>} error={e} />, autoClose: false });
            });
    }
};

export const setLibrary = (metadata, packs) => ({
    type: 'SET_LIBRARY',
    metadata,
    packs: sortPacks(packs)
});


export const actionCheckDevice = (t) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
                let toastId = toast(t('toasts.device.checking'), { autoClose: false });
                return fetchDeviceInfos()
                    .then(metadata => {
                        if (metadata && Object.keys(metadata).length > 0 && metadata.plugged) {
                            dispatch(actionDevicePlugged(metadata, t));
                        }
                        // The device is on the screen, or there is none
                        toast.dismiss(toastId);
                    })
                    .catch(e => {
                        console.error('failed to fetch device infos', e);
                        toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.checkingFailed')}</>} error={e} />, autoClose: false });
                    })
                    .finally(() => {
                        // Always release the mutex
                        release();
                    });
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

export const actionDevicePlugged = (metadata, t) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
            dispatch(devicePlugged(metadata));

            console.log("fetching device packs...");
            let toastId = toast(t('toasts.device.fetching'), { autoClose: false });
            return fetchDevicePacks()
                .then(packs => {
                    toast.dismiss(toastId);
                    dispatch(setDevicePacks(packs));
                })
                .catch(e => {
                    console.error('failed to fetch device packs', e);
                    toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.fetchingFailed')}</>} error={e} />, autoClose: false });
                })
                .finally(() => {
                    // Always release the mutex
                    release();
                });
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

export const actionRefreshDevice = (t) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
                return fetchDeviceInfos()
                    .then(metadata => {
                        if (metadata && Object.keys(metadata).length > 0 && metadata.plugged) {
                            return fetchDevicePacks()
                                .then(packs => {
                                    dispatch(devicePlugged(metadata));
                                    dispatch(setDevicePacks(packs));
                                });
                        }
                    })
                    .catch(e => {
                        console.error('failed to refresh device', e);
                        toast(<IssueReportToast content={<>{t('toasts.device.refreshingFailed')}</>} error={e} />, { type: toast.TYPE.ERROR, autoClose: false });
                    })
                    .finally(() => {
                        // Always release the mutex
                        release();
                    });
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

/**
 * Transfers a pack to the device.
 *
 * Resolves to LEFTOVERS, with nothing transferred, when an interrupted transfer left files in the
 * way: it is up to the caller to ask whether to call again with `cleanLeftovers`. With `replace`, the
 * version of the story that is on the device is removed first.
 */
export const actionAddFromLibrary = (uuid, path, format, driver, context, t, { cleanLeftovers = false, replace = false } = {}) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
                // First, make sure the story pack is in the right format.
                if (driver !== format) {
                    console.error('pack format is not compatible with the device');
                    toast.error(t('toasts.device.notCompatible'));
                    // Always release the mutex
                    release();
                } else {
                    // Then start transfer
                    let toastId = toast(t('toasts.device.adding'), { autoClose: false });
                    const transfer = () => addFromLibrary(uuid, path, cleanLeftovers);
                    return (replace ? removeFromDevice(uuid).then(transfer) : transfer())
                        .then(resp => {
                            // From here on the backend has accepted the transfer and is running it.
                            // Nothing that happens to the monitoring channel below changes that, so
                            // no failure reported from this point may claim the transfer failed.
                            const transferId = resp.transferId;
                            const progressAddress = 'storyteller.transfer.' + transferId + '.progress';
                            const doneAddress = 'storyteller.transfer.' + transferId + '.done';
                            console.log('transfer ' + transferId + ': accepted by the backend (add to device)');

                            let released = false;
                            const releaseOnce = () => {
                                if (!released) {
                                    released = true;
                                    release();
                                }
                            };

                            const onProgress = (error, message) => {
                                if (message.body.progress < 1) {
                                    toast.update(toastId, {progress: message.body.progress, autoClose: false});
                                }
                            };
                            const onDone = (error, message) => {
                                console.log('transfer ' + transferId + ': backend reported ' + (message.body.success ? 'success' : 'failure'));
                                // Release the subscriptions so repeated transfers cannot pile up.
                                context.channel.unsubscribe(progressAddress, onProgress);
                                context.channel.unsubscribe(doneAddress, onDone);
                                if (message.body.success) {
                                    toast.update(toastId, {progress: null, type: toast.TYPE.SUCCESS, render: t('toasts.device.added'), autoClose: 5000});
                                    // Refresh device metadata and packs list
                                    dispatch(actionRefreshDevice(t));
                                } else {
                                    toast.update(toastId, {progress: null, type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.addingFailed')}</>} error={failure(message.body)} />, autoClose: false });
                                }
                                releaseOnce();
                            };

                            context.channel.subscribe(progressAddress, onProgress);
                            const doneSubscription = context.channel.subscribe(doneAddress, onDone);

                            if (doneSubscription !== SUBSCRIBED) {
                                // The channel is down, so the outcome cannot be observed. The transfer
                                // is still running on the backend: say that, and do not claim a failure.
                                // The subscription stays recorded, so if the channel comes back before
                                // the backend publishes its verdict, onDone still resolves this toast.
                                console.warn('transfer ' + transferId + ': monitoring channel unavailable, transfer continues on the backend');
                                toast.update(toastId, {progress: null, type: toast.TYPE.WARNING, render: t('toasts.device.trackingLost'), autoClose: false});
                                releaseOnce();
                            }
                        })
                        .catch(e => {
                            // Only a real request failure reaches this point: subscribing can no
                            // longer throw, so a dropped channel never lands here.
                            if (e.code === LEFTOVERS) {
                                // Not a failure yet: there is a way out, and it takes a decision
                                toast.dismiss(toastId);
                                release();
                                return LEFTOVERS;
                            }
                            console.error('failed to add pack to device', e);
                            toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.addingFailed')}</>} error={e} />, autoClose: false });
                            // Always release the mutex
                            release();
                        });
                }
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

export const actionRemoveFromDevice = (uuid, t) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
                let toastId = toast(t('toasts.device.removing'), { autoClose: false });
                return removeFromDevice(uuid)
                    .then(resp => {
                        if (resp.success) {
                            toast.update(toastId, {type: toast.TYPE.SUCCESS, render: t('toasts.device.removed'), autoClose: 5000});
                            // Refresh device metadata and packs list
                            dispatch(actionRefreshDevice(t));
                        } else {
                            toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.removingFailed')}</>} />, autoClose: false });
                        }
                    })
                    .catch(e => {
                        console.error('failed to remove pack from device', e);
                        toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.removingFailed')}</>} error={e} />, autoClose: false });
                    })
                    .finally(() => {
                        // Always release the mutex
                        release();
                    });
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

export const actionReorderOnDevice = (uuids, t) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
                let toastId = toast(t('toasts.device.reordering'), { autoClose: false });
                return reorderPacks(uuids)
                    .then(resp => {
                        if (resp.success) {
                            toast.update(toastId, {type: toast.TYPE.SUCCESS, render: t('toasts.device.reordered'), autoClose: 5000});
                            // Refresh device metadata and packs list
                            dispatch(actionRefreshDevice(t));
                        } else {
                            toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.reorderingFailed')}</>} />, autoClose: false });
                        }
                    })
                    .catch(e => {
                        console.error('failed to reorder packs on device', e);
                        toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.device.reorderingFailed')}</>} error={e} />, autoClose: false });
                    })
                    .finally(() => {
                        // Always release the mutex
                        release();
                    });
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

/** Resolves once the copy is over, to whether it is known to have succeeded. */
export const actionAddToLibrary = (uuid, driver, context, t) => {
    return dispatch => mutex.acquire()
        .then(
            release => {
                let toastId = toast(t('toasts.library.adding'), { autoClose: false });
                return addToLibrary(uuid, driver)
                    .then(resp => new Promise(resolve => {
                        // Same contract as actionAddFromLibrary: past this point the extraction is
                        // running on the backend and the channel's health says nothing about it.
                        const transferId = resp.transferId;
                        const progressAddress = 'storyteller.transfer.' + transferId + '.progress';
                        const doneAddress = 'storyteller.transfer.' + transferId + '.done';
                        console.log('transfer ' + transferId + ': accepted by the backend (add to library)');

                        let released = false;
                        const releaseOnce = () => {
                            if (!released) {
                                released = true;
                                release();
                            }
                        };

                        const onProgress = (error, message) => {
                            if (message.body.progress < 1) {
                                toast.update(toastId, {progress: message.body.progress, autoClose: false});
                            }
                        };
                        const onDone = (error, message) => {
                            console.log('transfer ' + transferId + ': backend reported ' + (message.body.success ? 'success' : 'failure'));
                            context.channel.unsubscribe(progressAddress, onProgress);
                            context.channel.unsubscribe(doneAddress, onDone);
                            if (message.body.success) {
                                toast.update(toastId, {progress: null, type: toast.TYPE.SUCCESS, render: t('toasts.library.added'), autoClose: 5000});
                                // Refresh device metadata and packs list
                                dispatch(actionRefreshLibrary(t));
                            } else {
                                toast.update(toastId, {progress: null, type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.addingFailed')}</>} error={failure(message.body)} />, autoClose: false });
                            }
                            releaseOnce();
                            resolve(message.body.success);
                        };

                        context.channel.subscribe(progressAddress, onProgress);
                        const doneSubscription = context.channel.subscribe(doneAddress, onDone);

                        if (doneSubscription !== SUBSCRIBED) {
                            console.warn('transfer ' + transferId + ': monitoring channel unavailable, extraction continues on the backend');
                            toast.update(toastId, {progress: null, type: toast.TYPE.WARNING, render: t('toasts.library.trackingLost'), autoClose: false});
                            releaseOnce();
                            resolve(false);
                        }
                    }))
                    .catch(e => {
                        console.error('failed to add pack to library', e);
                        toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.addingFailed')}</>} error={e} />, autoClose: false });
                        // Always release the mutex
                        release();
                        return false;
                    });
            },
            e => {
                // Device is busy
                toast.error(t('toasts.device.busy'));
            });
};

export const actionRefreshLibrary = (t) => {
    return dispatch => {
        return fetchLibraryInfos()
            .then(metadata => {
                return fetchLibraryPacks()
                    .then(packs => {
                        dispatch(setLibrary(metadata, packs));
                    });
            })
            .catch(e => {
                console.error('failed to refresh library', e);
                toast(<IssueReportToast content={<>{t('toasts.library.refreshingFailed')}</>} error={e} />, { type: toast.TYPE.ERROR, autoClose: false });
            });
    }
};

/** Opening a story takes the place of the one in the editor. */
const mayReplaceStory = (getState, t) =>
    !hasUnsavedChanges(getState().editor.diagram) || window.confirm(t('dialogs.editor.discard'));

/** `fetchArchive` resolves to the archive. The story is opened even if it is damaged: it is where it can be repaired. */
const openInEditor = (dispatch, fetchArchive, filenameOf, defaults, t, onOpened = () => dispatch(showEditor())) => {
    dispatch(setBusy({ label: t('busy.opening') }));
    return fetchArchive()
        .then(archive => readFromArchive(archive, {
            ...defaults,
            title: defaults.title || t('editor.unnamed.title'),
            stage: number => t('editor.unnamed.stage', { number }),
            action: number => t('editor.unnamed.action', { number }),
            onProgress: (done, total) => dispatch(setBusy({ label: t('busy.opening'), done, total }))
        }))
        .then(({ model }) => {
            // Set loaded model in editor
            dispatch(setEditorDiagram(model, filenameOf(model)));
            dispatch(setBusy(null));
            return onOpened(model);
        })
        .catch(e => {
            console.error('failed to load story pack', e);
            dispatch(setBusy(null));
            toast.error(<IssueReportToast content={<>{t('toasts.editor.loadingFailed')}</>} error={e} />, { autoClose: false });
        });
};

/**
 * Any pack of the library. Saved, an archive takes the place it had. Anything else is left as it was,
 * and the edited story is added next to it, under a name of its own: it must not look like one more
 * conversion of the original, or the original could be sent to the device in its place.
 */
export const actionEditLibraryPack = (pack, t, onOpened) => {
    return (dispatch, getState) => {
        if (mayReplaceStory(getState, t)) {
            const isSource = pack.format === 'archive' && !isConversionOutput(pack);
            const thumbnail = /^data:image\/png;/.test(pack.image || '') ? pack.image : null;
            return openInEditor(dispatch, () => editableFromLibrary(pack.path),
                model => isSource ? pack.path : generateFilename(model), { title: titleOf(pack), thumbnail }, t, onOpened);
        }
    }
};

/** Plays a story the way the device does, from its cover */
export const actionListen = (pack, t) => {
    return dispatch => dispatch(actionEditLibraryPack(pack, t, model => dispatch(actionTry(model, t))));
};

export const actionTry = (model, t) => {
    return dispatch => {
        const cover = model.getEntryPoint();
        if (!cover) {
            toast.error(t('toasts.editor.noEntryPoint'));
            return;
        }
        dispatch(setViewerDiagram(model));
        dispatch(setViewerStage(cover));
        dispatch(setViewerAction({ node: null, index: null }));
        dispatch(showViewer());
    };
};

/** Another story that starts like this one, with an identity of its own: both can be on the same device. */
export const actionDuplicate = (pack, t) => {
    return dispatch => dispatch(actionEditLibraryPack(pack, t, model => {
        model.title = t('home.copyOf', { title: model.title });
        model.getEntryPoint().renewUuid();
        dispatch(setEditorFilename(generateFilename(model)));
        return dispatch(actionSaveStory(t));
    }));
};

/** Hands a story over as a file, to give it or to keep it */
export const actionExport = (pack, t) => {
    return dispatch => {
        dispatch(setBusy({ label: t('busy.exporting') }));
        return editableFromLibrary(pack.path)
            .then(archive => {
                dispatch(setBusy(null));
                const link = document.createElement('a');
                link.href = URL.createObjectURL(archive);
                // eslint-disable-next-line no-control-regex
                link.download = (titleOf(pack) || pack.uuid).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') + '.zip';
                document.body.appendChild(link);
                link.click();
                link.remove();
                // Not before the browser has started to read it
                setTimeout(() => URL.revokeObjectURL(link.href), 60000);
            })
            .catch(e => {
                console.error('failed to export story pack', e);
                dispatch(setBusy(null));
                toast.error(<IssueReportToast content={<>{t('toasts.editor.exportingFailed')}</>} error={e} />, { autoClose: false });
            });
    };
};

export const actionCreatePackInEditor = (title, t) => {
    return (dispatch, getState) => {
        if (!mayReplaceStory(getState, t)) {
            return;
        }
        dispatch(setEditorDiagram(newStory(title || t('editor.unnamed.title'), t('edit.storyNumber', { number: 1 }))));
        dispatch(showEditor());
        // It is there from the start, like any other
        return dispatch(actionSaveStory(t, true));
    }
};

export const actionLoadSampleInEditor = (t) => {
    return (dispatch, getState) => {
        if (!mayReplaceStory(getState, t)) {
            return;
        }
        // Set sample model in editor
        let model = simplifiedSample();
        dispatch(setEditorDiagram(model, generateFilename(model)));
        // Show editor
        dispatch(showEditor());
    }
};

const saveStory = async (dispatch, getState, t, force) => {
    const { diagram, filename } = getState().editor;
    if (!diagram || (!force && !hasUnsavedChanges(diagram))) {
        return true;
    }
    if (!diagram.getEntryPoint()) {
        dispatch(setEditorSaving('noStart'));
        return false;
    }
    dispatch(setEditorSaving('saving'));
    try {
        const description = describe(diagram);
        const path = filename || generateFilename(diagram);
        const archive = await writeToArchive(diagram);
        await uploadToLibrary(diagram.getEntryPoint().getUuid(), path, archive, () => {});
        markSaved(diagram, description);
        if (getState().editor.diagram === diagram) {
            // The next time, it is the same story, whatever its title has become
            dispatch(setEditorFilename(path));
            dispatch(setEditorSaving('saved'));
        }
        await dispatch(actionRefreshLibrary(t));
        return true;
    } catch (e) {
        console.error('failed to save story pack to library', e);
        // Once: it is tried again after each change
        if (getState().editor.saving !== 'failed') {
            toast.error(<IssueReportToast content={<>{t('toasts.editor.savingFailed')}</>} error={e} />, { autoClose: false });
        }
        dispatch(setEditorSaving('failed'));
        return false;
    }
};

let lastSaving = Promise.resolve();

/**
 * Puts the story of the editor in the library, if it has changed. Resolves to whether it is there as it
 * was when this was asked. One at a time, in the order they were asked.
 */
export const actionSaveStory = (t, force = false) => {
    return (dispatch, getState) => {
        lastSaving = lastSaving.then(() => saveStory(dispatch, getState, t, force));
        return lastSaving;
    };
};

/** All the files of a story */
export const actionRemoveStory = (packs, t) => {
    return async dispatch => {
        for (const pack of packs) {
            await dispatch(actionRemoveFromLibrary(pack.path, t));
        }
    };
};

/** Several files, one after the other */
export const actionAddFiles = (files, t) => {
    return async dispatch => {
        for (const file of files) {
            // Its type depends on what is installed on the computer: its name is enough
            if (/\.(zip|pack)$/i.test(file.name)) {
                await dispatch(actionUploadToLibrary(null, file.name, file, t));
            } else {
                toast.error(t('toasts.library.packFileWrongType', { name: file.name }));
            }
        }
    };
};

/** Resolves to whether the pack is in the library. When it is not, the reason has been shown. */
export const actionUploadToLibrary = (uuid, path, packData, t) => {
    return dispatch => {
        let toastId = toast(t('toasts.library.uploading'), { autoClose: false });
        return uploadToLibrary(uuid, path, packData,
            progressEvent => {
                if (progressEvent.lengthComputable) {
                    let progress = (progressEvent.loaded / progressEvent.total);
                    console.log(`Uploaded ${progressEvent.loaded} of ${progressEvent.total}: ${progress}`);
                    toast.update(toastId, {progress: progress, autoClose: false});
                }
            })
            .then(resp => {
                if (resp.success) {
                    toast.update(toastId, {
                        progress: null,
                        type: resp.damaged ? toast.TYPE.WARNING : toast.TYPE.SUCCESS,
                        render: t(resp.damaged ? 'toasts.library.uploadedDamaged' : 'toasts.library.uploaded'),
                        autoClose: resp.damaged ? false : 5000
                    });
                    // Refresh device metadata and packs list
                    dispatch(actionRefreshLibrary(t));
                    return true;
                } else {
                    toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.uploadingFailed')}</>} />, autoClose: false });
                    return false;
                }
            })
            .catch(e => {
                console.error('failed to upload pack to library', e);
                toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.uploadingFailed')}</>} error={e} />, autoClose: false });
                return false;
            });
    }
};

export const actionConvertInLibrary = (uuid, path, format, allowEnriched, context, t) => {
    return dispatch => {
        let toastId = toast(t('toasts.library.converting'), { autoClose: false });
        const transferId = 'conversion-' + uuidv4();
        const address = 'storyteller.transfer.' + transferId + '.progress';
        const onProgress = (error, message) => {
            const { progress } = message.body;
            if (progress < 1) {
                toast.update(toastId, { progress, render: t('toasts.library.convertingProgress', { percent: Math.floor(100 * progress) }), autoClose: false });
            }
        };
        context.channel.subscribe(address, onProgress);
        const release = () => context.channel.unsubscribe(address, onProgress);
        return convertInLibrary(uuid, path, format, allowEnriched, transferId)
            .then(resp => { release(); return resp; }, e => { release(); throw e; })
            .then(resp => {
                if (resp.success) {
                    console.log("Story pack converted. Path is: " + resp.path);
                    toast.update(toastId, {
                        progress: null,
                        type: toast.TYPE.SUCCESS,
                        render: t('toasts.library.converted'),
                        autoClose: 5000
                    });
                    // Refresh device metadata and packs list
                    dispatch(actionRefreshLibrary(t));
                    return resp.path;
                } else {
                    toast.update(toastId, { progress: null, type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.convertingFailed')}</>} />, autoClose: false });
                }
            })
            .catch(e => {
                console.error('failed to convert pack in library', e);
                toast.update(toastId, { progress: null, type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.convertingFailed')}</>} error={e} />, autoClose: false });
            });
    }
};

export const actionRemoveFromLibrary = (path, t) => {
    return dispatch => {
        let toastId = toast(t('toasts.library.removing'), { autoClose: false });
        return removeFromLibrary(path)
            .then(resp => {
                if (resp.success) {
                    toast.update(toastId, {type: toast.TYPE.SUCCESS, render: t('toasts.library.removed'), autoClose: 5000});
                    // Refresh library metadata and packs list
                    dispatch(actionRefreshLibrary(t));
                } else {
                    toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.removingFailed')}</>} />, autoClose: false });
                }
            })
            .catch(e => {
                console.error('failed to remove pack from library', e);
                toast.update(toastId, { type: toast.TYPE.ERROR, render: <IssueReportToast content={<>{t('toasts.library.removingFailed')}</>} error={e} />, autoClose: false });
            });
    }
};

export const actionLoadEvergreen = (announceOptOut, t) => {
    return dispatch => {
        return fetchEvergreenInfos()
            .then(infos => {
                dispatch(setApplicationVersion(infos.version));
                console.log("fetching latest release...");
                return fetchEvergreenLatestRelease()
                    .then(latest => {
                        if (latest.name !== infos.version && Date.parse(latest.published_at) > Date.parse(infos.timestamp)) {
                            toast.success(<><p>{t('toasts.evergreen.fetched.newRelease.label')}</p><p><a href={latest.html_url}>{t('toasts.evergreen.fetched.newRelease.link', { version: latest.name })}</a></p></>, { autoClose: false });
                        }
                        // Check if the user opted-out
                        if (announceOptOut) {
                            console.log("user opted-out of announces. no need to fetch.");
                        } else {
                            console.log("fetching announce...");
                            return fetchEvergreenAnnounce()
                                .then(announce => {
                                    dispatch(setAnnounce(announce));
                                })
                                .catch(e => {
                                    console.error('failed to fetch announce', e);
                                });
                        }
                    })
                    .catch(e => {
                        // Most often there is just no internet connection, which Lunii Stoudio does not need
                        console.error('failed to fetch latest release', e);
                    });
            })
            .catch(e => {
                console.error('failed to fetch current version', e);
                toast.error(<IssueReportToast content={<>{t('toasts.evergreen.loadingFailed')}</>} error={e} />, { autoClose: false });
            });
    }
};

export const devicePlugged = (metadata) => ({
    type: 'DEVICE_PLUGGED',
    metadata
});

export const deviceUnplugged = () => ({
    type: 'DEVICE_UNPLUGGED'
});

export const setDevicePacks = (packs) => ({
    type: 'SET_DEVICE_PACKS',
    packs: packs
});

export const showViewer = () => ({
    type: 'SHOW_VIEWER'
});

export const hideViewer = () => ({
    type: 'HIDE_VIEWER'
});

export const setViewerDiagram = (diagram) => ({
    type: 'SET_VIEWER_DIAGRAM',
    diagram
});

export const setViewerStage = (stage) => ({
    type: 'SET_VIEWER_STAGE',
    stage
});

export const setViewerAction = (action) => ({
    type: 'SET_VIEWER_ACTION',
    action
});

export const setViewerOptions = (options) => ({
    type: 'SET_VIEWER_OPTIONS',
    options
});

export const setEditorDiagram = (diagram, filename = null) => {
    markOpened(diagram);
    return {
        type: 'SET_EDITOR_DIAGRAM',
        diagram,
        filename
    };
};

export const setEditorFilename = (filename = null) => ({
    type: 'SET_EDITOR_FILENAME',
    filename
});

/** Something that takes time and that nothing can be done during: `label`, and `done` out of `total` if known. */
export const setBusy = (busy) => ({
    type: 'SET_BUSY',
    busy
});

/** `saving`, `saved`, `failed`, or `noStart` when the story cannot be saved because it starts nowhere */
export const setEditorSaving = (saving) => ({
    type: 'SET_EDITOR_SAVING',
    saving
});

export const setDiagramErrors= (errors) => ({
    type: 'SET_DIAGRAM_ERRORS',
    errors
});

export const showLibrary = () => ({
    type: 'SHOW_LIBRARY'
});

export const showEditor = () => ({
    type: 'SHOW_EDITOR'
});

export const setApplicationVersion = (version) => ({
    type: 'SET_APPLICATION_VERSION',
    version
});

export const setAnnounce = (announce) => ({
    type: 'SET_ANNOUNCE',
    announce
});

export const setAnnounceOptOut = (announceOptOut) => ({
    type: 'SET_ANNOUNCE_OPTOUT',
    announceOptOut
});

export const setAllowEnriched = (allowEnriched) => ({
    type: 'SET_ALLOW_ENRICHED',
    allowEnriched
});
