package com.nokialauncher;

import android.content.Intent;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import static org.junit.Assert.*;

/** One bounded ordering regression. Uses only an offline local browser destination. */
public class NativeHomeSurfaceTest {
    private String js(ActivityScenario<MainActivity> scenario, String code) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        scenario.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(code, result -> {
            value.set(result); done.countDown();
        }));
        assertTrue("Packaged JS did not respond", done.await(15, TimeUnit.SECONDS));
        return value.get();
    }

    private int webViews(View view) {
        int count = view instanceof WebView ? 1 : 0;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) count += webViews(group.getChildAt(i));
        }
        return count;
    }

    @Test public void homeDetachesBrowserBeforeRendererCanHandleHome() throws Exception {
        DeviceTestScope.requireOffline();
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
            .setPackage("com.nokialauncher");
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(home)) {
            DeviceWebView.await(scenario);
            js(scenario, "window.__nativeBrowserStarted=false;window.Capacitor.Plugins.LauncherApps.startBrowser({url:'https://127.0.0.1:9/',x:0,y:0,width:300,height:400}).then(()=>window.__nativeBrowserStarted=true)");
            long deadline = SystemClock.uptimeMillis() + 15000;
            while (!"true".equals(js(scenario, "window.__nativeBrowserStarted===true"))) {
                assertTrue("Browser start timed out", SystemClock.uptimeMillis() < deadline);
                SystemClock.sleep(50);
            }
            scenario.onActivity(activity -> {
                View root = activity.getWindow().getDecorView();
                assertEquals("Host plus browser attached", 2, webViews(root));
                activity.onNewIntent(new Intent(Intent.ACTION_MAIN).setPackage("com.nokialauncher"));
                assertEquals("Ordinary intent must preserve browser", 2, webViews(root));
                activity.onNewIntent(home);
                // Same main-thread turn: queued renderer/React cleanup cannot have run.
                assertEquals("Home must expose host synchronously", 1, webViews(root));
                activity.onResume();
                assertEquals("Resume must not resurrect browser above Home", 1, webViews(root));
            });
            js(scenario, "window.Capacitor.Plugins.LauncherApps.stopBrowser()");
        }
    }
}
