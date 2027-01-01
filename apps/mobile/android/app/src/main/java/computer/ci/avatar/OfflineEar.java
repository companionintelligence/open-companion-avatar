package computer.ci.avatar;

import android.content.Context;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

/** One instance per worker. No network, microphone, or retained recordings. */
public final class OfflineEar implements AutoCloseable {
    private static final String MODEL = "vosk-model-small-en-us-0.15/";
    private static final String SHA = "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498";
    private static final String STORED_SHA = "35c29bcfce4b66d47bd5bc5cb065ab7bc0cf6130dfc68c0910a4d599165e4a37";
    private final Context app;
    private final boolean fastSearch;
    private long model, decoder;
    private int size;

    public OfflineEar(Context context) { this(context, false); }
    public OfflineEar(Context context, boolean fastSearch) {
        app = context.getApplicationContext();
        this.fastSearch = fastSearch;
    }
    private static native long loadModel(String folder);
    private static native void dropModel(long handle);
    private static native long startDecoder(long handle);
    private static native void dropDecoder(long handle);
    private static native int push(long handle, byte[] data);
    private static native String result(long handle);

    private static void cleanup(File path) {
        File[] children = path.listFiles();
        if (children != null) for (File child : children) cleanup(child);
        path.delete();
    }

    // Each Vosk model reads its search settings once from its directory.
    // Keep the experimental copy separate even across debug reinstalls.
    static String folder(boolean fastSearch) {
        return (fastSearch ? "ears-qa-fast-v1-" : "ears-v2-") + SHA;
    }

    static String tune(String original, boolean fastSearch) {
        return original.replace("--min-active=200", fastSearch ? "--min-active=40" : "--min-active=80")
                .replace("--max-active=3000", fastSearch ? "--max-active=400" : "--max-active=1100")
                .replace("--beam=10.0", fastSearch ? "--beam=6.5" : "--beam=8.0")
                .replace("--lattice-beam=2.0", fastSearch ? "--lattice-beam=1.0" : "--lattice-beam=1.5");
    }

    private static synchronized File unpack(Context context, boolean fastSearch) throws Exception {
        File dir = context.getNoBackupFilesDir();
        File ready = new File(dir, folder(fastSearch));
        if (ready.isDirectory()) return ready;
        File tmp = File.createTempFile("ears", ".part", dir);
        if (!tmp.delete() || !tmp.mkdir()) throw new IOException();
        try {
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            // Both distributions contain the same files, so reuse the verified
            // cache. Only an absent new pack permits looking for the old asset.
            InputStream input;
            String expected;
            try {
                input = context.getAssets().open("PocketEars/en.voskpack");
                expected = STORED_SHA;
            } catch (FileNotFoundException oldPack) {
                input = context.getAssets().open("PocketEars/en.zip");
                expected = SHA;
            }
            try (BufferedInputStream asset = new BufferedInputStream(input, 262144);
                 DigestInputStream raw = new DigestInputStream(asset, hash);
                 ZipInputStream zip = new ZipInputStream(raw)) {
                String root = tmp.getCanonicalPath() + File.separator;
                int count = 0;
                long total = 0;
                byte[] buffer = new byte[65536];
                for (ZipEntry entry; (entry = zip.getNextEntry()) != null;) {
                    if (entry.isDirectory()) continue;
                    if (!entry.getName().startsWith(MODEL) || ++count > 14) throw new IOException();
                    File file = new File(tmp, entry.getName().substring(MODEL.length()));
                    if (!file.getCanonicalPath().startsWith(root)) throw new IOException();
                    File parent = file.getParentFile();
                    if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException();
                    try (FileOutputStream out = new FileOutputStream(file)) {
                        for (int n; (n = zip.read(buffer)) > 0;) {
                            if ((total += n) > 90000000L) throw new IOException();
                            out.write(buffer, 0, n);
                        }
                    }
                }
                if (count != 14) throw new IOException();
                // Include the remainder of the ZIP directory in the package digest.
                while (raw.read(buffer) != -1) {}
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : hash.digest()) hex.append(String.format("%02x", b & 255));
            if (!expected.contentEquals(hex)) throw new IOException();
            // Tune the local copy only. Cap decoder search on a CPU shared with
            // the renderer and LLM. Leave model weights and dictionary intact.
            File config = new File(tmp, "conf/model.conf");
            String original = new String(Files.readAllBytes(config.toPath()), StandardCharsets.UTF_8);
            String tuned = tune(original, fastSearch);
            Files.write(config.toPath(), tuned.getBytes(StandardCharsets.UTF_8));
            if (!tmp.renameTo(ready)) throw new IOException();
            return ready;
        } finally { cleanup(tmp); }
    }

    // A native launcher may call this once after the visitor explicitly chooses
    // offline speech. No decoder, microphone or previous utterance is shared.
    private static final Handoff pending = new Handoff();
    public static void prepare(Context context) {
        prepare(context, 0);
    }

    /** Give the launcher a short head start. Real demand always ends the delay. */
    public static void prepare(Context context, int delayMs) {
        Context app = context.getApplicationContext();
        pending.begin(() -> openModel(app), OfflineEar::dropModel, 30000L, delayMs);
    }

    static final class Handoff {
        interface Open { long run() throws Exception; }
        interface Drop { void run(long handle); }
        private final AtomicReference<CompletableFuture<Long>> slot = new AtomicReference<>();

        interface Waiter { void pause(Object monitor, long nanos) throws InterruptedException; }
        private final Waiter waiter;

        Handoff() { this(TimeUnit.NANOSECONDS::timedWait); }
        Handoff(Waiter waiter) { this.waiter = waiter; }

        // Checking ownership under the same monitor as take's notification avoids
        // missing a claim made before this worker starts or after a spurious wakeup.
        private void awaitClaim(CompletableFuture<Long> job, long deadline) throws InterruptedException {
            synchronized (job) {
                while (slot.get() == job) {
                    long remaining = deadline - System.nanoTime();
                    if (remaining <= 0) break;
                    waiter.pause(job, remaining);
                }
            }
        }

        void begin(Open open, Drop drop, long ttlMs) {
            begin(open, drop, ttlMs, 0);
        }

        void begin(Open open, Drop drop, long ttlMs, int delayMs) {
            CompletableFuture<Long> job = new CompletableFuture<>();
            if (!slot.compareAndSet(null, job)) return;
            // Charge thread startup against the delay. Never sleep on the launcher.
            long deferUntil = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(Math.min(350, Math.max(0, delayMs)));
            Thread worker = new Thread(() -> {
                long handle = 0;
                try {
                    if (delayMs > 0) awaitClaim(job, deferUntil);
                    handle = open.run();
                    if (handle == 0) return;
                    job.complete(handle);
                    // Only the lifetime of an actual, unclaimed model counts toward expiry.
                    awaitClaim(job, System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(ttlMs));
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                } catch (Exception | LinkageError ignored) {
                    // The regular worker retries using its own normal error path.
                } finally {
                    job.complete(0L);
                    if (slot.compareAndSet(job, null) && handle != 0) drop.run(handle);
                }
            }, "Pocket speech preload");
            try {
                worker.start();
            } catch (RuntimeException unavailable) {
                slot.compareAndSet(job, null);
                job.complete(0L);
            }
        }

        // Called only on the attached speech worker. Claim before waiting so
        // expiration and adoption cannot both take ownership of the handle.
        long take() {
            CompletableFuture<Long> job = slot.getAndSet(null);
            if (job == null) return 0;
            synchronized (job) { job.notifyAll(); }
            return job.join();
        }
    }

    private static long openModel(Context app) throws Exception {
        return openModel(app, false);
    }

    private static long openModel(Context app, boolean fastSearch) throws Exception {
        System.loadLibrary("pocket_ears");
        long opened = loadModel(unpack(app, fastSearch).getAbsolutePath());
        if (opened == 0) throw new IOException();
        return opened;
    }

    public void warm() throws Exception {
        if (model != 0) return;
        // The shared Unity preload always uses the production search profile.
        if (!fastSearch) model = pending.take();
        if (model == 0) model = openModel(app, fastSearch);
    }
    public void start() throws Exception {
        warm();
        cancel();
        decoder = startDecoder(model);
        if (decoder == 0) throw new IOException();
    }
    public void feed(byte[] pcm) throws IOException {
        if (decoder == 0 || pcm.length == 0 || (pcm.length & 1) != 0 ||
            pcm.length > 98304 || (size += pcm.length) > 60 * 32000 || push(decoder, pcm) < 0) {
            cancel();
            throw new IOException();
        }
    }
    public String finish() throws Exception {
        if (decoder == 0) throw new IOException();
        try { return new JSONObject(result(decoder)).getString("text").trim(); }
        finally { cancel(); }
    }
    public void cancel() {
        if (decoder != 0) dropDecoder(decoder);
        decoder = 0;
        size = 0;
    }
    @Override public void close() {
        cancel();
        if (model != 0) dropModel(model);
        model = 0;
    }
}
