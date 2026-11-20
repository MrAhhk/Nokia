package com.nokialauncher.ads;

import android.app.Activity;

import com.google.android.gms.ads.MobileAds;

import java.util.ArrayList;
import java.util.List;

/**
 * Starts Google Mobile Ads once per process, after consent allows requests. With mediation, every ad
 * request must wait for this (adapters initialize here), so callers go through {@link #whenReady}. Main thread only.
 */
final class AdsSdk {
    private static boolean starting;
    private static boolean ready;
    private static final List<Runnable> waiting = new ArrayList<>();

    private AdsSdk() { }

    static void whenReady(Activity activity, Runnable onReady) {
        if (ready) { onReady.run(); return; }
        waiting.add(onReady);
        if (starting) return;
        starting = true;
        // Google recommends initializing off the main thread; completion is posted back.
        new Thread(() -> MobileAds.initialize(activity.getApplicationContext(),
                status -> activity.runOnUiThread(() -> {
                    // Debug builds list each mediation adapter's state (no user data).
                    if (com.nokialauncher.BuildConfig.DEBUG) status.getAdapterStatusMap().forEach((name, adapter) ->
                            android.util.Log.d("NokiaAds", "adapter " + name + " " + adapter.getInitializationState()
                                    + " " + adapter.getDescription()));
                    starting = false;
                    ready = true;
                    List<Runnable> ready = new ArrayList<>(waiting);
                    waiting.clear();
                    for (Runnable callback : ready) callback.run();
                })), "nokia-ads-init").start();
    }
}
