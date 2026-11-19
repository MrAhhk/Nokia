package com.nokialauncher.ads;

/** Counts in-launcher Home returns; every {@link #EVERY}th one is due an interstitial. Pure, JVM-testable. */
final class HomeReturnCadence {
    static final int EVERY = 5;
    private int count;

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
