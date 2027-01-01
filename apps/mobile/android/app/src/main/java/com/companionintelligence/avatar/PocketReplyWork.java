package com.companionintelligence.avatar;

import java.util.concurrent.Callable;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.LongSupplier;

/** Process-local scheduling hint for optional decoder preparation. No turn data. */
final class PocketReplyWork {
    static final PocketReplyWork SHARED = new PocketReplyWork(System::nanoTime);

    private final LongSupplier clock;
    private final AtomicInteger active = new AtomicInteger();
    private volatile long finished;

    PocketReplyWork(LongSupplier clock) { this.clock = clock; }

    <T> T run(String op, Callable<T> work) throws Exception {
        if (!"begin".equals(op) && !"next".equals(op) && !"speech".equals(op)) return work.call();
        active.incrementAndGet();
        try (PocketTurnPriority ignored = PocketTurnPriority.acquire()) {
            return work.call();
        } finally {
            // Publish the grace period before releasing the last worker.
            finished = clock.getAsLong();
            active.decrementAndGet();
        }
    }

    boolean busy(long frameNs) {
        if (active.get() != 0) return true;
        long last = finished;
        return last != 0 && frameNs - last < 300_000_000L;
    }
}
