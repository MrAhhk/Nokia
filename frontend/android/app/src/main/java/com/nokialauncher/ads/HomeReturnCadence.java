package com.nokialauncher.ads;

/** Counts in-launcher Home returns; every {@link #EVERY}th one is due an interstitial. Pure, JVM-testable. */
final class HomeReturnCadence {
    static final int EVERY = 5;
    private int count;

    HomeReturnCadence() { this(0); }

    /** Resumes a count stored by an earlier process (the launcher process is often killed in between). */
    HomeReturnCadence(int stored) { count = Math.max(0, Math.min(stored, EVERY)); }

    /** Records one return; true when an ad is due. Stays due until {@link #reset} (an ad was not ready yet). */
    boolean record() {
        if (count < EVERY) count++;
        return count >= EVERY;
    }

    int count() { return count; }

    /** A due ad could not be shown: the next return is due again. */
    void markDue() {
        count = EVERY;
    }

    void reset() {
        count = 0;
    }
}
