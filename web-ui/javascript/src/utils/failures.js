/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * From a failure to a sentence that says what happened and what to do about it.
 *
 * The backend sends a code, and a technical message meant for bug reports. The sentences are in the
 * translation files, under `errors`, one per code.
 */

/** An interrupted transfer left files on the device. Has its own dialog, which offers to remove them. */
export const LEFTOVERS = 'LEFTOVERS';

/** Builds an Error out of the body of a failed response, whatever that body turns out to be. */
export function failureFrom(body, statusText) {
    let answer = null;
    try {
        answer = JSON.parse(body);
    } catch (e) {
        // Not from the application itself
    }
    return failure(answer) || new Error([statusText, body].filter(part => part).join(': '));
}

/** Builds an Error out of a failure described by the backend, or null when it does not describe one. */
export function failure(answer) {
    if (!answer || typeof answer.code !== 'string') {
        return null;
    }
    const error = new Error(answer.message || answer.code);
    error.code = answer.code;
    error.detail = answer.detail;
    return error;
}

/** What to tell the person about an error, in their language. */
export function explain(error, t) {
    const code = error && (error.code || (isNetworkError(error) ? 'SERVER_UNREACHABLE' : null));
    const known = code && t('errors.' + code, { detail: error.detail });
    // A missing translation comes back as its own key
    return known && known !== 'errors.' + code ? known : t('errors.UNKNOWN');
}

/** What fetch throws when nothing answers. Every browser has its own words for it. */
function isNetworkError(error) {
    return error instanceof TypeError && /fetch|network|load failed/i.test(error.message || '');
}
