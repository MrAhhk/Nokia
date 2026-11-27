package com.nokialauncher.ads;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.nokialauncher.BuildConfig;

import java.util.function.BooleanSupplier;

/** One on-demand rewarded video. It is consumed once and never automatically refilled. */
public final class RewardedAdFreeController {
    public interface Result { void done(boolean granted, long expiresAtMs, String reason); }

    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/5224354917";
    private static final long LOAD_TIMEOUT_MS = 15_000L;
    private static final long CACHE_TTL_MS = 55L * 60_000L;

    private final Activity activity;
    private final BooleanSupplier eligible;
    private final BooleanSupplier unlockEligible;
    private final AdsConsent consent;
    private final Handler main = new Handler(Looper.getMainLooper());

    private RewardedAd cachedAd;
    private long cachedAtMs;
    private boolean loading;
    private boolean showing;
    private boolean destroyed;
    private int generation;
    private Result pendingResult;
    private BooleanSupplier pendingGate;
    private boolean pendingGrantPass;
    private Runnable timeoutTask;

    public RewardedAdFreeController(Activity activity, BooleanSupplier eligible, AdsConsent consent) {
        this(activity, eligible, eligible, consent);
    }

    public RewardedAdFreeController(Activity activity, BooleanSupplier eligible,
            BooleanSupplier unlockEligible, AdsConsent consent) {
        this.activity = activity;
        this.eligible = eligible;
        this.unlockEligible = unlockEligible;
        this.consent = consent;
    }

    /** Explicit high-intent preload only; startup never calls this. */
    public void prepare() {
        requireMain();
        pruneExpired();
        if (destroyed || loading || cachedAd != null || !unlockEligible.getAsBoolean()) return;
        if (!consent.canRequestAds()) { consent.gather(this::prepare); return; }
        load();
    }

    public boolean ready() {
        requireMain();
        pruneExpired();
        return cachedAd != null;
    }

    public void show(Result result) {
        showInternal(true, eligible, result);
    }

    public void showForUnlock(Result result) {
        showInternal(false, unlockEligible, result);
    }

    private void showInternal(boolean grantPass, BooleanSupplier gate, Result result) {
        requireMain();
        pruneExpired();
        if (destroyed || !gate.getAsBoolean()) { result.done(false, 0, "not_eligible"); return; }
        if (showing || pendingResult != null) { result.done(false, 0, "busy"); return; }

        if (cachedAd != null) {
            RewardedAd ad = cachedAd;
            cachedAd = null;
            cachedAtMs = 0;
            if (!FullScreenAdGate.tryAcquire()) { result.done(false, 0, "busy"); return; }
            pendingResult = result;
            pendingGate = gate;
            pendingGrantPass = grantPass;
            showLoaded(generation, ad);
            return;
        }

        pendingResult = result;
        pendingGate = gate;
        pendingGrantPass = grantPass;
        int activeGeneration = loading ? generation : ++generation;
        scheduleTimeout(activeGeneration);
        if (!loading) {
            if (consent.canRequestAds()) load();
            else consent.gather(() -> {
                if (pendingResult == result && !destroyed) load();
            });
        }
    }

    private void load() {
        if (destroyed || loading || activity.isFinishing() || activity.isDestroyed()) return;
        loading = true;
        final int loadGeneration = generation;
        AdsSdk.whenReady(activity, () -> RewardedAd.load(activity, unit(),
                new AdRequest.Builder().build(), new RewardedAdLoadCallback() {
            @Override public void onAdLoaded(@NonNull RewardedAd ad) {
                if (loadGeneration != generation) return;
                loading = false;
                if (destroyed) return;
                if (pendingResult == null) {
                    if (unlockEligible.getAsBoolean()) { cachedAd = ad; cachedAtMs = SystemClock.elapsedRealtime(); }
                    return;
                }
                if (pendingGate == null || !pendingGate.getAsBoolean()) { finish(false, 0, "not_eligible"); return; }
                if (!FullScreenAdGate.tryAcquire()) { finish(false, 0, "busy"); return; }
                showLoaded(loadGeneration, ad);
            }

            @Override public void onAdFailedToLoad(@NonNull LoadAdError error) {
                if (loadGeneration != generation) return;
                loading = false;
                trace("load-failed code=" + error.getCode());
                if (pendingResult != null) finish(false, 0, "no_fill");
            }
        }));
    }

    private void showLoaded(int showGeneration, RewardedAd ad) {
        showing = true;
        cancelTimeout();
        final boolean[] earned = { false };
        final long[] expiry = { 0 };
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() {
                showing = false;
                FullScreenAdGate.release();
                if (showGeneration == generation)
                    finish(earned[0], expiry[0], earned[0] ? "granted" : "closed_early");
            }

            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError error) {
                showing = false;
                FullScreenAdGate.release();
                if (showGeneration == generation) finish(false, 0, "show_failed");
            }
        });
        ad.show(activity, reward -> {
            earned[0] = true;
            if (pendingGrantPass && pendingGate != null && pendingGate.getAsBoolean()) {
                long now = System.currentTimeMillis();
                expiry[0] = AdFreePass.expiryFor(now);
                AdsPrefs.setAdFreePass(activity, now, expiry[0]);
            }
        });
    }

    private void scheduleTimeout(int expectedGeneration) {
        cancelTimeout();
        timeoutTask = () -> {
            timeoutTask = null;
            if (!showing && pendingResult != null && generation == expectedGeneration)
                finish(false, 0, "load_timeout");
        };
        main.postDelayed(timeoutTask, LOAD_TIMEOUT_MS);
    }

    private void cancelTimeout() {
        if (timeoutTask != null) { main.removeCallbacks(timeoutTask); timeoutTask = null; }
    }

    private void finish(boolean granted, long expiresAtMs, String reason) {
        cancelTimeout();
        Result callback = pendingResult;
        pendingResult = null;
        pendingGate = null;
        pendingGrantPass = false;
        loading = false;
        generation++;
        if (callback != null) callback.done(granted, expiresAtMs, reason);
    }

    private void pruneExpired() {
        if (cachedAd != null && SystemClock.elapsedRealtime() - cachedAtMs >= CACHE_TTL_MS) {
            cachedAd = null;
            cachedAtMs = 0;
        }
    }

    public static long activePassExpiry(android.content.Context context) {
        long[] pass = AdsPrefs.adFreePass(context);
        return AdFreePass.active(pass[0], pass[1], System.currentTimeMillis()) ? pass[1] : 0;
    }

    public void release() {
        requireMain();
        cachedAd = null;
        cachedAtMs = 0;
        if (!showing && pendingResult != null) {
            finish(false, 0, "cancelled");
        } else if (!showing) {
            cancelTimeout();
            generation++;
            loading = false;
        }
    }

    public void destroy() {
        requireMain();
        destroyed = true;
        release();
        generation++;
        loading = false;
    }

    private static String unit() {
        return BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_REWARDED_UNIT;
    }

    private static void trace(String event) {
        if (BuildConfig.DEBUG) Log.d("NokiaAds", "rewarded " + event);
    }

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("rewarded_main_thread_required");
    }
}
