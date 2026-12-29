package com.companionintelligence.avatar;

import android.app.Application;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewStartUpConfig;
import java.util.concurrent.ForkJoinPool;

public final class AvatarApplication extends Application {
    @Override
    @WebViewCompat.ExperimentalAsyncStartUp
    public void onCreate() {
        super.onCreate();
        // Start loading the WebView provider while Android creates the activity. Leave
        // UI work and the missing-WebView fallback to Capacitor's normal launch path.
        WebViewStartUpConfig config = new WebViewStartUpConfig.Builder(ForkJoinPool.commonPool())
            .setShouldRunUiThreadStartUpTasks(false)
            .build();
        WebViewCompat.startUpWebView(this, config, result -> {});
    }
}
