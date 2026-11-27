package com.nokialauncher.ads;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.nokialauncher.BuildConfig;

import java.util.function.BooleanSupplier;

/**
 * One-shot interstitial owner for the free launcher.
 *
 * <p>Exactly one fresh ad may be cached. Each real Home return advances the persisted cadence;
 * the fourth return consumes that ad once and resets only after show admission. The consumed
 * object is never returned to the cache or shown again. Main thread only.
 */
public final class InterstitialAdsController {
    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/1033173712";
    private static final long INTERSTITIAL_TTL_MS = 55L * 60_000L;
    private static final long LOAD_RETRY_MS = 5_000L;
    private static final long EXTERNAL_APP_MIN_PAUSE_MS = 280L;
    private static final long POST_DISMISS_IGNORE_MS = 800L;
    private static final long RETURN_DEDUP_MS = 350L;
    private static final long PENDING_EXTERNAL_RETURN_MS = 2_000L;

    private final Activity activity;
    private final BooleanSupplier adsAllowed;
    private final BooleanSupplier uiAllows;
    private final AdsConsent consent;
    private final Runnable onDismissed;
    private final HomeReturnCadence cadence;
    private final Handler main = new Handler(Looper.getMainLooper());

    private InterstitialAd cachedAd;
    private long cachedAtMs;
    private boolean loading;
    private int loadGeneration;
    private Runnable scheduledRetry;
    private boolean showing;
    private boolean foreground = true;
    private boolean destroyed;
    private boolean pausedForExternalApp;
    private long pausedAtMs;
    private long lastAdDismissedAtMs;
    private long lastCountedAtMs;
    private long pendingExternalReturnUntilMs;

    public InterstitialAdsController(Activity activity, BooleanSupplier eligible, AdsConsent consent) {
        this(activity, eligible, eligible, consent, null);
    }

    public InterstitialAdsController(Activity activity, BooleanSupplier eligible, AdsConsent consent, Runnable onDismissed) {
        this(activity, eligible, eligible, consent, onDismissed);
    }

    public InterstitialAdsController(Activity activity, BooleanSupplier adsAllowed, BooleanSupplier uiAllows,
            AdsConsent consent, Runnable onDismissed) {
        this.activity = activity;
        this.adsAllowed = adsAllowed;
        this.uiAllows = uiAllows;
        this.consent = consent;
        this.onDismissed = onDismissed;
        this.cadence = new HomeReturnCadence(AdsPrefs.homeReturns(activity));
    }

    /** @return true only when this return admitted and showed the due interstitial. */
    public boolean onHomeReturn(boolean systemHomeOnHome) {
        requireMain();
        if (destroyed || !canPreload() || !uiAllows.getAsBoolean()) return false;
        if (systemHomeOnHome && activity.hasWindowFocus()) {
            trace("home-repress-ignored");
            return false;
        }
        pendingExternalReturnUntilMs = 0;
        return countReturn();
    }

    /** Kept as the native HOME-intent seam; lifecycle resume is the single external-return counter. */
    public void onSystemHome() {
        requireMain();
        trace("system-home-intent");
    }

    public void onEntitlementChanged(boolean adFree) {
        requireMain();
        if (adFree || destroyed) releaseForIneligibility();
        else if (canPreload()) fillCache();
    }

    public void onPrivacyChanged() {
        requireMain();
        dropCachedAd();
        if (canPreload()) fillCache();
    }

    /** Called when the resting-Home UI gate opens; preloads and consumes any deferred external return. */
    public void onUiAllowed() {
        requireMain();
        if (!canShow()) return;
        prewarm();
        long now = SystemClock.elapsedRealtime();
        if (pendingExternalReturnUntilMs > now && !showing && !FullScreenAdGate.isShowing()) {
            pendingExternalReturnUntilMs = 0;
            countReturn();
        } else {
            pendingExternalReturnUntilMs = 0;
            maybeShowDue();
        }
    }

    /** Load exactly one future ad as soon as the session is confirmed free. */
    public void prewarm() {
        requireMain();
        if (!canPreload()) return;
        if (!consent.canRequestAds()) {
            consent.gather(this::prewarm);
            return;
        }
        AdsSdk.warmUpIfEligible(activity, consent);
        fillCache();
    }

    public void onPause() {
        requireMain();
        foreground = false;
        pausedAtMs = SystemClock.elapsedRealtime();
        PowerManager power = (PowerManager) activity.getSystemService(Context.POWER_SERVICE);
        boolean screenInteractive = power == null || power.isInteractive();
        pausedForExternalApp = screenInteractive && !showing && !FullScreenAdGate.isShowing();
        cancelScheduledRetry();
    }

    public void onResume() {
        requireMain();
        foreground = true;
        long now = SystemClock.elapsedRealtime();
        boolean wasExternal = pausedForExternalApp && pausedAtMs > 0
                && (now - pausedAtMs) >= EXTERNAL_APP_MIN_PAUSE_MS;
        pausedForExternalApp = false;
        if (destroyed || !adsAllowed.getAsBoolean()) {
            pendingExternalReturnUntilMs = 0;
            return;
        }
        fillCache();
        if (wasExternal && !showing && !FullScreenAdGate.isShowing()) {
            if (uiAllows.getAsBoolean()) {
                pendingExternalReturnUntilMs = 0;
                countReturn();
            } else {
                // External app was launched from Menu/Settings; if System Home restores Home right after
                // onResume, onUiAllowed() consumes this return once WebView settles on Home.
                pendingExternalReturnUntilMs = now + PENDING_EXTERNAL_RETURN_MS;
                trace("external-return-deferred");
            }
        } else if (uiAllows.getAsBoolean()) {
            maybeShowDue();
        }
    }

    public void destroy() {
        requireMain();
        destroyed = true;
        pendingExternalReturnUntilMs = 0;
        dropCachedAd();
    }

    private boolean countReturn() {
        if (!canShow()) return false;
        long now = SystemClock.elapsedRealtime();
        if (lastAdDismissedAtMs > 0 && now - lastAdDismissedAtMs < POST_DISMISS_IGNORE_MS) {
            trace("post-dismiss-ignored");
            return false;
        }
        if (lastCountedAtMs > 0 && now - lastCountedAtMs < RETURN_DEDUP_MS) {
            trace("duplicate-return-ignored");
            return maybeShowDue();
        }
        lastCountedAtMs = now;
        boolean due = cadence.record();
        persistCadence();
        trace("counted=" + cadence.count() + "/" + HomeReturnCadence.EVERY);
        fillCache();
        return due && maybeShowDue();
    }

    private boolean maybeShowDue() {
        if (cadence.count() < HomeReturnCadence.EVERY || !canShow() || showing || FullScreenAdGate.isShowing())
            return false;
        pruneExpired();
        if (cachedAd == null) {
            fillCache();
            return false;
        }
        if (!FullScreenAdGate.tryAcquire()) return false;
        InterstitialAd ad = cachedAd;
        cachedAd = null;
        cachedAtMs = 0;
        show(ad);
        return true;
    }

    private void fillCache() {
        pruneExpired();
        if (!canPreload() || cachedAd != null || loading) return;
        if (!consent.canRequestAds()) {
            consent.gather(this::fillCache);
            return;
        }
        cancelScheduledRetry();
        loading = true;
        final int generation = ++loadGeneration;
        AdsSdk.whenReady(activity, () -> {
            if (generation != loadGeneration || !canPreload()) {
                if (generation == loadGeneration) loading = false;
                return;
            }
            InterstitialAd.load(activity, unit(), new AdRequest.Builder().build(), new InterstitialAdLoadCallback() {
                @Override public void onAdLoaded(@NonNull InterstitialAd ad) {
                    if (generation != loadGeneration) return;
                    loading = false;
                    if (destroyed || !adsAllowed.getAsBoolean()) return;
                    cachedAd = ad;
                    cachedAtMs = SystemClock.elapsedRealtime();
                    trace("loaded");
                    maybeShowDue();
                }

                @Override public void onAdFailedToLoad(@NonNull LoadAdError error) {
                    if (generation != loadGeneration) return;
                    loading = false;
                    trace("load-failed code=" + error.getCode());
                    scheduleRetry();
                }
            });
        });
    }

    private void show(InterstitialAd ad) {
        showing = true;
        pausedForExternalApp = false;
        pendingExternalReturnUntilMs = 0;
        cadence.reset();
        persistCadence();
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() {
                showing = false;
                lastAdDismissedAtMs = SystemClock.elapsedRealtime();
                FullScreenAdGate.release();
                if (onDismissed != null && !destroyed) onDismissed.run();
                if (canPreload()) fillCache();
            }

            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError error) {
                showing = false;
                lastAdDismissedAtMs = SystemClock.elapsedRealtime();
                FullScreenAdGate.release();
                cadence.markDue();
                persistCadence();
                if (canPreload()) fillCache();
            }
        });
        trace("show");
        ad.show(activity);
    }

    private void scheduleRetry() {
        if (!canPreload() || cachedAd != null) return;
        cancelScheduledRetry();
        scheduledRetry = () -> {
            scheduledRetry = null;
            if (canPreload() && cachedAd == null) fillCache();
        };
        main.postDelayed(scheduledRetry, LOAD_RETRY_MS);
    }

    private void cancelScheduledRetry() {
        if (scheduledRetry != null) {
            main.removeCallbacks(scheduledRetry);
            scheduledRetry = null;
        }
    }

    private void pruneExpired() {
        if (cachedAd != null && SystemClock.elapsedRealtime() - cachedAtMs >= INTERSTITIAL_TTL_MS) {
            cachedAd = null;
            cachedAtMs = 0;
            trace("expired-dropped");
        }
    }

    private void dropCachedAd() {
        loadGeneration++;
        loading = false;
        cachedAd = null;
        cachedAtMs = 0;
        cancelScheduledRetry();
    }

    private void releaseForIneligibility() {
        dropCachedAd();
        pausedForExternalApp = false;
        pendingExternalReturnUntilMs = 0;
        cadence.reset();
        persistCadence();
    }

    private void persistCadence() {
        AdsPrefs.setHomeReturns(activity, cadence.count());
    }

    private boolean canPreload() {
        return !destroyed && foreground && !activity.isFinishing() && !activity.isDestroyed()
                && adsAllowed.getAsBoolean();
    }

    private boolean canShow() {
        return canPreload() && uiAllows.getAsBoolean();
    }

    private static String unit() {
        return BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_INTERSTITIAL_UNIT;
    }

    private void trace(String event) {
        if (BuildConfig.DEBUG) Log.d("NokiaAds", "interstitial " + event + " count=" + cadence.count()
                + " fg=" + foreground);
    }

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("interstitial_main_thread_required");
    }
}
