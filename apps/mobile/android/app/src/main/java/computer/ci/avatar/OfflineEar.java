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
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

/** One instance per worker. No network, microphone, or retained recordings. */
public final class OfflineEar implements AutoCloseable {
    private static final String MODEL = "vosk-model-small-en-us-0.15/";
    private static final String SHA = "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498";
    private static final String STORED_SHA = "35c29bcfce4b66d47bd5bc5cb065ab7bc0cf6130dfc68c0910a4d599165e4a37";
    private final Context app;
    private long model, decoder;
    private int size;

    public OfflineEar(Context context) { app = context.getApplicationContext(); }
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

    private static synchronized File unpack(Context context) throws Exception {
        File dir = context.getNoBackupFilesDir();
        File ready = new File(dir, "ears-v2-" + SHA);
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
            String tuned = original.replace("--min-active=200", "--min-active=80")
                    .replace("--max-active=3000", "--max-active=1100")
                    .replace("--beam=10.0", "--beam=8.0")
                    .replace("--lattice-beam=2.0", "--lattice-beam=1.5");
            Files.write(config.toPath(), tuned.getBytes(StandardCharsets.UTF_8));
            if (!tmp.renameTo(ready)) throw new IOException();
            return ready;
        } finally { cleanup(tmp); }
    }

    public void warm() throws Exception {
        if (model != 0) return;
        System.loadLibrary("pocket_ears");
        model = loadModel(unpack(app).getAbsolutePath());
        if (model == 0) throw new IOException();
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
