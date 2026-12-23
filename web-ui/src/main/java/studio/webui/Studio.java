/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui;

import io.vertx.core.DeploymentOptions;
import io.vertx.core.Launcher;
import io.vertx.core.Vertx;

import javax.swing.JOptionPane;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Paths;
import java.util.Locale;

/**
 * Starts the application when nobody is looking at a terminal: from an icon, a menu, a file manager.
 *
 * <p>Started that way, Lunii Stoudio stays in the background once its page is closed, and starting it again
 * is how people get the page back. The port being taken is therefore not a failure when it is Lunii Stoudio
 * that holds it. When it is another program, saying so on the standard error would tell no one.
 *
 * <p>With a window of its own (see {@link Window}), it stops with that window instead, and the window
 * is what deals with an instance already there.
 */
public final class Studio extends Launcher {

    enum Port {FREE, STUDIO, ANOTHER_PROGRAM}

    private Studio() {
    }

    public static void main(String[] args) {
        switch (whoHolds(MainVerticle.LISTEN_PORT)) {
            case STUDIO:
                if (Window.exists()) {
                    Window.tell(inTheirLanguage("Lunii Stoudio est déjà ouvert.", "Lunii Stoudio is already running."));
                    System.exit(1);
                }
                try {
                    Browser.open(MainVerticle.ADDRESS);
                } catch (IOException noBrowser) {
                    tell("Lunii Stoudio est déjà ouvert. Son adresse, à taper dans votre navigateur : " + MainVerticle.ADDRESS,
                            "Lunii Stoudio is already running. Its address, to type in your browser: " + MainVerticle.ADDRESS);
                }
                break;
            case ANOTHER_PROGRAM:
                tell("Lunii Stoudio ne peut pas démarrer : un autre programme utilise déjà le port " + MainVerticle.LISTEN_PORT
                                + " de cet ordinateur.\nFermez ce programme (ou redémarrez l'ordinateur), puis relancez Lunii Stoudio.",
                        "Lunii Stoudio cannot start: another program already uses port " + MainVerticle.LISTEN_PORT
                                + " on this computer.\nClose that program (or restart the computer), then start Lunii Stoudio again.");
                System.exit(1);
                break;
            default:
                new Studio().dispatch(new String[]{"run", MainVerticle.class.getName()});
        }
    }

    @Override
    public void handleDeployFailed(Vertx vertx, String mainVerticle, DeploymentOptions options, Throwable cause) {
        String log = Paths.get("studio-latest.log").toAbsolutePath().toString();
        tell("Lunii Stoudio n'a pas pu démarrer :\n" + cause.getMessage() + "\n\nLes détails sont dans le fichier " + log,
                "Lunii Stoudio could not start:\n" + cause.getMessage() + "\n\nThe details are in the file " + log);
        super.handleDeployFailed(vertx, mainVerticle, options, cause);
    }

    static Port whoHolds(int port) {
        try (ServerSocket probe = new ServerSocket()) {
            probe.setReuseAddress(true);
            probe.bind(new InetSocketAddress(MainVerticle.listenHost(), port));
            return Port.FREE;
        } catch (IOException taken) {
            return isStudio(port) ? Port.STUDIO : Port.ANOTHER_PROGRAM;
        }
    }

    private static boolean isStudio(int port) {
        try {
            HttpURLConnection connection = (HttpURLConnection)
                    new URL("http", MainVerticle.listenHost(), port, "/api/evergreen/infos").openConnection();
            connection.setConnectTimeout(2000);
            connection.setReadTimeout(5000);
            try (InputStream answer = connection.getInputStream()) {
                String infos = new String(answer.readAllBytes(), StandardCharsets.UTF_8);
                return infos.contains("\"version\"") && infos.contains("\"timestamp\"");
            } finally {
                connection.disconnect();
            }
        } catch (IOException notEvenAWebServer) {
            return false;
        }
    }

    private static String inTheirLanguage(String french, String english) {
        return "fr".equals(Locale.getDefault().getLanguage()) ? french : english;
    }

    private static void tell(String french, String english) {
        String message = inTheirLanguage(french, english);
        System.err.println(message);
        if (Window.exists()) {
            Window.tell(message);
            return;
        }
        try {
            JOptionPane.showMessageDialog(null, message, "Lunii Stoudio", JOptionPane.ERROR_MESSAGE);
        } catch (RuntimeException | LinkageError noScreen) {
            // Started without a screen: there is a terminal, or a log, and the message is in it
        }
    }
}
