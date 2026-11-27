package com.nokialauncher.ads;

/** Counts Home returns; every {@link #EVERY}th one is due an interstitial. Pure, JVM-testable. */
final class HomeReturnCadence {
    static final int EVERY = 4;
    /** Preload the single future ad immediately so the fourth return has no app-added wait. */
    static final int PRELOAD_AT = 0;
    private int count;

    HomeReturnCadence() {
        this(0);
    }

    HomeReturnCadence(int initialCount) {
        this.count = Math.min(Math.max(initialCount, 0), EVERY);
    }

    /** Records one return; true when an ad is due. Stays due until {@link #reset} (an ad was not ready yet). */
    boolean record() {
        if (count < EVERY) count++;
        return count >= EVERY;
    }

    int count() { return count; }

    boolean shouldPreload() {
        return count >= PRELOAD_AT;
    }

    /** A due ad could not be shown: the next return is due again. */
    void markDue() {
        count = EVERY;
    }

    void reset() {
        count = 0;
    }
}
