package com.companionintelligence.avatar;

import android.content.res.AssetFileDescriptor;
import android.system.Os;
import android.os.Build;
import android.util.Base64;
import androidx.annotation.Keep;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Keep
@CapacitorPlugin(name = "PocketNative")
public final class PocketNative extends Plugin {
    private static final String SHA = "1093f1331319199bbcacdbd7ecc9aa6e5678db6b55073948d0f508be90c8ab68";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    // Flite has its own static voices. Serialize those calls independently
    // so a disclosure or the first phrase can play while inference runs.
    private final ExecutorService voices = Executors.newSingleThreadExecutor();
    // Only the serialized language worker writes this scratch space.
    private final byte[] fragment = new byte[16384];
    private boolean legacyChunks;
    private boolean voicesPrepared;

    // Touch the bundled voices on their own queue when the local model is first
    // selected. No audio is played or returned and no microphone is involved.
    private void prepareVoices() {
        if (voicesPrepared || voices.isShutdown()) return;
        voicesPrepared = true;
        for (int index = 0; index < 2; ++index) {
            final int voice = index;
            try {
                voices.execute(() -> {
                    if (voices.isShutdown()) return;
                    try { speech("Hi.".getBytes(StandardCharsets.UTF_8), voice); }
                    catch (RuntimeException | LinkageError ignored) { /* A real request still reports errors. */ }
                });
            } catch (java.util.concurrent.RejectedExecutionException closing) { return; }
        }
    }
    private long handle;
    private String owner = "";
    private int turn = -1;

    private static native long open(byte[] path, int threads);

    // On virtual CPUs a busy XR compositor can deschedule a worker at the
    // token barrier. Keep one decoding thread there and leave room for audio.
    private static int threadCount() {
        if (Build.HARDWARE.equals("ranchu") || Build.HARDWARE.equals("goldfish")
                || Build.DEVICE.contains("emulator")) return 1;
        return Math.min(2, Runtime.getRuntime().availableProcessors());
    }
    private static native int prepare(long handle, byte[] system);
    private static native byte[] speech(byte[] text, int voice);
    private static native int begin(long handle, byte[] system, byte[] question);
    private static native int next(long handle, byte[] bytes);
    private static native int nextChunk(long handle, byte[] bytes);
    private static native void reset(long handle);
    private static native void close(long handle);

    private long openPack() throws Exception {
        // Ask Android for the signed asset. The file descriptor may refer to
        // a split APK, so deriving the path from sourceDir is insufficient.
        try (AssetFileDescriptor asset = getContext().getAssets().openFd("PocketPack/model.gguf")) {
            if (asset.getLength() == 229313568L && asset.getStartOffset() > 0) {
                String apk = Os.readlink("/proc/self/fd/" + asset.getParcelFileDescriptor().getFd());
                if (apk.endsWith(".apk")) {
                    String location = apk + "@" + asset.getStartOffset();
                    long loaded = open(location.getBytes(StandardCharsets.UTF_8), threadCount());
                    if (loaded != 0) return loaded;
                }
            }
        } catch (java.io.IOException | android.system.ErrnoException ignored) {
            // Compressed or inaccessible descriptor. Use the verified copy.
        }
        return open(model().getAbsolutePath().getBytes(StandardCharsets.UTF_8), threadCount());
    }

    private File model() throws Exception {
        // Compressed pack fallback. Install once outside Android backup.
        File dir = getContext().getNoBackupFilesDir();
        File file = new File(dir, "pocket-" + SHA + ".gguf");
        if (file.length() == 229313568L) return file;
        File tmp = File.createTempFile("pocket", ".part", dir);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream src = getContext().getAssets().open("PocketPack/model.gguf");
                 FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] buffer = new byte[262144];
                for (int n; (n = src.read(buffer)) > 0;) {
                    digest.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                }
                out.getFD().sync();
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format("%02x", b & 255));
            if (!SHA.contentEquals(hex) || !tmp.renameTo(file)) throw new IllegalStateException();
            return file;
        } finally { tmp.delete(); }
    }

    private void release() {
        if (handle != 0) close(handle);
        owner = "";
        handle = 0;
        turn = -1;
    }

    @Override protected void handleOnDestroy() {
        if (worker.isShutdown()) return;
        worker.execute(this::release);
        worker.shutdown();
        voices.shutdown();
    }

    @PluginMethod public void exchange(PluginCall call) {
        getBridge().executeOnMainThread(() -> dispatch(call));
    }

    // Called only on the UI thread. A slow load can outlive the activity or
    // its navigation. Never deliver old answers outside the local shell.
    private boolean activePage() {
        if (worker.isShutdown()) return false;
        String url = getBridge().getWebView().getUrl();
        return url != null && url.startsWith("https://localhost/");
    }

    private void dispatch(PluginCall call) {
        if (worker.isShutdown()) return;
        if (!activePage()) {
            call.reject("Unavailable");
            return;
        }
        String op = call.getString("op", "");
        ExecutorService queue = "speech".equals(op) ? voices : worker;
        PocketTurnTrace trace = PocketTurnTrace.start(BuildConfig.POCKET_QA_TURN_TRACE, op);
        queue.execute(() -> {
            if (worker.isShutdown()) return;
            try {
                if (trace != null) trace.enter(System.nanoTime(), android.os.Debug.threadCpuTimeNanos());
                JSObject reply = PocketReplyWork.SHARED.run(op, () -> run(call));
                if (trace != null) trace.leave(System.nanoTime(), android.os.Debug.threadCpuTimeNanos());
                getBridge().executeOnMainThread(() -> {
                    if (activePage()) {
                        if (trace != null) trace.report(System.nanoTime(), (k, v) -> reply.put(k, v));
                        call.resolve(reply);
                    }
                });
            } catch (Exception | LinkageError error) {
                getBridge().executeOnMainThread(() -> {
                    if (activePage()) call.reject("Local model unavailable");
                });
            }
        });
    }

    private JSObject run(PluginCall call) throws Exception {
        String op = call.getString("op", "");
        String id = call.getString("session", "");
        int serial = call.getInt("turn", -1);
        if (id.isEmpty() || id.length() > 64) throw new IllegalArgumentException();
        JSObject result = new JSObject();
        if (op.equals("speech")) {
            String line = call.getString("question", "");
            byte[] text = line.getBytes(StandardCharsets.UTF_8);
            if (text.length == 0 || text.length > 1024 || line.indexOf(0) >= 0) throw new IllegalArgumentException();
            System.loadLibrary("pocket_jni");
            byte[] pcm = speech(text, serial);
            if (pcm == null) throw new IllegalStateException();
            result.put("data", Base64.encodeToString(pcm, Base64.NO_WRAP));
            result.put("done", true);
            return result;
        }
        if (op.equals("warm")) {
            if (handle == 0) {
                System.loadLibrary("pocket_jni");
                handle = openPack();
                if (handle == 0) throw new IllegalStateException();
                prepareVoices();
            } else if (!id.equals(owner)) {
                reset(handle);
            }
            owner = id;
            turn = -1;
            String role = call.getString("system", "");
            byte[] prompt = role.getBytes(StandardCharsets.UTF_8);
            if (prompt.length > 0 && prompt.length <= 4096 && role.indexOf(0) < 0) {
                // Optional optimization. begin() always verifies the real prefix.
                prepare(handle, prompt);
            }
            return result;
        }
        if (!id.equals(owner) || handle == 0) throw new IllegalStateException();
        switch (op) {
            case "reset":
                reset(handle);
                turn = -1;
                break;
            case "close":
                release();
                break;
            case "begin":
                turn = -1;
                String system = call.getString("system", "");
                String question = call.getString("question", "");
                if (serial < 0 || system.length() > 4096 || question.length() > 4096 ||
                    system.indexOf(0) >= 0 || question.indexOf(0) >= 0 ||
                    begin(handle, system.getBytes(StandardCharsets.UTF_8), question.getBytes(StandardCharsets.UTF_8)) != 0)
                    throw new IllegalArgumentException();
                turn = serial;
                // Only a caller which consumes the begin reply opts in. Never
                // generate a speculative group for a legacy client.
                if (call.getBoolean("first", false)) return readChunk();
                break;
            case "next":
                if (turn < 0 || turn != serial) throw new IllegalStateException();
                return readChunk();
            default: throw new IllegalArgumentException();
        }
        return result;
    }

    private JSObject readChunk() {
        int packed;
        if (legacyChunks) {
            packed = next(handle, fragment);
        } else {
            try { packed = nextChunk(handle, fragment); }
            catch (UnsatisfiedLinkError missing) {
                legacyChunks = true;
                packed = next(handle, fragment);
            }
        }
        int length = packed & 0xffff;
        boolean done = (packed & 0x10000) != 0 || packed == 0;
        if (packed < 0 || length > fragment.length || packed > 0x1ffff) {
            turn = -1;
            throw new IllegalStateException();
        }
        if (done) turn = -1;
        JSObject reply = new JSObject();
        reply.put("done", done);
        reply.put("data", Base64.encodeToString(fragment, 0, length, Base64.NO_WRAP));
        return reply;
    }
}
