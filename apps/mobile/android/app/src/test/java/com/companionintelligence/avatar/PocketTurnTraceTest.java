package com.companionintelligence.avatar;

import java.util.HashMap;
import java.util.Map;
import static org.junit.Assert.*;
import org.junit.Test;

public class PocketTurnTraceTest {
    @Test public void disabledByDefaultAndOnlyMeasuresReplyOperations() {
        for (String op : new String[]{"speech", "begin", "next"}) {
            assertNull(PocketTurnTrace.start(false, op));
            assertNotNull(PocketTurnTrace.start(true, op));
        }
        for (String op : new String[]{"warm", "close", "reset", null}) {
            assertNull(PocketTurnTrace.start(true, op));
        }
    }
    @Test public void separatesElapsedAndWorkerCpuTime() {
        PocketTurnTrace trace = new PocketTurnTrace(1_000L);
        trace.enter(12_000L, 500L);
        trace.leave(92_500L, 10_500L);
        Map<String,Long> result = new HashMap<>();
        trace.report(96_999L, result::put);
        assertEquals(4, result.size());
        assertEquals(Long.valueOf(11), result.get("qaQueueUs"));
        assertEquals(Long.valueOf(80), result.get("qaWorkUs"));
        assertEquals(Long.valueOf(10), result.get("qaCpuUs"));
        assertEquals(Long.valueOf(4), result.get("qaReturnUs"));
    }
    @Test public void missingCpuClockAndInvalidWallTimeAreNotMeasurements() {
        PocketTurnTrace trace = new PocketTurnTrace(1_000L);
        trace.enter(2_000L, -1L);
        trace.leave(4_000L, -1L);
        Map<String,Long> result = new HashMap<>();
        trace.report(3_000L, result::put);
        assertTrue(result.isEmpty());
        trace.report(5_000L, result::put);
        assertEquals(3, result.size());
        assertFalse(result.containsKey("qaCpuUs"));
    }
}
