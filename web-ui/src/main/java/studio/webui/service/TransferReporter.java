/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package studio.webui.service;

import io.vertx.core.eventbus.EventBus;
import io.vertx.core.json.JsonObject;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import studio.driver.event.TransferProgressListener;
import studio.driver.model.TransferStatus;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.UnaryOperator;

/** Tells the page how one transfer is going, and how it ended. */
class TransferReporter implements TransferProgressListener {

    /**
     * The page learns the identifier of a transfer from the response to its request, and only then
     * subscribes to it. An outcome published sooner is lost, and the page waits for it forever.
     */
    private static final Executor ONCE_THE_PAGE_LISTENS = CompletableFuture.delayedExecutor(500, TimeUnit.MILLISECONDS);

    /** How many transfers are under way, in the whole application. */
    private static final AtomicInteger UNDER_WAY = new AtomicInteger();

    private final Logger LOGGER = LoggerFactory.getLogger(TransferReporter.class);

    private final EventBus eventBus;
    private final String transferId = UUID.randomUUID().toString();

    TransferReporter(EventBus eventBus) {
        this.eventBus = eventBus;
    }

    static boolean isAnyUnderWay() {
        return UNDER_WAY.get() > 0;
    }

    /**
     * Follows a transfer to its end.
     *
     * @param explain turns a raw failure into the one worth reporting
     * @return the identifier the page needs to follow it too. When the transfer was refused before it
     *         even started there is nothing to follow, and the refusal is the answer.
     */
    CompletableFuture<Optional<String>> follow(CompletableFuture<TransferStatus> transfer, UnaryOperator<Throwable> explain) {
        if (transfer.isCompletedExceptionally()) {
            return transfer.handle((status, failure) -> {
                throw OperationFailure.of(explain.apply(failure));
            });
        }
        UNDER_WAY.incrementAndGet();
        transfer.whenComplete((status, failure) -> UNDER_WAY.decrementAndGet());
        transfer.whenCompleteAsync((status, failure) -> {
            JsonObject outcome = new JsonObject().put("success", failure == null);
            if (failure != null) {
                LOGGER.error("Transfer " + transferId + " failed", failure);
                outcome.mergeIn(OperationFailure.of(explain.apply(failure)).toJson());
            } else {
                LOGGER.info("Transfer " + transferId + " complete");
            }
            eventBus.send("storyteller.transfer." + transferId + ".done", outcome);
        }, ONCE_THE_PAGE_LISTENS);
        return CompletableFuture.completedFuture(Optional.of(transferId));
    }

    @Override
    public void onProgress(TransferStatus status) {
        double progress = (double) status.getTransferred() / (double) status.getTotal();
        LOGGER.debug("Transfer " + transferId + ": " + status.getTransferred() + " / " + status.getTotal());
        eventBus.send("storyteller.transfer." + transferId + ".progress", new JsonObject().put("progress", progress));
    }

    @Override
    public void onComplete(TransferStatus status) {
        // Reported by follow(), which also knows about failures
    }
}
