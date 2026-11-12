package com.nokialauncher;

import android.os.SystemClock;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import org.junit.Test;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import static org.junit.Assert.*;

public class DeferredBridgeLifecycleTest {
    @Test public void deferredBridgeRegistersPluginCallbacksAndSurvivesRecreation() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            assertNotNull(DeviceWebView.await(scenario));
            scenario.onActivity(activity -> {
                assertTrue(activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED));
                // BridgeWebChromeClient and PluginHandle have registered their launchers
                // during deferred construction. Arbitrary new registrations after ready
                // deliberately retain Android's standard before-STARTED restriction.
                assertNotNull(activity.getBridge().getPlugin("LauncherApps"));
                assertNotNull(activity.getBridge().getPlugin("PlayIntegrity"));
            });
            scenario.moveToState(Lifecycle.State.CREATED);
            scenario.moveToState(Lifecycle.State.RESUMED);
            scenario.recreate();
            assertNotNull(DeviceWebView.await(scenario));
        }
    }
}
