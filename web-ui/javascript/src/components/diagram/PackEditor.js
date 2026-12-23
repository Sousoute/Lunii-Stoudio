/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {connect} from "react-redux";
import createEngine, { DefaultDiagramState } from '@projectstorm/react-diagrams';

import StageNodeFactory from "./factories/StageNodeFactory";
import ActionNodeFactory from "./factories/ActionNodeFactory";
import CoverNodeFactory from "./factories/CoverNodeFactory";
import MenuNodeFactory from "./factories/MenuNodeFactory";
import StoryNodeFactory from "./factories/StoryNodeFactory";
import StudioLinkFactory from "./factories/StudioLinkFactory";
import StudioLinkLayerFactory from "./factories/StudioLinkLayerFactory";
import ActionPortFactory from "./factories/ActionPortFactory";
import StagePortFactory from "./factories/StagePortFactory";
import PackDiagramWidget from "./widgets/PackDiagramWidget";
import FixedZoomCanvasAction from "./actions/FixedZoomCanvasAction";
import './PackEditor.css';


/** The diagram of a story, with everything it is made of. It is saved by what shows it (see StoryEditor). */
class PackEditor extends React.Component {

    constructor(props) {
        super(props);

        let engine = createEngine({registerDefaultZoomCanvasAction: false});

        engine.getActionEventBus().registerAction(new FixedZoomCanvasAction());

        // No loose links
        const state = engine.getStateMachine().getCurrentState();
        if (state instanceof DefaultDiagramState) {
            state.dragNewLink.config.allowLooseLinks = false;
        }

        let updateCanvas = () => {
            engine.repaintCanvas();
        };
        engine.getLayerFactories().deregisterFactory('diagram-links');
        engine.getLayerFactories().registerFactory(new StudioLinkLayerFactory());
        engine.getNodeFactories().registerFactory(new StageNodeFactory(updateCanvas));
        engine.getNodeFactories().registerFactory(new ActionNodeFactory(updateCanvas));
        engine.getNodeFactories().registerFactory(new CoverNodeFactory(updateCanvas));
        engine.getNodeFactories().registerFactory(new MenuNodeFactory(updateCanvas));
        engine.getNodeFactories().registerFactory(new StoryNodeFactory(updateCanvas));
        engine.getLinkFactories().registerFactory(new StudioLinkFactory());
        engine.getPortFactories().registerFactory(new StagePortFactory());
        engine.getPortFactories().registerFactory(new ActionPortFactory());

        this.state = {
            engine,
            diagram: null
        };
    }

    componentDidMount() {
        if (this.props.editor.diagram) {
            let engine = this.state.engine;
            engine.setModel(this.props.editor.diagram);
            this.setState({
                engine,
                diagram: this.props.editor.diagram
            });
        }
    }

    componentWillReceiveProps(nextProps, nextContext) {
        if (nextProps.editor.diagram && nextProps.editor.diagram !== this.state.diagram) {
            let engine = this.state.engine;
            engine.setModel(nextProps.editor.diagram);
            this.setState({
                engine,
                diagram: nextProps.editor.diagram
            }, () => this.state.engine.repaintCanvas());
        }
    }

    render() {
        return (
            <div className="custom-pack-editor">
                <PackDiagramWidget diagramEngine={this.state.engine}/>
            </div>
        );
    }
}

const mapStateToProps = (state) => ({
    editor: state.editor
});

export default connect(mapStateToProps)(PackEditor);
