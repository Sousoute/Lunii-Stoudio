/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';
import {connect} from 'react-redux';
import {withTranslation} from "react-i18next";
import {toast} from "react-toastify";

import {actionAddFromLibrary, actionConvertInLibrary, setAllowEnriched} from "../actions";
import {AppContext} from "../AppContext";
import Modal from "./Modal";
import {LOCAL_STORAGE_ALLOW_ENRICHED_BINARY_FORMAT} from "../utils/storage";
import {applyProvenanceVerdict, chooseDropAction, titleOf, mainPack} from "../utils/packs";
import {verifyConversion} from "../services/library";
import {LEFTOVERS} from "../utils/failures";

/*
 * Puts a story on the device, from wherever it is asked: which of its files to send, whether to convert
 * it first, and the questions only the person can answer, one at a time.
 *
 * Which artefact goes to the device is decided in utils/packs.
 */
class SendStory extends React.Component {

    state = { question: null };

    /** Asks, and resolves to the answer. Closing the question is answering `cancel`. */
    ask = (id, content, answers) => new Promise(resolve => this.setState({
        question: {
            id,
            content,
            answers,
            answer: value => {
                this.setState({ question: null });
                resolve(value);
            }
        }
    }));

    /** `group` is a story of the library: `uuid`, and `packs`, its files */
    send = async (group) => {
        const { t, device } = this.props;
        if (!device.metadata) {
            toast.info(t('send.noDevice'));
            return;
        }
        const { missing } = mainPack(group.packs);
        if (missing > 0 && await this.ask('incomplete', <p>{t('send.incomplete.content', { title: titleOf(mainPack(group.packs)) })}</p>, ['send', 'cancel']) !== 'send') {
            return;
        }
        const driver = device.metadata.driver;
        const replace = device.packs.some(pack => pack.uuid === group.uuid);
        if (replace && await this.ask('replace', <p>{t('send.replace.content', { title: titleOf(group.packs[0]) })}</p>, ['cancel', 'replace']) !== 'replace') {
            return;
        }
        let decision = chooseDropAction(group.packs, driver);
        if (decision.action === 'confirm') {
            // The backend is the only thing that can say whether the two correspond: it holds what was
            // recorded when the conversion was made, and it reads both to compare. A verdict it cannot
            // give, for any reason at all, leaves the choice with the person.
            const verdict = await verifyConversion(decision.source.path, decision.cached.path)
                .then(response => response && response.verdict)
                .catch(e => console.error('could not verify the conversion, asking rather than assuming', e));
            decision = applyProvenanceVerdict(decision, verdict);
        }
        const { source, cached } = decision;
        let { action } = decision;
        console.log('send action: %s (source: %o, cached: %o)', action, source, cached);
        if (action === 'confirm') {
            action = await this.askWhichVersion(source, cached, decision.verdict);
        }
        if (action === 'transfer') {
            return this.transfer(cached, cached.path, { replace });
        }
        if (action === 'convert') {
            // The converted story is kept in the library, then transferred to the device
            const path = await this.props.convert(source.uuid, source.path, driver, await this.mayEnrich(driver), this.context);
            // A conversion that failed has already been reported, and leaves nothing to transfer
            return path && this.transfer({ ...source, format: driver }, path, { replace });
        }
    };

    transfer = async (pack, path, options) => {
        const outcome = await this.props.addFromLibrary(pack.uuid, path, pack.format, this.props.device.metadata.driver, this.context, options);
        if (outcome === LEFTOVERS) {
            const { t } = this.props;
            const answer = await this.ask('leftovers', <div dangerouslySetInnerHTML={{ __html: t('dialogs.library.askCleanLeftovers.content') }}/>, ['cancel', 'clean']);
            if (answer === 'clean') {
                // Whatever was to be replaced is no longer there
                await this.transfer(pack, path, { cleanLeftovers: true });
            }
        }
    };

    askWhichVersion = (source, cached, verdict) => {
        const { t } = this.props;
        return this.ask('version', <>
            <p>{t('dialogs.library.askConfirmConversion.' + (verdict === 'MISMATCH' ? 'contentMismatch' : 'content'))}</p>
            {/* Which is which: an edited story and the one it comes from look alike */}
            <ol className="versions">
                {[['convertDetails', source], ['transferDetails', cached]].map(([details, pack]) =>
                    <li key={details}><strong>{titleOf(pack) || pack.uuid}</strong>, {t('dialogs.library.askConfirmConversion.' + details, {
                        path: pack.path,
                        date: new Date(pack.timestamp).toLocaleString()
                    })}</li>)}
            </ol>
        </>, ['cancel', 'transfer', 'convert']);
    };

    /** Asked once: whether titles and images may be written along with the sounds, for the first devices */
    mayEnrich = async (driver) => {
        if (driver !== 'raw' || localStorage.getItem(LOCAL_STORAGE_ALLOW_ENRICHED_BINARY_FORMAT) !== null) {
            return this.props.settings.allowEnriched;
        }
        const { t } = this.props;
        const allow = await this.ask('enrich', <div dangerouslySetInnerHTML={{ __html: t('dialogs.library.askAllowEnriched.content') }}/>, ['no', 'yes']) === 'yes';
        this.props.setAllowEnriched(allow);
        return allow;
    };

    render() {
        const { t } = this.props;
        const { question } = this.state;
        const titles = {
            incomplete: 'send.incomplete.title',
            replace: 'send.replace.title',
            leftovers: 'dialogs.library.askCleanLeftovers.title',
            version: 'dialogs.library.askConfirmConversion.title',
            enrich: 'dialogs.library.askAllowEnriched.title'
        };
        const labels = {
            'incomplete.cancel': 'dialogs.shared.cancel',
            'incomplete.send': 'send.incomplete.send',
            'replace.cancel': 'dialogs.shared.cancel',
            'replace.replace': 'send.replace.replace',
            'leftovers.cancel': 'dialogs.library.askCleanLeftovers.cancel',
            'leftovers.clean': 'dialogs.library.askCleanLeftovers.clean',
            'version.cancel': 'dialogs.library.askConfirmConversion.cancel',
            'version.transfer': 'dialogs.library.askConfirmConversion.transfer',
            'version.convert': 'dialogs.library.askConfirmConversion.convert',
            'enrich.no': 'dialogs.shared.no',
            'enrich.yes': 'dialogs.shared.yes'
        };
        return question && <Modal id={'send-' + question.id}
                                  title={t(titles[question.id])}
                                  content={question.content}
                                  buttons={question.answers.map(answer => ({ label: t(labels[question.id + '.' + answer]), onClick: () => question.answer(answer) }))}
                                  onClose={() => question.answer(question.answers.find(answer => answer === 'cancel' || answer === 'no'))}/>;
    }
}

SendStory.contextType = AppContext;

const mapStateToProps = (state) => ({
    device: state.device,
    settings: state.settings
});

const mapDispatchToProps = (dispatch, ownProps) => ({
    addFromLibrary: (uuid, path, format, driver, context, options) => dispatch(actionAddFromLibrary(uuid, path, format, driver, context, ownProps.t, options)),
    convert: (uuid, path, format, allowEnriched, context) => dispatch(actionConvertInLibrary(uuid, path, format, allowEnriched, context, ownProps.t)),
    setAllowEnriched: (allowEnriched) => dispatch(setAllowEnriched(allowEnriched))
});

export default withTranslation('translation', { withRef: true })(
    connect(mapStateToProps, mapDispatchToProps, null, { forwardRef: true })(SendStory)
);
