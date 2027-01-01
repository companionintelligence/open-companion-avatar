package computer.ci.avatar;

import static org.junit.Assert.*;
import java.io.IOException;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public final class OfflineEarTest {
    @Test public void profilesUseSeparateFoldersAndPreserveOtherRecognizerSettings() {
        String source = "--min-active=200 --max-active=3000 --beam=10.0 --lattice-beam=2.0 --other=17";
        assertEquals("--min-active=80 --max-active=1100 --beam=8.0 --lattice-beam=1.5 --other=17",
                OfflineEar.tune(source, false));
        assertEquals("--min-active=40 --max-active=400 --beam=6.5 --lattice-beam=1.0 --other=17",
                OfflineEar.tune(source, true));
        assertTrue(OfflineEar.folder(false).startsWith("ears-v2-"));
        assertNotEquals(OfflineEar.folder(false), OfflineEar.folder(true));
    }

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

    @Test(timeout=5000) public void claimWakesDeferredWorkerAndReservesOnlyOneModel() throws Exception {
        CountDownLatch waiting = new CountDownLatch(1);
        AtomicInteger opens = new AtomicInteger(), drops = new AtomicInteger(), pauses = new AtomicInteger();
        OfflineEar.Handoff handoff = new OfflineEar.Handoff((monitor, nanos) -> {
            if (pauses.incrementAndGet() == 1) return; // Simulate a spurious wake.
            waiting.countDown();
            monitor.wait(3000); // Deliberately longer than the claim timeout below.
        });
        handoff.begin(() -> { opens.incrementAndGet(); return 71; }, h -> drops.incrementAndGet(), 500, 350);
        assertTrue(waiting.await(2, TimeUnit.SECONDS));
        assertEquals(0, opens.get());
        handoff.begin(() -> { opens.incrementAndGet(); return 72; }, h -> drops.incrementAndGet(), 500);
        CompletableFuture<Long> claim = CompletableFuture.supplyAsync(handoff::take);
        assertEquals(71L, claim.get(1, TimeUnit.SECONDS).longValue());
        assertEquals(0, handoff.take());
        assertEquals(1, opens.get());
        assertEquals(0, drops.get());
    }

    @Test(timeout=5000) public void boundedDeferralDoesNotConsumeHandleLifetime() throws Exception {
        AtomicInteger opens = new AtomicInteger();
        BlockingQueue<Long> drops = new LinkedBlockingQueue<>();
        BlockingQueue<Long> waits = new LinkedBlockingQueue<>();
        OfflineEar.Handoff handoff = new OfflineEar.Handoff((monitor, nanos) -> {
            waits.add(nanos);
            TimeUnit.NANOSECONDS.timedWait(monitor, nanos);
        });
        handoff.begin(() -> { opens.incrementAndGet(); return 81; }, drops::add, 40, Integer.MAX_VALUE);
        assertEquals(Long.valueOf(81), drops.poll(2, TimeUnit.SECONDS));
        assertEquals(1, opens.get());
        assertTrue(waits.remove() <= TimeUnit.MILLISECONDS.toNanos(350));
        assertFalse(waits.isEmpty());
        assertEquals(0, handoff.take());
        assertTrue(drops.isEmpty());
    }

    @Test(timeout=5000) public void negativeDelaysAndImmediateClaimsRemainUsable() throws Exception {
        OfflineEar.Handoff handoff = new OfflineEar.Handoff();
        CountDownLatch started = new CountDownLatch(1);
        handoff.begin(() -> { started.countDown(); return 73; }, h -> fail(), 3000, -10);
        assertTrue(started.await(2, TimeUnit.SECONDS));
        assertEquals(73, handoff.take());
        handoff.begin(() -> { throw new IOException(); }, h -> fail(), 3000, 350);
        assertEquals(0, handoff.take());
        handoff.begin(() -> 74, h -> fail(), 3000, 350);
        assertEquals(74, handoff.take());
    }
}
