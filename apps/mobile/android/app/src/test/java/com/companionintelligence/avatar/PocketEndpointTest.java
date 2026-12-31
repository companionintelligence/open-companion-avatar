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
    @Override public void finish(boolean valid) { events.add(valid ? "decode" : "misfire"); }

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
        for (int i = 0; i < frames; i++) endpoint.frame(tone(amplitude));
    }

    @Test public void ignoresStaticClicksAndBroadbandNoise() throws Exception {
        Random random = new Random(501);
        for (int i = 0; i < 50; i++) {
            byte[] noise = new byte[PocketEndpoint.BYTES];
            for (int n = 0; n < noise.length / 2; n++) sample(noise, n, 1000 + random.nextInt(800) - 400);
            endpoint.frame(noise);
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
        endpoint.frame(first);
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
            endpoint.frame(noise);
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

    @Test public void continuousInputStaysBelowTheRecognizerLimit() throws Exception {
        send(2900, 9000);
        assertEquals(Arrays.asList("start", "confirmed", "decode"), events);
        assertTrue(frames.size() * PocketEndpoint.BYTES < 60 * 32000);
    }

    @Test(expected = IllegalArgumentException.class)
    public void refusesPartialFrames() throws Exception {
        endpoint.frame(new byte[PocketEndpoint.BYTES - 1]);
    }
}
