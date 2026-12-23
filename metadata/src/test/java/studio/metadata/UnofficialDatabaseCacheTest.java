/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.metadata;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

/**
 * How often the unofficial database is read and written.
 *
 * <p>It holds every thumbnail as base64, so it reaches tens of megabytes. It used to be parsed once
 * per pack looked up, and parsed <em>and rewritten</em> once per pack refreshed: displaying a library
 * of a hundred packs took half a minute.
 */
@DisplayName("The unofficial metadata database")
class UnofficialDatabaseCacheTest {

    private static final FileTime LONG_AGO = FileTime.fromMillis(1_500_000_000_000L);

    @TempDir
    Path root;

    private Path database;
    private String previousProperty;
    private CountingService service;

    /** Counts the parses, which is the cost being bounded here. */
    private static class CountingService extends DatabaseMetadataService {
        int parses = 0;

        CountingService() {
            super(true);
        }

        @Override
        JsonObject parseUnofficialDatabase(String databasePath) throws IOException {
            parses++;
            return super.parseUnofficialDatabase(databasePath);
        }
    }

    @BeforeEach
    void setUp() {
        database = root.resolve("unofficial.json");
        previousProperty = System.getProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP);
        System.setProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP, database.toString());
        service = new CountingService();
    }

    @AfterEach
    void tearDown() {
        if (previousProperty == null) {
            System.clearProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP);
        } else {
            System.setProperty(DatabaseMetadataService.UNOFFICIAL_DB_PROP, previousProperty);
        }
    }

    @Test
    @DisplayName("is parsed at most once to refresh and look up any number of packs")
    void parsedOnceForAWholeLibrary() {
        List<DatabasePackMetadata> packs = new ArrayList<DatabasePackMetadata>();
        for (int i = 0; i < 50; i++) {
            packs.add(pack("uuid-" + i, "Title " + i));
        }

        service.refreshUnofficialMetadata(packs);

        for (int i = 0; i < 50; i++) {
            assertEquals("Title " + i, service.getPackMetadata("uuid-" + i).get().getTitle());
        }
        assertEquals(1, service.parses);
    }

    @Test
    @DisplayName("is not rewritten when nothing changed")
    void notRewrittenWhenNothingChanged() throws IOException {
        List<DatabasePackMetadata> packs = Arrays.asList(pack("a", "A"), pack("b", "B"));
        service.refreshUnofficialMetadata(packs);
        Files.setLastModifiedTime(database, LONG_AGO);

        service.refreshUnofficialMetadata(packs);
        assertEquals(LONG_AGO, Files.getLastModifiedTime(database));

        service.refreshUnofficialMetadata(Arrays.asList(pack("a", "A, renamed")));
        assertNotEquals(LONG_AGO, Files.getLastModifiedTime(database));
        assertEquals("A, renamed", service.getPackMetadata("a").get().getTitle());
        assertEquals("B", service.getPackMetadata("b").get().getTitle());
    }

    @Test
    @DisplayName("is read again when another program changed it")
    void readAgainWhenChangedOutside() throws IOException {
        service.refreshUnofficialMetadata(Arrays.asList(pack("a", "A")));
        assertEquals("A", service.getPackMetadata("a").get().getTitle());

        // What the Luniistore agent does: another process, writing the same file.
        Files.write(database, "{\"z\":{\"uuid\":\"z\",\"title\":\"From elsewhere\"}}".getBytes(StandardCharsets.UTF_8));

        assertEquals("From elsewhere", service.getPackMetadata("z").get().getTitle());
        assertFalse(service.getPackMetadata("a").isPresent());
    }

    @Test
    @DisplayName("deleted while running, is reported as empty and created again by the next refresh")
    void survivesDeletion() throws IOException {
        service.refreshUnofficialMetadata(Arrays.asList(pack("a", "A")));
        Files.delete(database);

        assertFalse(service.getPackMetadata("a").isPresent());

        service.refreshUnofficialMetadata(Arrays.asList(pack("b", "B")));
        assertEquals("B", service.getPackMetadata("b").get().getTitle());
    }

    private static DatabasePackMetadata pack(String uuid, String title) {
        return new DatabasePackMetadata(uuid, title, "description", "data:image/png;base64,AAAA", false);
    }
}
