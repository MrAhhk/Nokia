package com.nokialauncher;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import androidx.appcompat.app.AppCompatActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.lang.reflect.Method;
import org.junit.Test;
import static org.junit.Assert.*;

/** Intercepts all launches; never places a real telephone call. */
public class ContactCallTest {
    private static final class ResultCall extends PluginCall {
        boolean resolved;
        String failure;
        ResultCall() { super(null, "LauncherApps", "test", "makePhoneCall", new JSObject()); }
        @Override public void resolve() { resolved = true; }
        @Override public void reject(String message, Exception cause) { failure = message; }
    }

    @Test public void selectedNumberOpensPhoneCallFlowAndLaunchFailureRejects() throws Exception {
        final Intent[] launched = new Intent[1];
        final boolean[] deny = { false };
        LauncherAppsPlugin plugin = new LauncherAppsPlugin() {
            @Override public AppCompatActivity getActivity() { return null; }
            @Override public Context getContext() {
                return new ContextWrapper(null) {
                    @Override public void startActivity(Intent intent) {
                        if (deny[0]) throw new SecurityException("Call blocked for test");
                        launched[0] = intent;
                    }
                };
            }
        };
        Method place = LauncherAppsPlugin.class.getDeclaredMethod("placeDirectCall", PluginCall.class, String.class);
        place.setAccessible(true);
        ResultCall success = new ResultCall();
        place.invoke(plugin, success, " +12025550102 ");
        assertTrue(success.resolved);
        assertNull(success.failure);
        assertEquals(Intent.ACTION_CALL, launched[0].getAction());
        assertEquals("tel", launched[0].getData().getScheme());
        assertEquals("+12025550102", launched[0].getData().getSchemeSpecificPart());
        assertTrue((launched[0].getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK) != 0);
        deny[0] = true;
        ResultCall blocked = new ResultCall();
        place.invoke(plugin, blocked, "+12025550102");
        assertFalse(blocked.resolved);
        assertNotNull(blocked.failure);
    }
}
