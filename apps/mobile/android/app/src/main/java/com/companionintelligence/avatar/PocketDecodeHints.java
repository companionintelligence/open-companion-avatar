package com.companionintelligence.avatar;

import android.content.Context;
import android.os.Build;
import android.os.PerformanceHintManager;
import android.os.Process;
import androidx.annotation.RequiresApi;

/**
 * Optional QA hint for the current decoder worker. The deadline is one normal
 * four-frame packet, including when catching up on coalesced packets. Report
 * actual time spent in each feed. Neither queue waits nor PCM are modified.
 */
final class PocketDecodeHints implements AutoCloseable {
    static final long TARGET_NS = 4 * 20_000_000L;
    interface Session {
        void actual(long ns);
        void close();
    }
    interface Factory { Session open(long target); }

    private Session session;
    private int reports;

    void start(Context context) {
        if (Build.VERSION.SDK_INT >= 31) open(target -> Api31.create(context, target));
    }

    void open(Factory factory) {
        close();
        reports = 0;
        try { session = factory.open(TARGET_NS); }
        catch (RuntimeException | LinkageError unavailable) { /* Unsupported or restricted. */ }
    }

    void report(long actualNs) {
        if (session == null || actualNs <= 0) return;
        try {
            session.actual(actualNs);
            reports++;
        } catch (RuntimeException | LinkageError unavailable) {
            close(); // Do not retry a broken session for every packet.
        }
    }

    int reports() { return reports; }

    @Override public void close() {
        Session active = session;
        session = null;
        if (active != null) {
            try { active.close(); }
            catch (RuntimeException | LinkageError unavailable) { /* Never fail the turn. */ }
        }
    }

    @RequiresApi(31)
    private static final class Api31 {
        static Session create(Context context, long target) {
            PerformanceHintManager service = context.getSystemService(PerformanceHintManager.class);
            if (service == null) return null;
            PerformanceHintManager.Session hint = service.createHintSession(new int[]{Process.myTid()}, target);
            if (hint == null) return null;
            return new Session() {
                public void actual(long ns) { hint.reportActualWorkDuration(ns); }
                public void close() { hint.close(); }
            };
        }
    }
}
