/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * The window Lunii Stoudio is shown in, so that no browser is needed.
 *
 * Lunii Stoudio itself is the Java program, which serves its page on this computer. This starts it, shows
 * that page and nothing else, and stops with it: closing the window is quitting. See Window.java for
 * the other side.
 */
"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");
const readline = require("readline");

const SITE = "http://localhost:8080";
const MESSAGE_PREFIX = "studio.message:";
/** The program to start, given by AppRun */
const SERVER = process.env.STUDIO_SERVER;
const DATA = path.join(app.getPath("home"), ".studio");
const ICON = path.join(__dirname, "studio.png");

// With everything else Lunii Stoudio keeps. The settings of the page are in there.
app.setPath("userData", path.join(DATA, "window"));
const WINDOW_STATE = path.join(app.getPath("userData"), "window.json");

let window = null;
let server = null;
let pageReady = false;
let closing = null;
/** Set when Lunii Stoudio is going away on purpose, whatever its exit code */
let leaving = false;

const say = (french, english) => app.getLocale().startsWith("fr") ? french : english;
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/* ---------- The server ---------- */

/** What Lunii Stoudio answers, or null when nothing answers there. */
function ask(method, address) {
    return new Promise(resolve => {
        const request = http.request({ host: "127.0.0.1", port: 8080, method, path: address, timeout: 5000 }, response => {
            const parts = [];
            response.on("data", part => parts.push(part));
            response.on("error", () => resolve(null));
            response.on("end", () => resolve({ status: response.statusCode, body: Buffer.concat(parts).toString("utf8") }));
        });
        request.on("timeout", () => request.destroy());
        request.on("error", () => resolve(null));
        request.end();
    });
}

async function isAnswering() {
    const infos = await ask("GET", "/api/evergreen/infos");
    return infos !== null && infos.body.includes('"version"') && infos.body.includes('"timestamp"');
}

/**
 * Has an instance without a window stop: one left in the background by a version shown in a browser, or
 * started some other way. Two of them cannot share the port, nor should they share the library.
 */
async function replaceWindowless() {
    if (!await isAnswering()) {
        return;
    }
    const answer = await ask("POST", "/api/quit");
    if (answer !== null && answer.status === 409) {
        throw new Error(say(
            "Lunii Stoudio est déjà ouvert dans votre navigateur, et un transfert est en cours.\nAttendez la fin du transfert sans débrancher la Lunii, puis relancez Lunii Stoudio.",
            "Lunii Stoudio is already open in your browser, and a transfer is under way.\nWait for it to finish without unplugging the device, then start Lunii Stoudio again."));
    }
    for (let i = 0; i < 40; i++) {
        if (!await isAnswering()) {
            return;
        }
        await sleep(250);
    }
    throw new Error(say(
        "Une autre version de Lunii Stoudio est déjà ouverte et ne s'arrête pas.\nRedémarrez l'ordinateur, puis relancez Lunii Stoudio.",
        "Another version of Lunii Stoudio is already running and does not stop.\nRestart the computer, then start Lunii Stoudio again."));
}

/** Resolves once Lunii Stoudio answers, rejects with what to tell the person if it stops before. */
function startServer() {
    return new Promise((resolve, reject) => {
        let message = null;
        let started = false;
        // Its input is what tells it that the window is still there
        server = spawn(SERVER, ["-Dstudio.window=true", "-Duser.language=" + app.getLocale().slice(0, 2)], { cwd: DATA, stdio: ["pipe", "pipe", "inherit"] });
        server.stdin.on("error", () => {});
        readline.createInterface({ input: server.stdout }).on("line", line => {
            if (line.startsWith(MESSAGE_PREFIX)) {
                message = Buffer.from(line.slice(MESSAGE_PREFIX.length), "base64").toString("utf8");
            } else {
                console.log(line);
            }
        });
        const over = reason => {
            server = null;
            if (!started && !leaving) {
                reject(new Error(message || say("Lunii Stoudio n'a pas pu démarrer.", "Lunii Stoudio could not start.") + "\n" + reason + "\n\n" + whereDetailsAre()));
                return;
            }
            stopped(leaving ? null : reason);
        };
        server.on("error", error => over(error.message));
        // Once its output is read to the end, since the message is in it
        server.on("close", (code, signal) => over(code === 0 ? null : "(" + (signal || code) + ")"));

        (async () => {
            while (server !== null && !await isAnswering()) {
                await sleep(100);
            }
            started = server !== null;
            if (started) {
                resolve();
            }
        })();
    });
}

/** Lets go of the server, which finishes what must not be interrupted, then stops. */
function leave() {
    leaving = true;
    if (window !== null) {
        window.hide();
    }
    if (server === null) {
        stopped(null);
    } else {
        server.stdin.end();
    }
}

/** The end. Not before the server is stopped: its files go away with this process. */
function stopped(reason) {
    if (reason !== null) {
        dialog.showErrorBox("Lunii Stoudio", say("Lunii Stoudio s'est arrêté de façon imprévue.", "Lunii Stoudio stopped unexpectedly.")
            + " " + reason + "\n\n" + whereDetailsAre());
    }
    if (window !== null) {
        window.destroy();
    }
    app.exit(reason === null ? 0 : 1);
}

function whereDetailsAre() {
    return say("Les détails sont dans le fichier ", "The details are in the file ") + path.join(DATA, "studio-latest.log");
}

/* ---------- The window ---------- */

function readWindowState() {
    try {
        const { width, height, maximized } = JSON.parse(fs.readFileSync(WINDOW_STATE, "utf8"));
        return { width: Number(width) || 1280, height: Number(height) || 860, maximized: maximized === true };
    } catch (none) {
        return { width: 1280, height: 860, maximized: false };
    }
}

function saveWindowState() {
    try {
        const { width, height } = window.getNormalBounds();
        fs.writeFileSync(WINDOW_STATE, JSON.stringify({ width, height, maximized: window.isMaximized() }));
    } catch (e) {
        console.error("The size of the window is not kept", e);
    }
}

function createWindow() {
    const state = readWindowState();
    window = new BrowserWindow({
        width: state.width,
        height: state.height,
        minWidth: 800,
        minHeight: 600,
        title: "Lunii Stoudio",
        icon: ICON,
        backgroundColor: "#2b2a6b",
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            // The preview plays a story the way the device does, without waiting for a click
            autoplayPolicy: "no-user-gesture-required",
            // It would download dictionaries
            spellcheck: false
        }
    });
    if (state.maximized) {
        window.maximize();
    }
    // Not shown, but its shortcuts work
    window.setMenuBarVisibility(false);

    const page = window.webContents;
    // The microphone, to record a story, and nothing else: neither the camera nor anyone else's page
    page.session.setPermissionRequestHandler((_, permission, answer, { requestingUrl, mediaTypes = [] }) => answer(
        permission === "media" && new URL(requestingUrl).origin === SITE && mediaTypes.every(type => type === "audio")));
    // Links go to the browser, and the window stays on Lunii Stoudio whatever is dropped on it
    page.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//.test(url)) {
            shell.openExternal(url);
        }
        return { action: "deny" };
    });
    page.on("will-navigate", event => {
        if (new URL(event.url).origin !== SITE) {
            event.preventDefault();
        }
    });
    page.session.on("will-download", (_, item) => {
        item.setSaveDialogOptions({ title: say("Exporter l'histoire", "Export the story"), defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
    });
    // Reloading with unsaved work: the page objects, the person decides
    page.on("will-prevent-unload", event => {
        const reload = dialog.showMessageBoxSync(window, {
            type: "warning",
            message: say("Votre histoire n'est pas enregistrée.", "Your story is not saved."),
            detail: say("Si vous rechargez Lunii Stoudio, vos changements seront perdus.", "If you reload Lunii Stoudio, your changes will be lost."),
            buttons: [say("Annuler", "Cancel"), say("Recharger quand même", "Reload anyway")],
            defaultId: 0,
            cancelId: 0
        });
        if (reload === 1) {
            event.preventDefault();
        }
    });
    page.on("did-start-navigation", details => {
        if (details.isMainFrame && !details.isSameDocument) {
            pageReady = false;
        }
    });
    page.on("render-process-gone", (_, { reason }) => {
        if (leaving) {
            return;
        }
        console.error("The page is gone: " + reason);
        pageReady = false;
        dialog.showMessageBoxSync(window, {
            type: "error",
            message: say("L'affichage de Lunii Stoudio s'est interrompu.", "Lunii Stoudio's display stopped."),
            detail: say("Il va être rechargé. Ce qui n'était pas enregistré est perdu ; un transfert en cours continue.",
                "It will be reloaded. What was not saved is lost; a transfer under way goes on."),
            buttons: ["OK"]
        });
        window.loadURL(SITE);
    });

    window.on("close", event => {
        event.preventDefault();
        saveWindowState();
        if (!pageReady) {
            leave();
        } else if (closing === null) {
            page.send("close-requested");
            closing = setTimeout(pageIsSilent, 3000);
        }
    });
    window.loadFile(path.join(__dirname, "loading.html"));
}

function pageIsSilent() {
    closing = null;
    const close = dialog.showMessageBoxSync(window, {
        type: "warning",
        message: say("Lunii Stoudio ne répond pas.", "Lunii Stoudio is not responding."),
        detail: say("Si vous le fermez, une histoire non enregistrée sera perdue. Un transfert en cours sera mené à son terme.",
            "If you close it, an unsaved story will be lost. A transfer under way will be completed."),
        buttons: [say("Attendre", "Wait"), say("Fermer quand même", "Close anyway")],
        defaultId: 0,
        cancelId: 0
    });
    if (close === 1) {
        leave();
    }
}

ipcMain.on("close-heard", () => {
    clearTimeout(closing);
    closing = null;
});

ipcMain.on("page-ready", () => {
    pageReady = true;
    // Looked for by check.sh
    console.log("The page is shown in its window");
});

/* ---------- Together ---------- */

const MENU = [{
    label: "Lunii Stoudio",
    submenu: [
        { role: "reload", accelerator: "F5" },
        { role: "reload", accelerator: "CmdOrCtrl+R", visible: false },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomIn", accelerator: "CmdOrCtrl+=", visible: false },
        { role: "zoomOut" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools", accelerator: "F12" }
    ]
}];

async function start() {
    Menu.setApplicationMenu(Menu.buildFromTemplate(MENU));
    createWindow();
    try {
        await replaceWindowless();
        if (leaving) {
            return;
        }
        await startServer();
        if (!leaving) {
            await window.loadURL(SITE);
        }
    } catch (e) {
        if (leaving) {
            return;
        }
        leaving = true;
        console.error(e);
        dialog.showErrorBox("Lunii Stoudio", e.message);
        leave();
    }
}

// Reading the output of a program started from an icon is nobody's job
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});

if (!app.requestSingleInstanceLock()) {
    // The other one shows itself, below
    app.exit(0);
} else {
    app.on("second-instance", () => {
        if (window !== null && !leaving) {
            if (window.isMinimized()) {
                window.restore();
            }
            window.show();
            window.focus();
        }
    });
    app.whenReady().then(start);
}
