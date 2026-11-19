package com.nokialauncher.ads;

import android.app.Activity;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.ResponseInfo;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdPreloader;
import com.google.android.gms.ads.preload.PreloadCallbackV2;
import com.google.android.gms.ads.preload.PreloadConfiguration;
import com.nokialauncher.BuildConfig;

import java.util.function.BooleanSupplier;

/**
 * Full-screen interstitial (video or display; AdMob's own player provides the skip control) for
 * the free version. The web page reports each return to Home (in-launcher navigation and, by owner
 * decision, the system Home key from another app); every {@link HomeReturnCadence#EVERY}th one shows
 * an ad at once from Google's preloader, which keeps {@link #BUFFER} ready ads, refills itself after
 * each one is taken and replaces expired ones. The preloader stops when the session turns ad-free.
 * Main thread only.
 */
public final class InterstitialAdsController {
    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/1033173712"; // Google's interstitial demo unit

    private final Activity activity;
    private final BooleanSupplier eligible;
    private final AdsConsent consent;
    private final HomeReturnCadence cadence;
    private static final String KEY_RETURNS = "home_returns";

    /** One ad, fetched only one return before it is due (AdDemand): an unshown fill is a wasted request. */
    static final int BUFFER = 1;
    private boolean preloading;
    private boolean showing;
    private boolean foreground = true;
    private boolean destroyed;
    private boolean systemHomeSeen;   // a HOME intent arrived; its report may land before onResume
    private boolean systemHomeInForeground; // that intent arrived while the launcher was already in front
    private long pausedAt;
    /** Android pauses an activity just before re-delivering an intent to it; a longer pause means another app was in front. */
    private static final long REDELIVERY_PAUSE_MS = 800;
    private boolean queuedReturn;

    public InterstitialAdsController(Activity activity, BooleanSupplier eligible, AdsConsent consent) {
        this.activity = activity;
        this.eligible = eligible;
        this.consent = consent;
        this.cadence = new HomeReturnCadence(AdsPrefs.get(activity).getInt(KEY_RETURNS, 0));
    }

    private void saveCount() { AdsPrefs.get(activity).edit().putInt(KEY_RETURNS, cadence.count()).apply(); }

    private boolean needsAd() { return AdDemand.preloadNow(cadence.count(), HomeReturnCadence.EVERY); }

    /**
     * @param systemHomeOnHome the report comes from the system Home key while the LCD already showed Home
     * @return whether an ad was shown for this return.
     */
    public boolean onHomeReturn(boolean systemHomeOnHome) {
        requireMain();
        // Pressing Home while the launcher is already on its Home screen is not a return.
        if (systemHomeOnHome && systemHomeInForeground) { systemHomeSeen = false; trace("re-press"); return false; }
        // A report that lands while another app is in front (the WebView still reads as visible) is
        // not a return; ignore it without losing the count. Only lost eligibility resets the count.
        trace("report");
        if (destroyed || !eligible.getAsBoolean()) { trace("ineligible"); release(); return false; }
        if (!foreground) {
            // Only a return started by the system Home key is kept for onResume; a report from an
            // app launch (launcher going to the background) is not a return.
            if (systemHomeSeen) queuedReturn = true;
            return false;
        }
        systemHomeSeen = false;
        return countReturn();
    }

    /** The system Home key brought the launcher back from another app (Plugin#handleOnNewIntent). */
    public void onSystemHome() {
        requireMain();
        systemHomeSeen = true;
        long sincePause = android.os.SystemClock.elapsedRealtime() - pausedAt;
        systemHomeInForeground = foreground || activity.hasWindowFocus() || sincePause < REDELIVERY_PAUSE_MS;
        trace("system-home sincePause=" + sincePause + " focus=" + activity.hasWindowFocus() + " inFront=" + systemHomeInForeground);
    }

    private boolean countReturn() {
        if (!canServe()) return false;
        boolean due = cadence.record();
        saveCount();
        if (needsAd()) startPreloader();
        if (!due || showing || FullScreenAdGate.isShowing()) return false;
        if (!InterstitialAdPreloader.isAdAvailable(unit())) { trace("due, buffer empty"); return false; } // stays due
        InterstitialAd ad = InterstitialAdPreloader.pollAd(unit());
        if (ad == null || !FullScreenAdGate.tryAcquire()) return false;
        show(ad);
        return true;
    }

    public void onEntitlementChanged() {
        requireMain();
        if (destroyed || !eligible.getAsBoolean()) release(); // a background billing update keeps the count
    }

    /** Consent changed: restart the buffer so later ads reflect it. */
    public void onPrivacyChanged() {
        requireMain();
        stopPreloader();
        if (canServe() && needsAd()) startPreloader();
    }

    /** Launcher start: fetch only when the next return is due soon (the stored count survives the process). */
    public void prewarm() {
        requireMain();
        if (canServe() && needsAd()) startPreloader();
    }

    public void onPause() { requireMain(); foreground = false; pausedAt = android.os.SystemClock.elapsedRealtime(); }

    public void onResume() {
        requireMain();
        foreground = true;
        if (destroyed || !eligible.getAsBoolean()) { release(); return; }
        if (queuedReturn) {
            trace("resume-queued");
            queuedReturn = false;
            systemHomeSeen = false;
            countReturn();
        }
    }

    public void destroy() {
        requireMain();
        destroyed = true;
        release();
    }

    private void startPreloader() {
        if (preloading || !canServe()) return;
        if (!consent.canRequestAds()) { consent.gather(this::startPreloader); return; }
        preloading = true;
        AdsSdk.whenReady(activity, () -> {
            if (!canServe()) { preloading = false; return; }
            PreloadConfiguration config = new PreloadConfiguration.Builder(unit())
                    .setAdRequest(new AdRequest.Builder().build()).setBufferSize(BUFFER).build();
            boolean started = InterstitialAdPreloader.start(unit(), config, new PreloadCallbackV2() {
                @Override public void onAdPreloaded(@NonNull String id, @NonNull ResponseInfo info) {
                    trace("preloaded available=" + InterstitialAdPreloader.getNumAdsAvailable(id));
                }
                @Override public void onAdFailedToPreload(@NonNull String id, @NonNull AdError error) {
                    trace("preload-failed " + error.getCode()); // the preloader retries itself
                }
                @Override public void onAdsExhausted(@NonNull String id) { trace("exhausted"); }
            });
            trace("preloader started=" + started);
        });
    }

    private void stopPreloader() {
        if (!preloading) return;
        preloading = false;
        InterstitialAdPreloader.destroy(unit());
    }

    private void show(InterstitialAd ad) {
        showing = true;
        cadence.reset();
        saveCount();
        stopPreloader(); // no refill: the next show is a whole cadence away
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { showing = false; FullScreenAdGate.release(); }
            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError error) {
                showing = false; FullScreenAdGate.release(); cadence.markDue(); saveCount();
            }
        });
        ad.show(activity);
    }

    private static String unit() {
        return BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_INTERSTITIAL_UNIT;
    }

    private void release() {
        stopPreloader();
        queuedReturn = false;
        systemHomeSeen = false;
        cadence.reset();
        saveCount();
    }

    private boolean canServe() {
        return !destroyed && foreground && !activity.isFinishing() && !activity.isDestroyed() && eligible.getAsBoolean();
    }

    /** Debug builds only; carries no user data. */
    private void trace(String event) {
        if (BuildConfig.DEBUG) Log.d("NokiaAds", "interstitial " + event + " count=" + cadence.count()
                + " fg=" + foreground + " sysHome=" + systemHomeSeen);
    }

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("interstitial_main_thread_required");
    }
}
