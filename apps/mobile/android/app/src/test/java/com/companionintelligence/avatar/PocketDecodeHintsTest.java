package com.companionintelligence.avatar;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;

public class PocketDecodeHintsTest {
    private final PocketDecodeHints hints = new PocketDecodeHints();

    private static final class Fake implements PocketDecodeHints.Session {
        int closes;
        final List<Long> work = new ArrayList<>();
        boolean broken;

        @Override public void actual(long elapsed) {
            if (broken) throw new IllegalStateException();
            work.add(elapsed);
        }

        @Override public void close() {
            closes++;
            if (broken) throw new NoSuchMethodError();
        }
    }

    @Test public void forwardsRealElapsedTimesWithoutClampingToDeadline() {
        Fake fake = new Fake();
        hints.open(target -> {
            assertEquals(80_000_000L, target);
            return fake;
        });
        hints.report(16_221_000L);
        hints.report(0);
        hints.report(-9);
        hints.report(550_435_000L);
        hints.close();
        hints.report(1);
        hints.close();
        assertEquals(Arrays.asList(16_221_000L, 550_435_000L), fake.work);
        assertEquals(2, hints.reports());
        assertEquals(1, fake.closes);
    }

    @Test public void missingServiceOrRestrictedPlatformCannotBreakDictation() {
        hints.open(target -> null);
        hints.report(100);
        hints.open(target -> { throw new SecurityException(); });
        hints.report(200);
        hints.open(target -> { throw new NoClassDefFoundError(); });
        hints.report(300);
        hints.close();
        assertEquals(0, hints.reports());
    }

    @Test public void revokeBrokenHintOnlyOnceAndRecoverNextTurn() {
        Fake first = new Fake(), second = new Fake();
        hints.open(target -> first);
        hints.report(100);
        first.broken = true;
        hints.report(100);
        hints.report(100);
        hints.close();
        assertEquals(1, first.closes);
        assertEquals(1, hints.reports());
        hints.open(target -> second);
        assertEquals(0, hints.reports());
        hints.report(73);
        hints.close();
        assertEquals(Arrays.asList(73L), second.work);
        assertEquals(1, second.closes);
    }

    @Test public void replacementAndCancellationReleaseEverySession() {
        Fake first = new Fake(), second = new Fake();
        try (PocketDecodeHints ignored = hints) {
            hints.open(target -> first);
            hints.open(target -> second);
            assertEquals(1, first.closes);
            throw new IllegalStateException("cancel");
        } catch (IllegalStateException expected) {
            assertEquals("cancel", expected.getMessage());
        }
        assertEquals(1, second.closes);
    }
}
