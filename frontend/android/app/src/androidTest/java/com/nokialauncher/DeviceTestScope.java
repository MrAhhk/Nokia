package com.nokialauncher;

import androidx.test.platform.app.InstrumentationRegistry;
import static org.junit.Assert.*;

/** The owner explicitly authorized a temporary billing-off MAIN-package performance pass.
 * Production/default instrumentation cannot silently reuse that authorization.
 */
final class DeviceTestScope {
    static void requireOffline() {
        String pkg=InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName();
        if ("com.nokialauncher".equals(pkg)) {
            assertEquals("Owner-authorized temporary performance artifact required", "true",
                InstrumentationRegistry.getArguments().getString("ownerPerformance"));
            try {
                // Read the installed class, not a javac-inlined constant from the test APK.
                assertFalse("Offline pass requires the installed offline artifact",
                    Class.forName("com.nokialauncher.BuildConfig").getField("BILLING_ROLLOUT_ENABLED").getBoolean(null));
            } catch (ReflectiveOperationException invalidArtifact) {
                throw new AssertionError("Cannot verify installed billing mode",invalidArtifact);
            }
        } else {
            assertEquals("Isolated offline package required","com.nokialauncher.uismoke",pkg);
        }
    }
}
