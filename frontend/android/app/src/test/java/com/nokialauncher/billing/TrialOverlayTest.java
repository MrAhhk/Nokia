package com.nokialauncher.billing;

import static com.nokialauncher.billing.BillingSnapshot.*;
import static org.junit.Assert.*;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class TrialOverlayTest {
    private static BillingSnapshot base(List<Source> sources, UnresolvedPurchase unresolved) {
        return new BillingSnapshot("epoch", 10, new Legacy(LegacyStatus.INELIGIBLE, true), new Access(sources),
                new Capabilities(true, true, true), Operation.idle(), unresolved, Store.unknown(), Issue.NONE,
                new ArrayList<CatalogItem>());
    }
    private static TrialOverlay.Input input(TrialPhase phase, Long hours, boolean grants, long bump) {
        return new TrialOverlay.Input() {
            public TrialPhase phase() { return phase; }
            public Long remainingHours() { return hours; }
            public boolean grantsAccess() { return grants; }
            public long sequenceBump() { return bump; }
        };
    }

    @Test public void activeTrialGrantsAccessOnlyWhenNoOtherSourceExists() {
        BillingSnapshot overlaid = TrialOverlay.apply(base(new ArrayList<Source>(), null), input(TrialPhase.ACTIVE, 70L, true, 2));
        assertEquals(Collections.singletonList(Source.TRIAL), overlaid.access.sources);
        assertTrue(overlaid.access.full);
        assertEquals(12, overlaid.sequence);
        assertEquals(TrialPhase.ACTIVE, overlaid.trial.phase);
        assertEquals(Long.valueOf(70), overlaid.trial.remainingHours);
    }

    @Test public void aPaidOrGiftSourceKeepsTheTrialInert() {
        List<Source> paid = new ArrayList<>(); paid.add(Source.STORE_LIFETIME);
        BillingSnapshot overlaid = TrialOverlay.apply(base(paid, null), input(TrialPhase.ACTIVE, 70L, true, 0));
        assertEquals(Collections.singletonList(Source.STORE_LIFETIME), overlaid.access.sources);
        assertEquals(TrialPhase.ACTIVE, overlaid.trial.phase);
    }

    @Test public void promoPhasesNeverCoexistWithAccessOrAnUnresolvedPurchase() {
        List<Source> gift = new ArrayList<>(); gift.add(Source.LEGACY_DEVICE);
        assertEquals(TrialPhase.UNAVAILABLE, TrialOverlay.apply(base(gift, null), input(TrialPhase.ELIGIBLE, null, false, 0)).trial.phase);
        assertEquals(TrialPhase.UNAVAILABLE, TrialOverlay.apply(base(gift, null), input(TrialPhase.UNKNOWN, null, false, 0)).trial.phase);
        UnresolvedPurchase pending = new UnresolvedPurchase("p-1", Plan.MONTHLY, PurchaseStage.PENDING);
        assertEquals(TrialPhase.UNAVAILABLE, TrialOverlay.apply(base(new ArrayList<Source>(), pending), input(TrialPhase.ELIGIBLE, null, false, 0)).trial.phase);
        assertEquals(TrialPhase.ELIGIBLE, TrialOverlay.apply(base(new ArrayList<Source>(), null), input(TrialPhase.ELIGIBLE, null, false, 0)).trial.phase);
    }

    @Test public void expiredAndUsedNeverGrantAccess() {
        for (TrialPhase phase : new TrialPhase[]{TrialPhase.EXPIRED, TrialPhase.USED, TrialPhase.UNAVAILABLE, TrialPhase.UNKNOWN}) {
            BillingSnapshot overlaid = TrialOverlay.apply(base(new ArrayList<Source>(), null), input(phase, null, false, 1));
            assertFalse(phase.name(), overlaid.access.full);
            assertTrue(overlaid.access.sources.isEmpty());
        }
    }

    @Test public void aNullInputLeavesTheSnapshotUntouched() {
        BillingSnapshot original = base(new ArrayList<Source>(), null);
        assertSame(original, TrialOverlay.apply(original, null));
        assertNull(original.trial);
        assertFalse(original.toMap().containsKey("trial"));
    }

    @Test public void theWireMapCarriesTheTrialOnlyWhenPresent() {
        BillingSnapshot overlaid = TrialOverlay.apply(base(new ArrayList<Source>(), null), input(TrialPhase.ACTIVE, 5L, true, 0));
        Map<String, Object> map = overlaid.toMap();
        @SuppressWarnings("unchecked") Map<String, Object> trial = (Map<String, Object>) map.get("trial");
        assertEquals("active", trial.get("phase"));
        assertEquals(5L, trial.get("remainingHours"));
        @SuppressWarnings("unchecked") List<String> sources = (List<String>) ((Map<String, Object>) map.get("access")).get("sources");
        assertEquals(Collections.singletonList("trial"), sources);
    }

    @Test public void trialInvariantsAreEnforced() {
        for (Runnable bad : new Runnable[]{
                () -> new Trial(TrialPhase.ACTIVE, null), () -> new Trial(TrialPhase.ELIGIBLE, 3L),
                () -> new Trial(TrialPhase.ACTIVE, -1L), () -> new Trial(TrialPhase.ACTIVE, 73L)}) {
            try { bad.run(); fail(); } catch (IllegalArgumentException expected) { }
        }
    }
}
