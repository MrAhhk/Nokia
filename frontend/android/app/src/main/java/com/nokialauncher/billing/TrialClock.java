package com.nokialauncher.billing;

/** Immutable powered-on-time accounting. Reads neither the wall clock nor the network.
 * Same boot: add elapsedRealtime progress. New boot: add one fixed checkpoint-sized penalty that
 * covers the unrecorded tail of the previous boot, so a reboot can never gain time.
 */
public final class TrialClock {
    public static final long DURATION_MS = 72L * 60 * 60 * 1000;
    public static final long CHECKPOINT_MS = 5L * 60 * 1000;
    public final long durationMs, consumedMs, elapsedAtCheckpointMs;
    public final String bootToken;

    public TrialClock(long durationMs, long consumedMs, String bootToken, long elapsedAtCheckpointMs) {
        if (durationMs <= 0 || consumedMs < 0 || consumedMs > durationMs || elapsedAtCheckpointMs < 0)
            throw new IllegalArgumentException("Invalid trial clock");
        this.bootToken = BillingSnapshot.requiredText(bootToken);
        this.durationMs = durationMs; this.consumedMs = consumedMs; this.elapsedAtCheckpointMs = elapsedAtCheckpointMs;
    }

    public static TrialClock start(long durationMs, String bootToken, long elapsedNowMs) {
        return new TrialClock(durationMs, 0, bootToken, elapsedNowMs);
    }

    /** Returns this clock moved to now, or null when elapsedRealtime ran backwards inside one boot. */
    public TrialClock advance(String currentBootToken, long elapsedNowMs) {
        BillingSnapshot.requiredText(currentBootToken);
        long used;
        if (bootToken.equals(currentBootToken)) {
            if (elapsedNowMs < elapsedAtCheckpointMs) return null;
            used = consumedMs + (elapsedNowMs - elapsedAtCheckpointMs);
        } else {
            used = consumedMs + CHECKPOINT_MS;
        }
        if (used < consumedMs) used = durationMs;
        return new TrialClock(durationMs, Math.min(used, durationMs), currentBootToken, elapsedNowMs);
    }

    public long remainingMs() { return durationMs - consumedMs; }
}
