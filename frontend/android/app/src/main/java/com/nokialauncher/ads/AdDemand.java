package com.nokialauncher.ads;

/**
 * When a full-screen format may hold a preloaded ad. Pure, JVM-testable.
 *
 * <p>AdMob counts every fetched ad as a request; a fetched ad that expires unshown lowers the show rate
 * and wastes the request (2026-11-20 report: 3.98K requests, 56.7% matched, 857 impressions). Ads are
 * therefore fetched only when the next show is {@link #LEAD} step away, one at a time, and never refilled
 * right after a show (the next show is a whole cadence away).
 */
final class AdDemand {
    /** Fetch when this many qualifying events remain before a show (the ad is ready by then). */
    static final int LEAD = 1;

    private AdDemand() { }

    /** @param count events recorded since the last show, {@code every} the cadence */
    static boolean preloadNow(int count, int every) {
        return count >= every - LEAD;
    }
}
