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
}
