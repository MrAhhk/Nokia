package com.nokialauncher.ads;

/** At most one full-screen ad (interstitial or app open) on screen at a time. Main thread only. */
final class FullScreenAdGate {
    private static boolean showing;

    private FullScreenAdGate() { }

    static boolean tryAcquire() {
        if (showing) return false;
        showing = true;
        return true;
    }

    static void release() {
        showing = false;
    }

    static boolean isShowing() {
        return showing;
    }
}
