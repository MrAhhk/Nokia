package com.nokialauncher.ads;

import android.app.Activity;
import android.os.Looper;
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
 * The free-version banner: one native AdView laid over whichever web LCD slot is currently bound.
 *
 * <p>Lifecycle in one place:
 * <ul>
 *   <li>{@link #bind} — a web slot is on screen: position the holder there, gather consent if
 *       needed, start the SDK once per process and load one AdView.</li>
 *   <li>{@link #unbind} — the slot left the screen: detach and pause, but keep the loaded creative
 *       so the next slot shows it at once instead of reloading.</li>
 *   <li>{@link #onEntitlementChanged} / {@link #destroy} — ad-free access or teardown: destroy the AdView.</li>
 * </ul>
 * The holder stays invisible until a creative has loaded, so the web clock underneath remains the
 * fallback. No launcher data is ever passed to the ad request. Main thread only.
 */
public final class BannerAdsController {
    private static final String TEST_UNIT = "ca-app-pub-3940256099942544/9214589741"; // Google's adaptive-banner demo unit

    private final Activity activity;
    private final Supplier<View> webView;
    private final BooleanSupplier eligible;
    private final AdsConsent consent;

    private FrameLayout holder;
    private AdView adView;
    private SlotGeometry adGeometry;   // size the current AdView was created for
    private SlotGeometry slot;         // where the bound slot is now
    private String boundSlot;
    private boolean creativeLoaded;
    private boolean foreground = true;
    private boolean destroyed;
    private boolean prewarming; // loaded at process start, before billing is known (last session was free)

    public BannerAdsController(Activity activity, Supplier<View> webView, BooleanSupplier eligible, AdsConsent consent) {
        this.activity = activity;
        this.webView = webView;
        this.eligible = eligible;
        this.consent = consent;
    }

    /** @return whether the slot is now bound; false leaves the web fallback in place. */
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
        if (adView != null && newSlot) adView.resume();
        if (consent.canRequestAds()) startSdkThenLoad();
        else consent.gather(this::onConsentSettled);
        return true;
    }

    public boolean unbind(String slotId) {
        requireMain();
        if (slotId == null || !slotId.equals(boundSlot)) return false;
        boundSlot = null;
        detach();
        if (adView != null) adView.pause();
        return true;
    }

    /**
     * Process start, before Home exists: load one banner at the last slot's size so the first App
     * Drawer / Settings / Contacts / Dial already has a creative. Only when the last confirmed
     * session was free and its consent allows requests; it stays invisible until a slot binds.
     */
    public void prewarm() {
        requireMain();
        if (destroyed || adView != null || !AdsPrefs.freeLastSession(activity) || !consent.canRequestAds()) return;
        int[] size = AdsPrefs.bannerSlot(activity);
        if (size == null) return;
        SlotGeometry geometry = SlotGeometry.of(0, 0, size[0], size[1], 0, 0, activity.getResources().getDisplayMetrics().density);
        if (geometry == null) return;
        slot = geometry;
        prewarming = true;
        AdsSdk.whenReady(activity, () -> {
            if (!destroyed && prewarming && AdsPrefs.freeLastSession(activity) && consent.canRequestAds()) load();
        });
    }

    /** Only a confirmed ad-free entitlement drops the banner; an unresolved state at startup does not. */
    public void onEntitlementChanged(boolean adFree) {
        requireMain();
        if (adFree || destroyed) { release(); AdsPrefs.setFreeLastSession(activity, false); return; }
        // Not confirmed free at this moment (purchase pending, Play not yet read): hide at once, keep the creative.
        if (holder != null && !canServe()) holder.setVisibility(View.INVISIBLE);
        else showIfReady();
    }

    /** Consent changed in the privacy-options form: the next request must reflect it. */
    public void onPrivacyChanged() {
        requireMain();
        destroyAd();
        if (boundSlot != null && canServe() && consent.canRequestAds()) startSdkThenLoad();
    }

    public void onPause() {
        requireMain();
        foreground = false;
        detach();
        if (adView != null) adView.pause();
    }

    public void onResume() {
        requireMain();
        foreground = true;
        // Billing may still be unresolved right after start: keep a prewarmed creative; bind() and
        // showIfReady() gate display, and a confirmed ad-free state releases it.
        if (boundSlot == null || !canServe()) return;
        attach();
        if (adView != null) adView.resume();
        else if (consent.canRequestAds()) startSdkThenLoad();
    }

    public void destroy() {
        requireMain();
        destroyed = true;
        release();
    }

    private void onConsentSettled() {
        if (boundSlot != null && canServe() && consent.canRequestAds()) startSdkThenLoad();
    }

    private void startSdkThenLoad() {
        AdsSdk.whenReady(activity, () -> {
            if (!destroyed && boundSlot != null && canServe() && consent.canRequestAds()) load();
        });
    }

    private void load() {
        if (adView != null || slot == null || (!prewarming && !canServe())) return;
        float density = activity.getResources().getDisplayMetrics().density;
        AdSize size = AdSize.getInlineAdaptiveBannerAdSize(slot.widthDp(density), slot.heightDp(density));
        final AdView view = new AdView(activity);
        view.setAdUnitId(BuildConfig.DEBUG ? TEST_UNIT : BuildConfig.ADS_BANNER_UNIT);
        view.setAdSize(size);
        view.setAdListener(new AdListener() {
            @Override public void onAdLoaded() {
                if (view != adView) return;
                creativeLoaded = true;
                // A prewarmed creative waits paused until a slot binds: no hidden background refreshes,
                // which AdMob counts as requests that can never become impressions. bind() resumes it.
                if (boundSlot == null) view.pause();
                showIfReady();
            }
            @Override public void onAdFailedToLoad(@NonNull LoadAdError error) {
                // A failed refresh keeps the creative already on screen; only a first failure
                // leaves the clock fallback visible. The SDK retries on its refresh cycle.
                if (view != adView || creativeLoaded) return;
                if (holder != null) holder.setVisibility(View.INVISIBLE);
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
        view.loadAd(new AdRequest.Builder().build());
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
        detach();
        if (adView != null) adView.destroy();
        adView = null;
        adGeometry = null;
        holder = null;
        creativeLoaded = false;
    }

    private void release() {
        destroyAd();
        boundSlot = null;
        slot = null;
    }

    /** Converts web viewport pixels to content-frame pixels using the WebView's actual offset. */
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

    private static void requireMain() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("banner_main_thread_required");
    }
}
