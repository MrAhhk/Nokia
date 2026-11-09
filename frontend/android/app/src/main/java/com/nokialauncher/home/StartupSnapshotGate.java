package com.nokialauncher.home;

import com.nokialauncher.billing.BillingCommandPolicy;

/** The startup picture shows Home content, so with billing on it may only cover the window when native rights are already
 * full and established. Unknown rights never show it (a user without access sees the plain window, then the paywall). */
public final class StartupSnapshotGate {
    private StartupSnapshotGate() { }

    public static boolean mayShow(boolean rolloutEnabled, BillingCommandPolicy.Access access) {
        if (!rolloutEnabled) return true;
        return access != null && access.full && access.localDecisionSealed && access.legacyPersistedOrEligible;
    }
}
