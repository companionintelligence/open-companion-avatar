package com.companionintelligence.avatar;

/**
 * One private QA call. Times never contain text, PCM, identities, or absolute
 * timestamps. Created on dispatch, written by exactly one worker and read by
 * the activity only after the worker posts the result back to the main looper.
 */
final class PocketTurnTrace {
    interface Sink { void put(String key, long microseconds); }

    private final long queued;
    private long started, ended, cpuStart, cpuEnd;

    static PocketTurnTrace start(boolean enabled, String op) {
        if (!enabled || !("begin".equals(op) || "next".equals(op) || "speech".equals(op))) return null;
        return new PocketTurnTrace(System.nanoTime());
    }

    PocketTurnTrace(long queued) { this.queued = queued; }
    void enter(long wall, long cpu) {
        started = wall;
        cpuStart = cpu;
    }
    void leave(long wall, long cpu) {
        ended = wall;
        cpuEnd = cpu;
    }

    void report(long now, Sink sink) {
        if (started - queued < 0 || ended - started < 0 || now - ended < 0) return;
        sink.put("qaQueueUs", (started - queued) / 1000L);
        sink.put("qaWorkUs", (ended - started) / 1000L);
        sink.put("qaReturnUs", (now - ended) / 1000L);
        // Some Android guests do not have per-thread CPU accounting.
        if (cpuStart >= 0 && cpuEnd >= cpuStart)
            sink.put("qaCpuUs", (cpuEnd - cpuStart) / 1000L);
    }
}
