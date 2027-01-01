package com.companionintelligence.avatar;

import static org.junit.Assert.*;
import android.webkit.PermissionRequest;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class MicrophoneRequestsTest {
    private static final String LOCAL = "https://localhost";
    private static final String[] AUDIO = {PermissionRequest.RESOURCE_AUDIO_CAPTURE};
    private final Map<String, Boolean> answers = new HashMap<>();
    private int prompts;
    private final MicrophoneRequests<String> requests =
        new MicrophoneRequests<>(() -> prompts++, (key, ok) -> assertNull(answers.put(key, ok)));

    @Test public void onlyAudioFromTheBundledApp() {
        assertTrue(MicrophoneRequests.permits(LOCAL, LOCAL + "/?tour=1", AUDIO));
        assertTrue(MicrophoneRequests.permits(LOCAL + ":443/", LOCAL, AUDIO));
        for (String bad : new String[]{null, "", "http://localhost", "https://localhost:8080",
            "https://localhost.example", "https://user@localhost", "https://localhost@other", "data:text/plain,hello"}) {
            assertFalse(MicrophoneRequests.permits(bad, LOCAL, AUDIO));
            assertFalse(MicrophoneRequests.permits(LOCAL, bad, AUDIO));
        }
        for (String[] bad : new String[][] {null, {}, {"other"}, {PermissionRequest.RESOURCE_VIDEO_CAPTURE},
             {AUDIO[0], "other"}, {AUDIO[0], PermissionRequest.RESOURCE_VIDEO_CAPTURE}}) {
            assertFalse(MicrophoneRequests.permits(LOCAL, LOCAL, bad));
        }
    }

    @Test public void answerEachOnce() {
        requests.add("vad");
        requests.add("vad");
        requests.add("stt");
        requests.result(true);
        requests.result(false);
        assertEquals(1, prompts);
        assertEquals(2, answers.size());
        assertEquals(Boolean.TRUE, answers.get("vad"));
        assertEquals(Boolean.TRUE, answers.get("stt"));
    }

    @Test public void cancelFirstOrLast() {
        requests.add("first");
        requests.add("second");
        requests.add("last");
        requests.cancel("first");
        requests.cancel("last");
        requests.result(false);
        assertEquals(1, prompts);
        assertEquals(1, answers.size());
        assertEquals(Boolean.FALSE, answers.get("second"));
    }

    @Test public void navigationSeparatesDecisions() {
        requests.add("old");
        requests.navigated();
        requests.add("new");
        assertEquals(1, prompts);
        requests.result(true);
        assertTrue(answers.isEmpty());
        assertEquals(2, prompts);
        requests.result(false);
        assertEquals(Boolean.FALSE, answers.get("new"));
    }

    @Test public void allCanceledThenRetry() {
        requests.add("old");
        requests.cancel("old");
        requests.result(false);
        requests.add("retry");
        requests.result(true);
        assertEquals(2, prompts);
        assertEquals(1, answers.size());
        assertEquals(Boolean.TRUE, answers.get("retry"));
    }
}
