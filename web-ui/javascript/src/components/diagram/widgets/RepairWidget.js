/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import PropTypes from 'prop-types';
import {withTranslation} from 'react-i18next';


/** What is left to repair in the story, and the way there: a story may have hundreds of nodes. */
class RepairWidget extends React.Component {

    constructor(props) {
        super(props);
        this.state = {
            folded: false
        };
    }

    toggle = () => {
        this.setState({folded: !this.state.folded});
    };

    render() {
        const { t, model, errors, onShow } = this.props;
        const nodes = Object.keys(errors)
            .map(id => model.getNode(id))
            // It may just have been removed
            .filter(node => node);
        if (nodes.length === 0) {
            return null;
        }
        return (
            <div className="repair-widget">
                <button type="button" className="repair-title" onClick={this.toggle} aria-expanded={!this.state.folded}>
                    <span className={`glyphicon glyphicon-chevron-${this.state.folded ? 'right' : 'down'}`}/> {t('editor.repair.title', {count: nodes.length})}
                </button>
                {!this.state.folded && <ul>
                    {nodes.map(node => <li key={node.getID()}>
                        <button type="button" onClick={() => onShow(node)} title={t('editor.repair.show')}>
                            <strong>{node.getName()}</strong>
                            {Object.entries(errors[node.getID()]).map(([key, message]) => <span key={key}>{message}</span>)}
                        </button>
                    </li>)}
                </ul>}
            </div>
        );
    }
}

RepairWidget.propTypes = {
    model: PropTypes.object.isRequired,
    errors: PropTypes.object.isRequired,
    onShow: PropTypes.func.isRequired
};

export default withTranslation()(RepairWidget);
