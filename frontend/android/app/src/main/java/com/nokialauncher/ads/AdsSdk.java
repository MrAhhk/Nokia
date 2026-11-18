package com.nokialauncher.ads;

import android.app.Activity;

import com.google.android.gms.ads.MobileAds;

import java.util.ArrayList;
import java.util.List;

/** Starts Google Mobile Ads once per process, after consent allows requests. Main thread only. */
final class AdsSdk {
    private static boolean starting;
    private static boolean ready;
    private static final List<Runnable> waiting = new ArrayList<>();

    private AdsSdk() { }

    /**
     * Starts initialization without waiting for it. Google allows ad loads right after initialize()
     * when no mediation adapters are in use; once mediation is added, callers must use whenReady.
     */
    static void start(Activity activity) {
        whenReady(activity, () -> { });
    }

    static void whenReady(Activity activity, Runnable onReady) {
        if (ready) { onReady.run(); return; }
        waiting.add(onReady);
        if (starting) return;
        starting = true;
        // Google recommends initializing off the main thread; completion is posted back.
        new Thread(() -> MobileAds.initialize(activity.getApplicationContext(),
                status -> activity.runOnUiThread(() -> {
                    starting = false;
                    ready = true;
                    List<Runnable> ready = new ArrayList<>(waiting);
                    waiting.clear();
                    for (Runnable callback : ready) callback.run();
                })), "nokia-ads-init").start();
    }
}
