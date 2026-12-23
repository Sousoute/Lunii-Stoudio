/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.driver;

public class StoryTellerException extends RuntimeException {

    /**
     * What went wrong, for the failures the person using STUdio can do something about.
     *
     * <p>The message stays what it is, a technical sentence for the log. The reason is what the
     * interface translates into an explanation and an instruction.
     */
    public enum Reason {
        NO_DEVICE,
        /** The system refuses to write to the device, usually after it was unplugged without being ejected. */
        DEVICE_READ_ONLY,
        NOT_ENOUGH_SPACE,
        UNSUPPORTED_DEVICE,
        PACK_NOT_FOUND,
        PACK_INDEX_UNREADABLE,
        /** An interrupted transfer left files behind; removing them is safe and can be offered. */
        LEFTOVERS,
        /** An interrupted transfer left an index behind that may be the only good one. Never removed. */
        PACK_INDEX_UNCERTAIN,
        /** Another pack already lives in the folder this one would use. */
        FOLDER_IN_USE,
        TRANSFER_IN_PROGRESS,
        PACK_ALREADY_ON_DEVICE,
        OTHER
    }

    private final Reason reason;

    public StoryTellerException(String message) {
        this(Reason.OTHER, message, null);
    }

    public StoryTellerException(String message, Throwable cause) {
        this(Reason.OTHER, message, cause);
    }

    public StoryTellerException(Throwable cause) {
        super(cause);
        this.reason = Reason.OTHER;
    }

    public StoryTellerException(Reason reason, String message) {
        this(reason, message, null);
    }

    public StoryTellerException(Reason reason, String message, Throwable cause) {
        super(message, cause);
        this.reason = reason;
    }

    public Reason getReason() {
        return reason;
    }

    /** The first precise reason found in a chain of causes, however deeply it was wrapped. */
    public static Reason reasonOf(Throwable failure) {
        for (Throwable current = failure; current != null; current = current.getCause()) {
            if (current instanceof StoryTellerException
                    && ((StoryTellerException) current).getReason() != Reason.OTHER) {
                return ((StoryTellerException) current).getReason();
            }
        }
        return Reason.OTHER;
    }
}
