package com.companionintelligence.avatar;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import org.junit.Test;

public class PocketEndpointTest implements PocketEndpoint.Sink {
    private final PocketEndpoint endpoint = new PocketEndpoint(this);
    private final List<String> events = new ArrayList<>();
    private final List<byte[]> frames = new ArrayList<>();

    @Override public void begin() { events.add("start"); }
    @Override public void feed(byte[] frame) { frames.add(frame); }
    @Override public void confirmed() { events.add("confirmed"); }
    private int tail;
    private long voiced;
    @Override public void finish(boolean valid, int quietMs, long lastVoicedNs) {
        events.add(valid ? "decode" : "misfire");
        tail = quietMs;
        voiced = lastVoicedNs;
    }

    private long tick;
    private void frame(byte[] pcm) throws Exception {
        endpoint.frame(pcm, tick += 20_000_000L);
    }

    private static void sample(byte[] pcm, int index, int value) {
        pcm[2 * index] = (byte) value;
        pcm[2 * index + 1] = (byte) (value >> 8);
    }

    private static byte[] tone(int amplitude) {
        byte[] pcm = new byte[PocketEndpoint.BYTES];
        for (int i = 0; i < pcm.length / 2; i++) {
            sample(pcm, i, (int) (amplitude * Math.sin(2 * Math.PI * i / 80)));
        }
        return pcm;
    }

    private void send(int frames, int amplitude) throws Exception {
        for (int i = 0; i < frames; i++) frame(tone(amplitude));
    }

    @Test public void ignoresStaticClicksAndBroadbandNoise() throws Exception {
        Random random = new Random(501);
        for (int i = 0; i < 50; i++) {
            byte[] noise = new byte[PocketEndpoint.BYTES];
            for (int n = 0; n < noise.length / 2; n++) sample(noise, n, 1000 + random.nextInt(800) - 400);
            frame(noise);
        }
        send(6, 250); // Above the initial gate but below the newly learned floor.
        send(1, 12000);
        send(50, 0);
        assertTrue(events.isEmpty());
        assertTrue(frames.isEmpty());
    }

    @Test public void feedsOnlyTheMostRecentPreRollInChronologicalOrder() throws Exception {
        send(20, 0);
        byte[] first = tone(17);
        frame(first);
        send(9, 0);
        send(2, 3000);
        assertEquals(Arrays.asList("start"), events);
        assertEquals(12, frames.size());
        assertSame(first, frames.get(0));
        assertArrayEquals(tone(3000), frames.get(10));
        assertArrayEquals(tone(3000), frames.get(11));
    }

    @Test public void briefImpulseDoesNotBargeInOrDecode() throws Exception {
        send(3, 22000);
        send(24, 0);
        assertEquals(Arrays.asList("start", "misfire"), events);
    }

    @Test public void unpitchedNoiseCannotInterruptPlayback() throws Exception {
        Random random = new Random(57);
        for (int i = 0; i < 20; i++) {
            byte[] noise = new byte[PocketEndpoint.BYTES];
            for (int n = 0; n < noise.length / 2; n += 2) {
                int value = random.nextInt(16000) - 8000;
                sample(noise, n, value);
                sample(noise, n + 1, value);
            }
            frame(noise);
        }
        send(24, 0);
        assertEquals(Arrays.asList("start", "decode"), events);
    }

    @Test public void shortWordsAreDecodedEvenBeforeInterruptionThreshold() throws Exception {
        send(8, 3500);
        send(23, 0);
        assertEquals(Arrays.asList("start"), events);
        send(1, 0);
        assertEquals(Arrays.asList("start", "decode"), events);
    }

    @Test public void quietSpeechAndNormalSpeechAreSeparateTurns() throws Exception {
        send(30, 0);
        send(13, 200);
        assertEquals(Arrays.asList("start"), events);
        send(3, 200);
        send(13, 0);
        assertEquals(Arrays.asList("start", "confirmed"), events);
        send(1, 0);
        send(25, 2500);
        send(14, 0);
        assertEquals(Arrays.asList("start", "confirmed", "decode", "start", "confirmed", "decode"), events);
    }

    @Test public void hesitationExtendsTheTailWithoutRepeatingConfirmation() throws Exception {
        send(16, 5000);
        send(10, 0);
        send(19, 3500);
        send(21, 0);
        assertEquals(Arrays.asList("start", "confirmed"), events);
        send(3, 0);
        assertEquals(Arrays.asList("start", "confirmed", "decode"), events);
    }

    @Test public void timingUsesCaptureBoundariesAndResetsBetweenTurns() throws Exception {
        send(20, 2400);
        long firstWordEnded = tick;
        send(14, 0);
        assertEquals(firstWordEnded, voiced);
        assertEquals(280, tail);
        send(7, 2400);
        long secondWordEnded = tick;
        tick += 50_000_000L; // A scheduler stall changes elapsed time, not audio duration.
        send(24, 0);
        assertEquals(secondWordEnded, voiced);
        assertEquals(480, tail);
    }

    @Test public void nativePacketsRetainEverySampleAndFlushWithoutPadding() {
        PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
        byte[] out = null;
        for (int i = 1; i <= 4; i++) {
            assertNull(out);
            out = packets.append(tone(100 * i), 0);
        }
        assertEquals(4 * PocketEndpoint.BYTES, out.length);
        for (int i = 0; i < 4; i++) {
            assertArrayEquals(tone(100 * (i + 1)), Arrays.copyOfRange(out,
                i * PocketEndpoint.BYTES, (i + 1) * PocketEndpoint.BYTES));
        }
        assertNull(packets.tail());
        assertNull(packets.append(tone(500), 0));
        assertArrayEquals(tone(500), packets.tail());
        assertNull(packets.tail());
    }

    @Test public void discardedSpeechCannotEnterAnotherPacket() {
        PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
        packets.append(tone(900), 0);
        packets.append(tone(1200), 0);
        packets.clear();
        assertNull(packets.tail());
        packets.append(tone(0), 0);
        assertArrayEquals(tone(0), packets.tail());
    }

    @Test public void packetsExpandOnlyWhenEnoughFramesAlreadyExist() {
        for (int waiting : new int[] {0, 3, 6, 7, 10, 11, 149}) {
            PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
            int frames = waiting >= 11 ? 12 : waiting >= 7 ? 8 : 4;
            for (int i = 0; i < frames; ++i) {
                byte[] packet = packets.append(tone(200 + i), i == 0 ? waiting : 149);
                if (i + 1 < frames) assertNull(packet);
                else {
                    assertEquals(frames * PocketEndpoint.BYTES, packet.length);
                    for (int j = 0; j < frames; ++j)
                        assertArrayEquals(tone(200 + j), Arrays.copyOfRange(packet,
                            j * PocketEndpoint.BYTES, (j + 1) * PocketEndpoint.BYTES));
                }
            }
            assertNull(packets.tail());
            // The queue has drained. Resume low-latency four-frame packets.
            for (int i = 0; i < 3; ++i) assertNull(packets.append(tone(400), 0));
            assertEquals(4 * PocketEndpoint.BYTES, packets.append(tone(400), 0).length);
        }
    }

    @Test public void varyingBacklogPreservesExactAudioAcrossPacketSizes() {
        PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
        Random random = new Random(819);
        byte[] source = new byte[197 * PocketEndpoint.BYTES];
        random.nextBytes(source);
        byte[] output = new byte[source.length];
        int written = 0;
        for (int pos = 0; pos < source.length; pos += PocketEndpoint.BYTES) {
            byte[] frame = Arrays.copyOfRange(source, pos, pos + PocketEndpoint.BYTES);
            byte[] packet = packets.append(frame, random.nextInt(16));
            if (packet != null) {
                System.arraycopy(packet, 0, output, written, packet.length);
                written += packet.length;
            }
        }
        byte[] tail = packets.tail();
        assertNotNull(tail);
        assertEquals(source.length, written + tail.length);
        System.arraycopy(tail, 0, output, written, tail.length);
        assertArrayEquals(source, output);
    }

    @Test public void largePacketFlushDoesNotConsumeNextTurnOrLeakCancelledAudio() {
        PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
        for (int i = 0; i < 7; ++i) assertNull(packets.append(tone(400), 11));
        assertEquals(7 * PocketEndpoint.BYTES, packets.tail().length);
        assertNull(packets.tail());
        assertNull(packets.append(tone(400), 11));
        packets.clear();
        assertNull(packets.append(tone(0), 7));
        assertArrayEquals(tone(0), packets.tail());
    }

    @Test public void decoderPreparationWaitsForIdleAndAvoidsNewSpeech() throws Exception {
        assertFalse(endpoint.canPrepare(-1));
        assertFalse(endpoint.canPrepare(499_999_999L));
        assertTrue(endpoint.canPrepare(500_000_000L));
        send(1, 2400);
        assertFalse(endpoint.canPrepare(800_000_000L));
        send(19, 2400);
        send(13, 0);
        assertFalse(endpoint.canPrepare(950_000_000L));
        send(1, 0);
        assertFalse(endpoint.canPrepare(0));
        assertTrue(endpoint.canPrepare(500_000_000L));
    }

    @Test public void continuousInputStaysBelowTheRecognizerLimit() throws Exception {
        send(2900, 9000);
        assertEquals(Arrays.asList("start", "confirmed", "decode"), events);
        assertTrue(frames.size() * PocketEndpoint.BYTES < 60 * 32000);
    }

    @Test(expected = IllegalArgumentException.class)
    public void refusesPartialFrames() throws Exception {
        frame(new byte[PocketEndpoint.BYTES - 1]);
    }

    // A low-pass noise bed starts before the first question and continues
    // through replies. There is never a silent frame to close the gate.
    private final Random fan = new Random(725903);
    private double level;
    private void steadyFan(int n, int voice) throws Exception {
        for (int j = 0; j < n; ++j) {
            byte[] block = tone(voice);
            for (int i = 0; i < block.length / 2; ++i) {
                level = .6 * level + 320 * fan.nextGaussian();
                int value = (block[2*i] & 255) | (block[2*i+1] << 8);
                sample(block, i, value + (int) level);
            }
            frame(block);
        }
    }

    @Test public void runningFanDoesNotHoldTheMicrophoneOpen() throws Exception {
        steadyFan(70, 0);
        assertFalse(events.contains("confirmed"));
        assertFalse(events.contains("decode"));
        assertTrue(endpoint.canPrepare(1_000_000_000L));
        events.clear();
        steadyFan(22, 4200);
        steadyFan(40, 0);
        steadyFan(20, 3400);
        steadyFan(40, 0);
        assertEquals(Arrays.asList("start", "confirmed", "decode", "start", "confirmed", "decode"), events);
        assertTrue(endpoint.canPrepare(1_000_000_000L));
    }

    @Test public void fanSpinningUpDuringSpeechStillLetsTheAnswerStart() throws Exception {
        send(16, 1800);
        steadyFan(50, 0);
        assertEquals(Arrays.asList("start", "confirmed", "decode"), events);
        assertTrue(endpoint.canPrepare(1_000_000_000L));
    }

    @Test public void mainsHumDoesNotInterruptOrMaskTheNextWord() throws Exception {
        for (int hz : new int[]{50, 60}) {
            for (int j = 0; j < 60; ++j) {
                byte[] block = new byte[PocketEndpoint.BYTES];
                for (int i = 0; i < block.length / 2; ++i) {
                    sample(block, i, (int) (940 * Math.sin((j*320+i)*hz*2*Math.PI/16000)));
                }
                frame(block);
            }
        }
        assertTrue(events.isEmpty());
        send(18, 480);
        send(14, 0);
        assertEquals(Arrays.asList("start", "confirmed", "decode"), events);
    }

    @Test public void fanStopsAndQuietSpeechReturns() throws Exception {
        steadyFan(60, 0);
        send(50, 0);
        events.clear();
        send(16, 200);
        send(14, 0);
        assertEquals(Arrays.asList("start", "confirmed", "decode"), events);
    }
}
