package com.nokialauncher.billing;

import static com.nokialauncher.billing.BillingSnapshot.*;

import java.util.ArrayList;
import java.util.List;

/** Applies the native trial onto a billing snapshot at the single BillingRuntime.read() choke point.
 * The trial is a source only when nothing else grants access, so a gift, Lifetime or subscription stays
 * authoritative and checkout capability is never changed.
 */
final class TrialOverlay {
    private TrialOverlay() { }

    interface Input {
        TrialPhase phase();
        Long remainingHours();
        boolean grantsAccess();
        /** Added to the snapshot sequence so a trial change is always strictly newer for the JS cursor. */
        long sequenceBump();
    }

    static BillingSnapshot apply(BillingSnapshot base, Input input) {
        if (base == null || input == null) return base;
        List<Source> sources = new ArrayList<>(base.access.sources);
        boolean otherAccess = !sources.isEmpty();
        if (input.grantsAccess() && !otherAccess) sources.add(Source.TRIAL);
        TrialPhase phase = input.phase();
        boolean promo = phase == TrialPhase.ELIGIBLE || phase == TrialPhase.UNKNOWN;
        if (promo && (otherAccess || (phase == TrialPhase.ELIGIBLE && base.unresolvedPurchase != null)))
            phase = TrialPhase.UNAVAILABLE;
        Trial trial = new Trial(phase, phase == TrialPhase.ACTIVE ? input.remainingHours() : null);
        return new BillingSnapshot(base.controllerEpoch, base.sequence + input.sequenceBump(), base.legacy,
                new Access(sources), base.capabilities, base.operation, base.unresolvedPurchase, base.store,
                base.issue, base.catalog, trial);
    }
}
