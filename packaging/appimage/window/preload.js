/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

// All the page knows of its window. Its absence tells the page it is in a browser.
contextBridge.exposeInMainWorld("studioWindow", {
    /** Closing the window is quitting, and only the page knows whether something would be lost. */
    onCloseRequested: listener => {
        ipcRenderer.on("close-requested", () => {
            ipcRenderer.send("close-heard");
            listener();
        });
        ipcRenderer.send("page-ready");
    }
});
