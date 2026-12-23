/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.json.JsonObject;
import studio.core.v1.utils.AssetConversionException;
import studio.driver.StoryTellerException;

import java.nio.file.AccessDeniedException;

/**
 * A failure the person using STUdio can understand and act on.
 *
 * <p>What travels to the page is a {@link Code}, never a sentence: the page owns the wording, in the
 * language of the person reading it (see {@code errors} in the translation files, which must have an
 * entry for every code). The technical message goes along for bug reports only.
 */
public class OperationFailure extends RuntimeException {

    public enum Code {
        // The device
        NO_DEVICE,
        DEVICE_DISCONNECTED,
        DEVICE_READ_ONLY,
        NOT_ENOUGH_SPACE,
        UNSUPPORTED_DEVICE,
        PACK_NOT_FOUND,
        PACK_INDEX_UNREADABLE,
        LEFTOVERS,
        PACK_INDEX_UNCERTAIN,
        FOLDER_IN_USE,
        TRANSFER_IN_PROGRESS,
        PACK_ALREADY_ON_DEVICE,
        // The library
        PACK_FILE_MISSING,
        PACK_ALREADY_IN_LIBRARY,
        PACK_UNREADABLE,
        STORY_INCOMPLETE,
        IMAGE_UNREADABLE,
        AUDIO_UNREADABLE,
        COMPUTER_DISK_FULL,
        PERMISSION_DENIED,
        // The application
        BUSY,
        // Anything else
        UNKNOWN
    }

    private final Code code;
    private final String detail;

    public OperationFailure(Code code, String message) {
        this(code, message, null, null);
    }

    public OperationFailure(Code code, String message, Throwable cause) {
        this(code, message, null, cause);
    }

    /** @param detail what the explanation names, such as the scene holding an unreadable image */
    public OperationFailure(Code code, String message, String detail, Throwable cause) {
        super(message, cause);
        this.code = code;
        this.detail = detail;
    }

    public Code getCode() {
        return code;
    }

    /** What is known about any failure, looking through the wrappers it went through on its way. */
    public static OperationFailure of(Throwable failure) {
        for (Throwable current = failure; current != null; current = current.getCause()) {
            if (current instanceof OperationFailure) {
                return (OperationFailure) current;
            }
            if (current instanceof AssetConversionException) {
                AssetConversionException asset = (AssetConversionException) current;
                Code code = asset.getKind() == AssetConversionException.Kind.IMAGE ? Code.IMAGE_UNREADABLE : Code.AUDIO_UNREADABLE;
                return new OperationFailure(code, asset.getMessage(), asset.getAssetLabel(), failure);
            }
            if (current instanceof AccessDeniedException) {
                return new OperationFailure(Code.PERMISSION_DENIED, current.toString(), current.getMessage(), failure);
            }
        }
        StoryTellerException.Reason reason = StoryTellerException.reasonOf(failure);
        Code code = reason == StoryTellerException.Reason.OTHER ? Code.UNKNOWN : Code.valueOf(reason.name());
        return new OperationFailure(code, technicalMessage(failure), failure);
    }

    public JsonObject toJson() {
        JsonObject json = new JsonObject().put("code", code.name()).put("message", getMessage());
        return detail == null ? json : json.put("detail", detail);
    }

    /** The chain of messages, which says where a failure really comes from, without the stack. */
    private static String technicalMessage(Throwable failure) {
        StringBuilder message = new StringBuilder();
        String previous = null;
        for (Throwable current = failure; current != null; current = current.getCause()) {
            String text = current.getMessage() == null ? current.getClass().getSimpleName() : current.getMessage();
            // Wrapping an exception copies its message; once is enough
            if (previous == null || !previous.contains(text)) {
                message.append(message.length() == 0 ? "" : " / ").append(text);
                previous = text;
            }
        }
        return message.toString();
    }
}
