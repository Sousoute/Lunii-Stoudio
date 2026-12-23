/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import studio.driver.StoryTellerException;
import studio.driver.StoryTellerException.Reason;
import studio.webui.service.OperationFailure.Code;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AccessDeniedException;
import java.util.Arrays;
import java.util.Set;
import java.util.concurrent.CompletionException;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("Failures reach the page as something it can explain")
class OperationFailureTest {

    @ParameterizedTest
    @EnumSource(Reason.class)
    void everyDeviceReasonHasACode(Reason reason) {
        Code code = OperationFailure.of(new CompletionException(new StoryTellerException(reason, "x"))).getCode();
        assertEquals(reason == Reason.OTHER ? "UNKNOWN" : reason.name(), code.name());
    }

    /** A code nobody wrote a sentence for would show as "errors.SOME_CODE". */
    @ParameterizedTest
    @ValueSource(strings = {"fr", "en"})
    void everyCodeIsExplainedInEveryLanguage(String language) throws IOException {
        JsonObject errors = new JsonObject(new String(
                getClass().getResourceAsStream("/webroot/locales/" + language + "/translation.json").readAllBytes(),
                StandardCharsets.UTF_8)).getJsonObject("errors");
        Set<String> missing = Arrays.stream(Code.values()).map(Code::name)
                .filter(code -> errors.getString(code, "").isEmpty())
                .collect(Collectors.toSet());
        assertEquals(Set.of(), missing);
    }

    @Test
    void anythingElseIsUnknownButKeepsItsStory() {
        JsonObject json = OperationFailure.of(new RuntimeException("Failed to convert", new IOException("disk on fire"))).toJson();
        assertEquals("UNKNOWN", json.getString("code"));
        assertEquals("Failed to convert / disk on fire", json.getString("message"));
        assertFalse(json.toString().contains("at studio."), "no stack trace");
    }

    @Test
    void aFailureWithoutExceptionIsStillAnAnswer() {
        assertEquals(Code.UNKNOWN, OperationFailure.of(null).getCode());
    }

    @Test
    void aRefusedFileIsNamed() {
        JsonObject json = OperationFailure.of(new RuntimeException(new AccessDeniedException("/home/x/library"))).toJson();
        assertEquals("PERMISSION_DENIED", json.getString("code"));
        assertTrue(json.getString("detail").contains("/home/x/library"));
    }
}
