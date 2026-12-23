/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui;

import io.vertx.core.Vertx;
import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import studio.webui.Studio.Port;

import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

@DisplayName("Starting Lunii Stoudio from an icon, and quitting it from its page")
class StudioTest {

    private final Map<String, String> previousProperties = new HashMap<>();
    private final Semaphore quits = new Semaphore(0);

    @TempDir
    Path home;

    private Vertx vertx;

    @BeforeEach
    void setUp() throws Exception {
        set("env", "dev");              // mock device, no libusb
        set("studio.open", "false");    // no browser
        set("studio.db.official", Files.writeString(home.resolve("official.json"), "{}").toString());
        set("studio.db.unofficial", home.resolve("unofficial.json").toString());
        set("studio.library", Files.createDirectory(home.resolve("library")) + "/");
        set("studio.tmpdir", Files.createDirectory(home.resolve("tmp")) + "/");
        vertx = Vertx.vertx();
    }

    @AfterEach
    void tearDown() throws Exception {
        CompletableFuture<Void> closed = new CompletableFuture<>();
        vertx.close(done -> closed.complete(null));
        closed.get(30, TimeUnit.SECONDS);
        previousProperties.forEach((name, value) -> {
            if (value == null) {
                System.clearProperty(name);
            } else {
                System.setProperty(name, value);
            }
        });
    }

    @Test
    @DisplayName("a free port is free, and one held by another program is recognised as such")
    void otherProgram() throws Exception {
        int port;
        try (ServerSocket silent = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            port = silent.getLocalPort();
            CompletableFuture<Port> answer = CompletableFuture.supplyAsync(() -> Studio.whoHolds(port));
            assertEquals(Port.ANOTHER_PROGRAM, answer.get(20, TimeUnit.SECONDS), "even one that never answers");
        }
        assertEquals(Port.FREE, Studio.whoHolds(port));
    }

    @Test
    @DisplayName("Lunii Stoudio recognises itself, and refuses to start twice")
    void itself() throws Exception {
        deploy();

        assertEquals(Port.STUDIO, Studio.whoHolds(MainVerticle.LISTEN_PORT));
        // From another instance, as from another process: within one, servers share their port
        Vertx another = Vertx.vertx();
        try {
            assertThrows(ExecutionException.class, () -> deployOn(another));
        } finally {
            another.close();
        }
    }

    @Test
    @DisplayName("it quits when its page asks, and not when another site does")
    void quit() throws Exception {
        deploy();

        assertEquals(HttpURLConnection.HTTP_FORBIDDEN, askToQuit("https://example.com"));
        assertFalse(quits.tryAcquire(200, TimeUnit.MILLISECONDS));

        assertEquals(HttpURLConnection.HTTP_OK, askToQuit(MainVerticle.ADDRESS));
        assertTrue(quits.tryAcquire(5, TimeUnit.SECONDS));
    }

    @Test
    @DisplayName("its version is a text: read as a number, 1.0 becomes 1 and never matches its release")
    void versionIsText() throws Exception {
        deploy();

        String infos = client().send(HttpRequest.newBuilder(URI.create(MainVerticle.ADDRESS + "/api/evergreen/infos")).build(),
                HttpResponse.BodyHandlers.ofString()).body();

        assertInstanceOf(String.class, new JsonObject(infos).getValue("version"), infos);
    }

    @Test
    @DisplayName("without its window, it quits, but not in the middle of a transfer")
    void windowGone() throws Exception {
        AtomicBoolean transferring = new AtomicBoolean(true);
        PipedOutputStream window = new PipedOutputStream();
        Window.quitWithout(new PipedInputStream(window), transferring::get, quits::release);
        assertFalse(quits.tryAcquire(200, TimeUnit.MILLISECONDS), "the window is there");

        window.close();
        assertFalse(quits.tryAcquire(1, TimeUnit.SECONDS), "a transfer is under way");

        transferring.set(false);
        assertTrue(quits.tryAcquire(5, TimeUnit.SECONDS));
    }

    private int askToQuit(String origin) throws Exception {
        // Not HttpURLConnection, which silently drops the Origin header
        return client().send(HttpRequest.newBuilder(URI.create(MainVerticle.ADDRESS + "/api/quit"))
                .header("Origin", origin)
                .POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    private static HttpClient client() {
        return HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
    }

    private void deploy() throws Exception {
        assumeTrue(Studio.whoHolds(MainVerticle.LISTEN_PORT) == Port.FREE, "Lunii Stoudio only knows one port");
        deployOn(vertx);
    }

    private void deployOn(Vertx vertx) throws Exception {
        CompletableFuture<Void> deployed = new CompletableFuture<>();
        vertx.deployVerticle(new MainVerticle(quits::release), result -> {
            if (result.failed()) {
                deployed.completeExceptionally(result.cause());
            } else {
                deployed.complete(null);
            }
        });
        deployed.get(30, TimeUnit.SECONDS);
    }

    private void set(String name, String value) {
        previousProperties.put(name, System.getProperty(name));
        System.setProperty(name, value);
    }
}
