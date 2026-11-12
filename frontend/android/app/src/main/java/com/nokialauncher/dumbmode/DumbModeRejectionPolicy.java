package com.nokialauncher.dumbmode;

import java.util.Objects;

/** Pure foreground rejection state. Time is supplied by the Android owner. */
final class DumbModeRejectionPolicy {
    static final int MAX_HOME_ATTEMPTS = 3;
    static final long HOME_RETRY_MS = 150;
    static final int MAX_READINESS_PROBES = 4;
    static final long READINESS_RETRY_MS = 80;

    private String blockedEntry, unavailableTransition;
    private int homeAttempts, readinessProbes;
    private long nextHomeObservation, nextReadinessObservation;
    private boolean homeObservationPending, readinessObservationPending, foregroundUnavailable;

    /** True authorizes an action now, not an assertion that Home has been reached.
     * Duplicate events never move the next deadline or replenish the attempt budget. */
    boolean observeBlocked(String entryKey, long nowMs) {
        if (entryKey == null) return false;
        foregroundUnavailable = false;
        clearReadiness();
        if (!Objects.equals(blockedEntry, entryKey)) {
            blockedEntry = entryKey;
            homeAttempts = 0;
            nextHomeObservation = nowMs;
        }
        if (nowMs < nextHomeObservation) return false;
        if (homeAttempts >= MAX_HOME_ATTEMPTS) {
            homeObservationPending = false;
            return false;
        }
        homeAttempts++;
        nextHomeObservation = nowMs + HOME_RETRY_MS;
        // Also verify once after the final authorized action. The next observation
        // either acknowledges Home or consumes this marker without further polling.
        homeObservationPending = true;
        return true;
    }

    /** An actual, known allowed foreground acknowledges/cancels the blocked entry.
     * An absent root/unknown identity is not acknowledgement. */
    void observeAllowed(String entryKey) {
        if (entryKey != null) reset();
    }

    /** Bounded readiness observations for one foreground transition. A temporary
     * unknown foreground preserves the pending blocked entry but cannot authorize
     * another Home command until that target's identity is observed again. */
    boolean observeUnavailable(String transitionKey, long nowMs) {
        foregroundUnavailable = true;
        String key = transitionKey == null ? "" : transitionKey;
        if (!Objects.equals(unavailableTransition, key)) {
            unavailableTransition = key;
            readinessProbes = 0;
            nextReadinessObservation = nowMs;
        }
        if (nowMs < nextReadinessObservation) return false;
        if (readinessProbes >= MAX_READINESS_PROBES) {
            readinessObservationPending = false;
            return false;
        }
        readinessProbes++;
        nextReadinessObservation = nowMs + READINESS_RETRY_MS;
        readinessObservationPending = true;
        return true;
    }

    /** Delay until a bounded observation is due, or -1 for no scheduled work. */
    long nextCheckDelayMs(long nowMs) {
        if (foregroundUnavailable) return readinessObservationPending
                ? Math.max(0, nextReadinessObservation - nowMs) : -1;
        return homeObservationPending ? Math.max(0, nextHomeObservation - nowMs) : -1;
    }

    void reset() {
        blockedEntry = null;
        homeAttempts = 0;
        nextHomeObservation = 0;
        homeObservationPending = false;
        foregroundUnavailable = false;
        clearReadiness();
    }

    private void clearReadiness() {
        unavailableTransition = null;
        readinessProbes = 0;
        nextReadinessObservation = 0;
        readinessObservationPending = false;
    }
}
