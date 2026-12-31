package com.companionintelligence.avatar;

import android.util.Base64;
import androidx.annotation.Keep;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import computer.ci.avatar.OfflineEar;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Keep
@CapacitorPlugin(name = "PocketEars")
public final class PocketEars extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private OfflineEar ear;
    private String owner = "";
    private int turn = -1;

    @Override protected void handleOnDestroy() {
        if (worker.isShutdown()) return;
        worker.execute(() -> { if (ear != null) ear.close(); });
        worker.shutdown();
    }

    private boolean active() {
        if (worker.isShutdown()) return false;
        String url = getBridge().getWebView().getUrl();
        return url != null && url.startsWith("https://localhost/");
    }

    @PluginMethod public void exchange(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (!active()) return;
            worker.execute(() -> {
                if (worker.isShutdown()) return;
                try {
                    JSObject reply = run(call);
                    getBridge().executeOnMainThread(() -> { if (active()) call.resolve(reply); });
                } catch (Exception | LinkageError error) {
                    getBridge().executeOnMainThread(() -> {
                        if (active()) call.reject("Offline dictation unavailable");
                    });
                }
            });
        });
    }

    private JSObject run(PluginCall call) throws Exception {
        String op = call.getString("op", "");
        String session = call.getString("session", "");
        int number = call.getInt("turn", -1);
        if (session.isEmpty() || session.length() > 64) throw new IllegalArgumentException();
        if (ear == null) ear = new OfflineEar(getContext());
        JSObject response = new JSObject();
        if (op.equals("warm")) {
            ear.warm();
            ear.cancel();
            owner = session;
            turn = -1;
            return response;
        }
        if (!session.equals(owner)) throw new IllegalStateException();
        if (op.equals("close")) {
            ear.close();
            owner = "";
            turn = -1;
            return response;
        }
        if (number < 0) throw new IllegalArgumentException();
        if (op.equals("begin")) {
            ear.start();
            turn = number;
            return response;
        }
        if (turn != number) throw new IllegalStateException();
        switch (op) {
            case "feed":
                String encoded = call.getString("data", "");
                if (encoded.length() > 131072) throw new IllegalArgumentException();
                ear.feed(Base64.decode(encoded, Base64.NO_WRAP));
                break;
            case "finish":
                turn = -1;
                response.put("text", ear.finish());
                break;
            case "cancel":
                turn = -1;
                ear.cancel();
                break;
            default: throw new IllegalArgumentException();
        }
        return response;
    }
}
