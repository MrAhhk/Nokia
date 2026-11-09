package com.nokialauncher.billing;

import static com.nokialauncher.billing.BillingSnapshot.*;
import static org.junit.Assert.*;

import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class BillingRuntimeTrialTest {
    private static final TrialController.Config ON = new TrialController.Config(true);

    private final TrialTestSupport.FakeTime time = new TrialTestSupport.FakeTime();
    private final BillingStore backing = TrialTestSupport.store();
    private final TrialController trial = new TrialController(ON,
            new TrialStore(() -> backing),
            time, Runnable::run, new TrialTestSupport.ManualScheduler(), () -> 1_700_000_000_000L);

    private BillingRuntime runtime(TrialController controller) {
        BillingRuntime runtime = new BillingRuntime(new BillingRuntime.Dependencies() {
            public Legacy seal(String capture) { return new Legacy(LegacyStatus.INELIGIBLE, true); }
            public boolean configured() { return false; }
            public BillingRuntime.Session configure() { throw new IllegalStateException("not configured"); }
            @Override public TrialController trial() { return controller; }
        }, Runnable::run, Runnable::run);
        runtime.start(null);
        return runtime;
    }
    private void activate() {
        trial.loadBlocking();
        trial.start(started -> assertTrue(started));
    }

    @Test public void withoutATrialControllerTheSnapshotHasNoTrialKey() {
        BillingSnapshot snapshot = runtime(null).snapshot();
        assertNull(snapshot.trial);
        assertFalse(snapshot.toMap().containsKey("trial"));
    }

    @Test public void anActiveTrialGrantsFullAccessThroughRead() {
        activate();
        BillingRuntime runtime = runtime(trial);
        BillingSnapshot snapshot = runtime.snapshot();
        assertTrue(snapshot.access.full);
        assertEquals(java.util.Collections.singletonList(Source.TRIAL), snapshot.access.sources);
        assertEquals(TrialPhase.ACTIVE, snapshot.trial.phase);
        assertTrue(BillingCommandPolicy.Access.fromRuntime(true, runtime.read()).full);
    }

    @Test public void expiryRemovesAccessAndAdvancesTheSequence() {
        activate();
        BillingRuntime runtime = runtime(trial);
        long active = runtime.snapshot().sequence;
        time.advance(72L * 3_600_000L);
        BillingSnapshot expired = runtime.snapshot();
        assertFalse(expired.access.full);
        assertEquals(TrialPhase.EXPIRED, expired.trial.phase);
        assertTrue(expired.sequence > active);
    }

    @Test public void theRuntimeNotifiesSubscribersWhenTheTrialChanges() {
        AtomicInteger notifications = new AtomicInteger();
        BillingRuntime runtime = runtime(trial);
        runtime.subscribe(state -> notifications.incrementAndGet());
        int before = notifications.get();
        activate();
        assertTrue(notifications.get() > before);
    }

    @Test public void thePauseCheckpointDelegatesToTheController() {
        activate();
        BillingRuntime runtime = runtime(trial);
        TrialStore fresh = new TrialStore(() -> backing);
        TrialRecord before = fresh.load().record;
        assertNotNull(before);
        time.advance(3_600_000L);
        // Nothing persisted yet: the checkpoint is what must write the advanced clock.
        assertEquals(before.clock.consumedMs, fresh.load().record.clock.consumedMs);
        runtime.trialCheckpoint();
        TrialRecord after = fresh.load().record;
        assertNotEquals(before.clock.consumedMs, after.clock.consumedMs);
        assertEquals(before.clock.consumedMs + 3_600_000L, after.clock.consumedMs);
        assertEquals(time.elapsedRealtimeMs(), after.clock.elapsedAtCheckpointMs);
        assertNotEquals(before.clock.elapsedAtCheckpointMs, after.clock.elapsedAtCheckpointMs);
    }

    private final java.util.List<Boolean> activeReports = new java.util.ArrayList<>();
    private BillingRuntime recordingRuntime() {
        BillingRuntime runtime = new BillingRuntime(new BillingRuntime.Dependencies() {
            public Legacy seal(String capture) { return new Legacy(LegacyStatus.INELIGIBLE, true); }
            public boolean configured() { return false; }
            public BillingRuntime.Session configure() { throw new IllegalStateException("not configured"); }
            @Override public TrialController trial() { return trial; }
            @Override public void trialActive(java.util.function.BooleanSupplier activeNow) { activeReports.add(activeNow.getAsBoolean()); }
        }, Runnable::run, Runnable::run);
        runtime.start(null);
        return runtime;
    }

    @Test public void screenCheckpointsAreToldWhenTheTrialBecomesActiveAndWhenItLapses() {
        recordingRuntime();
        assertFalse(activeReports.contains(true));
        activate();
        assertEquals(Boolean.TRUE, activeReports.get(activeReports.size() - 1));
        time.advance(72L * 3_600_000L);
        trial.checkpointNow();
        assertEquals(Boolean.FALSE, activeReports.get(activeReports.size() - 1));
    }

    @Test public void theSupplierGivenToTheCheckpointsIsLive() {
        java.util.concurrent.atomic.AtomicReference<java.util.function.BooleanSupplier> captured = new java.util.concurrent.atomic.AtomicReference<>();
        BillingRuntime runtime = new BillingRuntime(new BillingRuntime.Dependencies() {
            public Legacy seal(String capture) { return new Legacy(LegacyStatus.INELIGIBLE, true); }
            public boolean configured() { return false; }
            public BillingRuntime.Session configure() { throw new IllegalStateException("not configured"); }
            @Override public TrialController trial() { return trial; }
            @Override public void trialActive(java.util.function.BooleanSupplier activeNow) { captured.set(activeNow); }
        }, Runnable::run, Runnable::run);
        runtime.start(null);
        java.util.function.BooleanSupplier supplier = captured.get();
        assertNotNull(supplier);
        assertFalse(supplier.getAsBoolean());
        activate();
        assertTrue(supplier.getAsBoolean());         // same captured supplier, no new report needed
        time.advance(72L * 3_600_000L);
        assertFalse(supplier.getAsBoolean());        // lapses without another report
    }

    @Test public void aRuntimeStartedWithAnActiveTrialReportsActiveAtStartup() {
        activate();
        recordingRuntime();
        assertEquals(Boolean.TRUE, activeReports.get(activeReports.size() - 1));
    }

    @Test public void aThrowingTrialNeverReachesTheCheckpointOrAccessors() {
        BillingRuntime runtime = new BillingRuntime(deps(() -> { throw new IllegalStateException("trial boom"); }, null),
                Runnable::run, Runnable::run);
        runtime.start(null);
        runtime.trialCheckpoint();
        assertNull(runtime.trial());
    }

    private BillingRuntime.Dependencies deps(java.util.function.Supplier<TrialController> trialSupplier, BillingLocalBootstrap cached) {
        return new BillingRuntime.Dependencies() {
            public Legacy seal(String capture) { return new Legacy(LegacyStatus.INELIGIBLE, true); }
            public boolean configured() { return false; }
            public BillingRuntime.Session configure() { throw new IllegalStateException("not configured"); }
            @Override public BillingLocalBootstrap cachedStartup() { return cached; }
            @Override public TrialController trial() { return trialSupplier.get(); }
        };
    }
    private BillingLocalBootstrap cachedStub() {
        return new BillingLocalBootstrap(new Legacy(LegacyStatus.INELIGIBLE, true), null, "local-startup", time);
    }

    @Test public void aThrowingTrialDependencyNeverBlocksTheNormalBootstrap() {
        BillingRuntime baseline = new BillingRuntime(deps(() -> null, null), Runnable::run, Runnable::run);
        baseline.start(null);
        BillingRuntime broken = new BillingRuntime(deps(() -> { throw new IllegalStateException("trial boom"); }, null),
                Runnable::run, Runnable::run);
        broken.start(null);
        assertEquals(baseline.read().phase, broken.read().phase);
        assertNotEquals(BillingRuntime.Phase.SEALING, broken.read().phase);
        assertNotNull(broken.snapshot());
        assertNull(broken.snapshot().trial);
        assertFalse(broken.snapshot().access.sources.contains(Source.TRIAL));
        assertEquals(baseline.snapshot().access.full, broken.snapshot().access.full);
    }

    @Test public void aThrowingTrialDependencyStillPublishesTheCachedLocalSnapshot() {
        BillingRuntime runtime = new BillingRuntime(deps(() -> { throw new IllegalStateException("trial boom"); }, cachedStub()),
                Runnable::run, Runnable::run);
        runtime.prepareLocal();
        assertEquals(BillingRuntime.Phase.LOCAL_SEALED, runtime.read().phase);
        assertNotNull(runtime.snapshot());
        assertNull(runtime.snapshot().trial);
    }

    @Test public void theTrialIsLoadedBeforeTheFirstLocalSnapshotIsPublished() {
        activate();
        TrialController fresh = new TrialController(ON,
                new TrialStore(() -> backing),
                time, Runnable::run, new TrialTestSupport.ManualScheduler(), () -> 1_700_000_000_000L);
        BillingRuntime runtime = new BillingRuntime(deps(() -> fresh, cachedStub()), Runnable::run, Runnable::run);
        java.util.List<BillingRuntime.State> delivered = new java.util.ArrayList<>();
        runtime.subscribe(delivered::add);
        delivered.clear(); // drop the initial empty replay; what follows is what prepareLocal publishes
        runtime.prepareLocal();
        assertFalse(delivered.isEmpty());
        BillingRuntime.State first = delivered.get(0);
        assertNotNull(first.snapshot);
        assertEquals(java.util.Collections.singletonList(Source.TRIAL), first.snapshot.access.sources);
        assertTrue(first.snapshot.access.full);
    }

    /** Fail closed: a trial view that throws must never crash read() nor leak a TRIAL source. */
    @Test public void aFailingTrialViewFallsBackToTheBaseSnapshot() {
        activate();
        java.util.concurrent.atomic.AtomicBoolean armed = new java.util.concurrent.atomic.AtomicBoolean();
        BillingController.Time flaky = new BillingController.Time() {
            public String bootToken() {
                if (armed.get()) throw new IllegalStateException("boot token unavailable");
                return time.bootToken();
            }
            public long elapsedRealtimeMs() { return time.elapsedRealtimeMs(); }
        };
        // Same persisted ACTIVE record; view() consults a clock that starts throwing after load.
        TrialController failing = new TrialController(ON,
                new TrialStore(() -> backing),
                flaky, Runnable::run, new TrialTestSupport.ManualScheduler(), () -> 1_700_000_000_000L);
        failing.loadBlocking();
        BillingRuntime runtime = runtime(failing);
        assertEquals(TrialPhase.ACTIVE, runtime.snapshot().trial.phase);
        armed.set(true);
        BillingSnapshot snapshot = runtime.snapshot();
        assertNotNull(snapshot);
        assertFalse(snapshot.access.sources.contains(Source.TRIAL));
        assertFalse(snapshot.access.full);
        assertNull(snapshot.trial);
        assertFalse(snapshot.toMap().containsKey("trial"));
    }
}
