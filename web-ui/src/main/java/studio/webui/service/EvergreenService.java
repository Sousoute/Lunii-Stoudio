/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.config.ConfigRetriever;
import io.vertx.config.ConfigRetrieverOptions;
import io.vertx.config.ConfigStoreOptions;
import io.vertx.core.Future;
import io.vertx.core.Promise;
import io.vertx.core.Vertx;
import io.vertx.core.buffer.Buffer;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import io.vertx.ext.web.client.HttpResponse;
import io.vertx.ext.web.client.WebClient;

public class EvergreenService {

    public static final String GITHUB_API_FQDN = "api.github.com";
    public static final String GITHUB_RAW_FQDN = "raw.githubusercontent.com";
    public static final String GITHUB_API_ROOT = "/repos/Sousoute/Lunii-Stoudio";
    public static final String GITHUB_API_LATEST_RELEASE = GITHUB_API_ROOT + "/releases/latest";
    public static final String GITHUB_API_ANNOUNCE_COMMIT = GITHUB_API_ROOT + "/commits?path=ANNOUNCE.md";
    public static final String GITHUB_API_ANNOUNCE_CONTENT = "/Sousoute/Lunii-Stoudio/master/ANNOUNCE.md";

    public static final String GITHUB_API_BUILTIN_ANNOUNCE_CONTENT_EN = "### Good news, everyone!\n\nLunii Stoudio is improving, at a slow but steady pace, and that's primarily thanks to your feedback. Thanks for letting me know what's missing or broken (and also what's not \uD83D\uDE01)!\n\nTo better benefit from this feedback, I wanted a way to communicate directly to you and let you know how Lunii Stoudio is evolving. So here it is: **a brand new announce mechanism!**\n\nI plan to use it sparsely, to announce major features and occasionally request your feedback (a beta version will be released soon). These announces **are only displayed once**, and **you can opt-out if you feel like it**.\n\nHere's to all the great story packs you're building! \uD83C\uDF7B";
    public static final String GITHUB_API_BUILTIN_ANNOUNCE_CONTENT_FR = "### Good news, everyone!\n\nLunii Stoudio s'améliore, lentement mais sûrement, et le mérite en revient grandement à tous vos retours. Merci de me faire savoir ce qu'il manque ou ce qui est cassé (et aussi ce qui ne l'est pas \uD83D\uDE01) !\n\nPour tirer avantage au mieux de vos retours, je souhaitais pouvoir communiquer directement avec vous pour vous faire part des évolutions de Lunii Stoudio. Alors le voici : **le tout nouveau mécanisme d'annonces !**\n\nJe prévois de l'utiliser avec parcimonie, pour annoncer les fonctionnalités majeures et faire appel à vous occasionnellement (une version bêta va bientôt voir le jour). Ces annonces **ne s'afficheront qu'une fois**, et **vous pouvez les désactiver si vous le souhaitez**.\n\nÀ tous les packs d'histoires que vous créerez ! \uD83C\uDF7B";

    private final Logger LOGGER = LoggerFactory.getLogger(EvergreenService.class);

    private ConfigRetriever configRetriever;
    private WebClient webClient;

    public EvergreenService(Vertx vertx) {
        ConfigStoreOptions propertiesStore = new ConfigStoreOptions()
                .setType("file")
                .setFormat("properties")
                // Raw, or else version 1.0 is read as the number 1
                .setConfig(new JsonObject().put("path", "evergreen.properties").put("raw-data", true));
        ConfigRetrieverOptions options = new ConfigRetrieverOptions().addStore(propertiesStore);
        configRetriever = ConfigRetriever.create(vertx, options);
        webClient = WebClient.create(vertx);
    }

    public Future<JsonObject> infos() {
        Future<JsonObject> future = Future.future();
        configRetriever.getConfig(ar -> {
            if (ar.succeeded()) {
                future.tryComplete(ar.result());
            } else {
                future.tryFail(ar.cause());
            }
        });
        return future;
    }

    public Future<JsonObject> latest() {
        // Latest available release (from github)
        return get(GITHUB_API_FQDN, GITHUB_API_LATEST_RELEASE).map(response ->
                // There may be no release at all, and then nothing newer than this version
                response.statusCode() == 404 ? new JsonObject() : successful(response).bodyAsJsonObject());
    }

    public Future<JsonObject> announce() {
        // Get announce's last modification date (from github)
        return get(GITHUB_API_FQDN, GITHUB_API_ANNOUNCE_COMMIT).compose(commitsResponse -> {
            JsonArray commits = successful(commitsResponse).bodyAsJsonArray();
            if (commits.isEmpty()) {
                // First announce
                return Future.succeededFuture(new JsonObject()
                        .put("date", "2020-05-12T00:00:00.000Z")
                        .put("content", GITHUB_API_BUILTIN_ANNOUNCE_CONTENT_EN + "\n\n-----\n\n" + GITHUB_API_BUILTIN_ANNOUNCE_CONTENT_FR)
                );
            }
            String commitDate = commits.getJsonObject(0).getJsonObject("commit").getJsonObject("committer").getString("date");
            // Get announce content (from github)
            return get(GITHUB_RAW_FQDN, GITHUB_API_ANNOUNCE_CONTENT).map(contentResponse ->
                    new JsonObject().put("date", commitDate).put("content", successful(contentResponse).bodyAsString()));
        });
    }

    private Future<HttpResponse<Buffer>> get(String host, String path) {
        Promise<HttpResponse<Buffer>> response = Promise.promise();
        webClient.get(443, host, path).ssl(true).timeout(10_000).send(response);
        return response.future();
    }

    /** Something other than GitHub may well answer: a proxy, or the sign-in page of a public network. */
    private static HttpResponse<Buffer> successful(HttpResponse<Buffer> response) {
        if (response.statusCode() != 200) {
            throw new IllegalStateException("Unexpected answer: " + response.statusCode() + " " + response.statusMessage());
        }
        return response;
    }

}
