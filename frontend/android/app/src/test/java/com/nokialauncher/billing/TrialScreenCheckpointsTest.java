package com.nokialauncher.billing;

import static org.junit.Assert.*;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class TrialScreenCheckpointsTest {
    private static final class FakeRegistrar implements TrialScreenCheckpoints.Registrar {
        final List<Runnable> callbacks = new ArrayList<>();
        int registered, cancelled;
        public BillingController.Cancellation register(Runnable onScreenEvent) {
            registered++; callbacks.add(onScreenEvent);
            return () -> cancelled++;
        }
        int live() { return registered - cancelled; }
    }

    private final FakeRegistrar registrar = new FakeRegistrar();
    private final AtomicInteger checkpoints = new AtomicInteger();
    private final TrialScreenCheckpoints screen = new TrialScreenCheckpoints(registrar, checkpoints::incrementAndGet);

    @Test public void noRegistrationWhileInactive() {
        screen.sync(false); screen.sync(false);
        assertEquals(0, registrar.registered);
    }

    @Test public void registersOnceWhenActiveEvenIfRepeated() {
        screen.sync(true); screen.sync(true); screen.sync(true);
        assertEquals(1, registrar.registered);
        assertEquals(1, registrar.live());
    }

    @Test public void unregistersWhenTheTrialStopsBeingActive() {
        screen.sync(true); screen.sync(false); screen.sync(false);
        assertEquals(1, registrar.cancelled);
        assertEquals(0, registrar.live());
    }

    @Test public void reRegistersAfterAnotherActivation() {
        screen.sync(true); screen.sync(false); screen.sync(true);
        assertEquals(2, registrar.registered);
        assertEquals(1, registrar.live());
    }

    @Test public void theDecisionIsEvaluatedInsideTheMonitor() {
        java.util.concurrent.atomic.AtomicBoolean held = new java.util.concurrent.atomic.AtomicBoolean();
        screen.sync(() -> { held.set(Thread.holdsLock(screen)); return true; });
        assertTrue(held.get());
    }

    @Test public void aStaleActiveDecisionCannotSurviveALaterLapse() {
        java.util.concurrent.atomic.AtomicBoolean trialActive = new java.util.concurrent.atomic.AtomicBoolean(true);
        screen.sync(trialActive::get);          // decided while ACTIVE
        assertEquals(1, registrar.live());
        trialActive.set(false);                 // trial lapses; the lapsing thread's sync runs
        screen.sync(trialActive::get);
        assertEquals(0, registrar.live());
        screen.sync(trialActive::get);          // a late duplicate reads CURRENT state, not a stale true
        assertEquals(0, registrar.live());
        assertEquals(1, registrar.registered);
    }

    @Test public void aStaleInactiveDecisionCannotHideALaterAccept() {
        java.util.concurrent.atomic.AtomicBoolean trialActive = new java.util.concurrent.atomic.AtomicBoolean(false);
        screen.sync(trialActive::get);
        assertEquals(0, registrar.live());
        trialActive.set(true);                  // accepted
        screen.sync(trialActive::get);
        screen.sync(trialActive::get);
        assertEquals(1, registrar.live());
    }

    @Test public void aThrowingRegisterLeavesNoRegistrationAndALaterSyncRetries() {
        java.util.concurrent.atomic.AtomicBoolean fail = new java.util.concurrent.atomic.AtomicBoolean(true);
        TrialScreenCheckpoints flaky = new TrialScreenCheckpoints(on -> {
            if (fail.get()) throw new IllegalStateException("register failed");
            return registrar.register(on);
        }, checkpoints::incrementAndGet);
        try { flaky.sync(() -> true); fail("expected the register failure to propagate"); }
        catch (IllegalStateException expected) { /* callers treat checkpoints as best effort */ }
        assertEquals(0, registrar.live());
        fail.set(false);
        flaky.sync(() -> true);
        assertEquals(1, registrar.live());
        flaky.sync(() -> true);
        assertEquals(1, registrar.registered);
    }

    @Test public void aThrowingCancelIsSwallowedAndALaterSyncRegistersAgain() {
        TrialScreenCheckpoints flaky = new TrialScreenCheckpoints(on -> {
            registrar.registered++;
            return () -> { throw new IllegalStateException("cancel failed"); };
        }, checkpoints::incrementAndGet);
        flaky.sync(() -> true);
        flaky.sync(() -> false);               // must not throw
        assertEquals(1, registrar.registered);
        flaky.sync(() -> true);                // state is "not registered": registers again
        assertEquals(2, registrar.registered);
    }

    @Test public void theCallbackRunsTheCheckpoint() {
        screen.sync(true);
        registrar.callbacks.get(0).run();
        registrar.callbacks.get(0).run();
        assertEquals(2, checkpoints.get());
    }
}
