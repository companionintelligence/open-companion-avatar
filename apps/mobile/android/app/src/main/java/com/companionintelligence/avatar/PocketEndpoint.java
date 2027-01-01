package com.companionintelligence.avatar;

import java.util.Arrays;

/** Segments 20 ms, 16 kHz, mono S16LE frames. One instance per local microphone session. */
final class PocketEndpoint {
    static final int BYTES = 640;
    private static final int LEAD = 12;  // 240 ms before detection
    private final byte[][] history = new byte[LEAD][];
    private final int[] samples = new int[BYTES / 2];
    private final Sink sink;
    private int write, count, onset, total, voiced, pitched, quiet;
    private boolean confirmed, paused;
    private double floor = 45;
    private long lastVoiced;

    // The visitor may start speaking before the first reply. Never warm up at
    // an onset or during a pause inside a turn, even when the timer has elapsed.
    boolean canPrepare(long elapsedNs) {
        return total == 0 && onset == 0 && elapsedNs >= 500_000_000L;
    }

    // Keep detection at 20 ms. A larger packet is allowed only when the
    // remaining frames are already buffered. Vosk consumes each packet synchronously.
    static final class Packets {
        private final byte[] normal = new byte[4 * BYTES];
        private final byte[] medium = new byte[8 * BYTES];
        private final byte[] large = new byte[12 * BYTES];
        private byte[] data;
        private int used;

        byte[] append(byte[] frame, int waiting) {
            if (used == 0) data = waiting >= 11 ? large : waiting >= 7 ? medium : normal;
            System.arraycopy(frame, 0, data, used, BYTES);
            used += BYTES;
            if (used < data.length) return null;
            used = 0;
            return data;
        }

        byte[] tail() {
            if (used == 0) return null;
            byte[] tail = Arrays.copyOf(data, used);
            clear();
            return tail;
        }

        void clear() {
            used = 0;
            Arrays.fill(normal, (byte) 0);
            Arrays.fill(medium, (byte) 0);
            Arrays.fill(large, (byte) 0);
        }
    }

    interface Sink {
        void begin() throws Exception;
        void feed(byte[] pcm) throws Exception;
        void confirmed();
        void finish(boolean valid, int quietMs, long lastVoicedNs) throws Exception;
    }

    PocketEndpoint(Sink sink) { this.sink = sink; }

    // A voiced sound repeats at the pitch period. Use this as extra evidence before
    // interrupting an answer, not as a condition for accepting the final transcript.
    private boolean periodic() {
        for (int lag = 40; lag <= 200; lag += 4) {
            double cross = 0, x = 0, y = 0;
            for (int i = lag; i < samples.length; i += 2) {
                double a = samples[i], b = samples[i - lag];
                cross += a * b;
                x += a * a;
                y += b * b;
            }
            if (cross > 0 && cross * cross > .36 * x * y) return true;
        }
        return false;
    }

    // Input ownership transfers to this instance, including the pre-roll ring.
    void frame(byte[] pcm, long receivedNs) throws Exception {
        if (pcm.length != BYTES) throw new IllegalArgumentException();
        int mean = 0;
        for (int i = 0; i < samples.length; i++) {
            int sample = (pcm[2*i] & 255) | (pcm[2*i + 1] << 8);
            samples[i] = sample;
            mean += sample;
        }
        mean /= samples.length;
        int crossings = 0;
        double energy = 0;
        for (int i = 0; i < samples.length; i++) {
            int value = samples[i] -= mean;
            energy += value * value;
            if (i != 0 && (samples[i-1] ^ value) < 0) crossings++;
        }
        double rms = Math.sqrt(energy / samples.length);
        boolean loud = rms > (total == 0 ? Math.max(110, floor * 3.2) : Math.max(75, floor * 2));
        boolean candidate = loud && crossings >= 2 && crossings <= 122;
        if (total == 0) {
            history[write] = pcm;
            write = (write + 1) % LEAD;
            count = Math.min(count + 1, LEAD);
            if (!candidate) {
                onset = 0;
                floor += .08 * (Math.min(rms, floor * 3) - floor);
                floor = Math.max(24, floor);
                return;
            }
            // An isolated click never opens a turn or interrupts playback.
            if (++onset < 2) return;
            sink.begin();
            for (int i = 0; i < count; i++) {
                int slot = (write + LEAD - count + i) % LEAD;
                sink.feed(history[slot]);
                history[slot] = null;
            }
            total = count;
            count = write = onset = 0;
            voiced = 1;
        } else {
            sink.feed(pcm);
            total++;
        }
        if (candidate) {
            lastVoiced = receivedNs;
            if (quiet >= 7) paused = true;
            quiet = 0;
            voiced++;
            if (!confirmed && periodic()) pitched++;
            if (!confirmed && voiced >= 14 && pitched >= 4) {
                confirmed = true;
                sink.confirmed();
            }
        } else {
            quiet++;
        }
        // Wait longer across hesitant speech and for short words. Bound even a
        // continuous input below OfflineEar's one-minute limit.
        int tail = paused || voiced < 12 ? 24 : 14;
        if (quiet >= tail || total >= 2900) {
            sink.finish(voiced >= 4, quiet * 20, lastVoiced);
            total = voiced = pitched = quiet = 0;
            confirmed = paused = false;
        }
    }
}
