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
            out = packets.append(tone(100 * i));
        }
        assertEquals(4 * PocketEndpoint.BYTES, out.length);
        for (int i = 0; i < 4; i++) {
            assertArrayEquals(tone(100 * (i + 1)), Arrays.copyOfRange(out,
                i * PocketEndpoint.BYTES, (i + 1) * PocketEndpoint.BYTES));
        }
        assertNull(packets.tail());
        assertNull(packets.append(tone(500)));
        assertArrayEquals(tone(500), packets.tail());
        assertNull(packets.tail());
    }

    @Test public void discardedSpeechCannotEnterAnotherPacket() {
        PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
        packets.append(tone(900));
        packets.append(tone(1200));
        packets.clear();
        assertNull(packets.tail());
        packets.append(tone(0));
        assertArrayEquals(tone(0), packets.tail());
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
}
