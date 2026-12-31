package org.opencompanion.studio.xrqa;
import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.webkit.*;
import android.content.res.AssetManager;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import org.json.JSONObject;

/** Private QA window. Network, external files and native JS bridges are intentionally unavailable. */
public final class DemoActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String LOG = "XRPortrait";
    private WebView web;
    private String trial;
    private boolean captured;
    private final long started = Process.getStartUptimeMillis();

    private void mark(String action, String detail) {
        long now = SystemClock.uptimeMillis();
        try {
            JSONObject m = new JSONObject().put("trial",trial).put("event",action)
                .put("pid",Process.myPid()).put("uptime",now).put("processStart",started)
                .put("elapsed",now - started);
            if (detail != null) m.put("detail", detail);
            Log.i(LOG, m.toString());
        } catch (Exception e) { Log.e(LOG,"timing error"); }
    }
    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getAuthority());
    }
    private static String mime(String file) {
        if (file.endsWith(".html")) return "text/html";
        if (file.endsWith(".js") || file.endsWith(".mjs")) return "text/javascript";
        if (file.endsWith(".css")) return "text/css";
        if (file.endsWith(".json") || file.endsWith(".webmanifest")) return "application/json";
        if (file.endsWith(".svg")) return "image/svg+xml";
        if (file.endsWith(".hdr")) return "image/vnd.radiance";
        if (file.endsWith(".png")) return "image/png";
        if (file.endsWith(".webp")) return "image/webp";
        if (file.endsWith(".jpg")) return "image/jpeg";
        if (file.endsWith(".woff2")) return "font/woff2";
        if (file.endsWith(".glb")) return "model/gltf-binary";
        if (file.endsWith(".wasm")) return "application/wasm";
        if (file.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }
    // UI acknowledgement only after Chromium's visual-state barrier and a new draw.
    private void awaitPresentation() {
        if (captured || web == null) return;
        captured = true;
        web.postVisualStateCallback(1, new WebView.VisualStateCallback() {
            @Override public void onComplete(long id) {
                if (web == null) return;
                web.getViewTreeObserver().addOnDrawListener(new ViewTreeObserver.OnDrawListener(){
                    boolean done;
                    @Override public void onDraw() {
                        if (done || web == null) return;
                        done = true;
                        web.post(() -> {
                            if (web == null) return;
                            web.getViewTreeObserver().removeOnDrawListener(this);
                            mark("ready",null);
                            reportFullyDrawn();
                            web.evaluateJavascript("window.xrTrialTimeline?.()", raw -> {
                                if (raw == null || raw.length() > 2750) {
                                    mark("timeline","{}");
                                } else {
                                    mark("timeline",raw);
                                }
                            });
                        });
                    }
                });
                web.invalidate();
            }
        });
    }
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        trial = getIntent().getStringExtra("trial");
        if (trial == null) trial = "manual";
        if (!trial.matches("[a-z0-9-]{1,48}")) { finish(); return; }
        mark("start","timeline-v2");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xff041620);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowContentAccess(false);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                String text = m.message();
                if (text != null && text.startsWith("XRQ|")) {
                    String[] parts = text.split("[|]",3);
                    if (parts.length < 2) return true;
                    String e = parts[1];
                    if (!e.matches("drawn|pinned|failed|progress")) return true;
                    mark(e, parts.length > 2 ? parts[2].substring(0,Math.min(180,parts[2].length())) : null);
                    if ("drawn".equals(e)) awaitPresentation();
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return !local(req.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri uri = req.getUrl();
                String path = uri.getPath();
                if ("blob".equals(uri.getScheme()) || "data".equals(uri.getScheme())) return null;
                if ("GET".equals(req.getMethod()) && local(uri) && path != null && path.startsWith("/")
                      && !path.contains("..") && !path.contains("//") && path.indexOf(0) < 0) {
                    String file = path.equals("/") ? "index.html" : path.substring(1);
                    try {
                        InputStream input = getAssets().open("www/"+file,AssetManager.ACCESS_STREAMING);
                        return new WebResourceResponse(mime(file), null, 200, "OK",
                           Collections.singletonMap("Cache-Control", file.startsWith("assets/") ? "private,max-age=86400" : "no-store"), input);
                    } catch (IOException ex) {
                        if (!file.equals("sw.js") && !file.equals("config.json") && file.matches("[a-zA-Z0-9._/-]{1,155}"))
                            mark("miss", file);
                    }
                }
                return new WebResourceResponse("text/plain","utf-8",404,"Not Found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame()) mark("failed", "main document load failed");
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail reason) {
                mark("failed","renderer lost");
                finish(); return true;
            }
        });
        mark("loading",null);
        web.loadUrl(ORIGIN+"/?studio=1&portrait=1&qa="+trial);
        setContentView(web);
    }
    @Override protected void onDestroy() {
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        super.onDestroy();
    }
}
