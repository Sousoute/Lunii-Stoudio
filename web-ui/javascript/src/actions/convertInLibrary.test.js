/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

jest.mock('../services/library');
jest.mock('react-toastify', () => ({
    toast: Object.assign(jest.fn(() => 'toast-id'), {
        update: jest.fn(),
        TYPE: { INFO: 'info', SUCCESS: 'success', ERROR: 'error' }
    })
}));

const { toast } = require('react-toastify');
const service = require('../services/library');
const { actionConvertInLibrary } = require('./index');

const t = (key, options) => options ? key + ' ' + options.percent : key;
const last = () => toast.update.mock.calls[toast.update.mock.calls.length - 1][1];

function start() {
    const handlers = new Map();
    const channel = {
        subscribe: jest.fn((address, callback) => handlers.set(address, callback)),
        unsubscribe: jest.fn(address => handlers.delete(address))
    };
    let answer;
    service.convertInLibrary.mockImplementation(() => new Promise((resolve, reject) => { answer = { resolve, reject }; }));
    const done = actionConvertInLibrary('uuid', 'a.zip', 'fs', false, { channel }, t)(jest.fn());
    return { handlers, done, answer };
}

beforeEach(() => jest.clearAllMocks());

test('shows how far the preparation is, then stops listening', async () => {
    const { handlers, done, answer } = start();
    const transferId = service.convertInLibrary.mock.calls[0][4];
    const [address, handler] = [...handlers][0];
    expect(address).toBe('storyteller.transfer.' + transferId + '.progress');

    handler(null, { body: { progress: 0.426 } });
    expect(last()).toMatchObject({ progress: 0.426, render: 'toasts.library.convertingProgress 42' });

    answer.resolve({ success: true, path: 'converted' });
    expect(await done).toBe('converted');
    expect(last()).toMatchObject({ progress: null, type: 'success' });
    expect(handlers.size).toBe(0);
});

test('a preparation that fails is reported, and no longer listened to', async () => {
    const { handlers, done, answer } = start();
    answer.reject(new Error('no'));
    expect(await done).toBeUndefined();
    expect(last()).toMatchObject({ progress: null, type: 'error' });
    expect(handlers.size).toBe(0);
});
