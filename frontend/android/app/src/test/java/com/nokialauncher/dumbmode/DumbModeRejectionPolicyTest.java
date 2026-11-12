package com.nokialauncher.dumbmode;

import org.junit.Test;
import static org.junit.Assert.*;

public class DumbModeRejectionPolicyTest {
    @Test public void initialBlockedEntryDoesNotWaitForRetryInterval() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        assertTrue(policy.observeBlocked("blocked:7", 10));
        assertEquals(DumbModeRejectionPolicy.HOME_RETRY_MS, policy.nextCheckDelayMs(10));
    }

    @Test public void acceptedHomeWithoutObservedTransitionGetsBoundedCorrection() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        long interval = DumbModeRejectionPolicy.HOME_RETRY_MS;
        assertTrue(policy.observeBlocked("blocked:7", 0));
        for (int time = 1; time < interval; time++) assertFalse(policy.observeBlocked("blocked:7", time));
        assertTrue(policy.observeBlocked("blocked:7", interval));
        assertTrue(policy.observeBlocked("blocked:7", interval * 2));
        assertFalse(policy.observeBlocked("blocked:7", interval * 3));
        assertEquals(-1, policy.nextCheckDelayMs(interval * 3));
        for (int time = 1; time <= 100; time++) assertFalse(policy.observeBlocked("blocked:7", interval * (time + 3)));
    }

    @Test public void actualHomeAcknowledgementStopsChecksAndRearmsImmediateReentry() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        assertTrue(policy.observeBlocked("blocked:7", 0));
        policy.observeAllowed("home:2");
        assertEquals(-1, policy.nextCheckDelayMs(1));
        assertTrue(policy.observeBlocked("blocked:7", 2));
    }

    @Test public void changingToAllowedAppCancelsPendingHomeCorrection() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        policy.observeBlocked("blocked:7", 0);
        policy.observeAllowed("maps:3");
        assertEquals(-1, policy.nextCheckDelayMs(500));
        assertTrue(policy.observeBlocked("other-blocked:8", 501));
    }

    @Test public void readinessBudgetBelongsToEachTransitionRatherThanServiceLifetime() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        long interval = DumbModeRejectionPolicy.READINESS_RETRY_MS;
        for (int i = 0; i < DumbModeRejectionPolicy.MAX_READINESS_PROBES; i++) {
            assertTrue(policy.observeUnavailable("opening:7", interval * i));
            assertFalse(policy.observeUnavailable("opening:7", interval * i + 1));
        }
        assertFalse(policy.observeUnavailable("opening:7", interval * 4));
        assertEquals(-1, policy.nextCheckDelayMs(interval * 4));
        assertTrue(policy.observeUnavailable("opening:8", interval * 4 + 1));
        assertEquals(interval, policy.nextCheckDelayMs(interval * 4 + 1));
    }

    @Test public void unavailableForegroundDoesNotAcknowledgeOrExhaustBlockedEpisode() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        policy.observeBlocked("blocked:7", 0);
        assertTrue(policy.observeUnavailable("opening:7", 170));
        assertEquals(DumbModeRejectionPolicy.READINESS_RETRY_MS, policy.nextCheckDelayMs(170));
        policy.observeAllowed(null);
        assertTrue(policy.observeBlocked("blocked:7", 171));
        assertFalse(policy.observeBlocked("blocked:7", 172));
    }

    @Test public void resetCancelsPolicyRevokedEpisodeAndReadinessWork() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        policy.observeBlocked("blocked:7", 0);
        policy.observeUnavailable("opening:7", 1);
        policy.reset();
        assertEquals(-1, policy.nextCheckDelayMs(1000));
        assertTrue(policy.observeBlocked("blocked:7", 1000));
    }

    @Test public void finalActionStillGetsOneAcknowledgementObservationWithoutIdlePolling() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        long interval = DumbModeRejectionPolicy.HOME_RETRY_MS;
        for (int i = 0; i < DumbModeRejectionPolicy.MAX_HOME_ATTEMPTS; i++) assertTrue(policy.observeBlocked("blocked:7", interval * i));
        assertEquals(interval, policy.nextCheckDelayMs(interval * 2));
        assertFalse(policy.observeBlocked("blocked:7", interval * 3));
        assertEquals(-1, policy.nextCheckDelayMs(interval * 3));
    }

    @Test public void exhaustedBlockedEntryCannotConsumeAnotherAppsCorrectionBudget() {
        DumbModeRejectionPolicy policy = new DumbModeRejectionPolicy();
        long interval = DumbModeRejectionPolicy.HOME_RETRY_MS;
        for (int i = 0; i < DumbModeRejectionPolicy.MAX_HOME_ATTEMPTS; i++) policy.observeBlocked("blocked:7", interval * i);
        assertFalse(policy.observeBlocked("blocked:7", interval * 3));
        assertTrue(policy.observeBlocked("other-blocked:8", interval * 3 + 1));
        assertTrue(policy.observeBlocked("other-blocked:8", interval * 4 + 1));
    }
}
