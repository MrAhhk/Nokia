package com.nokialauncher;

import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import java.util.concurrent.atomic.AtomicReference;

/** A resumed native window intentionally precedes the asynchronous bridge. Never wait on main. */
final class DeviceWebView {
    static WebView await(ActivityScenario<MainActivity> scenario) {
        AtomicReference<WebView> result = new AtomicReference<>();
        long deadline = SystemClock.uptimeMillis() + 15000;
        do {
            scenario.onActivity(activity -> {
                if (activity.getBridge() != null) result.set(activity.getBridge().getWebView());
            });
            if (result.get() != null) return result.get();
            SystemClock.sleep(50);
        } while (SystemClock.uptimeMillis() < deadline);
        throw new AssertionError("Packaged bridge did not become ready after native window startup");
    }
}
