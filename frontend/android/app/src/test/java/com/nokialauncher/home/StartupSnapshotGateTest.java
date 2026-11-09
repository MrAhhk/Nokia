package com.nokialauncher.home;

import static org.junit.Assert.*;

import com.nokialauncher.billing.BillingCommandPolicy.Access;
import org.junit.Test;

public class StartupSnapshotGateTest {
    @Test public void rolloutOffAlwaysAllowsThePicture() {
        assertTrue(StartupSnapshotGate.mayShow(false, null));
        assertTrue(StartupSnapshotGate.mayShow(false, new Access(false, false, false, false)));
    }

    @Test public void withRolloutOnlyFullEstablishedRightsShowTheHomePicture() {
        assertTrue(StartupSnapshotGate.mayShow(true, new Access(true, true, true, true)));
        assertFalse(StartupSnapshotGate.mayShow(true, null));
        assertFalse(StartupSnapshotGate.mayShow(true, new Access(true, true, true, false)));
        assertFalse(StartupSnapshotGate.mayShow(true, new Access(true, false, true, true)));
        assertFalse(StartupSnapshotGate.mayShow(true, new Access(true, true, false, true)));
    }

    @Test public void theHomeFlagIsNotRequiredBecauseTheActivityIsStillStarting() {
        assertTrue(StartupSnapshotGate.mayShow(true, new Access(false, true, true, true)));
    }

    private static final Access FULL = new Access(true, true, true, true);
    private static final Access SEALED_NOT_FULL = new Access(true, true, true, false);
    private static final Access UNSEALED = new Access(true, false, true, true);

    @Test public void decideShowsWhenRolloutOffOrFullRightsEstablished() {
        assertEquals(StartupSnapshotGate.Decision.SHOW, StartupSnapshotGate.decide(false, null, 0));
        assertEquals(StartupSnapshotGate.Decision.SHOW, StartupSnapshotGate.decide(false, null, 999));
        assertEquals(StartupSnapshotGate.Decision.SHOW, StartupSnapshotGate.decide(true, FULL, 0));
    }

    @Test public void decideSkipsImmediatelyWhenRightsAreDecidedWithoutFullAccess() {
        assertEquals(StartupSnapshotGate.Decision.SKIP, StartupSnapshotGate.decide(true, SEALED_NOT_FULL, 0));
    }

    @Test public void decideWaitsWhileRightsAreUnknownThenSkips() {
        for (Access unknown : new Access[] { null, UNSEALED }) {
            assertEquals(StartupSnapshotGate.Decision.WAIT, StartupSnapshotGate.decide(true, unknown, 0));
            assertEquals(StartupSnapshotGate.Decision.WAIT, StartupSnapshotGate.decide(true, unknown, 360));
            assertEquals(StartupSnapshotGate.Decision.SKIP, StartupSnapshotGate.decide(true, unknown, 400));
            assertEquals(StartupSnapshotGate.Decision.SKIP, StartupSnapshotGate.decide(true, unknown, 440));
        }
    }

    @Test public void decideBoundaryIsWaitedPlusStepAgainstBudget() {
        assertEquals(400, StartupSnapshotGate.RIGHTS_WAIT_MS);
        assertEquals(40, StartupSnapshotGate.RIGHTS_STEP_MS);
        assertEquals(StartupSnapshotGate.Decision.WAIT, StartupSnapshotGate.decide(true, null, 360));
        assertEquals(StartupSnapshotGate.Decision.SKIP, StartupSnapshotGate.decide(true, null, 361));
    }
}
