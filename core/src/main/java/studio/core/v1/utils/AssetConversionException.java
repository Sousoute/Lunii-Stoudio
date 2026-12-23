/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.utils;

import studio.core.v1.model.StageNode;

/** An image or a sound of a pack that cannot be converted, and where to find it. */
public class AssetConversionException extends Exception {

    public enum Kind { IMAGE, AUDIO }

    private final Kind kind;
    private final String assetLabel;

    private AssetConversionException(Kind kind, String assetLabel, Throwable cause) {
        super("Failed to convert the " + kind.name().toLowerCase() + " asset of `" + assetLabel + "`", cause);
        this.kind = kind;
        this.assetLabel = assetLabel;
    }

    static AssetConversionException ofImage(StageNode node, Throwable cause) {
        return new AssetConversionException(Kind.IMAGE, label(node, node.getImage().getName()), cause);
    }

    static AssetConversionException ofAudio(StageNode node, Throwable cause) {
        return new AssetConversionException(Kind.AUDIO, label(node, node.getAudio().getName()), cause);
    }

    /** The name of the scene, which is what the editor shows. File names are digests in most packs. */
    private static String label(StageNode node, String assetName) {
        if (node.getEnriched() != null && node.getEnriched().getName() != null
                && !node.getEnriched().getName().trim().isEmpty()) {
            return node.getEnriched().getName();
        }
        return assetName;
    }

    public Kind getKind() {
        return kind;
    }

    public String getAssetLabel() {
        return assetLabel;
    }
}
