/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.function.BooleanSupplier;

/**
 * The window Lunii Stoudio is shown in, when it has one of its own: see {@code packaging/appimage/window}.
 *
 * <p>The window is another process, which starts this one and holds its standard input. That is all
 * there is between them, apart from the page: what this side has to say goes out on the standard
 * output, and the input ends when the window is gone, however it went.
 */
final class Window {

    /** Set by the window when it starts Lunii Stoudio. */
    static final String PROPERTY = "studio.window";

    /** What a line of the standard output starts with when it is a message for the person. */
    static final String MESSAGE_PREFIX = "studio.message:";

    private Window() {
    }

    static boolean exists() {
        return Boolean.getBoolean(PROPERTY);
    }

    /** Has the window show a message. Encoded, so that neither line breaks nor accents matter. */
    static void tell(String message) {
        System.out.println(MESSAGE_PREFIX
                + Base64.getEncoder().encodeToString(message.getBytes(StandardCharsets.UTF_8)));
        System.out.flush();
    }

    /**
     * Quits once the window is gone: nothing else would, and Lunii Stoudio would hold its port unseen.
     *
     * @param busy what must not be interrupted, a transfer to a device
     */
    static Thread quitWithout(InputStream window, BooleanSupplier busy, Runnable quit) {
        Thread watch = new Thread(() -> {
            try {
                while (window.read() != -1) {
                    // Nothing is expected from there but its end
                }
            } catch (IOException gone) {
                // Same thing
            }
            try {
                while (busy.getAsBoolean()) {
                    Thread.sleep(500);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            quit.run();
        }, "window");
        watch.setDaemon(true);
        watch.start();
        return watch;
    }
}
