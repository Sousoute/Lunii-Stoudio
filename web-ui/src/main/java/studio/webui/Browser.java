/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui;

import java.awt.Desktop;
import java.io.IOException;
import java.net.URI;
import java.util.Locale;

/** Opens the page of the application in the browser of the person using it. */
final class Browser {

    private Browser() {
    }

    /** @throws IOException when there is no way to open a browser from here */
    static void open(String url) throws IOException {
        // Java only knows how to do it on Linux where the GNOME libraries are installed. This command
        // is part of every desktop, and follows the browser each person has chosen.
        if (System.getProperty("os.name").toLowerCase(Locale.ROOT).contains("linux")) {
            try {
                new ProcessBuilder("xdg-open", url)
                        .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                        .redirectError(ProcessBuilder.Redirect.DISCARD)
                        .start();
                return;
            } catch (IOException notInstalled) {
                // Leaves the other way
            }
        }
        if (!Desktop.isDesktopSupported()) {
            throw new IOException("No known way to open a browser");
        }
        Desktop.getDesktop().browse(URI.create(url));
    }
}
