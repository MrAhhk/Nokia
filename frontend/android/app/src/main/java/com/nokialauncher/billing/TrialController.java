package com.nokialauncher.billing;

import static com.nokialauncher.billing.BillingSnapshot.TrialPhase;

import com.nokialauncher.BuildConfig;
import java.util.Objects;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

/** Native owner of the local no-card trial: no server, no Google, no network. All mutation runs on the injected disk
 * executor under one lock; view() is lock-free and derives the phase from elapsedRealtime on every call, so correctness
 * never depends on a timer firing. Timers exist only to persist checkpoints and to notify observers.
 * A device with no stored record is eligible; clearing app data therefore restarts the trial (accepted).
 */
public final class TrialController {
    public interface Listener { void changed(); }

    public static final class Config {
        public final boolean enabled;
        /** Always within (0, 72 h]; anything else falls back to 72 h. Only isolated device-test builds shorten it. */
        public final long durationMs;
        public Config(boolean enabled) { this(enabled, TrialClock.DURATION_MS); }
        public Config(boolean enabled, long durationMs) {
            this.enabled = enabled;
            this.durationMs = durationMs > 0 && durationMs <= TrialClock.DURATION_MS ? durationMs : TrialClock.DURATION_MS;
        }
        public static Config fromBuild() { return new Config(BuildConfig.TRIAL_ENABLED, BuildConfig.TRIAL_DURATION_MS); }
    }

    /** One consistent lock-free read. */
    public static final class View implements TrialOverlay.Input {
        private final TrialPhase phase; private final Long hours; private final boolean grants; private final long bump;
        private View(TrialPhase phase, Long hours, boolean grants, long bump) { this.phase = phase; this.hours = hours; this.grants = grants; this.bump = bump; }
        public TrialPhase phase() { return phase; }
        public Long remainingHours() { return hours; }
        public boolean grantsAccess() { return grants; }
        public long sequenceBump() { return bump; }
    }

    private static final class State {
        final TrialRecord record; final boolean loaded; final long revision;
        State(TrialRecord record, boolean loaded, long revision) { this.record = record; this.loaded = loaded; this.revision = revision; }
    }

    private static final long HOUR_MS = 3_600_000L;
    static final long RETRY_MS = 30_000L;
    private final Config config;
    private final TrialStore store;
    private final BillingController.Time time;
    private final Executor disk;
    private final BillingController.Scheduler scheduler;
    private final LongSupplier wallClock;
    private final Object lock = new Object();
    private volatile State state = new State(null, false, 0);
    private volatile Listener listener;
    private BillingController.Cancellation timer;
    private volatile boolean sealUnsaved;

    public TrialController(Config config, TrialStore store, BillingController.Time time, Executor disk,
            BillingController.Scheduler scheduler) {
        this(config, store, time, disk, scheduler, System::currentTimeMillis);
    }
    public TrialController(Config config, TrialStore store, BillingController.Time time, Executor disk,
            BillingController.Scheduler scheduler, LongSupplier wallClock) {
        this.config = Objects.requireNonNull(config); this.store = Objects.requireNonNull(store);
        this.time = Objects.requireNonNull(time); this.disk = Objects.requireNonNull(disk);
        this.scheduler = Objects.requireNonNull(scheduler); this.wallClock = Objects.requireNonNull(wallClock);
    }

    public void setListener(Listener value) { listener = value; }

    /** Idempotent. Call on a worker before the first local snapshot so cold start never flashes a paywall. */
    public void loadBlocking() {
        synchronized (lock) {
            if (!config.enabled || state.loaded) return;
            TrialStore.Loaded loaded = store.load();
            TrialRecord record = null; boolean saveFailed = false;
            if (loaded.status == TrialStore.Status.UNKNOWN) record = TrialRecord.expired(); // fail closed, in memory only
            else if (loaded.status == TrialStore.Status.PRESENT) record = loaded.record;
            if (record != null && record.kind == TrialRecord.Kind.ACTIVE) {
                String boot = time.bootToken();
                if (boot == null) record = TrialRecord.expired();
                else {
                    TrialClock next = record.clock.advance(boot, time.elapsedRealtimeMs());
                    if (next == null || next.remainingMs() <= 0) { record = TrialRecord.expired(); saveFailed = !store.save(record); sealUnsaved = saveFailed; }
                    else { record = record.withClock(next); saveFailed = !store.save(record); }
                }
            }
            state = new State(record, true, state.revision + (record == null ? 0 : 1));
            if (saveFailed) armRetry(); else arm();
        }
    }

    /** Lock-free. Null when the feature is off, so no "trial" key reaches the wire. */
    public View view() {
        if (!config.enabled) return null;
        State s = state;
        TrialRecord record = s.record;
        if (!s.loaded) return new View(TrialPhase.UNKNOWN, null, false, s.revision);
        if (record == null) return new View(TrialPhase.ELIGIBLE, null, false, s.revision);
        if (record.kind == TrialRecord.Kind.EXPIRED) return new View(TrialPhase.EXPIRED, null, false, s.revision);
        String boot = time.bootToken();
        TrialClock now = boot == null ? null : record.clock.advance(boot, time.elapsedRealtimeMs());
        if (now == null || now.remainingMs() <= 0) return new View(TrialPhase.EXPIRED, null, false, s.revision + 1);
        return new View(TrialPhase.ACTIVE, (now.remainingMs() + HOUR_MS - 1) / HOUR_MS, true, s.revision);
    }

    /** Starts the trial once. Reports true when a trial is active afterwards (including a repeated tap), false when it
     * was refused (feature off, already expired, unreadable state, or the record could not be saved).
     * disk must be an asynchronous executor in production: with an inline executor a throwing done callback
     * could be invoked twice via the rejection catch.
     */
    public void start(Consumer<Boolean> done) {
        if (!config.enabled) { done.accept(false); return; }
        try {
            disk.execute(() -> {
                boolean result;
                // A RuntimeException after the state commit reports false even though the trial is committed; the next
                // snapshot reflects it and corrects the UI.
                try { result = doStart(); } catch (RuntimeException failed) { result = false; }
                done.accept(result);
            });
        } catch (RejectedExecutionException rejected) { done.accept(false); }
    }

    private boolean doStart() {
        synchronized (lock) {
            loadBlocking();
            TrialRecord record = state.record;
            if (!config.enabled || !state.loaded) return false;
            if (record != null) return record.kind == TrialRecord.Kind.ACTIVE && view().phase() == TrialPhase.ACTIVE;
            String boot = time.bootToken();
            if (boot == null) return false;
            TrialRecord active = TrialRecord.active(Math.max(1, wallClock.getAsLong()),
                    TrialClock.start(config.durationMs, boot, time.elapsedRealtimeMs()));
            if (!store.save(active)) return false;
            commit(active, true);
            arm();
        }
        notifyListener();
        return true;
    }

    public void checkpointNow() {
        if (!config.enabled) return;
        TrialRecord seen = state.record;
        boolean active = seen != null && seen.kind == TrialRecord.Kind.ACTIVE;
        if (!active && !sealUnsaved) return;
        try { disk.execute(this::checkpoint); } catch (RejectedExecutionException ignored) { /* next checkpoint recomputes */ }
    }

    private void checkpoint() {
        boolean notify = false;
        synchronized (lock) {
            TrialRecord record = state.record;
            if (record != null && record.kind == TrialRecord.Kind.EXPIRED && sealUnsaved) {
                if (store.save(record)) { sealUnsaved = false; cancelTimer(); } else armRetry();
                return;
            }
            if (record == null || record.kind != TrialRecord.Kind.ACTIVE) return;
            String boot = time.bootToken();
            if (boot == null) { arm(); return; }
            TrialClock next = record.clock.advance(boot, time.elapsedRealtimeMs());
            if (next == null || next.remainingMs() <= 0) {
                TrialRecord expired = TrialRecord.expired();
                boolean saved = store.save(expired);
                sealUnsaved = !saved;
                notify = commit(expired, true);
                if (saved) cancelTimer(); else armRetry();
            } else {
                TrialRecord updated = record.withClock(next);
                boolean saved = store.save(updated);
                commit(updated, false);
                if (saved) arm(); else armRetry();
            }
        }
        if (notify) notifyListener();
    }

    /** Publishes state under the lock; returns whether observers must be told once the lock is released. */
    private boolean commit(TrialRecord record, boolean notify) {
        state = new State(record, true, notify ? state.revision + 1 : state.revision);
        return notify;
    }

    private void notifyListener() {
        Listener target = listener;
        if (target != null) try { target.changed(); } catch (RuntimeException ignored) { /* observers are isolated */ }
    }

    private void armRetry() {
        cancelTimer();
        timer = scheduler.schedule(this::checkpointNow, RETRY_MS);
    }

    private void cancelTimer() { if (timer != null) { timer.cancel(); timer = null; } }

    private void arm() {
        cancelTimer();
        TrialRecord record = state.record;
        if (record == null || record.kind != TrialRecord.Kind.ACTIVE) return;
        String boot = time.bootToken();
        TrialClock now = boot == null ? record.clock : record.clock.advance(boot, time.elapsedRealtimeMs());
        long remaining = now == null ? 0 : now.remainingMs();
        long delay = Math.max(1, Math.min(TrialClock.CHECKPOINT_MS, remaining));
        timer = scheduler.schedule(this::checkpointNow, delay);
    }
}
