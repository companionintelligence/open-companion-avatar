package com.companionintelligence.avatar;

import static com.companionintelligence.avatar.BackButtonTest.ask;
import static com.companionintelligence.avatar.BackButtonTest.waitFor;
import static org.junit.Assert.assertEquals;

import android.Manifest;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

// Answers Android's own question about the microphone, so it needs an app that was never asked: a new install.
@RunWith(AndroidJUnit4.class)
public class MicrophoneQuestionTest {

    // As the page does when somebody turns the microphone on: the speech detector and the speech recognizer at once.
    private static final String TURN_ON =
        "window.answers = [];" +
        "navigator.mediaDevices.getUserMedia({ audio: true }).then(" +
        "  (stream) => { stream.getTracks().forEach((track) => track.stop()); answers.push('detector yes') }," +
        "  (error) => answers.push(error.name === 'NotAllowedError' ? 'detector no' : 'detector ' + error.name));" +
        "{ const recognizer = new webkitSpeechRecognition(); let told = false;" +
        "  const tell = (answer) => { if (!told) answers.push('recognizer ' + answer); told = true };" +
        "  recognizer.onerror = (event) => tell(['not-allowed','service-not-allowed'].includes(event.error) ? 'no' : event.error);" +
        "  recognizer.onstart = () => { tell('yes'); recognizer.abort() };" +
        "  recognizer.start() }";

    private static final String[] YES = { "permission_allow_foreground_only_button", "permission_allow_button" };
    private static final String[] NO = { "permission_deny_button", "permission_deny_and_dont_ask_again_button" };

    private final UiAutomation device = InstrumentationRegistry.getInstrumentation().getUiAutomation();

    @Before
    public void readTheIdsOfButtons() {
        AccessibilityServiceInfo info = device.getServiceInfo();
        info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        device.setServiceInfo(info);
        assertEquals("The app has the microphone already. Uninstall it first", PackageManager.PERMISSION_DENIED, permission());
    }

    @Test
    public void oneAnswerReachesAllThatAskForTheMicrophone() {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "document.querySelector('button[aria-label=\"Open the gallery\"]') !== null", 120);

            // Somebody opens the app from the home screen, and the question is gone.
            turnOn(app);
            openFromTheHomeScreen();
            expect(app, "no");

            turnOn(app);
            press(NO);
            expect(app, "no");

            turnOn(app);
            press(YES);
            expect(app, "yes");
            assertEquals(PackageManager.PERMISSION_GRANTED, permission());

            // From now on nobody is asked.
            ask(app, TURN_ON);
            expect(app, "yes");
        }
    }

    private static int permission() {
        return InstrumentationRegistry.getInstrumentation().getTargetContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO);
    }

    private static void expect(ActivityScenario<MainActivity> app, String answer) {
        waitFor(app, "answers.length === 2", 30);
        assertEquals("\"detector " + answer + ",recognizer " + answer + "\"", ask(app, "answers.sort().join()"));
    }

    // Until Android asks. Then the page has a moment for its second request, as while somebody reads the question.
    private void turnOn(ActivityScenario<MainActivity> app) {
        ask(app, TURN_ON);
        find(NO);
        SystemClock.sleep(3000);
    }

    private void openFromTheHomeScreen() {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        app.startActivity(app.getPackageManager().getLaunchIntentForPackage(app.getPackageName()));
    }

    private void press(String[] buttons) {
        if (!find(buttons).performAction(AccessibilityNodeInfo.ACTION_CLICK)) throw new AssertionError("The answer was not taken");
    }

    private AccessibilityNodeInfo find(String[] buttons) {
        for (int i = 0; i < 60; i++) {
            AccessibilityNodeInfo window = device.getRootInActiveWindow();
            for (String button : window == null ? new String[0] : buttons) {
                for (String owner : new String[] { "com.android.permissioncontroller", "com.android.packageinstaller" }) {
                    List<AccessibilityNodeInfo> found = window.findAccessibilityNodeInfosByViewId(owner + ":id/" + button);
                    if (!found.isEmpty()) return found.get(0);
                }
            }
            SystemClock.sleep(500);
        }
        throw new AssertionError("Android did not ask for the microphone");
    }
}
