/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {explain, failure, failureFrom} from './failures';
import {handleJsonOrError} from './fetch';

const french = require('../../../src/main/resources/webroot/locales/fr/translation.json');

/** The real sentences, looked up the way i18next does: an unknown key comes back as it is. */
const t = (key, values = {}) => {
    const sentence = key.split('.').reduce((node, part) => node && node[part], french);
    return sentence ? sentence.replace(/{{(\w+)}}/g, (match, name) => values[name]) : key;
};

describe('failures', () => {

    it('explains what the backend reports, in French', () => {
        const error = failureFrom('{"code":"NOT_ENOUGH_SPACE","message":"Not enough free space on the device"}', 'Internal Server Error');

        expect(error.message).toBe('Not enough free space on the device');
        expect(explain(error, t)).toContain("Il n'y a plus assez de place sur la Lunii");
    });

    it('names the scene that holds an unreadable image', () => {
        const error = failure({code: 'IMAGE_UNREADABLE', message: 'x', detail: "L'île du dragon"});

        expect(explain(error, t)).toContain("L'image de « L'île du dragon » ne peut pas être lue");
    });

    it('never shows raw technical text', () => {
        const html = failureFrom('<html><body>Internal Server Error</body></html>', 'Internal Server Error');
        for (const error of [html, new Error('NullPointerException'), failure({code: 'FROM_A_LATER_VERSION'}), undefined, null]) {
            expect(explain(error, t)).toBe(french.errors.UNKNOWN);
        }
    });

    it('recognises an application that was closed, whatever the browser', () => {
        for (const message of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
            expect(explain(new TypeError(message), t)).toBe(french.errors.SERVER_UNREACHABLE);
        }
        expect(explain(new TypeError('x is undefined'), t)).toBe(french.errors.UNKNOWN);
    });

    it('does not invent a failure out of an answer that describes none', () => {
        expect(failure({success: false})).toBeNull();
        expect(failure(undefined)).toBeNull();
    });

    it('turns a failed response into an explained error', async () => {
        const response = {ok: false, statusText: 'Internal Server Error', text: () => Promise.resolve('{"code":"NO_DEVICE"}')};

        await expect(handleJsonOrError(response)).rejects.toMatchObject({code: 'NO_DEVICE'});
    });
});
