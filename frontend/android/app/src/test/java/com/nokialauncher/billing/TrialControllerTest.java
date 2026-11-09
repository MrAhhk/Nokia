package com.nokialauncher.billing;

import static com.nokialauncher.billing.BillingSnapshot.TrialPhase;
import static org.junit.Assert.*;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;

/** The local trial: no server, no network. Everything runs inline with fake time, storage and scheduler. */
public class TrialControllerTest {
    private static final long HOUR = 3_600_000L;
    private final TrialTestSupport.FakeTime time = new TrialTestSupport.FakeTime();
    private final TrialTestSupport.MemoryFiles files = new TrialTestSupport.MemoryFiles();
    private final BillingStore backing = new BillingStore(files, new TrialTestSupport.MemoryKeys());
    private final TrialTestSupport.ManualScheduler scheduler = new TrialTestSupport.ManualScheduler();

    private TrialController controller(boolean enabled) {
        return new TrialController(new TrialController.Config(enabled), new TrialStore(() -> backing), time, Runnable::run, scheduler, () -> 1_700_000_000_000L);
    }
    private static boolean start(TrialController controller) {
        AtomicReference<Boolean> result = new AtomicReference<>();
        controller.start(result::set);
        return result.get();
    }

    @Test public void featureOffHasNoViewAndRefusesToStart() {
        TrialController off = controller(false);
        off.loadBlocking();
        assertNull(off.view());
        assertFalse(start(off));
        assertEquals(TrialStore.Status.MISSING, new TrialStore(() -> backing).load().status);
    }

    @Test public void beforeTheLoadThePhaseIsUnknownAndAfterwardsAFreshDeviceIsEligible() {
        TrialController trial = controller(true);
        assertEquals(TrialPhase.UNKNOWN, trial.view().phase());
        assertFalse(trial.view().grantsAccess());
        trial.loadBlocking();
        assertEquals(TrialPhase.ELIGIBLE, trial.view().phase());
        assertFalse(trial.view().grantsAccess());
        assertNull(trial.view().remainingHours());
    }

    @Test public void startGrantsSeventyTwoHoursOnceAndPersists() {
        TrialController trial = controller(true);
        trial.loadBlocking();
        assertTrue(start(trial));
        assertEquals(TrialPhase.ACTIVE, trial.view().phase());
        assertTrue(trial.view().grantsAccess());
        assertEquals(Long.valueOf(72), trial.view().remainingHours());
        assertEquals(TrialStore.Status.PRESENT, new TrialStore(() -> backing).load().status);
        assertEquals(TrialClock.DURATION_MS, new TrialStore(() -> backing).load().record.clock.durationMs);
    }

    @Test public void aRepeatedTapIsIdempotentAndDoesNotRestartTheClock() {
        TrialController trial = controller(true);
        assertTrue(start(trial));
        time.advance(5 * HOUR);
        assertTrue(start(trial));
        assertEquals(Long.valueOf(67), trial.view().remainingHours());
    }

    @Test public void startNotifiesTheListenerOnce() {
        AtomicInteger changes = new AtomicInteger();
        TrialController trial = controller(true);
        trial.setListener(changes::incrementAndGet);
        assertTrue(start(trial));
        assertEquals(1, changes.get());
        assertTrue(start(trial));
        assertEquals(1, changes.get());
    }

    @Test public void onlyPoweredOnTimeCountsAndExpiryIsFinal() {
        TrialController trial = controller(true);
        assertTrue(start(trial));
        time.advance(71 * HOUR);
        assertEquals(TrialPhase.ACTIVE, trial.view().phase());
        assertEquals(Long.valueOf(1), trial.view().remainingHours());
        time.advance(HOUR);
        assertEquals(TrialPhase.EXPIRED, trial.view().phase());
        assertFalse(trial.view().grantsAccess());
        assertFalse(start(trial));
    }

    @Test public void theTrialSurvivesAProcessRestartAndNeverResetsOrRestartsOnTheSameDevice() {
        TrialController first = controller(true);
        assertTrue(start(first));
        time.advance(10 * HOUR);
        first.checkpointNow();
        TrialController second = controller(true);
        second.loadBlocking();
        assertEquals(TrialPhase.ACTIVE, second.view().phase());
        assertEquals(Long.valueOf(62), second.view().remainingHours());
        assertTrue(start(second)); // active: idempotent, not a second trial
        assertEquals(Long.valueOf(62), second.view().remainingHours());
    }

    @Test public void aRebootCostsAFixedPenaltyAndNeverGainsTime() {
        TrialController trial = controller(true);
        assertTrue(start(trial));
        time.advance(HOUR);
        trial.checkpointNow();
        time.reboot("boot-2");
        TrialController after = controller(true);
        after.loadBlocking();
        assertEquals(TrialPhase.ACTIVE, after.view().phase());
        // 1 hour used + 5 minute reboot penalty: 70h55m left rounds up to 71.
        assertEquals(Long.valueOf(71), after.view().remainingHours());
    }

    @Test public void turningTheClockBackwardsInOneBootExpiresTheTrial() {
        TrialController trial = controller(true);
        time.advance(HOUR);
        assertTrue(start(trial));
        trial.checkpointNow();
        time.elapsed -= 30 * 60 * 1000L;
        assertEquals(TrialPhase.EXPIRED, trial.view().phase());
        assertFalse(trial.view().grantsAccess());
    }

    @Test public void anUnreadableRecordFailsClosedAsExpired() {
        backing.write(BillingStore.FileKind.TRIAL, "{\"schema\":1,\"kind\":\"pending\"}");
        TrialController trial = controller(true);
        trial.loadBlocking();
        assertEquals(TrialPhase.EXPIRED, trial.view().phase());
        assertFalse(start(trial));
    }

    @Test public void aFailedSaveNeverGrantsAccess() {
        TrialController trial = controller(true);
        trial.loadBlocking();
        files.failWrites = true;
        assertFalse(start(trial));
        assertEquals(TrialPhase.ELIGIBLE, trial.view().phase());
        assertFalse(trial.view().grantsAccess());
    }

    @Test public void startNeedsABootToken() {
        TrialController trial = controller(true);
        time.boot = null;
        trial.loadBlocking();
        assertFalse(start(trial));
        assertFalse(trial.view().grantsAccess());
    }

    @Test public void checkpointsAreScheduledEveryFiveMinutesWhileActive() {
        TrialController trial = controller(true);
        assertTrue(start(trial));
        assertEquals(TrialClock.CHECKPOINT_MS, scheduler.last().delayMs);
        assertEquals(1, scheduler.live());
    }

    @Test public void anExpiredTrialWithAFailedSealIsRetriedAndSealedLater() {
        TrialController trial = controller(true);
        assertTrue(start(trial));
        files.failWrites = true;
        time.advance(73 * HOUR);
        trial.checkpointNow();
        assertEquals(TrialPhase.EXPIRED, trial.view().phase());
        files.failWrites = false;
        scheduler.runLast();
        TrialController second = controller(true);
        second.loadBlocking();
        assertEquals(TrialPhase.EXPIRED, second.view().phase());
    }

    @Test public void theConfiguredDurationIsClampedToAtMostSeventyTwoHours() {
        assertEquals(TrialClock.DURATION_MS, new TrialController.Config(true, 0).durationMs);
        assertEquals(TrialClock.DURATION_MS, new TrialController.Config(true, -5).durationMs);
        assertEquals(TrialClock.DURATION_MS, new TrialController.Config(true, TrialClock.DURATION_MS + 1).durationMs);
        assertEquals(120_000L, new TrialController.Config(true, 120_000L).durationMs);
        assertEquals(TrialClock.DURATION_MS, new TrialController.Config(true).durationMs);
    }

    @Test public void aShortTestDurationExpiresAndIsRestoredWithItsOwnDuration() {
        TrialController shortTrial = new TrialController(new TrialController.Config(true, 120_000L), new TrialStore(() -> backing),
                time, Runnable::run, scheduler, () -> 1_700_000_000_000L);
        assertTrue(start(shortTrial));
        assertEquals(120_000L, scheduler.last().delayMs);
        time.advance(60_000L);
        shortTrial.checkpointNow();
        TrialController reloaded = controller(true); // the default 72 h config must not stretch a stored short trial
        reloaded.loadBlocking();
        assertEquals(TrialPhase.ACTIVE, reloaded.view().phase());
        time.advance(60_000L);
        assertEquals(TrialPhase.EXPIRED, reloaded.view().phase());
        assertFalse(reloaded.view().grantsAccess());
    }
}
