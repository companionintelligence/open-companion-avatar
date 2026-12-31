package com.companionintelligence.avatar;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

// Starts the real app: ./gradlew :app:connectedDebugAndroidTest with an emulator as the only device.
@RunWith(AndroidJUnit4.class)
public class BackButtonTest {

    private static final String BUTTON = "document.querySelector('button[aria-label=\"Open the gallery\"]')";
    private static final String GALLERY = "document.querySelector('[aria-label=\"Gallery\"]')";

    @Test
    public void backClosesWhatIsOpenOnThePageAndThenAndroidLeavesTheApp() {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, BUTTON + " !== null", 120);
            // The first card on a new install, and the chat on a wide screen.
            for (int i = 0; i < 3 && pageTakesBack(app); i++) back(app);
            assertEquals("With nothing open Back is for Android", false, pageTakesBack(app));

            ask(app, BUTTON + ".click()");
            waitFor(app, GALLERY + " !== null", 30);
            assertTrue("With the gallery open Back is for the page", pageTakesBack(app));

            back(app);
            waitFor(app, GALLERY + " === null", 30);
            assertEquals("With the gallery closed Back is for Android", false, pageTakesBack(app));
        }
    }

    // Android 13 and later show the home screen behind the gesture exactly when this is false.
    private static boolean pageTakesBack(ActivityScenario<MainActivity> app) {
        SystemClock.sleep(1000);
        AtomicReference<Boolean> takes = new AtomicReference<>();
        app.onActivity((activity) -> takes.set(activity.getOnBackPressedDispatcher().hasEnabledCallbacks()));
        return takes.get();
    }

    private static void back(ActivityScenario<MainActivity> app) {
        app.onActivity((activity) -> activity.getOnBackPressedDispatcher().onBackPressed());
    }

    private static void waitFor(ActivityScenario<MainActivity> app, String condition, int seconds) {
        for (int i = 0; i < seconds; i++) {
            if ("true".equals(ask(app, condition))) return;
            SystemClock.sleep(1000);
        }
        throw new AssertionError(condition + " is not true. The page says: " + ask(app, "document.body.innerText"));
    }

    private static String ask(ActivityScenario<MainActivity> app, String script) {
        AtomicReference<String> answer = new AtomicReference<>();
        app.onActivity((activity) -> activity.getBridge().getWebView().evaluateJavascript(script, answer::set));
        for (int i = 0; i < 100 && answer.get() == null; i++) SystemClock.sleep(50);
        return answer.get();
    }
}
