package com.companionintelligence.avatar;

import android.webkit.PermissionRequest;
import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Set;
import java.util.function.BiConsumer;

// WebView and ActivityResult both call on the UI thread. The detector and the
// recognizer may ask together. An OS dialog can outlive its entire document.
final class MicrophoneRequests<T> {
    private final Set<T> pending = Collections.newSetFromMap(new IdentityHashMap<>());
    private final Runnable ask;
    private final BiConsumer<T, Boolean> answer;
    private boolean inFlight;
    private boolean abandoned;

    MicrophoneRequests(Runnable ask, BiConsumer<T, Boolean> answer) {
        this.ask = ask;
        this.answer = answer;
    }

    static boolean permits(String origin, String page, String[] resources) {
        // The Android shell has no camera permission. Never echo unknown WebView resources.
        return resources != null && resources.length == 1 &&
            PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]) &&
            local(origin) && local(page);
    }

    private static boolean local(String url) {
        if (url == null) return false;
        try {
            URI uri = URI.create(url);
            return "https".equalsIgnoreCase(uri.getScheme()) &&
                ("localhost".equalsIgnoreCase(uri.getRawAuthority()) ||
                 "localhost:443".equalsIgnoreCase(uri.getRawAuthority()));
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    void add(T request) {
        if (pending.add(request) && !inFlight) {
            inFlight = true;
            ask.run();
        }
    }

    void cancel(T request) {
        if (pending.remove(request) && pending.isEmpty()) abandoned = true;
    }

    void navigated() {
        pending.clear();
        abandoned = inFlight;
    }

    void result(boolean approved) {
        if (!inFlight) return;
        if (abandoned) {
            // Consume the old callback. A new page needs a separate decision.
            abandoned = false;
            inFlight = !pending.isEmpty();
            if (inFlight) ask.run();
            return;
        }
        inFlight = false;
        for (T request : new ArrayList<>(pending)) {
            if (pending.remove(request)) answer.accept(request, approved);
        }
    }
}
