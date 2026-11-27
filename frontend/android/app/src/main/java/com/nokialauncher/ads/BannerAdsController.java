package com.nokialauncher.ads;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.nokialauncher.BuildConfig;

import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

/**
 * One native banner laid over the current reserved LCD slot.
 *
 * <p>The first request starts as soon as a confirmed-free slot can bind. A prewarmed view is
 * attached immediately. While visible, the same view requests a fresh response every 30 seconds;
 * there is no multi-view pool or hidden stack of matched ads. A new placement requests a fresh
 * response immediately. Main thread only.
 */
public final class BannerAdsController {
    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/9214589741";
    private static final long FIRST_LOAD_RETRY_MS = 5_000L;
    private static final long VISIBLE_REFRESH_MS = 30_000L;
    private static final long REQUEST_STALE_MS = 12_000L;

    private final Activity activity;
    private final Supplier<View> webView;
    private final BooleanSupplier eligible;
    private final AdsConsent consent;
    private final Handler main = new Handler(Looper.getMainLooper());

    private FrameLayout holder;
    private AdView adView;
    private SlotGeometry adGeometry;
    private SlotGeometry slot;
    private String boundSlot;
    private boolean creativeLoaded;
    private boolean requestInFlight;
    private long requestStartedAtMs;
    private boolean foreground = true;
    private boolean destroyed;
    private boolean prewarming;
    private final Runnable nextRequest = this::requestFreshAd;

    public BannerAdsController(Activity activity, Supplier<View> webView, BooleanSupplier eligible, AdsConsent consent) {
        this.activity = activity;
        this.webView = webView;
        this.eligible = eligible;
        this.consent = consent;
    }

    /** @return whether the slot is bound; false keeps the web fallback visible. */
    public boolean bind(String slotId, int x, int y, int width, int height) {
        requireMain();
        if (!canServe()) { release(); return false; }
        SlotGeometry geometry = geometryFor(x, y, width, height);
        if (geometry == null) { unbind(boundSlot); return false; }

        boolean newSlot = !slotId.equals(boundSlot);
        boundSlot = slotId;
        slot = geometry;
        prewarming = false;
        AdsPrefs.setBannerSlot(activity, width, height);
        AdsPrefs.setFreeLastSession(activity, true);

        if (adView != null && !geometry.sameSize(adGeometry)) destroyAd();
        attach();
        if (adView != null) adView.resume();

        if (consent.canRequestAds()) {
            startSdkThenLoad();
            if (newSlot && creativeLoaded) requestFreshAd();
        } else {
            consent.gather(this::onConsentSettled);
        }
        return true;
    }

    public boolean unbind(String slotId) {
        requireMain();
        if (slotId == null || !slotId.equals(boundSlot)) return false;
        boundSlot = null;
        cancelNextRequest();
        detach();
        if (adView != null) adView.pause();
        return true;
    }

    /** Preloads one banner at the last measured size; it remains invisible until a slot binds. */
    public void prewarm() {
        requireMain();
        if (destroyed || adView != null || !AdsPrefs.freeLastSession(activity) || !consent.canRequestAds()) return;
        int[] size = AdsPrefs.bannerSlot(activity);
        if (size == null) return;
        SlotGeometry geometry = SlotGeometry.of(0, 0, size[0], size[1], 0, 0,
                activity.getResources().getDisplayMetrics().density);
        if (geometry == null) return;
        slot = geometry;
        prewarming = true;
        AdsSdk.whenReady(activity, () -> {
            if (!destroyed && prewarming && AdsPrefs.freeLastSession(activity) && consent.canRequestAds()) createAndLoad();
        });
    }

    public void onEntitlementChanged(boolean adFree) {
        requireMain();
        if (adFree || destroyed) {
            release();
            AdsPrefs.setFreeLastSession(activity, false);
            return;
        }
        if (holder != null && !canServe()) holder.setVisibility(View.INVISIBLE);
        else {
            showIfReady();
            if (canServe() && consent.canRequestAds()) startSdkThenLoad();
        }
    }

    public void onPrivacyChanged() {
        requireMain();
        destroyAd();
        if (boundSlot != null && canServe() && consent.canRequestAds()) startSdkThenLoad();
    }

    public void onPause() {
        requireMain();
        foreground = false;
        cancelNextRequest();
        detach();
        if (adView != null) adView.pause();
    }

    public void onResume() {
        requireMain();
        foreground = true;
        if (boundSlot != null && canServe()) {
            attach();
            if (adView != null) {
                adView.resume();
                if (creativeLoaded) scheduleNextRequest(VISIBLE_REFRESH_MS);
            } else if (consent.canRequestAds()) startSdkThenLoad();
        }
    }

    public void destroy() {
        requireMain();
        destroyed = true;
        release();
    }

    private void onConsentSettled() {
        if (canServe() && consent.canRequestAds()) startSdkThenLoad();
    }

    private void startSdkThenLoad() {
        AdsSdk.whenReady(activity, () -> {
            if (!destroyed && consent.canRequestAds() && canServe()) {
                if (adView == null) createAndLoad();
                else if (!creativeLoaded && !requestInFlight) requestFreshAd();
            }
        });
    }

    private void createAndLoad() {
        if (destroyed || adView != null || slot == null || (!prewarming && !canServe())) return;
        float density = activity.getResources().getDisplayMetrics().density;
        AdSize size = AdSize.getInlineAdaptiveBannerAdSize(slot.widthDp(density), slot.heightDp(density));
        AdView view = new AdView(activity);
        view.setAdUnitId(BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_BANNER_UNIT);
        view.setAdSize(size);
        view.setAdListener(new AdListener() {
            @Override public void onAdLoaded() {
                if (view != adView || destroyed) return;
                requestInFlight = false;
                creativeLoaded = true;
                if (boundSlot == null || !foreground) view.pause();
                attach();
                showIfReady();
                if (boundSlot != null && foreground) scheduleNextRequest(VISIBLE_REFRESH_MS);
                trace("loaded");
            }

            @Override public void onAdFailedToLoad(@NonNull LoadAdError error) {
                if (view != adView || destroyed) return;
                requestInFlight = false;
                if (!creativeLoaded && holder != null) holder.setVisibility(View.INVISIBLE);
                long delay = creativeLoaded ? VISIBLE_REFRESH_MS : FIRST_LOAD_RETRY_MS;
                if (boundSlot != null && foreground && canServe()) scheduleNextRequest(delay);
                trace("load-failed code=" + error.getCode());
            }
        });
        holder = new FrameLayout(activity);
        holder.setVisibility(View.INVISIBLE);
        holder.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        adView = view;
        adGeometry = slot;
        creativeLoaded = false;
        attach();
        requestFreshAd();
    }

    private void requestFreshAd() {
        cancelNextRequest();
        if (destroyed || adView == null || !consent.canRequestAds()) return;
        long now = android.os.SystemClock.elapsedRealtime();
        if (requestInFlight && now - requestStartedAtMs < REQUEST_STALE_MS) return;
        if (!prewarming && !canServe()) return;
        requestInFlight = true;
        requestStartedAtMs = now;
        adView.loadAd(new AdRequest.Builder().build());
        trace("request");
    }

    private void scheduleNextRequest(long delayMs) {
        cancelNextRequest();
        if (!destroyed && foreground && boundSlot != null && canServe())
            main.postDelayed(nextRequest, delayMs);
    }

    private void cancelNextRequest() {
        main.removeCallbacks(nextRequest);
    }

    private void attach() {
        if (holder == null || boundSlot == null || slot == null || !foreground || !liveActivity()) return;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(slot.width, slot.height);
        params.leftMargin = slot.left;
        params.topMargin = slot.top;
        holder.setLayoutParams(params);
        if (holder.getParent() == null) {
            ViewGroup content = activity.findViewById(android.R.id.content);
            if (content == null) return;
            content.addView(holder);
        }
        holder.bringToFront();
        showIfReady();
    }

    private void showIfReady() {
        if (holder != null && creativeLoaded && boundSlot != null && foreground && canServe())
            holder.setVisibility(View.VISIBLE);
    }

    private void detach() {
        if (holder != null && holder.getParent() instanceof ViewGroup)
            ((ViewGroup) holder.getParent()).removeView(holder);
    }

    private void destroyAd() {
        cancelNextRequest();
        detach();
        if (adView != null) adView.destroy();
        adView = null;
        adGeometry = null;
        holder = null;
        creativeLoaded = false;
        requestInFlight = false;
    }

    private void release() {
        destroyAd();
        boundSlot = null;
        slot = null;
        prewarming = false;
    }

    private SlotGeometry geometryFor(int x, int y, int width, int height) {
        int offsetLeft = 0, offsetTop = 0;
        View web = webView.get();
        View content = activity.findViewById(android.R.id.content);
        if (web != null && content != null) {
            int[] webAt = new int[2], contentAt = new int[2];
            web.getLocationInWindow(webAt);
            content.getLocationInWindow(contentAt);
            offsetLeft = webAt[0] - contentAt[0];
            offsetTop = webAt[1] - contentAt[1];
        }
        return SlotGeometry.of(x, y, width, height, offsetLeft, offsetTop,
                activity.getResources().getDisplayMetrics().density);
    }

    private boolean canServe() {
        return !destroyed && liveActivity() && eligible.getAsBoolean();
    }

    private boolean liveActivity() {
        return !activity.isFinishing() && !activity.isDestroyed();
    }

    private static void trace(String event) {
        if (BuildConfig.DEBUG) Log.d("NokiaAds", "banner " + event);
    }

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("banner_main_thread_required");
    }
}
