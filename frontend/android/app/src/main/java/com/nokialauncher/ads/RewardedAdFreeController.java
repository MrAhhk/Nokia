package com.nokialauncher.ads;

import android.app.Activity;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.ResponseInfo;
import com.google.android.gms.ads.preload.PreloadCallbackV2;
import com.google.android.gms.ads.preload.PreloadConfiguration;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdPreloader;
import com.nokialauncher.BuildConfig;

import java.util.function.BooleanSupplier;

/**
 * "Ads free for 1 day": a free user chooses to watch one rewarded video. Only a completed video
 * ({@code onUserEarnedReward}) grants the {@link AdFreePass}; closing early grants nothing. The preloader
 * starts when the Remove Ads screen opens, so the video is usually ready by the time the user chooses it.
 * The reward is the user's explicit opt-in and is never offered to a buyer or early installer. Main thread only.
 */
public final class RewardedAdFreeController {
    public interface Result { void done(boolean granted, long expiresAtMs, String reason); }

    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/5224354917"; // Google's rewarded demo unit

    private final Activity activity;
    private final BooleanSupplier eligible; // confirmed free and no active pass
    private final AdsConsent consent;
    private boolean preloading;
    private boolean destroyed;

    public RewardedAdFreeController(Activity activity, BooleanSupplier eligible, AdsConsent consent) {
        this.activity = activity;
        this.eligible = eligible;
        this.consent = consent;
    }

    /** The offer is on screen: fill the one-ad buffer. */
    public void prepare() {
        requireMain();
        if (destroyed || preloading || !eligible.getAsBoolean()) return;
        if (!consent.canRequestAds()) { consent.gather(this::prepare); return; }
        preloading = true;
        AdsSdk.whenReady(activity, () -> {
            if (destroyed || !eligible.getAsBoolean()) { preloading = false; return; }
            PreloadConfiguration config = new PreloadConfiguration.Builder(unit())
                    .setAdRequest(new AdRequest.Builder().build()).setBufferSize(1).build();
            boolean started = RewardedAdPreloader.start(unit(), config, new PreloadCallbackV2() {
                @Override public void onAdPreloaded(@NonNull String id, @NonNull ResponseInfo info) { trace("preloaded"); }
                @Override public void onAdFailedToPreload(@NonNull String id, @NonNull AdError error) {
                    trace("preload-failed " + error.getCode()); // the preloader retries itself
                }
            });
            if (!started) preloading = false;
            trace("preloader started=" + started);
        });
    }

    /** Expiry of the active pass, or 0 when none is active now. */
    public static long activePassExpiry(android.content.Context context) {
        long[] pass = AdsPrefs.adFreePass(context);
        return AdFreePass.active(pass[0], pass[1], System.currentTimeMillis()) ? pass[1] : 0;
    }

    public boolean ready() {
        return preloading && RewardedAdPreloader.isAdAvailable(unit());
    }

    /** Shows the video if one is ready; {@code result} is called exactly once. */
    public void show(Result result) {
        requireMain();
        if (destroyed || !eligible.getAsBoolean()) { result.done(false, 0, "not_eligible"); return; }
        if (!ready()) { prepare(); result.done(false, 0, "not_ready"); return; }
        RewardedAd ad = RewardedAdPreloader.pollAd(unit());
        if (ad == null) { result.done(false, 0, "not_ready"); return; }
        if (!FullScreenAdGate.tryAcquire()) { result.done(false, 0, "busy"); return; }
        final long[] expiry = { 0 };
        final boolean[] finished = { false };
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() {
                FullScreenAdGate.release();
                if (finished[0]) return; finished[0] = true;
                trace("dismissed granted=" + (expiry[0] > 0));
                result.done(expiry[0] > 0, expiry[0], expiry[0] > 0 ? "granted" : "closed_early");
            }
            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError error) {
                FullScreenAdGate.release();
                if (finished[0]) return; finished[0] = true;
                result.done(false, 0, "show_failed");
            }
        });
        trace("show");
        ad.show(activity, reward -> {
            // Only a video watched to the end (Google's reward callback) grants the day.
            long now = System.currentTimeMillis();
            expiry[0] = AdFreePass.expiryFor(now);
            AdsPrefs.setAdFreePass(activity, now, expiry[0]);
            trace("reward earned");
        });
    }

    /** A pass, purchase or lost eligibility: stop holding a video. */
    public void release() {
        requireMain();
        if (!preloading) return;
        preloading = false;
        RewardedAdPreloader.destroy(unit());
    }

    public void destroy() { requireMain(); destroyed = true; release(); }

    private static String unit() {
        return BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_REWARDED_UNIT;
    }

    /** Debug builds only; carries no user data. */
    private static void trace(String event) {
        if (BuildConfig.DEBUG) Log.d("NokiaAds", "rewarded " + event);
    }

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("rewarded_main_thread_required");
    }
}
