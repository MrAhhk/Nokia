package com.nokialauncher.ads;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import com.nokialauncher.billing.BillingSnapshot.Issue;
import com.nokialauncher.billing.BillingSnapshot.LegacyStatus;
import com.nokialauncher.billing.BillingSnapshot.Verification;

import org.junit.Test;

public class AdEntitlementTest {
    /** A confirmed free user: sealed non-legacy, Play read, nothing owned or pending. */
    private static boolean free(boolean full, LegacyStatus legacy, boolean persisted, Verification v,
            boolean lifetime, boolean sub, boolean problem, boolean unresolved, Issue issue) {
        return AdEntitlement.confirmedFree(full, legacy, persisted, v, lifetime, sub, problem, unresolved, issue);
    }

    @Test public void confirmedFreeUserMaySeeAds() {
        assertTrue(free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, false, false, false, Issue.NONE));
        // Offline after a confirmed free read is still free (no ad can load offline anyway).
        assertTrue(free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, false, false, false, Issue.OFFLINE));
    }

    @Test public void lifetimeOrSubscriptionNeverSeesAds() {
        assertFalse(free(true, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, true, false, false, false, Issue.NONE));
        assertFalse(free(true, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, true, false, false, Issue.NONE));
        // Subscription still active in Play but its period cannot be proven (offline after reboot): no ads.
        assertFalse(free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, true, false, false, Issue.OFFLINE));
        // Lifetime seen in Play even if access is momentarily not granted: no ads.
        assertFalse(free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, true, false, false, false, Issue.NONE));
        // Billing problem / grace: the user paid; do not punish with ads.
        assertFalse(free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, false, true, false, Issue.NONE));
    }

    @Test public void earlyInstallersNeverSeeAds() {
        assertFalse(free(true, LegacyStatus.ELIGIBLE, true, Verification.REMOTE, false, false, false, false, Issue.NONE));
        assertFalse(free(false, LegacyStatus.ELIGIBLE, true, Verification.REMOTE, false, false, false, false, Issue.NONE));
        // Unresolved install history might be an early installer.
        assertFalse(free(false, LegacyStatus.NEEDS_RECOVERY, true, Verification.REMOTE, false, false, false, false, Issue.NONE));
        // The decision is not sealed yet.
        assertFalse(free(false, LegacyStatus.INELIGIBLE, false, Verification.REMOTE, false, false, false, false, Issue.NONE));
    }

    @Test public void unknownPlayStateNeverSeesAds() {
        // Reinstall or cold start before the first Play read: possibly a buyer.
        assertFalse(free(false, LegacyStatus.INELIGIBLE, true, Verification.UNVERIFIED, false, false, false, false, Issue.NONE));
        assertFalse(free(false, LegacyStatus.INELIGIBLE, true, Verification.DEVICE, false, false, false, false, Issue.NONE));
    }

    @Test public void pendingOrUncertainPurchaseNeverSeesAds() {
        assertFalse(free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, false, false, true, Issue.NONE));
        for (Issue issue : new Issue[] { Issue.PENDING, Issue.UNCERTAIN, Issue.UNKNOWN_SUBSCRIPTION, Issue.VERIFICATION, Issue.STORAGE })
            assertFalse(issue.name(), free(false, LegacyStatus.INELIGIBLE, true, Verification.REMOTE, false, false, false, false, issue));
    }

    @Test public void missingSnapshotNeverSeesAds() {
        assertFalse(AdEntitlement.confirmedFree(null));
    }

    @Test public void providerlessSmokeOverrideIsOffOutsideTheAdSmokeBuild() throws Exception {
        String gradle = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get("build.gradle")), "UTF-8");
        assertTrue(gradle.contains("buildConfigField 'boolean', 'ADS_SMOKE_PROVIDERLESS_FREE', 'false'"));
        // Exactly one build type turns it on: adSmoke, which has no provider key.
        int on = gradle.indexOf("'ADS_SMOKE_PROVIDERLESS_FREE', 'true'");
        assertTrue(on > gradle.indexOf("adSmoke {") && gradle.indexOf("'ADS_SMOKE_PROVIDERLESS_FREE', 'true'", on + 1) < 0);
        assertFalse(com.nokialauncher.BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE); // debug unit tests
    }

    @Test public void simulatedPurchaseHookOnlyExistsBehindTheSmokeFlag() throws Exception {
        String plugin = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(
                "src/main/java/com/nokialauncher/LauncherAppsPlugin.java")), "UTF-8");
        int hook = plugin.indexOf("private void applySmokeAdFree(");
        assertTrue(hook > 0);
        assertTrue(plugin.indexOf("if (!BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE", hook) - hook < 140);
        assertTrue(plugin.contains("if (BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE && smokeAdFree) return false;"));
    }
}
