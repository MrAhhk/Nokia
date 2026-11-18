package com.nokialauncher.ads;

import com.nokialauncher.billing.BillingSnapshot;
import com.nokialauncher.billing.BillingSnapshot.Issue;
import com.nokialauncher.billing.BillingSnapshot.LegacyStatus;
import com.nokialauncher.billing.BillingSnapshot.Verification;

/**
 * The single rule for whether this session may request or show any ad (banner, interstitial, app open).
 *
 * <p>Ads require a <em>confirmed free</em> user, never merely "not known to have paid":
 * <ul>
 *   <li>no ad-free source (Store Lifetime, active subscription or legacy device gift);</li>
 *   <li>the early-installer decision is sealed and says {@code INELIGIBLE}: an install from before the
 *       paywall ({@code ELIGIBLE}, a legacy device gift) or an unresolved one ({@code NEEDS_RECOVERY})
 *       never sees ads;</li>
 *   <li>Google Play was actually read ({@code REMOTE}) and shows no Lifetime, no subscription and no billing
 *       problem: a reinstall, a cold start before the first Play read or a subscription whose period cannot
 *       be proven offline is treated as possibly paid;</li>
 *   <li>no purchase is pending or uncertain, and no verification or storage issue is open.</li>
 * </ul>
 * Pure and JVM-testable. The web page mirrors it in {@code selectAdsEligible}; native remains the authority.
 */
public final class AdEntitlement {
    private AdEntitlement() {}

    public static boolean confirmedFree(BillingSnapshot snapshot) {
        return confirmedFree(snapshot, com.nokialauncher.BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE);
    }

    /** @param providerlessSmoke true only in the adSmoke device build, which has no Play provider at all. */
    static boolean confirmedFree(BillingSnapshot snapshot, boolean providerlessSmoke) {
        if (snapshot == null) return false;
        Verification verification = snapshot.store.verification;
        if (providerlessSmoke && verification == Verification.UNVERIFIED && snapshot.store.fetchedAtMs == null)
            verification = Verification.REMOTE;
        return confirmedFree(snapshot.access.full, snapshot.legacy.status, snapshot.legacy.persisted,
                verification, snapshot.store.lifetimeActive, snapshot.store.subscriptionActive,
                snapshot.store.billingProblem, snapshot.unresolvedPurchase != null, snapshot.issue);
    }

    static boolean confirmedFree(boolean adFreeAccess, LegacyStatus legacy, boolean legacyPersisted,
            Verification verification, boolean lifetimeActive, boolean subscriptionActive, boolean billingProblem,
            boolean unresolvedPurchase, Issue issue) {
        if (adFreeAccess) return false;
        if (legacy != LegacyStatus.INELIGIBLE || !legacyPersisted) return false;
        if (verification != Verification.REMOTE) return false;
        if (lifetimeActive || subscriptionActive || billingProblem) return false;
        if (unresolvedPurchase) return false;
        switch (issue) {
            case PENDING: case UNCERTAIN: case UNKNOWN_SUBSCRIPTION: case VERIFICATION: case STORAGE: return false;
            default: return true;
        }
    }
}
