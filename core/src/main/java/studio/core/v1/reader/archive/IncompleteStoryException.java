/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.reader.archive;

import java.io.IOException;

/**
 * A story one of whose links leads nowhere, or whose image or sound is not in the archive. On a
 * device, whoever gets there is stuck, or hears nothing.
 */
public class IncompleteStoryException extends IOException {

    private final String nodeName;

    public IncompleteStoryException(String nodeName) {
        super("Something is missing from `" + nodeName + "`: a link, an image or a sound");
        this.nodeName = nodeName;
    }

    /** The name of the node something is missing from, which is what the editor shows. */
    public String getNodeName() {
        return nodeName;
    }
}
