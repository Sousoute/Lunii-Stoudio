/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.core.v1.reader.archive;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import studio.core.v1.model.metadata.StoryPackMetadata;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * What a story holds and what it lacks, from its descriptor and the names of its files alone: a library
 * is listed often, and holds gigabytes of sound.
 */
final class StoryInventory {

    private final List<JsonObject> stages;
    private final List<JsonObject> actions;
    private final Set<String> assets;

    /** @param assets their names, in a set that looks them up the way they are looked up when read */
    StoryInventory(JsonObject descriptor, Set<String> assets) {
        this.stages = objects(descriptor, "stageNodes");
        this.actions = objects(descriptor, "actionNodes");
        this.assets = assets;
    }

    void describe(StoryPackMetadata metadata) {
        metadata.setStoryCount((int) stages.stream().filter(StoryInventory::isStory).count());
        metadata.setMissingCount(missingFromStages() + missingFromChoices());
    }

    static Optional<String> coverImage(JsonObject descriptor) {
        return objects(descriptor, "stageNodes").stream().findFirst().flatMap(cover -> text(cover, "image"));
    }

    /** A sound that can be paused is a story, whatever made the file: the others are read in one go. */
    private static boolean isStory(JsonObject stage) {
        String type = text(stage, "type").orElse("stage");
        return type.equals("story") || type.equals("stage") && text(stage, "audio").isPresent() && has(stage, "pause");
    }

    private int missingFromStages() {
        Map<String, Integer> choices = new HashMap<>();
        actions.forEach(action -> text(action, "id").ifPresent(id -> choices.put(id, options(action).size())));
        int missing = 0;
        for (JsonObject stage : stages) {
            String type = text(stage, "type").orElse("stage");
            for (String kind : new String[]{"image", "audio"}) {
                if (text(stage, kind).filter(name -> !assets.contains(name)).isPresent()) {
                    missing++;
                }
            }
            if (!type.equals("menu.questionstage") && !text(stage, "image").isPresent() && !text(stage, "audio").isPresent()) {
                missing++;
            }
            JsonElement next = stage.get("okTransition");
            if (next != null && next.isJsonObject()) {
                Integer size = text(next.getAsJsonObject(), "actionNode").map(choices::get).orElse(null);
                JsonElement index = next.getAsJsonObject().get("optionIndex");
                if (size == null || index != null && index.isJsonPrimitive() && index.getAsInt() >= size) {
                    missing++;
                }
            } else if (type.equals("menu.optionstage")
                    || (type.equals("stage") || type.equals("cover")) && (has(stage, "ok") || has(stage, "autoplay") && !isStory(stage))) {
                // It goes on, and there is nothing after it: only a story may be the end
                missing++;
            }
        }
        return missing;
    }

    private int missingFromChoices() {
        Set<String> known = stages.stream().map(stage -> text(stage, "uuid").orElse("")).collect(Collectors.toSet());
        int missing = 0;
        for (JsonObject action : actions) {
            for (JsonElement option : options(action)) {
                if (!option.isJsonPrimitive() || !known.contains(option.getAsString())) {
                    missing++;
                }
            }
        }
        return missing;
    }

    private static JsonArray options(JsonObject action) {
        JsonElement options = action.get("options");
        return options != null && options.isJsonArray() ? options.getAsJsonArray() : new JsonArray();
    }

    private static boolean has(JsonObject stage, String control) {
        JsonElement controls = stage.get("controlSettings");
        JsonElement value = controls != null && controls.isJsonObject() ? controls.getAsJsonObject().get(control) : null;
        return value != null && value.isJsonPrimitive() && value.getAsBoolean();
    }

    private static Optional<String> text(JsonObject node, String key) {
        return Optional.ofNullable(node.get(key)).filter(JsonElement::isJsonPrimitive).map(JsonElement::getAsString)
                .filter(value -> !value.isEmpty());
    }

    private static List<JsonObject> objects(JsonObject descriptor, String key) {
        List<JsonObject> objects = new ArrayList<>();
        JsonElement array = descriptor.get(key);
        if (array != null && array.isJsonArray()) {
            array.getAsJsonArray().forEach(element -> {
                if (element.isJsonObject()) {
                    objects.add(element.getAsJsonObject());
                }
            });
        }
        return objects;
    }
}
