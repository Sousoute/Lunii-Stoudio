/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import { connect } from 'react-redux';
import { ToastContainer, toast } from 'react-toastify';
import {createEventBusChannel, CHANNEL_OPEN, CHANNEL_CLOSED} from './services/eventBusChannel';
import { withTranslation } from 'react-i18next';
import marked from 'marked';
import 'react-toastify/dist/ReactToastify.css';
import Switch from "react-switch";

import {AppContext} from './AppContext';
import IssueReportToast from './components/IssueReportToast';
import Modal from './components/Modal';
import StoryEditor from './components/editor/StoryEditor';
import PackLibrary from './components/PackLibrary';
import SendStory from './components/SendStory';
import Backdrop from './components/ui/Backdrop';
import EditorPackViewer from "./components/viewer/EditorPackViewer";
import {
    actionCheckDevice,
    actionDevicePlugged,
    actionRefreshDevice,
    deviceUnplugged,
    actionLoadLibrary,
    showLibrary,
    actionLoadEvergreen,
    actionSaveStory,
    setAnnounceOptOut,
    setAllowEnriched
} from "./actions";
import {quitApplication} from "./services/application";
import {hasUnsavedChanges} from "./utils/unsaved";
import {
    LOCAL_STORAGE_ANNOUNCE_LAST_SHOWN
} from "./utils/storage";



/** Stable id so the channel notice updates in place instead of stacking on every reconnection. */
const CHANNEL_TOAST_ID = 'eventbus-channel';


class App extends React.Component {

    constructor(props) {
        super(props);
        this.sender = React.createRef();
        this.state = {
            // What the screens share (see AppContext)
            context: {
                channel: null,
                send: group => this.sender.current.send(group),
                openSettings: () => this.setState({showSettings: true})
            },
            channel: null,
            channelConnected: null,
            shown: null,
            viewer: null,
            announce: null,
            showSettings: false,
            showQuit: false,
            stopped: false
        };
    }

    componentDidMount() {
        const { t } = this.props;

        // The channel is created and fully wired synchronously. The previous code assigned `onopen`
        // from inside a setState callback, one React tick later; the underlying client fires onopen
        // at most once and only if it is already assigned, so a socket that opened during that tick
        // left the application with no device handlers at all for the lifetime of the page.
        //
        // Derived from the page's own origin rather than relative, unlike the `fetch` calls in
        // `services/`: sockjs-client rejects a URL with no host and no protocol (sockjs.js, "The
        // URL '...' is invalid"), so '/eventbus' would throw at construction. The origin still
        // follows whatever host and port served the page, which is the point.
        console.log("Setting up vert.x event bus channel...");
        const eventBusOrigin = process.env.REACT_APP_EVENTBUS_ORIGIN || window.location.origin;
        const channel = createEventBusChannel(eventBusOrigin + '/eventbus', {
            onStateChange: state => this.onChannelStateChange(state)
        });

        // Subscribing is safe before the socket is open: the channel records the subscription and
        // applies it on every (re)connection.
        channel.subscribe('storyteller.plugged', (error, message) => {
            console.log("Received `storyteller.plugged` event from vert.x event bus.");
            toast.info(t('toasts.device.monitoring.plugged'));
            this.props.onDevicePlugged(message.body);
        });
        channel.subscribe('storyteller.unplugged', (error, message) => {
            console.log("Received `storyteller.unplugged` event from vert.x event bus.");
            toast.info(t('toasts.device.monitoring.unplugged'));
            this.props.onDeviceUnplugged();
        });
        channel.subscribe('storyteller.failure', (error, message) => {
            console.log("Received `storyteller.failure` event from vert.x event bus.");
            toast.error(t('toasts.device.monitoring.failure'));
            this.props.onDeviceUnplugged();
        });

        this.setState({channel, context: {...this.state.context, channel}}, () => {
            // Check whether device is already plugged on startup
            this.props.checkDevice();

            // Load library on startup
            this.props.loadLibrary();

            // Load evergeen infos on startup
            this.props.loadEvergreen(this.props.settings.announceOptOut);

            this.props.dispatchShowLibrary();
        });

        window.addEventListener('beforeunload', this.keepUnsavedChanges);
        // Present when Lunii Stoudio has a window of its own, see packaging/appimage/window
        if (window.studioWindow) {
            window.studioWindow.onCloseRequested(this.askToQuit);
        }
    }

    /** Reloading or closing the page: the browser, or the window, asks before losing anything. */
    keepUnsavedChanges = (event) => {
        if (!this.state.stopped && hasUnsavedChanges(this.props.editor.diagram)) {
            event.preventDefault();
            event.returnValue = '';
        }
    };

    onChannelStateChange = (state) => {
        const { t } = this.props;
        if (state === CHANNEL_CLOSED) {
            // Say what is actually true: the browser lost its notification channel. Whatever the
            // backend is doing with a transfer is unaffected, and must not be reported as failed.
            console.warn('event bus channel lost; reconnecting');
            this.setState({channelConnected: false});
            toast.warn(t('toasts.channel.lost'), {toastId: CHANNEL_TOAST_ID, autoClose: false});
        } else if (state === CHANNEL_OPEN) {
            if (this.state.channelConnected === false) {
                console.log('event bus channel restored; refreshing device state');
                toast.update(CHANNEL_TOAST_ID, {type: toast.TYPE.SUCCESS, render: t('toasts.channel.restored'), autoClose: 5000});
                // The backend may have published a verdict while the channel was down; those events
                // are not replayed. Re-reading the device is what settles the question.
                this.props.refreshDevice();
            }
            this.setState({channelConnected: true});
        }
    };

    componentWillUnmount() {
        window.removeEventListener('beforeunload', this.keepUnsavedChanges);
        if (this.state.channel) {
            this.state.channel.close();
        }
    }

    componentWillReceiveProps(nextProps, nextContext) {
        if (nextProps.evergreen.announce !== this.props.evergreen.announce && nextProps.evergreen.announce !== null) {
            // Check last announce display time in local storage and compare to announce time
            let announceTime = Date.parse(nextProps.evergreen.announce.date);
            let lastAnnounceShown = localStorage.getItem(LOCAL_STORAGE_ANNOUNCE_LAST_SHOWN) || 0;
            console.log('announce: ' + announceTime);
            console.log('last shown: ' + lastAnnounceShown);
            if (announceTime > lastAnnounceShown) {
                console.log('Announce must be displayed');
                this.setState({announce: nextProps.evergreen.announce.content})
            } else {
                console.log('Announce already displayed');
            }
        }
        this.setState({
            shown: nextProps.ui.shown,
            viewer: nextProps.viewer.show ? <EditorPackViewer/> : null
        });
    }

    dismissAnnounceDialog = () => {
        localStorage.setItem(LOCAL_STORAGE_ANNOUNCE_LAST_SHOWN, Date.now());
        this.setState({announce: null});
    };

    announceOptOut = () => {
        this.props.setAnnounceOptOut(true);
        this.dismissAnnounceDialog();
    };

    dismissSettingsDialog = () => {
        this.setState({showSettings: false});
    };

    askToQuit = async () => {
        this.setState({showSettings: false});
        // What was just changed may not have been saved yet
        if (hasUnsavedChanges(this.props.editor.diagram) && !await this.props.saveStory()) {
            this.setState({showQuit: true});
        } else {
            this.quit();
        }
    };

    dismissQuitDialog = () => {
        this.setState({showQuit: false});
    };

    quit = () => {
        const { t } = this.props;
        this.dismissQuitDialog();
        quitApplication()
            .then(() => {
                // Closed on purpose: nothing to warn about, and nothing to reconnect to
                this.state.channel.close();
                this.setState({stopped: true});
            })
            .catch(e => {
                console.error('failed to quit', e);
                toast.error(<IssueReportToast content={<>{t('toasts.quittingFailed')}</>} error={e} />, { autoClose: false });
            });
    };

    renderSwitch = (checked, onChange) => (
        <Switch onChange={onChange} checked={checked} height={22} width={44} handleDiameter={18} onColor="#7a55b8" offColor="#8f8bb0" uncheckedIcon={false} checkedIcon={false} />
    );

    render() {
        const { t, i18n } = this.props;
        const { busy } = this.props.ui;
        if (this.state.stopped) {
            return (
                <div className="App stopped">
                    <Backdrop/>
                    <h1>{t('dialogs.quit.done')}</h1>
                    {!window.studioWindow && <p>{t('dialogs.quit.closeTab')}</p>}
                </div>
            );
        }
        return (
            <AppContext.Provider value={this.state.context}>
                <Backdrop/>
                <div className="App">
                    <ToastContainer position="bottom-right" hideProgressBar={false}/>
                    {this.state.announce && <Modal id={`announce-dialog`}
                                                   className="announce-dialog"
                                                   title={t('dialogs.announce.title')}
                                                   content={<div dangerouslySetInnerHTML={{__html: marked(this.state.announce)}} ></div>}
                                                   buttons={[
                                                       { label: t('dialogs.announce.optout'), onClick: this.announceOptOut },
                                                       { label: t('dialogs.shared.ok'), onClick: this.dismissAnnounceDialog }
                                                   ]}
                                                   onClose={this.dismissAnnounceDialog}
                    />}
                    {this.state.showSettings && <Modal id={`settings-dialog`}
                                                   title={t('dialogs.settings.title')}
                                                   content={<div className="settings">
                                                       <div className="row" role="group" aria-label={t('dialogs.settings.language')}>
                                                           {[['fr', 'Français'], ['en', 'English']].map(([code, name]) =>
                                                               <button key={code} type="button" lang={code} className={`button ${(i18n.language || '').startsWith(code) ? 'chosen' : ''}`} aria-pressed={(i18n.language || '').startsWith(code)} onClick={() => i18n.changeLanguage(code)}>{name}</button>)}
                                                       </div>
                                                       <label className="setting"><span>{t('dialogs.settings.announces')}</span>{this.renderSwitch(!this.props.settings.announceOptOut, checked => this.props.setAnnounceOptOut(!checked))}</label>
                                                       <label className="setting"><span>{t('dialogs.settings.allowEnriched')}</span>{this.renderSwitch(this.props.settings.allowEnriched, this.props.setAllowEnriched)}</label>
                                                       {this.props.library.metadata && <p className="soft">{t('dialogs.settings.folder')} <span className="path">{this.props.library.metadata.path}</span></p>}
                                                       {this.props.evergreen.version && <p className="soft">{t('dialogs.settings.version', { version: this.props.evergreen.version })}</p>}
                                                   </div>}
                                                   buttons={[
                                                       { label: t('header.buttons.quit'), onClick: this.askToQuit },
                                                       { label: t('dialogs.shared.ok'), onClick: this.dismissSettingsDialog}
                                                   ]}
                                                   onClose={this.dismissSettingsDialog}
                    />}
                    {this.state.showQuit && <Modal id={`quit-dialog`}
                                                   title={t('dialogs.quit.title')}
                                                   content={<p>{t('dialogs.quit.content')}</p>}
                                                   buttons={[
                                                       { label: t('dialogs.quit.quit'), onClick: this.quit},
                                                       { label: t('dialogs.quit.cancel'), onClick: this.dismissQuitDialog}
                                                   ]}
                                                   onClose={this.dismissQuitDialog}
                    />}
                    <SendStory ref={this.sender}/>
                    {this.state.viewer}
                    {busy && <div className="dialog-veil busy" role="status">
                        <div className="dialog">
                            <p>{busy.label}</p>
                            <div className={`gauge ${busy.total ? '' : 'unknown'}`}><div style={busy.total ? { width: `${100 * busy.done / busy.total}%` } : {}}/></div>
                            <p className="soft">{busy.total ? t('busy.progress', { done: busy.done, total: busy.total }) : '\u00a0'}</p>
                        </div>
                    </div>}
                    {this.state.shown === 'library' && <PackLibrary/>}
                    {this.state.shown === 'editor' && <StoryEditor/>}
                </div>
            </AppContext.Provider>
        );
    }
}

const mapStateToProps = (state, ownProps) => ({
    editor: state.editor,
    evergreen: state.evergreen,
    library: state.library,
    settings: state.settings,
    ui: state.ui,
    viewer: state.viewer
});

const mapDispatchToProps = (dispatch, ownProps) => ({
    checkDevice: () => dispatch(actionCheckDevice(ownProps.t)),
    onDevicePlugged: (metadata) => dispatch(actionDevicePlugged(metadata, ownProps.t)),
    onDeviceUnplugged: () => dispatch(deviceUnplugged()),
    refreshDevice: () => dispatch(actionRefreshDevice(ownProps.t)),
    loadLibrary: () => dispatch(actionLoadLibrary(ownProps.t)),
    saveStory: () => dispatch(actionSaveStory(ownProps.t)),
    dispatchShowLibrary: () => dispatch(showLibrary()),
    loadEvergreen: (announceOptOut) => dispatch(actionLoadEvergreen(announceOptOut, ownProps.t)),
    setAnnounceOptOut: (announceOptOut) => dispatch(setAnnounceOptOut(announceOptOut)),
    setAllowEnriched: (allowEnriched) => dispatch(setAllowEnriched(allowEnriched))
});

export default withTranslation()(
    connect(
        mapStateToProps,
        mapDispatchToProps
    )(App)
)
