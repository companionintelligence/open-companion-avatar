package com.companionintelligence.avatar;

import android.Manifest;
import android.net.Uri;
import android.webkit.PermissionRequest;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.util.PermissionHelper;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.List;

// When somebody turns the microphone on, the page asks for it twice at once: for speech recognition and for the speech
// detector. Android shows one question at a time and turns the second away, while Capacitor remembers only the last
// request. So the first one never got an answer, the second got two, and that ended the app. Here a request waits until
// the one before it is answered, each is answered once, and one answer holds for all that ask the same.
public class OneQuestionChromeClient extends BridgeWebChromeClient {

    private final Bridge bridge;
    private final Deque<PermissionRequest> waiting = new ArrayDeque<>();
    private PermissionRequest asked;

    public OneQuestionChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        waiting.add(request);
        askNext();
    }

    // The page has gone. The request that Android is asking about stays, because its answer is still to come.
    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
        waiting.remove(request);
    }

    private void askNext() {
        if (asked != null || waiting.isEmpty()) return;
        asked = waiting.remove();
        super.onPermissionRequest(new Question(asked));
    }

    private void answer(PermissionRequest request, boolean granted) {
        if (request != asked) return;
        List<PermissionRequest> answered = new ArrayList<>();
        answered.add(request);
        for (PermissionRequest other : waiting) {
            if (asksTheSame(request, other)) answered.add(other);
        }
        waiting.removeAll(answered);
        asked = null;
        for (PermissionRequest each : answered) {
            if (granted) each.grant(each.getResources());
            else each.deny();
        }
        askNext();
    }

    private static boolean asksTheSame(PermissionRequest one, PermissionRequest other) {
        return one.getOrigin().equals(other.getOrigin()) && Arrays.equals(one.getResources(), other.getResources());
    }

    // When the question goes away without an answer, because somebody opens the app from the home screen meanwhile,
    // Capacitor takes that for a yes.
    private boolean mayUse(String[] resources) {
        return (
            !Arrays.asList(resources).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) ||
            PermissionHelper.hasPermissions(bridge.getContext(), new String[] { Manifest.permission.RECORD_AUDIO })
        );
    }

    // What Capacitor gets to see of a request. It decides whom to ask, and answers here.
    private final class Question extends PermissionRequest {

        private final PermissionRequest request;

        Question(PermissionRequest request) {
            this.request = request;
        }

        @Override
        public Uri getOrigin() {
            return request.getOrigin();
        }

        @Override
        public String[] getResources() {
            return request.getResources();
        }

        @Override
        public void grant(String[] resources) {
            answer(request, mayUse(resources));
        }

        @Override
        public void deny() {
            answer(request, false);
        }
    }
}
