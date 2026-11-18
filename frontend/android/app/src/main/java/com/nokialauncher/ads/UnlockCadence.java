package com.nokialauncher.ads;

/**
 * Every {@link #EVERY}th unlock that lands in the launcher is due an app open ad. The count is
 * stored between processes; it stays due until an ad is actually shown. Pure, JVM-testable.
 */
final class UnlockCadence {
    static final int EVERY = 5;

    private UnlockCadence() { }

    /** The stored count after one more eligible unlock. */
    static int record(int stored) {
        return Math.min(Math.max(stored, 0) + 1, EVERY);
    }

    static boolean due(int count) {
        return count >= EVERY;
    }
}
