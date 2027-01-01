package com.companionintelligence.avatar;

import static org.junit.Assert.*;
import org.junit.Test;

public class PocketReplyWorkTest {
    private long now = 1_000_000_000L;
    private final PocketReplyWork replies = new PocketReplyWork(() -> now);

    @Test public void overlappingSpeechAndGenerationDelayOnlyOptionalWork() throws Exception {
        assertFalse(replies.busy(now));
        replies.run("begin", () -> {
            assertTrue(replies.busy(now));
            replies.run("speech", () -> { assertTrue(replies.busy(now)); return null; });
            now += 500_000_000L;
            assertTrue(replies.busy(now));
            return null;
        });
        assertTrue(replies.busy(now - 1));
        assertTrue(replies.busy(now + 299_999_999L));
        assertFalse(replies.busy(now + 300_000_000L));
    }

    @Test public void failedChunksAndSpeechReleaseTheHint() throws Exception {
        for (String op : new String[]{"next", "speech"}) {
            try {
                replies.run(op, () -> { assertTrue(replies.busy(now)); throw new LinkageError(); });
                fail();
            } catch (LinkageError expected) { /* failed native call */ }
            assertTrue(replies.busy(now));
            now += 300_000_000L;
            assertFalse(replies.busy(now));
        }
    }

    @Test public void maintenanceNeverDelaysPreparation() throws Exception {
        for (String op : new String[]{"warm", "reset", "close"}) {
            assertEquals(op, replies.run(op, () -> { assertFalse(replies.busy(now)); return op; }));
            assertFalse(replies.busy(now));
        }
    }
}
