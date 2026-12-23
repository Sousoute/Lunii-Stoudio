/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {connect} from "react-redux";
import { toast } from 'react-toastify';
import {withTranslation} from "react-i18next";

import Icon from '../ui/Icon';
import {hideViewer, setViewerAction, setViewerStage, setViewerOptions} from "../../actions";
import {stop} from "../../utils/player";


/** A story played the way the device does, with its wheel and its buttons */
class EditorPackViewer extends React.Component {

    audio = React.createRef();
    screen = React.createRef();
    shown = null;
    visit = 0;

    componentDidMount() {
        this.opener = document.activeElement;
        this.screen.current.focus();
        stop();
        document.addEventListener('keydown', this.onKey);
    }

    componentWillUnmount() {
        document.removeEventListener('keydown', this.onKey);
        if (this.opener && document.contains(this.opener)) {
            this.opener.focus();
        }
    }

    onWheelLeft = () => {
        const { t } = this.props;
        if (this.props.viewer.action.node) {
            const [stage, action] = this.props.viewer.action.node.onWheelLeft(this.props.viewer.action.index, this.props.viewer.diagram);
            if (stage && action) {
                this.props.setViewerStage(stage);
                this.props.setViewerAction(action);
            } else {
                toast.error(t('toasts.viewer.missingPrev'));
            }
        }
    };

    onWheelRight = () => {
        const { t } = this.props;
        if (this.props.viewer.action.node) {
            const [stage, action] = this.props.viewer.action.node.onWheelRight(this.props.viewer.action.index, this.props.viewer.diagram);
            if (stage && action) {
                this.props.setViewerStage(stage);
                this.props.setViewerAction(action);
            } else {
                toast.error(t('toasts.viewer.missingNext'));
            }
        }
    };

    onOk = () => {
        const { t } = this.props;
        const [stage, action] = this.props.viewer.stage.onOk(this.props.viewer.diagram);
        if (stage && action) {
            if (stage === this.props.viewer.stage) {
                toast.error(t('toasts.viewer.invalidOk'));
            } else {
                this.props.setViewerStage(stage);
                this.props.setViewerAction(action);
            }
        } else if (this.props.viewer.stage.getControls().pause) {
            toast.info(t('toasts.viewer.end'));
        } else {
            toast.error(t('toasts.viewer.missingOk'));
        }
    };

    onHome = () => {
        const { t } = this.props;
        const [stage, action] = this.props.viewer.stage.onHome(this.props.viewer.diagram);
        if (stage && action) {
            if (stage === this.props.viewer.stage) {
                toast.error(t('toasts.viewer.invalidHome'));
            } else {
                this.props.setViewerStage(stage);
                this.props.setViewerAction(action);
            }
        } else {
            toast.error(t('toasts.viewer.missingHome'));
        }
    };

    /** Without autoplay, what would follow by itself waits for this */
    canOk = () => {
        const controls = this.props.viewer.stage.getControls();
        return controls.ok || (controls.autoplay && !this.props.viewer.options.autoplay);
    };

    onPause = () => {
        const { current } = this.audio;
        if (current) {
            current.paused ? current.play() : current.pause();
        }
    };

    onEnded = () => {
        if (this.props.viewer.stage.getControls().autoplay && this.props.viewer.options.autoplay) {
            this.onOk();
        }
    };

    onKey = (event) => {
        const { wheel, home } = this.props.viewer.stage.getControls();
        // The sound has keys of its own
        if (event.target.closest && event.target.closest('audio, .dialog')) {
            return;
        }
        const action = {
            ArrowLeft: wheel && this.onWheelLeft,
            ArrowRight: wheel && this.onWheelRight,
            Home: home && this.onHome,
            Escape: this.props.hideViewer
        }[event.key];
        if (action) {
            event.preventDefault();
            action();
        }
    };

    render() {
        const { t, viewer } = this.props;
        const { stage, options } = viewer;
        if (stage !== this.shown) {
            this.shown = stage;
            this.visit++;
        }
        const { wheel, home, pause } = stage.getControls();
        const image = stage.getImage();
        const audio = stage.getAudio();
        return (
            <div className="player-veil">
                <section className="device-player" role="dialog" aria-label={t('viewer.title')}>
                    <header>
                        <label className="setting"><input type="checkbox" checked={options.autoplay} onChange={event => this.props.setViewerOptions({ ...options, autoplay: event.target.checked })}/>{t('viewer.options.autoplay')}</label>
                        <button type="button" className="button" onClick={this.props.hideViewer}>{t('viewer.close')}</button>
                    </header>
                    <div className="case">
                        <div className="wheel">
                            <button type="button" disabled={!wheel} aria-label={t('viewer.previous')} title={t('viewer.previous')} onClick={this.onWheelLeft}><Icon name="back"/></button>
                            <button type="button" disabled={!wheel} aria-label={t('viewer.next')} title={t('viewer.next')} onClick={this.onWheelRight}><Icon name="back"/></button>
                        </div>
                        <div className="display" ref={this.screen} tabIndex="-1">{image && <img src={image} alt=""/>}</div>
                        <div className="keys">
                            <button type="button" disabled={!home} aria-label={t('viewer.home')} title={t('viewer.home')} onClick={this.onHome}><Icon name="home"/></button>
                            <button type="button" disabled={!pause} aria-label={t('viewer.pause')} title={t('viewer.pause')} onClick={this.onPause}><Icon name="pause"/></button>
                            <button type="button" disabled={!this.canOk()} className="ok" onClick={this.onOk}>OK</button>
                        </div>
                    </div>
                    {/* A new one for each stage: two that hold the same sound play it twice */}
                    {audio ? <audio key={this.visit} ref={this.audio} src={audio} autoPlay controls onEnded={this.onEnded}/> : <p>{t('edit.noSound')}</p>}
                </section>
            </div>
        );
    }
}

const mapStateToProps = (state, ownProps) => ({
    viewer: state.viewer
});

const mapDispatchToProps = (dispatch, ownProps) => ({
    hideViewer: () => dispatch(hideViewer()),
    setViewerStage: (stage) => dispatch(setViewerStage(stage)),
    setViewerAction: (action) => dispatch(setViewerAction(action)),
    setViewerOptions: (options) => dispatch(setViewerOptions(options))
});

export default withTranslation()(
    connect(
        mapStateToProps,
        mapDispatchToProps
    )(EditorPackViewer)
)
