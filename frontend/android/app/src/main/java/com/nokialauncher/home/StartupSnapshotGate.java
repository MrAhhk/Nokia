package com.nokialauncher.home;

import com.nokialauncher.billing.BillingCommandPolicy;

/** The startup picture shows Home content, so with billing on it may only cover the window when native rights are already
 * full and established. Unknown rights never show it (a user without access sees the plain window, then the paywall). */
public final class StartupSnapshotGate {
    public static final long RIGHTS_WAIT_MS = 400, RIGHTS_STEP_MS = 40;

    public enum Decision { SHOW, WAIT, SKIP }

    private StartupSnapshotGate() { }

    /** SHOW when allowed; SKIP at once when rights are decided without full access; otherwise WAIT within the bounded budget. */
    public static Decision decide(boolean rolloutEnabled, BillingCommandPolicy.Access access, long waitedMs) {
        if (mayShow(rolloutEnabled, access)) return Decision.SHOW;
        if (access != null && access.localDecisionSealed && !access.full) return Decision.SKIP;
        return waitedMs + RIGHTS_STEP_MS <= RIGHTS_WAIT_MS ? Decision.WAIT : Decision.SKIP;
    }

    public static boolean mayShow(boolean rolloutEnabled, BillingCommandPolicy.Access access) {
        if (!rolloutEnabled) return true;
        return access != null && access.full && access.localDecisionSealed && access.legacyPersistedOrEligible;
    }
}
