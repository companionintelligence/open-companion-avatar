package computer.ci.avatar;

import static org.junit.Assert.*;
import java.io.IOException;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public final class OfflineEarTest {
    @Test(timeout=5000) public void duplicateStartAndSingleOwner() throws Exception {
        OfflineEar.Handoff handoff = new OfflineEar.Handoff();
        AtomicInteger opened = new AtomicInteger(), dropped = new AtomicInteger();
        CountDownLatch running = new CountDownLatch(1), resume = new CountDownLatch(1);
        assertEquals(0, handoff.take());
        handoff.begin(() -> {
            opened.incrementAndGet();
            running.countDown();
            resume.await();
            return 101;
        }, h -> dropped.incrementAndGet(), 1000);
        assertTrue(running.await(2, TimeUnit.SECONDS));
        handoff.begin(() -> opened.incrementAndGet(), h -> dropped.incrementAndGet(), 1000);
        CompletableFuture<Long> a = CompletableFuture.supplyAsync(handoff::take);
        CompletableFuture<Long> b = CompletableFuture.supplyAsync(handoff::take);
        resume.countDown();
        assertEquals(101, a.get()+b.get());
        assertEquals(1, opened.get());
        assertEquals(0, dropped.get());
        assertEquals(0, handoff.take());
    }

    @Test(timeout=5000) public void expiryReleasesOnceAndAllowsNextLaunch() throws Exception {
        OfflineEar.Handoff handoff = new OfflineEar.Handoff();
        BlockingQueue<Long> drops = new LinkedBlockingQueue<>();
        handoff.begin(() -> 42, drops::add, 10);
        assertEquals(Long.valueOf(42), drops.poll(2, TimeUnit.SECONDS));
        assertEquals(0, handoff.take());
        handoff.begin(() -> 93, drops::add, 1000);
        assertEquals(93, handoff.take());
        assertTrue(drops.isEmpty());
    }

    @Test(timeout=5000) public void failedPreloadFallsBack() {
        for (OfflineEar.Handoff.Open open : new OfflineEar.Handoff.Open[] {
                () -> { throw new IOException(); }, () -> { throw new UnsatisfiedLinkError(); }, () -> 0 }) {
            OfflineEar.Handoff handoff = new OfflineEar.Handoff();
            handoff.begin(open, h -> fail(), 1000);
            assertEquals(0, handoff.take());
        }
    }
}
