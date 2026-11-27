package com.nokialauncher.ads;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;

import com.google.android.gms.ads.MobileAds;
import com.nokialauncher.BuildConfig;

import java.util.ArrayList;
import java.util.List;

/**
 * Starts Google Mobile Ads once per process, after consent allows requests. With mediation, every ad
 * request must wait for this (adapters initialize here), so callers go through {@link #whenReady}. Main thread only.
 */
public final class AdsSdk {
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static boolean starting;
    private static boolean ready;
    private static final List<Runnable> waiting = new ArrayList<>();

    private AdsSdk() { }

    /**
     * Initializes MobileAds and mediation adapters early off the main thread without issuing any
     * ad request, so the first JIT / on-demand ad loads fast with zero wasted matched requests.
     */
    public static void warmUpIfEligible(Activity activity, AdsConsent consent) {
        if (activity == null || consent == null || !BuildConfig.ADS_ROLLOUT_ENABLED) return;
        if (!AdsPrefs.freeLastSession(activity) || !consent.canRequestAds()) return;
        whenReady(activity, () -> { });
    }

    static void whenReady(Activity activity, Runnable onReady) {
        if (ready) { onReady.run(); return; }
        waiting.add(onReady);
        if (starting) return;
        starting = true;
        // Google recommends initializing off the main thread; completion is posted back on main looper.
        new Thread(() -> MobileAds.initialize(activity.getApplicationContext(),
                status -> MAIN.post(() -> {
                    // Debug builds list each mediation adapter's state (no user data).
                    if (BuildConfig.DEBUG) status.getAdapterStatusMap().forEach((name, adapter) ->
                            android.util.Log.d("NokiaAds", "adapter " + name + " " + adapter.getInitializationState()
                                    + " " + adapter.getDescription()));
                    starting = false;
                    ready = true;
                    List<Runnable> callbacks = new ArrayList<>(waiting);
                    waiting.clear();
                    for (Runnable callback : callbacks) callback.run();
                })), "nokia-ads-init").start();
    }
}
