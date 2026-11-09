package com.nokialauncher.billing;

import static org.junit.Assert.*;

import org.junit.Test;

public class TrialClockTest {
    private static final long HOUR = 3_600_000L, DURATION = 72 * HOUR;

    @Test public void sameBootCountsElapsedRealtime() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 1_000);
        TrialClock later = clock.advance("boot-1", 1_000 + 10 * HOUR);
        assertEquals(62 * HOUR, later.remainingMs());
        assertEquals(1_000 + 10 * HOUR, later.elapsedAtCheckpointMs);
    }

    @Test public void aRebootCostsAFixedPenaltyRegardlessOfNewUptime() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 1_000);
        TrialClock afterReboot = clock.advance("boot-2", 90_000_000L);
        assertEquals(DURATION - TrialClock.CHECKPOINT_MS, afterReboot.remainingMs());
        assertEquals("boot-2", afterReboot.bootToken);
        assertEquals(90_000_000L, afterReboot.elapsedAtCheckpointMs);
    }

    @Test public void repeatedRebootsOnlyShortenTheTrial() {
        TrialClock clock = TrialClock.start(DURATION, "boot-0", 0);
        for (int i = 1; i <= 10; i++) clock = clock.advance("boot-" + i, 60_000L);
        assertEquals(DURATION - 10 * TrialClock.CHECKPOINT_MS, clock.remainingMs());
    }

    @Test public void elapsedRunningBackwardsInOneBootIsTamper() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 5_000);
        assertNull(clock.advance("boot-1", 4_999));
    }

    @Test public void consumptionClampsAtTheDuration() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 0);
        TrialClock over = clock.advance("boot-1", 100 * HOUR);
        assertEquals(0, over.remainingMs());
        assertEquals(DURATION, over.consumedMs);
    }

    @Test public void advancingRepeatedlyIsAdditiveAndNeverDoubleCounts() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 0);
        clock = clock.advance("boot-1", HOUR).advance("boot-1", HOUR).advance("boot-1", 2 * HOUR);
        assertEquals(2 * HOUR, clock.consumedMs);
    }

    @Test public void advancingWithElapsedEqualToTheCheckpointKeepsConsumptionAndIsNotNull() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 5_000).advance("boot-1", 5_000 + HOUR);
        TrialClock same = clock.advance("boot-1", clock.elapsedAtCheckpointMs);
        assertNotNull(same);
        assertEquals(clock.consumedMs, same.consumedMs);
        assertEquals(clock.elapsedAtCheckpointMs, same.elapsedAtCheckpointMs);
    }

    @Test public void consumptionLandingExactlyOnTheDurationLeavesZeroWithoutClamping() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 0);
        TrialClock exact = clock.advance("boot-1", DURATION);
        assertEquals(DURATION, exact.consumedMs);
        assertEquals(0, exact.remainingMs());
    }

    @Test public void theOverflowGuardClampsAHugeSameBootElapsedToTheDuration() {
        TrialClock clock = new TrialClock(DURATION, 1, "boot-1", 0);
        TrialClock over = clock.advance("boot-1", Long.MAX_VALUE);
        assertNotNull(over);
        assertEquals(DURATION, over.consumedMs);
        assertEquals(0, over.remainingMs());
    }

    @Test public void aRebootAdvanceThatWouldExceedTheDurationClamps() {
        TrialClock nearEnd = new TrialClock(DURATION, DURATION - 1_000, "boot-1", 0);
        TrialClock afterReboot = nearEnd.advance("boot-2", 10);
        assertNotNull(afterReboot);
        assertEquals(DURATION, afterReboot.consumedMs);
        assertEquals(0, afterReboot.remainingMs());
    }

    @Test public void advancingWithANullBootTokenIsRejected() {
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 0);
        try { clock.advance(null, 10); fail(); } catch (IllegalArgumentException expected) { }
    }

    @Test public void aNegativeElapsedThrowsOnARebootAdvanceButIsTamperNullOnTheSameBoot() {
        // Known inconsistency, pinned on purpose: the reboot branch builds a clock with a negative
        // checkpoint (IllegalArgumentException); the same-boot branch reports tamper (null).
        TrialClock clock = TrialClock.start(DURATION, "boot-1", 5_000);
        assertNull(clock.advance("boot-1", -1));
        try { clock.advance("boot-2", -1); fail(); } catch (IllegalArgumentException expected) { }
    }

    @Test public void invalidStatesAreRejected() {
        for (Runnable bad : new Runnable[]{
                () -> new TrialClock(0, 0, "b", 0), () -> new TrialClock(DURATION, -1, "b", 0),
                () -> new TrialClock(DURATION, DURATION + 1, "b", 0), () -> new TrialClock(DURATION, 0, null, 0),
                () -> new TrialClock(DURATION, 0, "b", -1)}) {
            try { bad.run(); fail(); } catch (IllegalArgumentException expected) { }
        }
    }
}
