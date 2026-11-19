package com.nokialauncher.ads;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.ResponseInfo;
import com.google.android.gms.ads.appopen.AppOpenAd;
import com.google.android.gms.ads.appopen.AppOpenAdPreloader;
import com.google.android.gms.ads.preload.PreloadCallbackV2;
import com.google.android.gms.ads.preload.PreloadConfiguration;
import com.google.android.ump.UserMessagingPlatform;
import com.nokialauncher.BuildConfig;

import java.util.function.BooleanSupplier;

/**
 * App open ad for the free version: every {@link UnlockCadence#EVERY}th time the user unlocks the
 * phone and lands in the launcher (not when the unlock reveals another app). The ad is shown after
 * the keyguard is gone, never on the lock screen.
 *
 * <p>Detection does not use ACTION_USER_PRESENT: OEM freezers (OPPO CPH2237, 2026-11-18) drop it for
 * a launcher whose screen was off. Instead, a pause that happens while the screen turns off,
 * followed by a resume with the keyguard gone, is an unlock into the launcher; Android never
 * resumes a normal activity behind the keyguard.
 *
 * <p>The launcher process normally survives between unlocks, so Google's {@link AppOpenAdPreloader}
 * keeps one ad ready (it replaces expired ones itself) and a due unlock shows it instantly. The
 * preloader starts once the page says full-screen ads are allowed (free, not onboarding or Dumb
 * Mode), or at process start when the last confirmed session was free and consent from it allows
 * requests; it stops on a confirmed ad-free state. Main thread only.
 */
public final class AppOpenAdsController {
    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/9257395921"; // Google's app open demo unit
    private static final String KEY_UNLOCKS = "unlocks";

    private final Activity activity;
    private final BooleanSupplier eligible;     // native billing gate
    private final BooleanSupplier uiAllows;     // page: not onboarding, not Dumb Mode
    private final AdsConsent consent;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean preloading;
    private boolean pausedByScreenOff;
    private static final long KEYGUARD_WAIT_MS = 30_000;
    private boolean foreground = true;
    private boolean destroyed;

    public AppOpenAdsController(Activity activity, BooleanSupplier eligible, BooleanSupplier uiAllows, AdsConsent consent) {
        this.activity = activity;
        this.eligible = eligible;
        this.uiAllows = uiAllows;
        this.consent = consent;
    }

    /** Process start, before Home exists: fill the buffer early for a session last confirmed free. */
    public static boolean shouldPrewarm(Context context) {
        return BuildConfig.ADS_ROLLOUT_ENABLED && AdsPrefs.freeLastSession(context) && needsAd(context)
                && UserMessagingPlatform.getConsentInformation(context).canRequestAds();
    }

    /** Fetch only when the next unlock is due soon (AdDemand); an unshown fill is a wasted request. */
    private static boolean needsAd(Context context) {
        return AdDemand.preloadNow(AdsPrefs.get(context).getInt(KEY_UNLOCKS, 0), UnlockCadence.EVERY);
    }

    public void prewarm() { requireMain(); startPreloader(); }

    /** The page allows full-screen ads now (free session on Home, not onboarding or Dumb Mode). */
    public void onUiAllowed() {
        requireMain();
        if (!eligible.getAsBoolean()) return;
        AdsPrefs.setFreeLastSession(activity, true);
        if (!needsAd(activity)) return;
        if (consent.canRequestAds()) startPreloader();
        else consent.gather(this::startPreloader);
    }

    public void onResume() {
        requireMain();
        foreground = true;
        if (!pausedByScreenOff) return;
        awaitUnlock(SystemClock.elapsedRealtime());
    }

    /** Some devices resume the Home activity under the keyguard; count only once it is dismissed. */
    private void awaitUnlock(long since) {
        if (destroyed || !foreground || !pausedByScreenOff) return;
        android.app.KeyguardManager keyguard = (android.app.KeyguardManager) activity.getSystemService(Context.KEYGUARD_SERVICE);
        if (keyguard != null && keyguard.isKeyguardLocked()) {
            if (SystemClock.elapsedRealtime() - since < KEYGUARD_WAIT_MS) main.postDelayed(() -> awaitUnlock(since), 500);
            return;
        }
        pausedByScreenOff = false;
        countUnlock();
    }

    public void onPause() {
        requireMain();
        foreground = false;
        android.os.PowerManager power = (android.os.PowerManager) activity.getSystemService(Context.POWER_SERVICE);
        // Leaving for another app keeps the screen on; only a screen-off pause can end in an unlock here.
        pausedByScreenOff = power != null && !power.isInteractive();
        trace("pause screenOff=" + pausedByScreenOff);
    }

    /** Only a confirmed ad-free entitlement stops the buffer; an unresolved state at startup does not. */
    public void onEntitlementChanged(boolean adFree) {
        requireMain();
        if (!adFree) return;
        stopPreloader();
        AdsPrefs.setFreeLastSession(activity, false);
    }

    public void destroy() { requireMain(); destroyed = true; stopPreloader(); }

    private void countUnlock() {
        if (!canServe()) { trace("unlock ignored (not allowed now)"); return; }
        SharedPreferences prefs = AdsPrefs.get(activity);
        int count = UnlockCadence.record(prefs.getInt(KEY_UNLOCKS, 0));
        prefs.edit().putInt(KEY_UNLOCKS, count).apply();
        trace("unlock counted=" + count + " available=" + available());
        if (AdDemand.preloadNow(count, UnlockCadence.EVERY)) startPreloader();
        if (!UnlockCadence.due(count)) return;
        // Let the resume settle so the ad opens over the launcher, not mid-transition.
        main.post(this::showIfDue);
    }

    private void showIfDue() {
        if (!canServe() || FullScreenAdGate.isShowing()) return;
        if (!available()) { trace("due, buffer empty"); startPreloader(); return; } // stays due: next unlock
        AppOpenAd ad = AppOpenAdPreloader.pollAd(unit());
        if (ad == null || !FullScreenAdGate.tryAcquire()) return;
        AdsPrefs.get(activity).edit().putInt(KEY_UNLOCKS, 0).apply();
        stopPreloader(); // no refill: the next show is a whole cadence away
        trace("show");
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { FullScreenAdGate.release(); }
            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError error) {
                FullScreenAdGate.release();
                AdsPrefs.get(activity).edit().putInt(KEY_UNLOCKS, UnlockCadence.EVERY).apply();
            }
        });
        ad.show(activity);
    }

    private void startPreloader() {
        if (preloading || destroyed || !consent.canRequestAds()) return;
        AdsSdk.whenReady(activity, () -> {
            if (preloading || destroyed) return;
            PreloadConfiguration config = new PreloadConfiguration.Builder(unit())
                    .setAdRequest(new AdRequest.Builder().build()).setBufferSize(1).build();
            preloading = AppOpenAdPreloader.start(unit(), config, new PreloadCallbackV2() {
                @Override public void onAdPreloaded(@NonNull String id, @NonNull ResponseInfo info) { trace("preloaded"); }
                @Override public void onAdFailedToPreload(@NonNull String id, @NonNull AdError error) {
                    trace("preload-failed " + error.getCode()); // the preloader retries itself
                }
            });
            trace("preloader started=" + preloading);
        });
    }

    private void stopPreloader() {
        if (!preloading) return;
        preloading = false;
        AppOpenAdPreloader.destroy(unit());
    }

    private boolean available() {
        return preloading && AppOpenAdPreloader.isAdAvailable(unit());
    }

    private static String unit() {
        return BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_APP_OPEN_UNIT;
    }

    private boolean canServe() {
        return !destroyed && foreground && !activity.isFinishing() && !activity.isDestroyed()
                && eligible.getAsBoolean() && uiAllows.getAsBoolean();
    }

    /** Debug builds only; carries no user data. */
    private static void trace(String event) {
        if (BuildConfig.DEBUG) Log.d("NokiaAds", "app-open " + event);
    }

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("app_open_main_thread_required");
    }
}
