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
    private int unvoiced, backgroundFrames;
    private double noiseLevel, steady;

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

    // The idle floor freezes when an utterance begins. A fan that is already
    // running at mic startup can hold that gate open until the one-minute cap.
    // Track stable non-periodic energy during speech too. Keep every PCM frame
    // for the decoder, including consonants which fail the voice-onset test.
    private boolean steadyBackground(double rms, boolean inBand, boolean pitch) {
        if (rms < steady * .66) steady *= .8;
        if (steady < 60) steady = 0;
        if (pitch || rms < 75 || !inBand) {
            unvoiced = 0;
            return false;
        }
        if (unvoiced == 0 || rms < noiseLevel * .68 || rms > noiseLevel * 1.42) {
            unvoiced = 1;
            noiseLevel = rms;
        } else {
            unvoiced++;
            noiseLevel += .33 * (rms - noiseLevel);
        }
        if (unvoiced < 6) return false;
        steady = noiseLevel;
        return true;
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
        double energy = 0, variation = 0;
        for (int i = 0; i < samples.length; i++) {
            int value = samples[i] -= mean;
            energy += (double) value * value;
            if (i != 0) {
                double difference = value - samples[i-1];
                variation += difference * difference;
            }
            if (i != 0 && (samples[i-1] ^ value) < 0) crossings++;
        }
        double rms = Math.sqrt(energy / samples.length);
        // Relative first-difference energy rejects mains hum and brief bursts of
        // hiss even when zeros in the frame make the raw crossing count low.
        boolean hum = variation < .001 * energy;
        boolean inBand = !hum && variation < 1.73 * energy;
        double threshold = steady > 0
            ? (total == 0 ? 1.58 : 1.35) * steady
            : (total == 0 ? 3.2 : 2) * floor;
        boolean candidate = inBand && crossings >= 2 && crossings <= 122
            && rms > Math.max(total == 0 ? 110 : 75, threshold);
        boolean pitch = candidate && periodic();
        boolean background = steadyBackground(rms, inBand, pitch);
        if (background) candidate = false;
        if (total == 0) {
            history[write] = pcm;
            write = (write + 1) % LEAD;
            count = Math.min(count + 1, LEAD);
            if (!candidate) {
                onset = 0;
                floor += .08 * (Math.min(hum ? 0 : rms, floor * 3) - floor);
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
            quiet = backgroundFrames = 0;
            voiced++;
            if (!confirmed && pitch) pitched++;
            if (!confirmed && voiced >= 14 && pitched >= 4) {
                confirmed = true;
                sink.confirmed();
            }
        } else {
            quiet++;
            if (background) backgroundFrames++;
        }
        // Wait longer across hesitant speech and for short words. Bound even a
        // continuous input below OfflineEar's one-minute limit.
        // Fricatives can resemble the steady noise. Give them a little extra
        // time without adding a wait to the usual clean-speech path.
        int tail = (steady > 0 || (!inBand && rms > 75)) ? 20 : 14;
        if (paused || voiced < 12) tail = 24;
        if (quiet >= tail || total >= 2900) {
            // A false onset into a sustained fan should cancel the decoder.
            // Unpitched words ending in actual silence still get a transcript.
            boolean noiseOnly = backgroundFrames >= 16 && pitched == 0 && voiced <= 11;
            sink.finish(voiced >= 4 && !noiseOnly, quiet * 20, lastVoiced);
            total = voiced = pitched = quiet = backgroundFrames = 0;
            confirmed = paused = false;
        }
    }
}
