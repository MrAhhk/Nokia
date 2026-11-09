package com.nokialauncher.billing;

/**
 * Persists the trial clock on screen on/off, only while a trial is ACTIVE. Deep sleep stops the
 * 5-minute timer, so without this a phone that sleeps for hours and is then rebooted would lose
 * that time. Event-driven: no polling, alarms or wake locks, and nothing is registered otherwise.
 */
public final class TrialScreenCheckpoints {
    public interface Registrar { BillingController.Cancellation register(Runnable onScreenEvent); }

    private final Registrar registrar;
    private final Runnable checkpoint;
    private BillingController.Cancellation registration; // guarded by this

    public TrialScreenCheckpoints(Registrar registrar, Runnable checkpoint) {
        this.registrar = registrar; this.checkpoint = checkpoint;
    }

    public void sync(boolean trialActive) { sync(() -> trialActive); }

    /**
     * The decision is read INSIDE the monitor, so concurrent callers each act on the controller's
     * current state in turn and a stale reading can never overwrite a newer one. register/cancel make
     * short binder calls under this monitor on purpose: that is what keeps the decision and the
     * registration atomic.
     */
    public synchronized void sync(java.util.function.BooleanSupplier activeNow) {
        if (activeNow.getAsBoolean()) {
            if (registration == null) registration = registrar.register(checkpoint);
        } else if (registration != null) {
            BillingController.Cancellation old = registration;
            registration = null;
            try { old.cancel(); } catch (RuntimeException ignored) { /* best effort: the state is now "not registered" */ }
        }
    }
}
