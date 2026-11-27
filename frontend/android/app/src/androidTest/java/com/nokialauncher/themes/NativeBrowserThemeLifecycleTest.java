package com.nokialauncher.themes;

import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.nokialauncher.MainActivity;
import com.nokialauncher.browser.BuiltInBrowserController;

import org.junit.Test;

import static org.junit.Assert.assertEquals;

public class NativeBrowserThemeLifecycleTest {
    @Test public void delayedBrowserStartRequiresResumedActivity() {
        assertEquals("com.nokialauncher.uismoke",
                InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.moveToState(Lifecycle.State.STARTED);
            scenario.onActivity(activity -> {
                assertEquals(Lifecycle.State.STARTED, activity.getLifecycle().getCurrentState());
                BuiltInBrowserController browser = new BuiltInBrowserController(
                        activity, (event, url, title, progress) -> {}, () -> true);
                try {
                    StartCall start = new StartCall();
                    browser.startBrowser(start);
                    assertEquals("browser_host_inactive", start.outcome);
                } finally {
                    browser.destroy();
                }
            });
        }
    }

    private static final class StartCall extends PluginCall {
        String outcome;

        StartCall() {
            super(null, "LauncherApps", "-1", "startBrowser",
                    new JSObject().put("url", "https://127.0.0.1:9/")
                            .put("width", 300).put("height", 400));
        }

        @Override public void resolve(JSObject result) { outcome = "started"; }

        @Override public void reject(String message) { outcome = message; }
    }
}
