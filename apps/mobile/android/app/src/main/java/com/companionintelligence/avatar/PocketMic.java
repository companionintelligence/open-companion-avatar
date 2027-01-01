package com.companionintelligence.avatar;

import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.annotation.Keep;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import computer.ci.avatar.OfflineEar;
import java.io.IOException;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/** Offline capture for the bundled app. Only turn boundaries and completed text cross the bridge. */
@Keep
@CapacitorPlugin(name = "PocketMic", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public final class PocketMic extends Plugin {
    private static final class Frame {
        final byte[] pcm = new byte[PocketEndpoint.BYTES];
        long received;
    }

    private static final Frame END = new Frame();

    private static long ms(long nanos) { return TimeUnit.NANOSECONDS.toMillis(nanos); }
    // Never substitute elapsed time for a missing CPU clock or fail the microphone
    // because a device disallows an optional diagnostic.
    private static long cpuNanos() {
        try { return android.os.Debug.threadCpuTimeNanos(); }
        catch (RuntimeException | LinkageError unavailable) { return -1; }
    }

    private static final String UNAVAILABLE = "OFFLINE_UNAVAILABLE";
    private static final String DENIED = "PERMISSION_DENIED";
    private final ExecutorService decoder = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService control = Executors.newSingleThreadScheduledExecutor();

    // Session ownership, permission results and all bridge delivery are serialized on the UI thread.
    private Session owner;
    private Standby standby;
    private boolean resumed, observing;
    private final WebViewListener navigation = new WebViewListener() {
        @Override public void onPageStarted(WebView view) { cancel(); }
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            cancel();
            return false;
        }
    };

    private boolean local() {
        if (decoder.isShutdown()) return false;
        String url = getBridge().getWebView().getUrl();
        return url != null && url.startsWith("https://localhost/");
    }

    private boolean granted() {
        return !PocketCapture.needsPermission() ||
            getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    // Never open a permission dialog independently of the explicit microphone start action.
    @Override @PluginMethod public void requestPermissions(PluginCall call) {
        call.reject("Use microphone start", DENIED);
    }

    // One empty recognizer per foreground page. No microphone source or audio history is
    // ever stored here. Opening, claiming and releasing the model share the decoder queue.
    private final class Standby {
        // Main thread only. The idle lease starts when the recognizer is usable.
        // Slow model initialization must not consume the entire standby window.
        ScheduledFuture<?> expiry;

        void cancelExpiry() {
            if (expiry != null) expiry.cancel(false);
        }
        volatile boolean discarded;
        OfflineEar engine;

        void open(PluginCall call) {
            if (!discarded) {
                try {
                    engine = new OfflineEar(getContext(), BuildConfig.POCKET_QA_FAST_SEARCH);
                    engine.start();
                } catch (Exception | LinkageError unavailable) {
                    close();
                }
            }
            boolean loaded = engine != null;
            getBridge().executeOnMainThread(() -> {
                boolean ready = loaded && !discarded && resumed && local();
                if (standby == this) {
                    if (ready) {
                        expiry = control.schedule(() -> getBridge().executeOnMainThread(() -> {
                            if (standby == this) releaseStandby();
                        }), 30, TimeUnit.SECONDS);
                    } else {
                        releaseStandby();
                    }
                }
                prepared(call, ready);
            });
        }

        void close() {
            if (engine != null) engine.close();
            engine = null;
        }
    }

    private void releaseStandby() {
        if (standby == null) return;
        Standby old = standby;
        standby = null;
        old.discarded = true;
        old.cancelExpiry();
        decoder.execute(old::close);
    }

    private static void prepared(PluginCall call, boolean ready) {
        JSObject result = new JSObject();
        result.put("ready", ready);
        call.resolve(result);
    }

    @PluginMethod public void prepare(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (!resumed || !local() || owner != null || standby != null) {
                prepared(call, false);
                return;
            }
            Standby slot = new Standby();
            standby = slot;
            decoder.execute(() -> slot.open(call));
        });
    }

    @PluginMethod public void start(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            String id = call.getString("session", "");
            if (!resumed || !local() || owner != null || id.isEmpty() || id.length() > 128) {
                call.reject("Microphone unavailable", UNAVAILABLE);
                return;
            }
            owner = new Session(id, call);
            if (granted()) {
                launch();
            } else {
                owner.waiting = true;
                try { requestPermissionForAlias("mic", call, "onMicPermission"); }
                catch (RuntimeException denied) { finish(owner, DENIED); }
            }
        });
    }

    @PermissionCallback private void onMicPermission(PluginCall call) {
        if (owner == null || !owner.waiting || owner.request != call) return;
        owner.waiting = false;
        if (!granted()) finish(owner, DENIED);
        else if (resumed) launch(); // Android may deliver permission before onResume.
    }

    private void launch() {
        if (!local()) { cancel(); return; }
        if (!granted()) { finish(owner, DENIED); return; }
        if (standby != null) {
            standby.cancelExpiry();
            owner.prepared = standby;
            standby = null;
        }
        owner.launched = true;
        decoder.execute(owner);
    }

    @PluginMethod public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (owner != null && owner.id.equals(call.getString("session", ""))) {
                finish(owner, null);
                // Resolve behind the hardware stop, without blocking the WebView thread.
                control.execute(() -> getBridge().executeOnMainThread(call::resolve));
            } else {
                call.resolve();
            }
        });
    }

    private void cancel() {
        releaseStandby();
        if (owner != null) finish(owner, "CANCELLED");
    }

    private void finish(Session session, String error) {
        if (owner != session) return;
        owner = null;
        releaseStandby();
        session.cancelled = true;
        session.wakeDecoder();
        PocketCapture source = session.source;
        if (source != null) control.execute(source::stop);
        if (!session.ready) {
            session.request.reject("Microphone unavailable", error == null ? "CANCELLED" : error);
        } else if (error != null && local()) {
            notifyListeners("voice", session.event("error", null));
        }
    }

    @Override protected void handleOnResume() {
        resumed = true;
        if (!observing) {
            getBridge().addWebViewListener(navigation);
            observing = true;
        }
        if (owner != null && !owner.waiting && !owner.launched) launch();
    }

    @Override protected void handleOnPause() {
        resumed = false;
        // The system permission dialog can pause this activity before capture starts.
        if (owner == null || owner.launched) cancel();
    }

    @Override protected void handleOnStop() { cancel(); }

    @Override protected void handleOnDestroy() {
        resumed = false;
        cancel();
        if (observing) getBridge().removeWebViewListener(navigation);
        decoder.shutdown();
        control.shutdown();
    }

    private final class Session implements Runnable, PocketEndpoint.Sink {
        final String id;
        final PluginCall request;
        boolean waiting, launched, ready;
        Standby prepared;
        volatile boolean cancelled;
        volatile PocketCapture source;
        volatile int turn;
        OfflineEar ear;
        boolean primed, prepareNext;
        PocketTurnPriority priority;
        final PocketDecodeHints hints = BuildConfig.POCKET_QA_DECODE_HINTS ? new PocketDecodeHints() : null;
        long finishedAt;
        final PocketEndpoint.Packets packets = new PocketEndpoint.Packets();
        long queued, peakQueue, decodeTime, decodeCpu, decoderStart, onsetWait;
        // Up to three seconds of jitter while the first decoder starts. Never drop a word
        // silently or let a stalled consumer grow memory without bound.
        final ArrayBlockingQueue<Frame> audio = new ArrayBlockingQueue<>(150);

        Session(String id, PluginCall request) { this.id = id; this.request = request; }

        void wakeDecoder() {
            audio.clear();
            audio.offer(END);
        }

        private void capture() {
            try {
                try { android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO); }
                catch (SecurityException restricted) { /* Continue at the default priority. */ }
                while (!cancelled) {
                    Frame frame = new Frame();
                    source.read(frame.pcm);
                    frame.received = System.nanoTime();
                    if (!audio.offer(frame)) break;
                }
            } catch (Exception failed) {
                // A closed or disconnected input ends the session without a partial result.
            } finally { wakeDecoder(); }
        }

        private void started(Thread reader) {
            if (owner != this) return;
            if (!granted()) { PocketMic.this.finish(this, DENIED); return; }
            if (!resumed || !local()) { cancel(); return; }
            ready = true;
            JSObject reply = new JSObject();
            reply.put("ready", true);
            request.resolve(reply);
            reader.start();
        }

        @Override public void run() {
            // A stop can race a queued start. Close even a never-used reserved decoder.
            OfflineEar prior = prepared == null ? null : prepared.engine;
            if (cancelled && prior == null) return;
            try (OfflineEar engine = prior != null ? prior : new OfflineEar(getContext(), BuildConfig.POCKET_QA_FAST_SEARCH)) {
                ear = engine;
                if (prior == null) prime();
                else primed = true;
                if (cancelled) return;
                if (!granted()) throw new SecurityException();
                source = new PocketCapture(getContext());
                Thread reader = new Thread(this::capture, "PocketMic-input");
                try {
                    if (cancelled) return;
                    source.start();
                    getBridge().executeOnMainThread(() -> started(reader));
                    PocketEndpoint endpoint = new PocketEndpoint(this);
                    while (!cancelled) {
                        Frame frame = audio.take();
                        if (frame == END) throw new IOException();
                        queued = System.nanoTime() - frame.received;
                        peakQueue = Math.max(peakQueue, queued);
                        endpoint.frame(frame.pcm, frame.received);
                        // Let the current answer use the CPU first. Frames that
                        // accumulated before finalization cannot count as idle time.
                        if (prepareNext && !cancelled && endpoint.canPrepare(frame.received - finishedAt)
                                && audio.isEmpty() && !PocketReplyWork.SHARED.busy(frame.received)) {
                            prepareNext = false;
                            try { prime(); }
                            catch (Exception unavailable) { ear.cancel(); } // Retry at the next onset.
                        }
                    }
                } finally {
                    cancelled = true;
                    releasePriority();
                    packets.clear();
                    source.stop();
                    try { reader.join(); } finally { source.close(); }
                }
            } catch (Exception | LinkageError failure) {
                String code = failure instanceof SecurityException ? DENIED : UNAVAILABLE;
                getBridge().executeOnMainThread(() -> PocketMic.this.finish(this, code));
            }
        }

        JSObject event(String type, String text) {
            JSObject data = new JSObject();
            data.put("session", id);
            data.put("turn", turn);
            data.put("type", type);
            if (text != null) data.put("text", text);
            return data;
        }

        private void dispatch(JSObject data, long lastVoicedNs) {
            long posted = System.nanoTime();
            getBridge().executeOnMainThread(() -> {
                if (owner != this) return;
                if (!resumed || !local() || !granted()) { cancel(); return; }
                if (lastVoicedNs != 0) {
                    long now = System.nanoTime();
                    data.put("deliveryMs", ms(now - posted));
                    data.put("nativeTailMs", ms(now - lastVoicedNs));
                }
                notifyListeners("voice", data);
            });
        }

        private void prime() throws Exception {
            long before = System.nanoTime();
            ear.start();
            decoderStart = System.nanoTime() - before;
            primed = true;
        }

        private void releasePriority() {
            if (hints != null) hints.close();
            if (priority != null) priority.close();
            priority = null;
        }

        @Override public void begin() throws Exception {
            priority = PocketTurnPriority.acquire();
            prepareNext = false;
            turn++;
            peakQueue = queued;
            decodeTime = decodeCpu = 0;
            onsetWait = 0;
            if (!primed) {
                prime();
                onsetWait = decoderStart;
            }
            primed = false;
            if (hints != null) hints.start(getContext());
            dispatch(event("start", null), 0);
        }

        private void decode(byte[] packet) throws Exception {
            if (packet == null) return;
            long before = System.nanoTime();
            long cpuBefore = decodeCpu < 0 ? -1 : cpuNanos();
            ear.feed(packet);
            long cpuAfter = cpuBefore < 0 ? -1 : cpuNanos();
            long elapsed = System.nanoTime() - before;
            decodeTime += elapsed;
            if (hints != null) hints.report(elapsed);
            decodeCpu = cpuBefore < 0 || cpuAfter < cpuBefore ? -1 : decodeCpu + (cpuAfter - cpuBefore);
        }

        @Override public void feed(byte[] pcm) throws Exception { decode(packets.append(pcm, audio.size())); }
        @Override public void confirmed() { dispatch(event("confirmed", null), 0); }

        @Override public void finish(boolean valid, int quietMs, long lastVoicedNs) throws Exception {
            long before = System.nanoTime();
            if (valid) decode(packets.tail());
            else ear.cancel();
            packets.clear();
            String text = valid ? ear.finish() : "";
            long finalized = System.nanoTime();
            releasePriority();
            if (text.isEmpty()) {
                dispatch(event("misfire", null), 0);
            } else {
                JSObject data = event("end", text);
                data.put("endpointMs", quietMs);
                data.put("queueMs", ms(queued));
                data.put("queuePeakMs", ms(peakQueue));
                data.put("decoderMs", ms(decodeTime));
                if (hints != null) data.put("decoderHintReports", hints.reports());
                if (decodeCpu >= 0) data.put("decoderCpuMs", ms(decodeCpu));
                data.put("decoderStartMs", ms(decoderStart));
                data.put("decoderOnsetMs", ms(onsetWait));
                data.put("finalizeMs", ms(finalized - before));
                dispatch(data, lastVoicedNs);
            }

            prepareNext = !text.isEmpty();
            finishedAt = finalized;
        }
    }
}
