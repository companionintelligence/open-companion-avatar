package com.companionintelligence.avatar;

import android.os.Process;

/**
 * Request a small CPU scheduling advantage only for the interactive part of a
 * turn. This is best effort. A restricted device must still process the audio.
 * Each lease belongs to the thread that created it, never the WebView thread.
 */
final class PocketTurnPriority implements AutoCloseable {
    interface Scheduler {
        int get();
        void set(int priority);
    }

    private static final Scheduler THREAD = new Scheduler() {
        public int get() { return Process.getThreadPriority(Process.myTid()); }
        public void set(int priority) { Process.setThreadPriority(priority); }
    };
    private static final PocketTurnPriority UNCHANGED = new PocketTurnPriority(null, 0);
    private final Scheduler scheduler;
    private final int previous;

    private PocketTurnPriority(Scheduler scheduler, int previous) {
        this.scheduler = scheduler;
        this.previous = previous;
    }

    static PocketTurnPriority acquire() { return acquire(THREAD); }

    static PocketTurnPriority acquire(Scheduler scheduler) {
        try {
            int priority = scheduler.get();
            if (priority > Process.THREAD_PRIORITY_FOREGROUND) {
                scheduler.set(Process.THREAD_PRIORITY_FOREGROUND);
                return new PocketTurnPriority(scheduler, priority);
            }
        } catch (RuntimeException denied) {
            // Some Android versions restrict nice adjustments for apps.
        }
        return UNCHANGED;
    }

    @Override public void close() {
        if (scheduler == null) return;
        try { scheduler.set(previous); }
        catch (RuntimeException denied) { /* Best effort only. */ }
    }
}
