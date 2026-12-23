/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.reader.archive;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveInputStream;
import org.apache.commons.io.IOUtils;
import studio.core.v1.Constants;
import studio.core.v1.model.*;
import studio.core.v1.model.enriched.EnrichedNodeMetadata;
import studio.core.v1.model.enriched.EnrichedNodePosition;
import studio.core.v1.model.enriched.EnrichedNodeType;
import studio.core.v1.model.enriched.EnrichedPackMetadata;
import studio.core.v1.model.metadata.StoryPackMetadata;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipFile;

public class ArchiveStoryPackReader {

    private static final String ASSETS_FOLDER = "assets/";

    /** The screen of the device is small, and so are its images. The library keeps those it shows. */
    private static final long MAX_COVER_SIZE = 1024 * 1024;

    private static final Logger LOGGER = Logger.getLogger(ArchiveStoryPackReader.class.getName());

    /**
     * Reads what the library displays about a pack, going straight to the two entries that hold it.
     *
     * <p>A zip ends with a table of contents, which only a file gives access to. A stream has to be
     * walked from the start instead, and a pack being mostly audio, that means decompressing all of it
     * to reach a title.
     */
    public StoryPackMetadata readMetadata(Path file) throws IOException {
        try (ZipFile zip = new ZipFile(file.toFile())) {
            StoryPackMetadata metadata = new StoryPackMetadata(Constants.PACK_FORMAT_ARCHIVE);
            JsonObject descriptor = null;
            Map<String, ZipEntry> assets = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                assetName(entry).ifPresent(name -> assets.put(name, entry));
                if (isStoryDescriptor(entry) || isThumbnail(entry)) {
                    try (InputStream content = zip.getInputStream(entry)) {
                        JsonObject root = readMetadataEntry(entry, content, metadata);
                        descriptor = root != null ? root : descriptor;
                    }
                }
            }
            if (descriptor == null) {
                return null;
            }
            new StoryInventory(descriptor, assets.keySet()).describe(metadata);
            // The image children see stands in for the one that was left out
            Optional<ZipEntry> cover = StoryInventory.coverImage(descriptor).map(assets::get);
            if (metadata.getThumbnail() == null && cover.isPresent() && cover.get().getSize() <= MAX_COVER_SIZE) {
                try (InputStream content = zip.getInputStream(cover.get())) {
                    metadata.setThumbnail(IOUtils.toByteArray(content));
                } catch (IOException e) {
                    LOGGER.log(Level.FINE, "Unreadable cover in " + file, e);
                }
            }
            return metadata;
        } catch (ZipException e) {
            // This reader is the stricter of the two: it refuses the whole archive over a file name that
            // is not UTF-8, which older zip tools produce for any accented name.
            LOGGER.log(Level.FINE, "No direct access to " + file + ", reading it sequentially", e);
            try (InputStream in = new BufferedInputStream(Files.newInputStream(file))) {
                return readMetadata(in);
            }
        }
    }

    public StoryPackMetadata readMetadata(InputStream inputStream) throws IOException {
        // Zip archive contains a json file and separate assets
        ZipArchiveInputStream zis = new ZipArchiveInputStream(inputStream);

        // Pack metadata model
        StoryPackMetadata metadata = new StoryPackMetadata(Constants.PACK_FORMAT_ARCHIVE);

        JsonObject descriptor = null;
        Set<String> assets = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);

        ZipArchiveEntry entry;
        while((entry = zis.getNextEntry()) != null) {
            assetName(entry).ifPresent(assets::add);
            JsonObject root = readMetadataEntry(entry, zis, metadata);
            descriptor = root != null ? root : descriptor;
        }

        zis.close();

        if (descriptor == null) {
            return null;
        }
        new StoryInventory(descriptor, assets).describe(metadata);
        return metadata;
    }

    private static boolean isStoryDescriptor(ZipEntry entry) {
        return !entry.isDirectory() && isAt(path(entry), "story.json");
    }

    private static boolean isThumbnail(ZipEntry entry) {
        return !entry.isDirectory() && isAt(path(entry), "thumbnail.png");
    }

    /** At the root, or in the folder people compressed instead of its content. */
    private static boolean isAt(String path, String name) {
        String lowerCasePath = path.toLowerCase(Locale.ROOT);
        // The copies macOS adds to archives, which hold something else under the same names
        return !lowerCasePath.startsWith("__macosx/")
                && (lowerCasePath.equals(name) || lowerCasePath.endsWith("/" + name));
    }

    /** The name of an asset, or nothing if this entry is not one. */
    private static Optional<String> assetName(ZipEntry entry) {
        String path = path(entry);
        int folder = path.startsWith(ASSETS_FOLDER) ? 0 : path.indexOf("/" + ASSETS_FOLDER) + 1;
        return entry.isDirectory() || path.startsWith("__MACOSX/") || !path.startsWith(ASSETS_FOLDER, folder)
                ? Optional.empty()
                : Optional.of(path.substring(folder + ASSETS_FOLDER.length()));
    }

    /** Some Windows tools separate folders their own way. */
    private static String path(ZipEntry entry) {
        return entry.getName().replace('\\', '/');
    }

    /** The content of the descriptor, when that is what this entry is. */
    private JsonObject readMetadataEntry(ZipEntry entry, InputStream content, StoryPackMetadata metadata) throws IOException {
        // Story descriptor file: story.json
        if (isStoryDescriptor(entry)) {
            JsonObject root = parseJson(content);

            // Read metadata
            metadata.setVersion(root.get("version").getAsShort());
            Optional.ofNullable(root.get("title")).filter(JsonElement::isJsonPrimitive).ifPresent(title ->
                    metadata.setTitle(title.getAsString())
            );
            Optional.ofNullable(root.get("description")).filter(JsonElement::isJsonPrimitive).ifPresent(desc ->
                    metadata.setDescription(desc.getAsString())
            );
            // TODO Thumbnail?

            // Night mode
            metadata.setNightModeAvailable(Optional.ofNullable(root.get("nightModeAvailable")).map(JsonElement::getAsBoolean).orElse(false));

            // Read first stage node
            JsonObject mainStageNode = root.getAsJsonArray("stageNodes").get(0).getAsJsonObject();
            metadata.setUuid(validUuid(mainStageNode.get("uuid").getAsString()));
            return root;
        }
        // Pack thumbnail
        else if (isThumbnail(entry)) {
            metadata.setThumbnail(IOUtils.toByteArray(content));
        }
        // Ignore asset files
        return null;
    }

    /**
     * The identifier itself when it is a UUID, otherwise a UUID derived from it.
     *
     * <p>Devices know packs by their UUID and nothing else, but some packs carry identifiers such as
     * "FAC5562D". Deriving always gives the same result, so such a pack is recognised wherever it is
     * met: in the library, once converted, and on the device.
     */
    private static String validUuid(String identifier) {
        try {
            UUID.fromString(identifier);
            return identifier;
        } catch (IllegalArgumentException e) {
            return UUID.nameUUIDFromBytes(identifier.getBytes(StandardCharsets.UTF_8)).toString();
        }
    }

    private static String nodeName(JsonObject node) {
        return Optional.ofNullable(node.get("name")).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString)
                // Those the editor makes several nodes of, under a single name
                .map(name -> name.replaceFirst("\\.(question|options|story)(action|stage)$", ""))
                .orElseGet(() -> (node.has("uuid") ? node.get("uuid") : node.get("id")).getAsString());
    }

    /** Always UTF-8, which is what JSON is, whatever the machine's own encoding. */
    private static JsonObject parseJson(InputStream content) {
        return JsonParser.parseReader(new InputStreamReader(content, StandardCharsets.UTF_8)).getAsJsonObject();
    }

    public StoryPack read(InputStream inputStream) throws IOException {

        // Zip archive contains a json file and separate assets
        ZipArchiveInputStream zis = new ZipArchiveInputStream(inputStream);

        // Store assets bytes
        TreeMap<String, byte[]> assets = new TreeMap<>();

        // Story pack model
        boolean factoryDisabled = false;
        short version = 0;
        // Keep stage nodes in the order they appear
        LinkedHashMap<String, StageNode> stageNodes = new LinkedHashMap<>();
        // Keep asset name to stage nodes map
        // Some tools do not write the same case in the descriptor and in the archive
        Map<String, List<StageNode>> assetToStageNodes = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        // And the name of the first of these stage nodes, to tell where one is missing
        Map<String, String> assetToNodeName = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        // Keep first node
        StageNode squareOne = null;
        // Enriched pack metadata
        EnrichedPackMetadata enrichedPack = null;
        boolean nightModeAvailable = false;


        ZipArchiveEntry entry;
        while((entry = zis.getNextEntry()) != null) {
            // Story descriptor file: story.json
            if (isStoryDescriptor(entry)) {
                JsonObject root = parseJson(zis);

                // Read metadata
                version = root.get("version").getAsShort();
                // Read (optional) enriched pack metadata
                Optional<String> maybeTitle = Optional.ofNullable(root.get("title")).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString);
                Optional<String> maybeDescription = Optional.ofNullable(root.get("description")).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString);
                // TODO Thumbnail?
                if (maybeTitle.isPresent() || maybeDescription.isPresent()) {
                    enrichedPack = new EnrichedPackMetadata(maybeTitle.orElse(null), maybeDescription.orElse(null));
                }

                // Night mode
                nightModeAvailable = Optional.ofNullable(root.get("nightModeAvailable")).map(JsonElement::getAsBoolean).orElse(false);

                // Read action nodes
                TreeMap<String, ActionNode> actionNodes = new TreeMap<>();
                Iterator<JsonElement> actionsIter = root.getAsJsonArray("actionNodes").iterator();
                while (actionsIter.hasNext()) {
                    JsonObject node = actionsIter.next().getAsJsonObject();

                    // Read (optional) enriched node metadata
                    EnrichedNodeMetadata enrichedNodeMetadata = readEnrichedNodeMetadata(node);

                    actionNodes.put(node.get("id").getAsString(), new ActionNode(enrichedNodeMetadata));
                }

                // Read stage nodes
                Iterator<JsonElement> stagesIter = root.getAsJsonArray("stageNodes").iterator();
                while (stagesIter.hasNext()) {
                    JsonObject node = stagesIter.next().getAsJsonObject();
                    String uuid = validUuid(node.get("uuid").getAsString());
                    Transition okTransition = null;
                    if (node.get("okTransition") != null && node.get("okTransition").isJsonObject()) {
                        ActionNode actionNode = actionNodes.get(node.getAsJsonObject("okTransition").get("actionNode").getAsString());
                        if (actionNode == null) {
                            throw new IncompleteStoryException(nodeName(node));
                        }
                        okTransition = new Transition(actionNode, node.getAsJsonObject("okTransition").get("optionIndex").getAsShort());
                    }
                    Transition homeTransition = null;
                    if (node.get("homeTransition") != null && node.get("homeTransition").isJsonObject()) {
                        ActionNode actionNode = actionNodes.get(node.getAsJsonObject("homeTransition").get("actionNode").getAsString());
                        if (actionNode == null) {
                            throw new IncompleteStoryException(nodeName(node));
                        }
                        homeTransition = new Transition(actionNode, node.getAsJsonObject("homeTransition").get("optionIndex").getAsShort());
                    }
                    JsonObject controlSettings = node.getAsJsonObject("controlSettings");

                    // Read (optional) enriched node metadata
                    EnrichedNodeMetadata enrichedNodeMetadata = readEnrichedNodeMetadata(node);

                    StageNode stageNode = new StageNode(
                            uuid,
                            null,
                            null,
                            okTransition,
                            homeTransition,
                            new ControlSettings(
                                    controlSettings.get("wheel").getAsBoolean(),
                                    controlSettings.get("ok").getAsBoolean(),
                                    controlSettings.get("home").getAsBoolean(),
                                    controlSettings.get("pause").getAsBoolean(),
                                    controlSettings.get("autoplay").getAsBoolean()
                            ),
                            enrichedNodeMetadata
                    );

                    if (node.get("squareOne") != null && node.get("squareOne").getAsBoolean()) {
                        squareOne = stageNode;
                    }

                    if (node.get("image") != null && !node.get("image").isJsonNull()) {
                        String imageAssetName = node.get("image").getAsString();
                        List<StageNode> atsn = assetToStageNodes.getOrDefault(imageAssetName, new ArrayList<>());
                        atsn.add(stageNode);
                        assetToStageNodes.put(imageAssetName, atsn);
                        assetToNodeName.putIfAbsent(imageAssetName, nodeName(node));
                    }
                    if (node.get("audio") != null && !node.get("audio").isJsonNull()) {
                        String audioAssetName = node.get("audio").getAsString();
                        List<StageNode> atsn = assetToStageNodes.getOrDefault(audioAssetName, new ArrayList<>());
                        atsn.add(stageNode);
                        assetToStageNodes.put(audioAssetName, atsn);
                        assetToNodeName.putIfAbsent(audioAssetName, nodeName(node));
                    }

                    stageNodes.put(uuid, stageNode);
                }

                // Link action nodes to stage nodes
                actionsIter = root.getAsJsonArray("actionNodes").iterator();
                while (actionsIter.hasNext()) {
                    JsonObject node = actionsIter.next().getAsJsonObject();
                    ActionNode actionNode = actionNodes.get(node.get("id").getAsString());
                    List<StageNode> options = new ArrayList<>();
                    Iterator<JsonElement> optionsIter = node.getAsJsonArray("options").iterator();
                    while (optionsIter.hasNext()) {
                        JsonElement option = optionsIter.next();
                        StageNode stageNode = option.isJsonNull() ? null : stageNodes.get(validUuid(option.getAsString()));
                        if (stageNode == null) {
                            throw new IncompleteStoryException(nodeName(node));
                        }
                        options.add(stageNode);
                    }
                    actionNode.setOptions(options);
                }

            }
            // Separate asset files
            else if (assetName(entry).isPresent()) {
                assets.put(assetName(entry).get(), IOUtils.toByteArray(zis));
            }
        }

        // A scene without its sound would be converted, and silent on the device, without a word
        assets.keySet().forEach(assetToNodeName::remove);
        if (!assetToNodeName.isEmpty()) {
            throw new IncompleteStoryException(assetToNodeName.values().iterator().next());
        }

        // Update assets in stage nodes
        for (Map.Entry<String, byte[]> assetEntry : assets.entrySet()) {
            String assetName = assetEntry.getKey();
            int dotIndex = assetName.lastIndexOf(".");
            String extension = dotIndex < 0 ? "" : assetName.substring(dotIndex).toLowerCase();

            // Stage nodes explicitly reference their assets' filenames
            List<StageNode> stageNodesReferencingAsset = assetToStageNodes.get(assetName);
            if (stageNodesReferencingAsset != null && !stageNodesReferencingAsset.isEmpty()) {
                for (StageNode stageNode : stageNodesReferencingAsset) {
                    switch (extension.toLowerCase()) {
                        case ".bmp":
                            stageNode.setImage(new ImageAsset("image/bmp", assetEntry.getValue(), assetName));
                            break;
                        case ".png":
                            stageNode.setImage(new ImageAsset("image/png", assetEntry.getValue(), assetName));
                            break;
                        case ".jpg":
                        case ".jpeg":
                            stageNode.setImage(new ImageAsset("image/jpeg", assetEntry.getValue(), assetName));
                            break;
                        case ".wav":
                            stageNode.setAudio(new AudioAsset("audio/x-wav", assetEntry.getValue(), assetName));
                            break;
                        case ".mp3":
                            stageNode.setAudio(new AudioAsset("audio/mpeg", assetEntry.getValue(), assetName));
                            break;
                        case ".ogg":
                        case ".oga":
                            stageNode.setAudio(new AudioAsset("audio/ogg", assetEntry.getValue(), assetName));
                            break;
                        default:
                            // Unsupported asset
                    }
                }
            }
        }

        zis.close();

        // Make sure the first node is actually 'square one'
        List<StageNode> nodes = new ArrayList<>(stageNodes.values());
        if (squareOne != null) {
            nodes.remove(squareOne);
            nodes.add(0, squareOne);
        }

        return new StoryPack(nodes.get(0).getUuid(), factoryDisabled, version, nodes, enrichedPack, nightModeAvailable);
    }

    private EnrichedNodeMetadata readEnrichedNodeMetadata(JsonObject node) {
        Optional<String> maybeName = Optional.ofNullable(node.get("name")).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString);
        Optional<String> maybeType = Optional.ofNullable(node.get("type")).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString);
        Optional<String> maybeGroupId = Optional.ofNullable(node.get("groupId")).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString);
        Optional<JsonObject> maybePosition = Optional.ofNullable(node.get("position")).filter(JsonElement::isJsonObject).map(JsonElement::getAsJsonObject);
        if (maybeName.isPresent() || maybeType.isPresent() || maybeGroupId.isPresent() || maybePosition.isPresent()) {
            return new EnrichedNodeMetadata(
                    maybeName.orElse(null),
                    maybeType.map(EnrichedNodeType::fromLabel).orElse(null),
                    maybeGroupId.orElse(null),
                    maybePosition
                            .map(position -> new EnrichedNodePosition(
                                    position.get("x").getAsShort(),
                                    position.get("y").getAsShort()))
                            .orElse(null)
            );
        }
        return null;
    }
}
