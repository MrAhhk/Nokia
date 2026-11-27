package com.nokialauncher;

import android.app.role.RoleManager;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.content.ContentResolver;
import android.database.Cursor;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.view.inputmethod.InputMethodManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.nokialauncher.camera.BuiltInCameraController;
import com.nokialauncher.browser.BuiltInBrowserController;
import java.util.ArrayList;
import java.text.Collator;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import org.json.JSONArray;

@CapacitorPlugin(
    name = "LauncherApps",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "phone", strings = { Manifest.permission.CALL_PHONE }),
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS })
    }
)
@SuppressWarnings({"unused", "SpellCheckingInspection", "deprecation"})
public class LauncherAppsPlugin extends Plugin implements com.nokialauncher.billing.BillingCommandPolicy.Authority {
    private final AccessibilityConsent accessibilityConsent = new AccessibilityConsent();
    private com.nokialauncher.themes.MiniscreenPhotoImport miniscreenPhotoImport;
    private com.nokialauncher.themes.NativeMiniscreenTheme miniscreenNativeTheme =
            com.nokialauncher.themes.NativeMiniscreenTheme.DEFAULT;
    private com.nokialauncher.billing.BillingRuntime billingRuntime;
    private com.nokialauncher.ads.BannerAdsController bannerAds;
    private com.nokialauncher.ads.InterstitialAdsController interstitialAds;
    /** The page allows full-screen ads (free session, not onboarding or Dumb Mode). */
    private volatile boolean fullScreenAdsAllowedByUi;
    /** Slot geometry reported by the web layer before Play verification finished; bound as soon as confirmedFree settles. */
    private PendingBannerSlot pendingBannerSlot;
    private long pendingHomeReturnUntilMs;
    private boolean pendingHomeReturnSystem;
    private boolean freeAdsWarmedThisSession;
    private com.nokialauncher.ads.RewardedAdFreeController rewardedAds;
    private com.nokialauncher.ads.AdsConsent adsConsent;

    private static final class PendingBannerSlot {
        final String id;
        final int x, y, width, height;
        PendingBannerSlot(String id, int x, int y, int width, int height) {
            this.id = id; this.x = x; this.y = y; this.width = width; this.height = height;
        }
    }
    private com.nokialauncher.billing.BillingRuntime.Handle billingUiHandle;
    private boolean billingUiForeground = true;
    private final com.nokialauncher.billing.BillingManagementReturn billingManagementReturn = new com.nokialauncher.billing.BillingManagementReturn();
    private com.nokialauncher.billing.BillingRuntime.Request billingManagementRefresh;
    private final Map<PluginCall, BillingCallLease> billingCalls = new ConcurrentHashMap<>();
    private final Set<PluginCall> billingActiveCalls = Collections.newSetFromMap(new ConcurrentHashMap<PluginCall, Boolean>());

    /** UI lifetime only. The application billing owner continues after this lease closes. */
    private static final class BillingCallLease implements AutoCloseable {
        final java.util.concurrent.atomic.AtomicReference<AutoCloseable> handle = new java.util.concurrent.atomic.AtomicReference<>();
        final java.util.concurrent.atomic.AtomicBoolean closed = new java.util.concurrent.atomic.AtomicBoolean();
        void bind(AutoCloseable value) {
            handle.set(value);
            if (closed.get()) closeHandle(handle.getAndSet(null));
        }
        public void close() { closed.set(true); closeHandle(handle.getAndSet(null)); }
        private static void closeHandle(AutoCloseable value) {
            if (value != null) try { value.close(); } catch (Exception ignored) { }
        }
    }

    private void withBillingHome(PluginCall call, Runnable action) {
        withBillingHome(call, action, false);
    }

    private void withBillingHome(PluginCall call, Runnable action, boolean recovery) {
        synchronized (billingActiveCalls) {
            if (destroyed) { call.reject("plugin_destroyed"); return; }
            // Reserve two UI dispatches for provider-independent Android escape actions.
            if (billingActiveCalls.size() >= (recovery ? 16 : 14)) { call.reject("billing_busy"); return; }
            billingActiveCalls.add(call); providerCalls.add(call);
        }
        boolean posted = packageHandler.post(() -> {
            try {
                if (destroyed) { call.reject("plugin_destroyed"); return; }
                if (!billingHomeEligible()) {
                    call.reject("billing_host_not_allowed"); return;
                }
                action.run();
            } catch (RuntimeException unavailable) {
                BillingCallLease lease = billingCalls.remove(call);
                if (lease != null) lease.close();
                call.reject("billing_unavailable");
            } finally {
                if (!billingCalls.containsKey(call)) { billingActiveCalls.remove(call); providerCalls.remove(call); }
            }
        });
        if (!posted) { billingActiveCalls.remove(call); providerCalls.remove(call); call.reject("plugin_destroyed"); }
    }

    private com.nokialauncher.billing.BillingRuntime requireBillingRuntime() {
        if (!BuildConfig.BILLING_ROLLOUT_ENABLED) throw new IllegalStateException("billing_disabled");
        if (billingRuntime == null) billingRuntime = com.nokialauncher.billing.BillingRuntime.get(
                getContext(), com.nokialauncher.billing.BillingProviderConfig.fromBuild());
        bindBillingHome();
        bindBillingUi();
        return billingRuntime;
    }

    private void syncAdsWithBilling(com.nokialauncher.billing.BillingSnapshot snapshot) {
        android.app.Activity host = getActivity();
        if (snapshot != null && snapshot.access.full) {
            pendingBannerSlot = null;
            pendingHomeReturnUntilMs = 0;
            if (bannerAds != null) bannerAds.onEntitlementChanged(true);
            if (interstitialAds != null) interstitialAds.onEntitlementChanged(true);
            if (rewardedAds != null) rewardedAds.release();
            return;
        }
        if (bannerAds != null && snapshot != null) bannerAds.onEntitlementChanged(false);
        if (interstitialAds != null) interstitialAds.onEntitlementChanged(false);
        if (host == null || destroyed || !freeBannerEligible()) return;

        // Confirmed free: record immediately so future cold starts prewarm without waiting on Play.
        com.nokialauncher.ads.AdsPrefs.setFreeLastSession(host, true);

        // Warm UMP consent + MobileAds SDK as soon as Play confirms free (even during onboarding),
        // so the very first banner / rewarded / due fullscreen ad has zero SDK cold-init delay.
        if (!freeAdsWarmedThisSession) {
            freeAdsWarmedThisSession = true;
            com.nokialauncher.ads.AdsConsent consent = adsConsent(host);
            if (consent.canRequestAds()) {
                com.nokialauncher.ads.AdsSdk.warmUpIfEligible(host, consent);
                bannerAds().prewarm();
                interstitialAds().prewarm();
            } else {
                consent.gather(() -> {
                    if (!destroyed && adsAllowedNow()) {
                        com.nokialauncher.ads.AdsSdk.warmUpIfEligible(host, consent);
                        if (pendingBannerSlot != null) {
                            PendingBannerSlot slot = pendingBannerSlot;
                            pendingBannerSlot = null;
                            bannerAds().bind(slot.id, slot.x, slot.y, slot.width, slot.height);
                        } else {
                            bannerAds().prewarm();
                        }
                        interstitialAds().prewarm();
                    }
                });
            }
        }

        if (adsAllowedNow()) {
            interstitialAds().prewarm();
            if (pendingBannerSlot != null) {
                PendingBannerSlot slot = pendingBannerSlot;
                pendingBannerSlot = null;
                bannerAds().bind(slot.id, slot.x, slot.y, slot.width, slot.height);
            }
            if (fullScreenAdsAllowedByUi) {
                interstitialAds().prewarm();
                if (pendingHomeReturnUntilMs > 0) {
                    boolean fresh = android.os.SystemClock.elapsedRealtime() <= pendingHomeReturnUntilMs;
                    boolean sys = pendingHomeReturnSystem;
                    pendingHomeReturnUntilMs = 0;
                    if (fresh) interstitialAds().onHomeReturn(sys);
                }
            }
        }
    }

    private void bindBillingUi() {
        if (!billingUiForeground || destroyed || billingRuntime == null || billingUiHandle != null || !billingHomeEligible()) return;
        billingUiHandle = billingRuntime.subscribe(state -> {
            if (!destroyed && billingUiForeground && state.snapshot != null) {
                retireRevokedResources(state.snapshot);
                syncAdsWithBilling(state.snapshot);
                notifyListeners("billingStateChanged", billingJson(state.snapshot));
            }
        });
    }

    private boolean billingHomeEligible() {
        return getActivity() instanceof MainActivity && !getActivity().isFinishing() && !getActivity().isDestroyed()
                && getBridge() != null && getBridge().getWebView() != null
                && ((MainActivity) getActivity()).permitsPackagedShell(getBridge().getWebView());
    }
    /** Main-thread lifecycle only: discover an existing process owner, never configure it. */
    private void bindBillingHome() {
        if (!BuildConfig.BILLING_ROLLOUT_ENABLED || !billingUiForeground || destroyed) return;
        if (billingRuntime == null) billingRuntime = com.nokialauncher.billing.BillingRuntime.existing();
        if (billingRuntime == null) return;
        if (billingHomeEligible()) billingRuntime.bindHome(getActivity());
        else unbindBillingHome();
    }
    private void unbindBillingHome() {
        if (billingRuntime != null && getActivity() != null) billingRuntime.unbindHome(getActivity());
    }

    private static JSObject billingJson(com.nokialauncher.billing.BillingSnapshot snapshot) {
        try { return JSObject.fromJSONObject(new org.json.JSONObject(snapshot.toMap())); }
        catch (org.json.JSONException invalid) { throw new IllegalStateException("billing_contract_error", invalid); }
    }

    private BillingCallLease beginBillingCall(PluginCall call) {
        if (billingCalls.size() >= 16) throw new java.util.concurrent.RejectedExecutionException("Billing call limit");
        BillingCallLease lease = new BillingCallLease(); billingCalls.put(call, lease); providerCalls.add(call); return lease;
    }

    private void finishBillingCall(PluginCall call, com.nokialauncher.billing.BillingSnapshot snapshot) {
        retireRevokedResources(snapshot);
        syncAdsWithBilling(snapshot);
        BillingCallLease lease = billingCalls.remove(call);
        if (lease == null) return;
        lease.close();
        billingActiveCalls.remove(call);
        if (providerCalls.remove(call) && !destroyed) {
            try { call.resolve(billingJson(snapshot)); }
            catch (RuntimeException invalid) { call.reject("billing_contract_error"); }
        }
    }

    private void acknowledgeBillingCall(PluginCall call, String operationId) {
        BillingCallLease lease = billingCalls.remove(call);
        if (lease == null) return;
        lease.close();
        billingActiveCalls.remove(call);
        if (providerCalls.remove(call) && !destroyed) {
            if (operationId == null) { call.reject("billing_operation_rejected"); return; }
            JSObject result = new JSObject(); result.put("operationId", operationId); call.resolve(result);
        }
    }

    @PluginMethod
    public void getBillingBootstrapPolicy(PluginCall call) {
        withBillingHome(call, () -> {
            JSObject policy = new JSObject(); policy.put("enabled", BuildConfig.BILLING_ROLLOUT_ENABLED);
            if (BuildConfig.BILLING_ROLLOUT_ENABLED) {
                com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
                com.nokialauncher.billing.BillingSnapshot cached = runtime.snapshot();
                if (cached != null) policy.put("snapshot", billingJson(cached));
            }
            call.resolve(policy);
        });
    }

    @PluginMethod
    public void initializeBilling(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 1 || !call.getData().has("captureJson")) { call.reject("invalid_billing_input"); return; }
            Object input = call.getData().opt("captureJson");
            if (input != org.json.JSONObject.NULL && !(input instanceof String)) { call.reject("invalid_billing_input"); return; }
            String capture = input instanceof String ? (String) input : null;
            if (capture != null && (capture.length() > 1024 || capture.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 1024)) {
                call.reject("invalid_billing_input"); return;
            }
            com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
            BillingCallLease lease = beginBillingCall(call);
            runtime.start(capture);
            lease.bind(runtime.subscribe(state -> {
                if (state.localDecisionSealed && state.snapshot != null) finishBillingCall(call, state.snapshot);
                else if (state.phase == com.nokialauncher.billing.BillingRuntime.Phase.RECOVERY) {
                    BillingCallLease failed = billingCalls.remove(call);
                    if (failed != null) failed.close();
                    billingActiveCalls.remove(call);
                    if (providerCalls.remove(call) && !destroyed) call.reject("billing_bootstrap_recovery");
                }
            }));
        });
    }

    @PluginMethod
    public void getBillingSnapshot(PluginCall call) {
        withBillingHome(call, () -> {
            com.nokialauncher.billing.BillingSnapshot snapshot = requireBillingRuntime().snapshot();
            if (snapshot == null) call.reject("billing_not_ready"); else {
                retireRevokedResources(snapshot);
                call.resolve(billingJson(snapshot));
            }
        });
    }

    @PluginMethod
    public void refreshBilling(PluginCall call) {
        withBillingHome(call, () -> {
            String reason = call.getString("reason");
            if (call.getData().length() != 1 || !("user".equals(reason) || "checkout".equals(reason)
                    || "manage-return".equals(reason) || "expiry".equals(reason))) { call.reject("invalid_billing_input"); return; }
            com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
            BillingCallLease lease = beginBillingCall(call);
            try { lease.bind(runtime.refresh(snapshot -> finishBillingCall(call, snapshot))); }
            catch (RuntimeException unavailable) {
                billingCalls.remove(call); providerCalls.remove(call); lease.close(); call.reject("billing_not_ready");
            }
        });
    }

    @PluginMethod
    public void refreshBillingCatalog(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
            BillingCallLease lease = beginBillingCall(call);
            lease.bind(runtime.refreshCatalog(snapshot -> finishBillingCall(call, snapshot)));
        });
    }

    @PluginMethod
    public void restoreBillingPurchases(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
            BillingCallLease lease = beginBillingCall(call);
            lease.bind(runtime.restore(snapshot -> {}, id -> acknowledgeBillingCall(call, id)));
        });
    }
    /** Presentation only: stores (or clears) a picture of the resting skin for the next cold start. The packaged Home
     * sends its skin signature, LCD colour and the dynamic LCD rects to blank; nothing here reads or grants access. */
    @PluginMethod
    public void updateStartupSnapshot(PluginCall call) {
        final android.webkit.WebView source = getBridge() == null ? null : getBridge().getWebView();
        final org.json.JSONObject data = call.getData();
        final String mode = data.optString("mode", "");
        final com.nokialauncher.home.StartupSnapshot.Spec spec;
        String captureSource = "window";
        if ("cover".equals(mode) || "uncover".equals(mode) || "clear".equals(mode) || "reveal".equals(mode) || "debugFidelity".equals(mode)) {
            if (data.length() != 1) { call.reject("invalid_snapshot_input"); return; }
            spec = null;
        } else if ("status".equals(mode)) {
            if (data.length() != 2 || !data.optString("skin", "").matches("[A-Za-z0-9:._|-]{1,120}")) { call.reject("invalid_snapshot_input"); return; }
            spec = null;
        } else if ("capture".equals(mode)) {
            if (data.length() > 5 || data.toString().length() > 8192) { call.reject("invalid_snapshot_input"); return; }
            android.util.DisplayMetrics metrics = getContext().getResources().getDisplayMetrics();
            try {
                com.google.gson.JsonObject json = com.google.gson.JsonParser.parseString(data.toString()).getAsJsonObject();
                json.remove("mode");
                if (json.has("source")) {
                    captureSource = json.get("source").getAsString();
                    if (!"window".equals(captureSource) && !"webview".equals(captureSource)) throw new IllegalArgumentException("snapshot_source");
                    json.remove("source");
                }
                for (String key : json.keySet()) if (!"skin".equals(key) && !"texts".equals(key) && !"battery".equals(key)) throw new IllegalArgumentException("snapshot_key");
                spec = com.nokialauncher.home.StartupSnapshot.Spec.parse(json, Math.max(metrics.widthPixels, 1) * 2, Math.max(metrics.heightPixels, 1) * 2);
            } catch (RuntimeException invalid) { call.reject("invalid_snapshot_input"); return; }
        } else { call.reject("invalid_snapshot_input"); return; }
        final String sourceMode = captureSource;
        getBridge().executeOnMainThread(() -> {
            if (!(getActivity() instanceof MainActivity) || source == null
                    || !((MainActivity) getActivity()).permitsPackagedShell(source)) { call.reject("snapshot_host_not_allowed"); return; }
            MainActivity activity = (MainActivity) getActivity();
            JSObject result = new JSObject();
            if ("cover".equals(mode) || "uncover".equals(mode)) {
                java.util.function.Consumer<String> finish = outcome -> {
                    result.put("outcome", outcome);
                    call.resolve(result);
                };
                if ("cover".equals(mode)) activity.prepareIdleCover(source, finish);
                else activity.releaseIdleCover(source, finish);
                return;
            }
            if ("debugFidelity".equals(mode)) {
                activity.debugFidelityDump(outcome -> { JSObject done = new JSObject(); done.put("outcome", outcome); call.resolve(done); });
                return;
            }
            if ("status".equals(mode)) {
                // Runs at most once per cold start, so the small meta-file read on the main thread is acceptable.
                String stored = com.nokialauncher.home.StartupSnapshot.storedSignature(activity.getApplicationContext());
                boolean current = activity.startupSnapshotSignature(data.optString("skin", "")).equals(stored);
                result.put("outcome", !activity.startupSnapshotShowing() ? "uncovered" : current ? "covered-current" : "covered-stale");
                call.resolve(result); return;
            }
            if ("reveal".equals(mode)) { activity.revealStartupSnapshot(source); result.put("outcome", "revealed"); call.resolve(result); return; }
            if (spec == null) { activity.clearStartupSnapshot(); result.put("outcome", "cleared"); call.resolve(result); return; }
            String wanted = activity.startupSnapshotSignature(spec.skin);
            if (wanted.equals(com.nokialauncher.home.StartupSnapshot.storedSignature(activity.getApplicationContext()))) {
                result.put("outcome", "current"); call.resolve(result); return;
            }
            activity.captureStartupSnapshot(spec, sourceMode, outcome -> { JSObject done = new JSObject(); done.put("outcome", outcome); call.resolve(done); });
        });
    }

    @PluginMethod
    public void pickMiniscreenPhoto(PluginCall call) {
        withPaidCommand(call, "pickMiniscreenPhoto", () -> withBillingHome(call, () -> {
            if (!requirePaidCommand(call, "pickMiniscreenPhoto")) return;
            if (call.getData().length() != 0) { call.reject("invalid_photo_import_input"); return; }
            if (miniscreenPhotoImport == null) {
                miniscreenPhotoImport = new com.nokialauncher.themes.MiniscreenPhotoImport(getContext());
            }
            miniscreenPhotoImport.pick(call, intent -> startActivityForResult(call, intent, "onMiniscreenPhotoResult"));
        }));
    }

    @com.getcapacitor.annotation.ActivityCallback
    private void onMiniscreenPhotoResult(PluginCall call, androidx.activity.result.ActivityResult result) {
        if (miniscreenPhotoImport != null) {
            miniscreenPhotoImport.onResult(call, result, () -> !destroyed && billingHomeEligible()
                    && permits("pickMiniscreenPhoto"));
        }
    }

    @PluginMethod
    public void invalidateMiniscreenSnapshot(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_snapshot_input"); return; }
            ((MainActivity) getActivity()).clearStartupSnapshot(cleared -> {
                if (!cleared || destroyed) { call.reject("snapshot_clear_failed"); return; }
                JSObject result = new JSObject();
                result.put("cleared", true);
                call.resolve(result);
            });
        });
    }

    @PluginMethod
    public void setMiniscreenNativeTheme(PluginCall call) {
        withBillingHome(call, () -> {
            JSObject data = call.getData();
            Object enabled = data.opt("enabled");
            if (data.length() != 3 || !(enabled instanceof Boolean)) {
                call.reject("invalid_miniscreen_palette");
                return;
            }
            try {
                miniscreenNativeTheme = com.nokialauncher.themes.NativeMiniscreenTheme.parse(
                        (Boolean) enabled, data.opt("foreground"), data.opt("background"));
            } catch (IllegalArgumentException invalid) {
                call.reject("invalid_miniscreen_palette");
                return;
            }
            if (browserController != null) browserController.setMiniscreenTheme(miniscreenNativeTheme);
            if (cameraController != null) cameraController.setMiniscreenTheme(miniscreenNativeTheme);
            JSObject result = new JSObject();
            result.put("applied", true);
            call.resolve(result);
        });
    }

    /** One healthy packaged DOM signal; never initializes SDK or grants access. */
    @PluginMethod
    public void billingShellReady(PluginCall call) {
        final android.webkit.WebView source = getBridge() == null ? null : getBridge().getWebView();
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            if (!(getActivity() instanceof MainActivity)
                    || !((MainActivity) getActivity()).markPackagedShellReady(source)) {
                call.reject("billing_shell_not_ready"); return;
            }
            JSObject result = new JSObject(); result.put("ready", true); call.resolve(result);
        }, true);
    }

    @PluginMethod
    public void purchaseBillingPlan(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 3) { call.reject("invalid_billing_input"); return; }
            Map<String, Object> fields = new java.util.HashMap<>();
            java.util.Iterator<String> keys = call.getData().keys();
            while (keys.hasNext()) { String key = keys.next(); fields.put(key, call.getData().opt(key)); }
            com.nokialauncher.billing.BillingPurchaseInput input;
            try { input = com.nokialauncher.billing.BillingPurchaseInput.parse(fields); }
            catch (IllegalArgumentException invalid) { call.reject("invalid_billing_input"); return; }
            com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
            BillingCallLease lease = beginBillingCall(call);
            lease.bind(runtime.purchase(input.plan, input.catalogRevision, input.acceptedImmediateCharge,
                    snapshot -> {}, id -> acknowledgeBillingCall(call, id)));
        });
    }

    /** No-charge recovery request. The acknowledgement does not claim a receipt or rights. */
    @PluginMethod
    public void reconcileBillingPurchase(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            requireBillingRuntime().reconcilePurchase();
            JSObject result = new JSObject(); result.put("requested", true); call.resolve(result);
        });
    }

    /** Trial callbacks run on the billing-trial worker. Settle the call on the main thread (the publication
     * barrier in retireRevokedResources requires it) through the same handler withBillingHome uses; every
     * path settles the call exactly once. */
    private final Set<PluginCall> trialPendingCalls = Collections.newSetFromMap(new ConcurrentHashMap<PluginCall, Boolean>());

    /** Tracks the call from before it is queued until it settles; handleOnDestroy rejects what remains. */
    private void startTrialCall(PluginCall call, Runnable queue) {
        trialPendingCalls.add(call);
        try { queue.run(); }
        catch (RuntimeException unavailable) { if (trialPendingCalls.remove(call)) call.reject("billing_unavailable"); }
    }

    private void settleTrialCallOnMain(PluginCall call, Runnable settle) {
        boolean posted = packageHandler.post(() -> {
            if (!trialPendingCalls.remove(call)) return;
            try { settle.run(); }
            catch (RuntimeException unavailable) { call.reject("billing_unavailable"); }
        });
        if (!posted && trialPendingCalls.remove(call)) call.reject("billing_unavailable");
    }

    private void finishTrialCall(PluginCall call, java.util.function.Supplier<com.nokialauncher.billing.BillingSnapshot> read) {
        settleTrialCallOnMain(call, () -> {
            com.nokialauncher.billing.BillingSnapshot snapshot = read.get();
            if (snapshot == null) { call.reject("billing_not_ready"); return; }
            retireRevokedResources(snapshot);
            try { call.resolve(billingJson(snapshot)); }
            catch (RuntimeException invalid) { call.reject("billing_contract_error"); }
        });
    }

    /** The only trial command. It carries no input and never grants access by itself: TrialController decides,
     * persists, and the resulting snapshot is the single source of truth.
     */
    @PluginMethod
    public void trialStart(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            com.nokialauncher.billing.BillingRuntime runtime = requireBillingRuntime();
            com.nokialauncher.billing.TrialController trial = runtime.trial();
            if (trial == null) { call.reject("trial_unavailable"); return; }
            startTrialCall(call, () -> trial.start(started -> {
                if (!started) { settleTrialCallOnMain(call, () -> call.reject("trial_rejected")); return; }
                finishTrialCall(call, runtime::snapshot);
            }));
        });
    }

    /** Explicit bounded diagnostics, available without configuring billing. */
    @PluginMethod
    public void getBillingSupportSummary(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            String text = billingRuntime == null
                    ? com.nokialauncher.billing.BillingSupportSummary.create(BuildConfig.VERSION_NAME, null, null, "NOT_STARTED")
                    : billingRuntime.supportSummary(BuildConfig.VERSION_NAME);
            JSObject result = new JSObject(); result.put("text", text); call.resolve(result);
        }, true);
    }

    /** Fixed official general destination; no JS URL, product, payment or cancellation input. */
    @PluginMethod
    public void openBillingManagement(PluginCall call) {
        withBillingHome(call, () -> {
            if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
            Uri destination = Uri.parse("https://play.google.com/store/account/subscriptions");
            billingManagementReturn.clear();
            if (billingManagementRefresh != null) { billingManagementRefresh.close(); billingManagementRefresh = null; }
            Intent play = new Intent(Intent.ACTION_VIEW, destination).setPackage("com.android.vending");
            try { getActivity().startActivity(play); }
            catch (RuntimeException playUnavailable) {
                try { getActivity().startActivity(new Intent(Intent.ACTION_VIEW, destination)); }
                catch (RuntimeException browserUnavailable) { call.reject("billing_management_unavailable"); return; }
            }
            billingManagementReturn.opened(android.os.SystemClock.elapsedRealtime());
            JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        }, true);
    }

    /** Independent of provider availability, local migration and the rollout flag. */
    @PluginMethod
    public void openBillingRecovery(PluginCall call) {
        withBillingHome(call, () -> {
            String action = call.getString("action"); String intentAction;
            if (call.getData().length() != 1) { call.reject("invalid_billing_input"); return; }
            if ("home-settings".equals(action)) intentAction = Settings.ACTION_HOME_SETTINGS;
            else if ("system-settings".equals(action)) intentAction = Settings.ACTION_SETTINGS;
            else if ("dialer".equals(action)) intentAction = Intent.ACTION_DIAL;
            else if ("ime-settings".equals(action)) intentAction = Settings.ACTION_INPUT_METHOD_SETTINGS;
            else { call.reject("invalid_billing_input"); return; }
            Intent intent = new Intent(intentAction);
            if (intent.resolveActivity(getContext().getPackageManager()) == null && "home-settings".equals(action))
                intent = new Intent(Settings.ACTION_SETTINGS);
            if (intent.resolveActivity(getContext().getPackageManager()) == null) { call.reject("billing_recovery_unavailable"); return; }
            getActivity().startActivity(intent); JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        }, true);
    }
    private BuiltInCameraController cameraController;
    private BuiltInBrowserController browserController;
    private boolean flashlightOn = false;
    private final KeypadAudio keypadAudio = new KeypadAudio();
    private final Set<PluginCall> providerCalls = Collections.newSetFromMap(new ConcurrentHashMap<PluginCall, Boolean>());
    private final ThreadPoolExecutor providerExecutor = new ThreadPoolExecutor(
        2, 2, 0L, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(16),
        new ThreadPoolExecutor.AbortPolicy()
    );
    private NokiaNotificationListener.NotificationCountListener notificationCountListener;

    private com.nokialauncher.dumbmode.DumbModeController dumbMode;
    private boolean retainedBlockNotice;
    private final com.nokialauncher.dumbmode.DumbModeController.Listener dumbModeListener =
        new com.nokialauncher.dumbmode.DumbModeController.Listener() {
            @Override public void changed(JSObject snapshot) { if (!destroyed) notifyListeners("dumbModeChanged", snapshot); }
            @Override public void blocked() {
                synchronized (LauncherAppsPlugin.this) {
                    if (destroyed) return;
                    boolean live = hasListeners("dumbModeBlocked");
                    if (live || !retainedBlockNotice) {
                        JSObject notice = new JSObject(); notice.put("message", "Blocked");
                        notifyListeners("dumbModeBlocked", notice, !live);
                    }
                    retainedBlockNotice = !live;
                }
            }
        };

    /** Capacitor consumes its retained argument during addListener. Reset our bounded
     * pending marker in the same critical section as blocked(), so a later
     * subscribe/unsubscribe cycle can retain one fresh notice again.
     */
    @Override
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public synchronized void addListener(PluginCall call) {
        super.addListener(call);
        if ("dumbModeBlocked".equals(call.getString("eventName"))) retainedBlockNotice = false;
    }

    private volatile boolean destroyed;
    private volatile boolean pendingHomeSettingsReturn;
    private volatile boolean leftForHomeSettings;
    private android.content.pm.LauncherApps packageService;
    private android.content.pm.LauncherApps.Callback packageCallback;
    private final Handler packageHandler = new Handler(Looper.getMainLooper());
    private final Runnable notifyPackagesChanged = () -> {
        if (!destroyed) {
            notifyListeners("installedAppsChanged", new JSObject(), true);
            if (dumbMode != null) dumbMode.packagesChanged();
        }
    };

    private void registerPackageUpdates() {
        if (destroyed || packageCallback != null) return;
        packageService = (android.content.pm.LauncherApps) getContext().getSystemService(Context.LAUNCHER_APPS_SERVICE);
        if (packageService == null) return;
        android.content.pm.LauncherApps.Callback callback = new android.content.pm.LauncherApps.Callback() {
            private void changed(android.os.UserHandle user) {
                if (destroyed || !android.os.Process.myUserHandle().equals(user)) return;
                // Batch a burst from the same installation without polling.
                packageHandler.removeCallbacks(notifyPackagesChanged);
                packageHandler.postDelayed(notifyPackagesChanged, 100);
            }
            @Override public void onPackageAdded(String name, android.os.UserHandle user) { changed(user); }
            @Override public void onPackageRemoved(String name, android.os.UserHandle user) { changed(user); }
            @Override public void onPackageChanged(String name, android.os.UserHandle user) { changed(user); }
            @Override public void onPackagesAvailable(String[] names, android.os.UserHandle user, boolean replacing) { changed(user); }
            @Override public void onPackagesUnavailable(String[] names, android.os.UserHandle user, boolean replacing) { changed(user); }
            @Override public void onPackagesSuspended(String[] names, android.os.UserHandle user) { changed(user); }
            @Override public void onPackagesUnsuspended(String[] names, android.os.UserHandle user) { changed(user); }
        };
        try {
            packageService.registerCallback(callback, packageHandler);
            packageCallback = callback;
        } catch (RuntimeException unavailable) {
            packageService = null;
        }
    }
    @Override
    public void load() {
        super.load();
        dumbMode = com.nokialauncher.dumbmode.DumbModeController.get(getContext());
        dumbMode.attach(dumbModeListener, this);
        registerPackageUpdates();
        initNotificationCountListener();
        if (getActivity() != null) applySmokeAdFree(getActivity().getIntent());
        prewarmAds();
    }

    /** Warm MobileAds + mediation adapters + banner early without issuing wasted full-screen requests. */
    private void prewarmAds() {
        android.app.Activity host = getActivity();
        if (host == null || !BuildConfig.ADS_ROLLOUT_ENABLED) return;
        com.nokialauncher.ads.AdsConsent consent = adsConsent(host);
        com.nokialauncher.ads.AdsSdk.warmUpIfEligible(host, consent);
        if (com.nokialauncher.ads.AdsPrefs.freeLastSession(host) && consent.canRequestAds()
                && com.nokialauncher.ads.RewardedAdFreeController.activePassExpiry(host) == 0) {
            bannerAds().prewarm();
        }
    }

    private com.nokialauncher.ads.InterstitialAdsController interstitialAds() {
        if (interstitialAds == null) interstitialAds = new com.nokialauncher.ads.InterstitialAdsController(getActivity(),
                this::adsAllowedNow, () -> fullScreenAdsAllowedByUi, adsConsent(getActivity()),
                () -> { if (!destroyed) notifyListeners("interstitialDismissed", new JSObject()); });
        return interstitialAds;
    }

    private com.nokialauncher.ads.BannerAdsController bannerAds() {
        if (bannerAds == null) bannerAds = new com.nokialauncher.ads.BannerAdsController(getActivity(),
                () -> getBridge() == null ? null : getBridge().getWebView(),
                this::adsAllowedNow, adsConsent(getActivity()));
        return bannerAds;
    }

    private synchronized void initNotificationCountListener() {
        NokiaNotificationListener.ensureBound(getContext());
        notificationCountListener = (counts, totalCount) -> {
            if (destroyed) return;
            JSObject event = new JSObject();
            event.put("totalCount", totalCount);
            JSObject pkgCounts = new JSObject();
            for (Map.Entry<String, Integer> entry : counts.entrySet()) {
                pkgCounts.put(entry.getKey(), entry.getValue());
            }
            event.put("packageNotificationCounts", pkgCounts);
            notifyListeners("notificationCountsChanged", event);
        };
        NokiaNotificationListener.setCountListener(notificationCountListener);
    }

    @Override
    protected void handleOnPause() {
        if (bannerAds != null) bannerAds.onPause();
        if (interstitialAds != null) interstitialAds.onPause();
        keypadAudio.pause();
        paidHomeAuthority = false;
        billingUiForeground = false;
        if (billingRuntime != null) billingRuntime.trialCheckpoint();
        unbindBillingHome();
        billingManagementReturn.pause();
        if (billingManagementRefresh != null) { billingManagementRefresh.close(); billingManagementRefresh = null; }
        if (billingUiHandle != null) { billingUiHandle.close(); billingUiHandle = null; }
        if (pendingHomeSettingsReturn) leftForHomeSettings = true;
        if (cameraController != null) cameraController.pauseForBackground();
        if (browserController != null) browserController.pauseForBackground();
    }

    @Override
    protected void handleOnNewIntent(android.content.Intent intent) {
        super.handleOnNewIntent(intent);
        if (BuildConfig.ADS_ROLLOUT_ENABLED && getActivity() != null && intent != null
                && intent.hasCategory(android.content.Intent.CATEGORY_HOME))
            interstitialAds().onSystemHome();
        applySmokeAdFree(intent);
        openSmokeAdInspector(intent);
    }

    /** Providerless adSmoke device build only: simulate a confirmed purchase arriving mid-session. */
    private static volatile boolean smokeAdFree;
    /** adSmoke only: open Google's Ad Inspector to check each mediation network's adapter and waterfall. */
    private void openSmokeAdInspector(android.content.Intent intent) {
        if (!BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE || intent == null || !intent.getBooleanExtra("nokia_adsmoke_ad_inspector", false)) return;
        android.app.Activity host = getActivity();
        if (host == null) return;
        host.runOnUiThread(() -> com.google.android.gms.ads.MobileAds.openAdInspector(host,
                error -> android.util.Log.d("NokiaAds", "ad inspector " + (error == null ? "closed" : error.getMessage()))));
    }

    private void applySmokeAdFree(android.content.Intent intent) {
        if (!BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE || intent == null || !intent.hasExtra("nokia_adsmoke_ad_free")) return;
        smokeAdFree = intent.getBooleanExtra("nokia_adsmoke_ad_free", false);
        android.util.Log.d("NokiaAds", "smoke ad-free=" + smokeAdFree);
        if (bannerAds != null) bannerAds.onEntitlementChanged(smokeAdFree);
        if (interstitialAds != null) interstitialAds.onEntitlementChanged(smokeAdFree);
    }

    @Override
    protected void handleOnResume() {
        if (destroyed) return;
        billingUiForeground = true;
        if (billingRuntime != null) billingRuntime.trialCheckpoint();
        if (BuildConfig.BILLING_ROLLOUT_ENABLED) paidHomeAuthority = billingHomeEligible();
        bindBillingHome();
        if (bannerAds != null) bannerAds.onResume();
        if (interstitialAds != null) interstitialAds.onResume();
        // Consume even without an SDK. Lifecycle never creates/configures a provider.
        if (billingManagementReturn.bindAndResume(android.os.SystemClock.elapsedRealtime(), this::bindBillingUi)
                && billingRuntime != null && billingRuntime.read().sdkAvailable) {
            if (billingManagementRefresh != null) billingManagementRefresh.close();
            try { billingManagementRefresh = billingRuntime.refresh(snapshot -> {}); }
            catch (RuntimeException unavailable) { billingManagementRefresh = null; }
        }
        if (pendingHomeSettingsReturn && leftForHomeSettings) {
            pendingHomeSettingsReturn = false;
            leftForHomeSettings = false;
            JSObject event = new JSObject();
            event.put("setting", "default-launcher");
            notifyListeners("systemSettingReturned", event);
        }
        if (dumbMode != null) dumbMode.availabilityChanged();
        if (browserController != null) browserController.resumeFromBackground();
    }

    @Override
    protected void handleOnDestroy() {
        if (bannerAds != null) { bannerAds.destroy(); bannerAds = null; }
        if (interstitialAds != null) { interstitialAds.destroy(); interstitialAds = null; }
        if (rewardedAds != null) { rewardedAds.destroy(); rewardedAds = null; }
        if (adsConsent != null) { adsConsent.cancel(); adsConsent = null; }
        destroyed = true;
        if (miniscreenPhotoImport != null) {
            miniscreenPhotoImport.destroy();
            miniscreenPhotoImport = null;
        }
        paidHomeAuthority = false;
        billingUiForeground = false;
        unbindBillingHome();
        billingManagementReturn.clear();
        if (billingManagementRefresh != null) { billingManagementRefresh.close(); billingManagementRefresh = null; }
        if (billingUiHandle != null) { billingUiHandle.close(); billingUiHandle = null; }
        for (BillingCallLease lease : billingCalls.values()) lease.close();
        billingCalls.clear();
        billingActiveCalls.clear();
        pendingHomeSettingsReturn = false;
        leftForHomeSettings = false;
        if (dumbMode != null) dumbMode.detach(dumbModeListener, this);
        packageHandler.removeCallbacksAndMessages(null);
        for (PluginCall pendingTrial : trialPendingCalls) if (trialPendingCalls.remove(pendingTrial)) pendingTrial.reject("plugin_destroyed");
        trialPendingCalls.clear();
        for (PluginCall pending : paidDispatchCalls) pending.reject("plugin_destroyed");
        paidDispatchCalls.clear();
        if (packageService != null && packageCallback != null) {
            try { packageService.unregisterCallback(packageCallback); } catch (RuntimeException ignored) {}
        }
        packageCallback = null;
        packageService = null;
        NokiaNotificationListener.clearCountListener(notificationCountListener);
        notificationCountListener = null;
        keypadAudio.close();
        providerExecutor.shutdownNow();
        for (PluginCall call : providerCalls) call.reject("plugin_destroyed");
        providerCalls.clear();
        if (cameraController != null) {
            cameraController.destroy();
            cameraController = null;
        }
        if (browserController != null) {
            browserController.destroy();
            browserController = null;
        }
    }

    private volatile boolean paidHomeAuthority;
    private volatile boolean paidHostRetired;
    private boolean paidResourcesDirty;

    /** Main-thread publication barrier: initiate owner stop/save before JS can replace Home.
     * Recording Finalize still owns asynchronous media persistence; no payment or lock reset. */
    private void retireRevokedResources(com.nokialauncher.billing.BillingSnapshot snapshot) {
        if (!BuildConfig.BILLING_ROLLOUT_ENABLED || !paidResourcesDirty || snapshot == null) return;
        com.nokialauncher.billing.BillingRuntime runtime = com.nokialauncher.billing.BillingRuntime.existing();
        com.nokialauncher.billing.BillingRuntime.State state = runtime == null ? null : runtime.read();
        if (state != null && state.snapshot != null && state.writersMayStart()) return;
        paidResourcesDirty = false;
        try { if (cameraController != null) cameraController.pauseForBackground(); } catch (RuntimeException ignored) { }
        try { if (browserController != null) browserController.stop(); } catch (RuntimeException ignored) { }
    }
    private final Set<PluginCall> paidDispatchCalls = Collections.newSetFromMap(new ConcurrentHashMap<PluginCall, Boolean>());

    /** MainActivity terminal fallback only. No construction, initialization or provider work.
     * Recording finalization/catalog saving remains in the existing camera owner. Each
     * independent cleanup is best effort so one owner cannot prevent the system escape UI.
     */
    public void enterNativeRecovery() {
        if (Looper.myLooper() != Looper.getMainLooper()) return;
        paidHostRetired = true;
        paidHomeAuthority = false;
        billingUiForeground = false;
        try { unbindBillingHome(); } catch (RuntimeException ignored) { }
        try { if (billingUiHandle != null) { billingUiHandle.close(); billingUiHandle = null; } }
        catch (RuntimeException ignored) { }
        try { if (cameraController != null) cameraController.pauseForBackground(); } catch (RuntimeException ignored) { }
        try { if (browserController != null) browserController.stop(); } catch (RuntimeException ignored) { }
    }

    /** Existing owner only. HOME must expose the host before queued JS cleanup,
     * without changing access authority or initializing any provider/controller. */
    public void dismissBrowserForHome() {
        if (Looper.myLooper() != Looper.getMainLooper() || destroyed) return;
        if (browserController != null) browserController.dismissForHome();
    }

    private boolean freeBannerEligible() {
        if (!BuildConfig.ADS_ROLLOUT_ENABLED || !BuildConfig.BILLING_ROLLOUT_ENABLED
                || destroyed || paidHostRetired || !billingUiForeground || !billingHomeEligible()) return false;
        com.nokialauncher.billing.BillingRuntime runtime = com.nokialauncher.billing.BillingRuntime.existing();
        com.nokialauncher.billing.BillingRuntime.State state = runtime == null ? null : runtime.read();
        if (BuildConfig.ADS_SMOKE_PROVIDERLESS_FREE && smokeAdFree) return false;
        // Confirmed free only: never a buyer, an early installer or a not-yet-verified Play state (AdEntitlement).
        return state != null && state.writersMayStart() && com.nokialauncher.ads.AdEntitlement.confirmedFree(state.snapshot);
    }

    /** Ads may be requested and shown: a confirmed free session without an active rewarded ad-free pass. */
    private boolean adsAllowedNow() {
        android.app.Activity host = getActivity();
        return freeBannerEligible() && host != null
                && com.nokialauncher.ads.RewardedAdFreeController.activePassExpiry(host) == 0;
    }

    private com.nokialauncher.ads.RewardedAdFreeController rewardedAds() {
        if (rewardedAds == null) rewardedAds = new com.nokialauncher.ads.RewardedAdFreeController(getActivity(),
                this::adsAllowedNow, this::freeBannerEligible, adsConsent(getActivity()));
        return rewardedAds;
    }

    private JSObject adFreePassJson(android.app.Activity host) {
        long expires = com.nokialauncher.ads.RewardedAdFreeController.activePassExpiry(host);
        JSObject result = new JSObject();
        result.put("active", expires > 0);
        result.put("expiresAtMs", expires);
        result.put("offered", expires == 0 && freeBannerEligible());
        result.put("ready", expires == 0 && rewardedAds != null && rewardedAds.ready());
        return result;
    }

    /** Remove Ads screen: is the 1-day pass active, and can it be offered to this (confirmed free) user? */
    @PluginMethod
    public void getAdFreePass(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.reject("ads_unavailable"); return; }
        host.runOnUiThread(() -> call.resolve(adFreePassJson(host)));
    }

    /** High-intent warm preload: load at most one rewarded video (single-shot, no auto-refill) for a confirmed free user. */
    @PluginMethod
    public void prepareRewardedAdFree(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.reject("ads_unavailable"); return; }
        host.runOnUiThread(() -> {
            if (freeBannerEligible()) rewardedAds().prepare();
            call.resolve(adFreePassJson(host));
        });
    }

    /** The offer left the screen: drop the held video so it cannot expire unshown (a request with no impression). */
    @PluginMethod
    public void releaseRewardedAdFree(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.resolve(flag("released", false)); return; }
        host.runOnUiThread(() -> { if (rewardedAds != null) rewardedAds.release(); call.resolve(flag("released", true)); });
    }

    /** The user chose "Ads free for 1 day": show the video; only a completed video grants the pass. */
    @PluginMethod
    public void showRewardedAdFree(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.reject("ads_unavailable"); return; }
        host.runOnUiThread(() -> {
            if (!adsAllowedNow()) { JSObject r = adFreePassJson(host); r.put("granted", false); r.put("reason", "not_eligible"); call.resolve(r); return; }
            rewardedAds().show((granted, expiresAtMs, reason) -> {
                if (granted) {
                    // The pass now suppresses every placement at once, as a purchase would.
                    if (bannerAds != null) bannerAds.onEntitlementChanged(true);
                    if (interstitialAds != null) interstitialAds.onEntitlementChanged(true);
                    if (rewardedAds != null) rewardedAds.release();
                }
                JSObject r = adFreePassJson(host);
                r.put("granted", granted); r.put("reason", reason);
                call.resolve(r);
            });
        });
    }

    /** Free user opts in to watch 1 rewarded video to permanently unlock a theme or custom photo upload. */
    @PluginMethod
    public void showRewardedUnlock(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.reject("ads_unavailable"); return; }
        host.runOnUiThread(() -> {
            if (!freeBannerEligible()) {
                JSObject r = new JSObject();
                r.put("granted", false); r.put("reason", "not_eligible");
                call.resolve(r);
                return;
            }
            rewardedAds().showForUnlock((granted, expiresAtMs, reason) -> {
                JSObject r = new JSObject();
                r.put("granted", granted); r.put("reason", reason);
                call.resolve(r);
            });
        });
    }

    /** The four owner-chosen free placements; anything else is rejected at the bridge. */
    private static final java.util.Set<String> BANNER_PLACEMENTS =
            new java.util.HashSet<>(java.util.Arrays.asList("menu", "contacts", "settings", "dial"));

    private static JSObject flag(String key, boolean value) {
        JSObject result = new JSObject(); result.put(key, value); return result;
    }

    @PluginMethod
    public void showLauncherBanner(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.resolve(flag("shown", false)); return; }
        host.runOnUiThread(() -> {
            String id = call.getString("slotId", "");
            if (!BANNER_PLACEMENTS.contains(call.getString("placement", ""))
                    || id.isEmpty() || id.length() > 80) { call.reject("invalid_banner_slot"); return; }
            int x = call.getInt("x", 0), y = call.getInt("y", 0);
            int width = call.getInt("width", 0), height = call.getInt("height", 0);
            if (!adsAllowedNow()) {
                // Remember the active slot while Play verification is still in flight on cold start,
                // so syncAdsWithBilling binds it the instant confirmedFree settles.
                if (width > 0 && height > 0) pendingBannerSlot = new PendingBannerSlot(id, x, y, width, height);
                call.resolve(flag("shown", false));
                return;
            }
            pendingBannerSlot = null;
            call.resolve(flag("shown", bannerAds().bind(id, x, y, width, height)));
        });
    }

    private com.nokialauncher.ads.AdsConsent adsConsent(android.app.Activity host) {
        if (adsConsent == null) adsConsent = new com.nokialauncher.ads.AdsConsent(host,
                () -> notifyListeners("adPrivacyOptionsChanged", new JSObject()));
        return adsConsent;
    }

    /** One return to Home: in-launcher navigation or the system Home key from another app. */
    @PluginMethod
    public void reportHomeReturn(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.resolve(flag("shown", false)); return; }
        host.runOnUiThread(() -> {
            boolean sysHome = call.getBoolean("systemHomeOnHome", false);
            if (!adsAllowedNow()) {
                pendingHomeReturnSystem = sysHome;
                pendingHomeReturnUntilMs = android.os.SystemClock.elapsedRealtime() + 10_000L;
                call.resolve(flag("shown", false));
                return;
            }
            pendingHomeReturnUntilMs = 0;
            call.resolve(flag("shown", interstitialAds().onHomeReturn(sysHome)));
        });
    }

    /** The page's full-screen ad gate changed (free session on Home, not onboarding or Dumb Mode). */
    @PluginMethod
    public void setFullScreenAdsAllowed(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.resolve(flag("allowed", false)); return; }
        host.runOnUiThread(() -> {
            fullScreenAdsAllowedByUi = call.getBoolean("allowed", false);
            if (fullScreenAdsAllowedByUi && adsAllowedNow()) {
                interstitialAds().onUiAllowed(); // cache one fresh ad and consume any deferred return
            }
            call.resolve(flag("allowed", fullScreenAdsAllowedByUi));
        });
    }

    @PluginMethod
    public void hideLauncherBanner(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.resolve(flag("hidden", false)); return; }
        host.runOnUiThread(() -> {
            String id = call.getString("slotId", "");
            if (pendingBannerSlot != null && id.equals(pendingBannerSlot.id)) pendingBannerSlot = null;
            call.resolve(flag("hidden", bannerAds != null && bannerAds.unbind(id)));
        });
    }

    @PluginMethod
    public void getAdPrivacyOptionsStatus(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { JSObject result = new JSObject(); result.put("required", false); call.resolve(result); return; }
        host.runOnUiThread(() -> {
            boolean required = BuildConfig.ADS_ROLLOUT_ENABLED
                    && com.google.android.ump.UserMessagingPlatform.getConsentInformation(host)
                    .getPrivacyOptionsRequirementStatus()
                    == com.google.android.ump.ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED;
            JSObject result = new JSObject(); result.put("required", required); call.resolve(result);
        });
    }

    @PluginMethod
    public void showAdPrivacyOptions(PluginCall call) {
        android.app.Activity host = getActivity();
        if (host == null || destroyed) { call.reject("plugin_destroyed"); return; }
        host.runOnUiThread(() -> {
            if (!BuildConfig.ADS_ROLLOUT_ENABLED || !billingUiForeground || destroyed) {
                call.reject("ad_privacy_unavailable"); return;
            }
            com.google.android.ump.ConsentInformation info = com.google.android.ump.UserMessagingPlatform.getConsentInformation(host);
            if (info.getPrivacyOptionsRequirementStatus()
                    != com.google.android.ump.ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED) {
                call.reject("ad_privacy_not_required"); return;
            }
            com.google.android.ump.UserMessagingPlatform.showPrivacyOptionsForm(host, error -> {
                if (bannerAds != null) bannerAds.onPrivacyChanged();
                if (interstitialAds != null) interstitialAds.onPrivacyChanged();
                notifyListeners("adPrivacyOptionsChanged", new JSObject());
                if (error != null) { call.reject("ad_privacy_unavailable"); return; }
                JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
            });
        });
    }

    private void withPaidCommand(PluginCall call, String command, Runnable action) {
        if (paidHostRetired) { call.reject("billing_host_not_allowed"); return; }
        if (!BuildConfig.BILLING_ROLLOUT_ENABLED) { action.run(); return; }
        synchronized (paidDispatchCalls) {
            if (destroyed) { call.reject("plugin_destroyed"); return; }
            if (paidDispatchCalls.size() >= 16) { call.reject("provider_busy"); return; }
            paidDispatchCalls.add(call);
        }
        boolean posted = packageHandler.post(() -> {
            try {
                paidHomeAuthority = !destroyed && billingHomeEligible();
                if (!requirePaidCommand(call, command)) return;
                paidResourcesDirty = true;
                action.run();
            } catch (RuntimeException unavailable) { call.reject("provider_operation_failed"); }
            finally { paidDispatchCalls.remove(call); }
        });
        if (!posted) { paidDispatchCalls.remove(call); call.reject("plugin_destroyed"); }
    }

    /** No get/start/subscribe/configure, SDK, storage or network on a command/key. */
    @Override public boolean permits(String command) {
        com.nokialauncher.billing.BillingCommandPolicy.Command classified =
                com.nokialauncher.billing.BillingCommandPolicy.command(command);
        if (paidHostRetired && classified != null
                && classified.category == com.nokialauncher.billing.BillingCommandPolicy.Category.PAID_FEATURE) return false;
        return com.nokialauncher.billing.BillingCommandPolicy.permits(
                BuildConfig.BILLING_ROLLOUT_ENABLED,
                classified, () -> {
            boolean home = !destroyed && !paidHostRetired && getActivity() instanceof MainActivity
                    && !getActivity().isFinishing() && !getActivity().isDestroyed();
            // WebView URL belongs to main; worker entries use the authenticated native
            // dispatch and recheck live Activity identity/lifecycle plus the latest rights.
            home = home && (Looper.myLooper() == Looper.getMainLooper()
                    ? billingHomeEligible() : paidHomeAuthority);
            com.nokialauncher.billing.BillingRuntime existing = com.nokialauncher.billing.BillingRuntime.existing();
            com.nokialauncher.billing.BillingRuntime.State state = existing == null ? null : existing.read();
            return com.nokialauncher.billing.BillingCommandPolicy.Access.fromRuntime(home, state);
        });
    }

    private boolean requirePaidCommand(PluginCall call, String command) {
        if (permits(command)) return true;
        call.reject("billing_access_required"); return false;
    }

    private void executeProviderTask(PluginCall call, Runnable task) {
        if (destroyed || providerExecutor.isShutdown()) {
            call.reject("plugin_destroyed");
            return;
        }
        providerCalls.add(call);
        try {
            providerExecutor.execute(() -> {
                try {
                    if (Thread.currentThread().isInterrupted()) {
                        call.reject("provider_query_cancelled");
                        return;
                    }
                    if (!requirePaidCommand(call, call.getMethodName())) return;
                    task.run();
                } catch (RuntimeException failure) {
                    call.reject("provider_operation_failed");
                } finally {
                    providerCalls.remove(call);
                }
            });
        } catch (java.util.concurrent.RejectedExecutionException rejected) {
            providerCalls.remove(call);
            call.reject("provider_busy");
        }
    }

    private BuiltInCameraController cameraController() {
        if (cameraController == null) {
            cameraController = new BuiltInCameraController(getActivity(), control -> {
                JSObject event = new JSObject();
                event.put("control", control);
                notifyListeners("cameraControl", event);
            }, () -> permits("startCamera"));
            cameraController.setMiniscreenTheme(miniscreenNativeTheme);
        }
        return cameraController;
    }

    private BuiltInBrowserController browserController() {
        if (browserController == null) {
            browserController = new BuiltInBrowserController(getActivity(), (eventName, url, title, progress) -> {
                JSObject event = new JSObject();
                event.put("event", eventName);
                event.put("url", url);
                event.put("title", title);
                event.put("progress", progress);
                notifyListeners("browserState", event);
            }, () -> permits("startBrowser"));
            browserController.setMiniscreenTheme(miniscreenNativeTheme);
        }
        return browserController;
    }

    @PluginMethod public void getDumbModeState(PluginCall call) { dumbMode.getState(call); }
    @PluginMethod public void getDumbModeApps(PluginCall call) {
        withPaidCommand(call, "getDumbModeApps", () -> paidGetDumbModeApps(call));
    }

    private void paidGetDumbModeApps(PluginCall call) { dumbMode.getApps(call, this); }
    @PluginMethod public void prepareDumbMode(PluginCall call) {
        withPaidCommand(call, "prepareDumbMode", () -> paidPrepareDumbMode(call));
    }

    private void paidPrepareDumbMode(PluginCall call) { dumbMode.prepare(call, this); }
    @PluginMethod public void activateDumbMode(PluginCall call) {
        withPaidCommand(call, "activateDumbMode", () -> paidActivateDumbMode(call));
    }

    private void paidActivateDumbMode(PluginCall call) { dumbMode.activate(call, this); }
    @PluginMethod public void setDumbModeSchedule(PluginCall call) {
        withPaidCommand(call, "setDumbModeSchedule", () -> paidSetDumbModeSchedule(call));
    }
    private void paidSetDumbModeSchedule(PluginCall call) { dumbMode.setSchedule(call, this); }
    @PluginMethod public void cancelDumbModeSetup(PluginCall call) { dumbMode.cancel(call, this); }
    @PluginMethod public void beginDumbModeUnlockChallenge(PluginCall call) { dumbMode.beginUnlockChallenge(call, this); }
    @PluginMethod public void verifyDumbModeUnlockChallenge(PluginCall call) { dumbMode.verifyUnlockChallenge(call, this); }
    @PluginMethod public void cancelDumbModeUnlockChallenge(PluginCall call) { dumbMode.cancelUnlockChallenge(call, this); }
    @PluginMethod public void unlockDumbMode(PluginCall call) { dumbMode.unlock(call, this); }

    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        withPaidCommand(call, "getInstalledApps", () -> paidGetInstalledApps(call));
    }

    private void paidGetInstalledApps(PluginCall call) {
        executeProviderTask(call, () -> loadInstalledApps(call));
    }

    private void loadInstalledApps(PluginCall call) {
        PackageManager packageManager = getContext().getPackageManager();
        Intent launcherIntent = new Intent(Intent.ACTION_MAIN, null);
        launcherIntent.addCategory(Intent.CATEGORY_LAUNCHER);

        List<ResolveInfo> resolveInfos = packageManager.queryIntentActivities(launcherIntent, 0);
        List<LauncherAppInfo> launcherApps = new ArrayList<>();
        String ownPackageName = getContext().getPackageName();

        for (ResolveInfo resolveInfo : resolveInfos) {
            if (resolveInfo.activityInfo == null) {
                continue;
            }

            String packageName = resolveInfo.activityInfo.packageName;
            if (ownPackageName.equals(packageName)) {
                continue;
            }

            CharSequence labelSeq = resolveInfo.loadLabel(packageManager);
            String label = labelSeq != null ? labelSeq.toString().trim() : "";
            if (label.isEmpty()) {
                label = packageName;
            }

            String activityName = resolveInfo.activityInfo.name;
            if (activityName == null) {
                activityName = "";
            }

            launcherApps.add(new LauncherAppInfo(resolveInfo, label, packageName, activityName));
        }

        Collator collator = Collator.getInstance(Locale.getDefault());
        Collections.sort(launcherApps, (left, right) -> collator.compare(left.label, right.label));

        JSONArray apps = new JSONArray();
        for (LauncherAppInfo launcherApp : launcherApps) {
            JSObject app = new JSObject();
            app.put("id", launcherApp.packageName + "/" + launcherApp.activityName);
            app.put("name", launcherApp.label);
            app.put("packageName", launcherApp.packageName);
            app.put("activityName", launcherApp.activityName);
            app.put("category", isLikelyEssential(launcherApp.packageName) ? "important" : "unimportant");
            int androidCategory = com.nokialauncher.dumbmode.DumbModeController.category(launcherApp.resolveInfo.activityInfo.applicationInfo);
            app.put("androidCategory", androidCategory);
            app.put("categoryGroup", com.nokialauncher.dumbmode.DumbModePolicy.group(androidCategory));
            app.put("is_system", isSystemApp(launcherApp.resolveInfo));
            android.content.pm.ApplicationInfo info = launcherApp.resolveInfo.activityInfo.applicationInfo;
            boolean system = (info.flags & android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0;
            boolean updated = (info.flags & android.content.pm.ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0;
            app.put("removable", !system || updated);
            apps.put(app);
        }

        JSObject result = new JSObject();
        result.put("apps", apps);
        call.resolve(result);
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        withPaidCommand(call, "launchApp", () -> paidLaunchApp(call));
    }

    @PluginMethod
    public void openAppRemovalSettings(PluginCall call) {
        withPaidCommand(call, "openAppRemovalSettings", () -> {
            String packageName = call.getString("packageName");
            if (packageName == null || !packageName.matches("[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)+")) {
                call.reject("invalid_package"); return;
            }
            try {
                getContext().getPackageManager().getApplicationInfo(packageName, 0);
                Uri target = Uri.fromParts("package", packageName, null);
                // Android shows its own one-step uninstall confirmation; a launcher cannot remove apps silently.
                Intent uninstall = new Intent(Intent.ACTION_DELETE, target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    getContext().startActivity(uninstall);
                    JSObject result = new JSObject(); result.put("opened", true); result.put("mode", "uninstall"); call.resolve(result);
                    return;
                } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                    // No uninstaller on this device or it refused the request: fall through to the app-details page.
                }
                Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(details);
                JSObject result = new JSObject(); result.put("opened", true); result.put("mode", "settings"); call.resolve(result);
            } catch (PackageManager.NameNotFoundException | RuntimeException failure) {
                call.reject("app_removal_unavailable", failure);
            }
        });
    }

    private void paidLaunchApp(PluginCall call) {
        String packageName = call.getString("packageName");
        String restriction = com.nokialauncher.dumbmode.DumbModeController.get(getContext()).launchError(packageName);
        if (restriction != null) { call.reject(restriction, restriction); return; }
        String activityName = call.getString("activityName");
        if (packageName == null || packageName.trim().isEmpty()) {
            call.reject("packageName is required");
            return;
        }

        try {
            PackageManager packageManager = getContext().getPackageManager();
            Intent launchIntent;
            if (activityName != null && !activityName.trim().isEmpty()) {
                launchIntent = new Intent(Intent.ACTION_MAIN);
                launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                launchIntent.setComponent(new ComponentName(packageName, activityName));
                // Updates can replace an app's launcher activity or alias.
                if (packageManager.resolveActivity(launchIntent, 0) == null) {
                    launchIntent = packageManager.getLaunchIntentForPackage(packageName);
                }
            } else {
                launchIntent = packageManager.getLaunchIntentForPackage(packageName);
            }
            if (launchIntent == null) {
                call.reject("app_unavailable");
                return;
            }
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            getContext().startActivity(launchIntent);
            call.resolve();
        } catch (RuntimeException failure) {
            // Package removal and profile restrictions must not kill the bridge.
            call.reject("app_launch_failed", failure);
        }
    }

    @PluginMethod
    public void openAppReview(PluginCall call) {
        withPaidCommand(call, "openAppReview", () -> paidOpenAppReview(call));
    }

    /** Smart fallback threshold: if Play In-App Review finishes under 400ms, Google silently suppressed the dialog (quota/sideload), so open Play Store directly. */
    private static final long IN_APP_REVIEW_SILENT_NOOP_MS = 400L;

    private void paidOpenAppReview(PluginCall call) {
        android.app.Activity activity = getActivity();
        if (activity == null) { call.reject("activity_unavailable"); return; }
        boolean forceStore = Boolean.TRUE.equals(call.getBoolean("fallbackStore", false));
        activity.runOnUiThread(() -> {
            if (forceStore) {
                openPlayStoreListing(activity, call);
                return;
            }
            try {
                com.google.android.play.core.review.ReviewManager manager =
                        com.google.android.play.core.review.ReviewManagerFactory.create(activity);
                manager.requestReviewFlow().addOnCompleteListener(requestTask -> {
                    if (requestTask.isSuccessful() && requestTask.getResult() != null && !activity.isFinishing()) {
                        long startedAt = android.os.SystemClock.elapsedRealtime();
                        manager.launchReviewFlow(activity, requestTask.getResult())
                                .addOnCompleteListener(flowTask -> {
                                    long elapsed = android.os.SystemClock.elapsedRealtime() - startedAt;
                                    if (elapsed < IN_APP_REVIEW_SILENT_NOOP_MS && !activity.isFinishing()) {
                                        openPlayStoreListing(activity, call);
                                        return;
                                    }
                                    JSObject res = new JSObject();
                                    res.put("mode", "in_app");
                                    call.resolve(res);
                                });
                    } else {
                        openPlayStoreListing(activity, call);
                    }
                });
            } catch (Exception error) {
                openPlayStoreListing(activity, call);
            }
        });
    }

    private void openPlayStoreListing(android.app.Activity activity, PluginCall call) {
        Uri listing = Uri.parse("https://play.google.com/store/apps/details?id=com.nokialauncher");
        try {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, listing).setPackage("com.android.vending"));
            } catch (android.content.ActivityNotFoundException unavailable) {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, listing));
            }
            JSObject res = new JSObject();
            res.put("mode", "store");
            call.resolve(res);
        } catch (Exception error) {
            call.reject("store_unavailable", error);
        }
    }

    @PluginMethod
    public void shareApp(PluginCall call) {
        withPaidCommand(call, "shareApp", () -> paidShareApp(call));
    }

    private static final String STORE_LINK = "https://play.google.com/store/apps/details?id=com.nokialauncher";
    private static final String SHARE_FRIEND_TEXT = "hey — I turned my phone into basically an old Nokia with this launcher. sounds silly but I've barely been scrolling this week. if you want to try it:\n\n" + STORE_LINK;
    private static final String SHARE_SOCIAL_TEXT = "a week ago I made my phone boring on purpose (it looks like an old Nokia now). didn't think it'd stick, but I pick it up way less. this is the one I use:\n\n" + STORE_LINK;

    private void paidShareApp(PluginCall call) {
        android.app.Activity activity = getActivity();
        if (activity == null) { call.reject("activity_unavailable"); return; }
        activity.runOnUiThread(() -> {
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_SUBJECT, "Nokia Launcher");
                String defaultText = "Try Nokia Launcher — a calmer way to use your phone. Make more room for life beyond the screen.\n\nhttps://play.google.com/store/apps/details?id=com.nokialauncher";
                String requested = call.getString("text");
                // Exact allowlist: only the check-in's own copy (mirrors CHECK_IN_SHARE_TEXT in launcherApps.js) is shared.
                String text = SHARE_FRIEND_TEXT.equals(requested) || SHARE_SOCIAL_TEXT.equals(requested) ? requested : defaultText;
                send.putExtra(Intent.EXTRA_TEXT, text);
                activity.startActivity(Intent.createChooser(send, "Share Nokia Launcher"));
                // Opening the chooser does not imply a message was sent.
                call.resolve();
            } catch (Exception error) {
                call.reject("share_unavailable", error);
            }
        });
    }

    @PluginMethod
    public void makePhoneCall(PluginCall call) {
        String number = call.getString("number");
        boolean voicemail = Boolean.TRUE.equals(call.getBoolean("voicemail", false));
        if (!voicemail && (number == null || number.trim().isEmpty())) {
            call.reject("Phone number is required");
            return;
        }

        if (getPermissionState("phone") != PermissionState.GRANTED) {
            requestPermissionForAlias("phone", call, "phonePermissionCallback");
            return;
        }

        placeDirectCall(call, number);
    }

    @PermissionCallback
    private void phonePermissionCallback(PluginCall call) {
        if (getPermissionState("phone") != PermissionState.GRANTED) {
            // Calls are placed directly, never handed to the Phone app's keypad. When Android will no
            // longer ask ("Don't ask again"), the only way to direct calls is the app's permission page.
            android.app.Activity host = getActivity();
            boolean canAskAgain = host != null
                && host.shouldShowRequestPermissionRationale(Manifest.permission.CALL_PHONE);
            if (!canAskAgain) openPhonePermissionSettings();
            call.reject("phone_permission_denied");
            return;
        }
        String number = call.getString("number");
        boolean voicemail = Boolean.TRUE.equals(call.getBoolean("voicemail", false));
        if (!voicemail && (number == null || number.trim().isEmpty())) {
            call.reject("Phone number is required");
            return;
        }
        placeDirectCall(call, number);
    }

    private void placeDirectCall(PluginCall call, String number) {
        try {
            // Speed dial key 1: the voicemail: URI lets the Phone app dial the carrier mailbox
            // (or explain that none is set up).
            Uri uri = Boolean.TRUE.equals(call.getBoolean("voicemail", false))
                ? Uri.fromParts("voicemail", "", null)
                : Uri.fromParts("tel", number.trim(), null);
            // Use the foreground Phone flow, including its SIM chooser. A void
            // TelecomManager.placeCall result does not confirm that call UI opened.
            Intent intent = new Intent(Intent.ACTION_CALL, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
            if (getActivity() != null) {
                getActivity().startActivity(intent);
            } else {
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to make phone call: " + e.getMessage(), e);
        }
    }

    /** Opens this app's Android settings page so the user can allow Phone (direct calls). */
    private void openPhonePermissionSettings() {
        try {
            Context context = getContext();
            Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", context.getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            android.widget.Toast.makeText(context, "Allow Phone in Permissions to call directly", android.widget.Toast.LENGTH_LONG).show();
        } catch (Exception ignored) {
            // No settings screen: the call stays unplaced and the rejection explains why.
        }
    }

    @PluginMethod
    public void getContacts(PluginCall call) {
        withPaidCommand(call, "getContacts", () -> paidGetContacts(call));
    }

    private void paidGetContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPermissionCallback");
            return;
        }
        fetchContacts(call);
    }

    @PermissionCallback
    private void contactsPermissionCallback(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.reject("contacts_permission_denied");
            return;
        }
        fetchContacts(call);
    }

    private void fetchContacts(PluginCall call) {
        executeProviderTask(call, () -> {
            try {
                Context context = getContext();
                if (context == null) {
                    call.reject("Context is null");
                    return;
                }

                ContentResolver resolver = context.getContentResolver();
                Uri uri = ContactsContract.CommonDataKinds.Phone.CONTENT_URI;
                String[] projection = new String[] {
                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                };
                String sortOrder = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY + " COLLATE LOCALIZED ASC";

                Cursor cursor = resolver.query(uri, projection, null, null, sortOrder);
                JSONArray contactsArray = new JSONArray();

                if (cursor != null) {
                    try {
                        int idIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                        int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY);
                        int numberIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);

                        java.util.HashSet<String> seen = new java.util.HashSet<>();

                        while (cursor.moveToNext()) {
                            String id = idIndex != -1 ? cursor.getString(idIndex) : "";
                            String name = nameIndex != -1 ? cursor.getString(nameIndex) : "";
                            String number = numberIndex != -1 ? cursor.getString(numberIndex) : "";

                            if (name == null || name.trim().isEmpty()) {
                                name = number;
                            }
                            if (number == null || number.trim().isEmpty()) {
                                continue;
                            }

                            String cleanNumber = number.replaceAll("[^0-9+]", "");
                            String dedupKey = name.trim() + "|" + cleanNumber;
                            if (seen.contains(dedupKey)) {
                                continue;
                            }
                            seen.add(dedupKey);

                            JSObject contactObj = new JSObject();
                            contactObj.put("id", id + "_" + cleanNumber);
                            contactObj.put("name", name.trim());
                            contactObj.put("number", number.trim());
                            contactsArray.put(contactObj);
                        }
                    } finally {
                        cursor.close();
                    }
                }

                JSObject ret = new JSObject();
                ret.put("contacts", contactsArray);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Failed to read contacts: " + e.getMessage());
            }
        });
    }

    // Compatibility exports: communications data and transports are retired in Option A.
    @PluginMethod
    public void getRecentCalls(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void deleteRecentCall(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void simulateIncomingSms(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void getConversations(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void getThreadMessages(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void markConversationRead(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void sendSms(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void getNotificationConversations(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void replyNotificationMessage(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void deleteConversation(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void deleteMessage(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void checkNotificationAccess(PluginCall call) {
        Context context = getContext();
        boolean hasAccess = context != null && NokiaNotificationListener.hasAccess(context);
        if (hasAccess) {
            NokiaNotificationListener.ensureBound(context);
        }
        JSObject ret = new JSObject();
        ret.put("hasAccess", hasAccess);
        call.resolve(ret);
    }

    @PluginMethod
    public void simulateIncomingNotification(PluginCall call) {
        call.reject("communications_feature_retired");
    }

    @PluginMethod
    public void openDefaultPhone(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_DIAL);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open phone app: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openDefaultMaps(PluginCall call) {
        withPaidCommand(call, "openDefaultMaps", () -> paidOpenDefaultMaps(call));
    }

    private void paidOpenDefaultMaps(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q="));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception primaryError) {
            try {
                Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse("https://maps.google.com"));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception fallbackError) {
                call.reject("Failed to open maps app: " + fallbackError.getMessage(), fallbackError);
            }
        }
    }

    @PluginMethod
    public void selectDefaultApp(PluginCall call) {
        withPaidCommand(call, "selectDefaultApp", () -> paidSelectDefaultApp(call));
    }

    private void paidSelectDefaultApp(PluginCall call) {
        String type = call.getString("type", "");
        Context context = getContext();
        if (context == null) {
            call.reject("Context is null");
            return;
        }

        try {
            Intent intent;
            if ("maps".equalsIgnoreCase(type) || "map".equalsIgnoreCase(type)) {
                intent = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q="));
            } else {
                intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:"));
            }

            intent.setClassName("android", "com.android.internal.app.ResolverActivity");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            try {
                context.startActivity(intent);
                call.resolve();
                return;
            } catch (Exception resolverError) {
                // Fallback: strip component if ResolverActivity direct invocation is blocked
                Intent fallback = new Intent(intent);
                fallback.setComponent(null);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                call.resolve();
            }
        } catch (Exception e) {
            call.reject("Failed to open with: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getDeviceStatus(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();

        boolean wifi = false;
        boolean vpn = false;
        ConnectivityManager connectivity = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivity != null) {
            Network activeNetwork = connectivity.getActiveNetwork();
            NetworkCapabilities capabilities = connectivity.getNetworkCapabilities(activeNetwork);
            if (capabilities != null) {
                wifi = capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                vpn = capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
            }
        }

        Boolean bluetooth = null;
        try {
            // Some OEM Bluetooth binder implementations require a permission even
            // for getAdapter()/isEnabled(). Status is optional; never crash Home.
            BluetoothManager bluetoothManager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = bluetoothManager != null ? bluetoothManager.getAdapter() : null;
            if (adapter != null) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                    bluetooth = adapter.isEnabled();
                } else {
                    bluetooth = Settings.Global.getInt(context.getContentResolver(), "bluetooth_on", 0) == 1;
                }
            }
        } catch (SecurityException ignored) {
            // Unknown is represented by null in the existing UI contract.
        }

        Intent battery = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int level = battery != null ? battery.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) : 100;
        int scale = battery != null ? battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
        int batteryLevel = scale > 0 ? Math.round(level * 100f / scale) : 100;
        int plugged = battery != null ? battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) : 0;

        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);

        result.put("wifi", wifi);
        result.put("vpn", vpn);
        result.put("bluetooth", bluetooth);
        result.put("batteryLevel", batteryLevel);
        // Public operator label; no new permission or per-key bridge request.
        String carrierName = "";
        try {
            android.telephony.TelephonyManager telephony =
                (android.telephony.TelephonyManager) context.getSystemService(Context.TELEPHONY_SERVICE);
            if (telephony != null) carrierName = telephony.getNetworkOperatorName();
        } catch (RuntimeException ignored) {
            // Wi-Fi-only devices and vendor restrictions use the UI fallback.
        }
        result.put("carrierName", carrierName == null ? "" : carrierName);
        result.put("charging", plugged != 0);
        result.put("powerSave", power != null && power.isPowerSaveMode());
        result.put("silent", audio != null && audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL);
        result.put("sirenMuted", audio != null && audio.getStreamVolume(AudioManager.STREAM_ALARM) == 0);
        result.put("notificationMode", getNotificationMode(audio));
        result.put("notificationCount", NokiaNotificationListener.getActiveNotificationCount());
        JSObject pkgCounts = new JSObject();
        for (java.util.Map.Entry<String, Integer> entry : NokiaNotificationListener.getPackageNotificationCounts().entrySet()) {
            pkgCounts.put(entry.getKey(), entry.getValue());
        }
        result.put("packageNotificationCounts", pkgCounts);
        result.put("notificationAccess", NokiaNotificationListener.hasAccess(context));
        call.resolve(result);
    }

    @PluginMethod
    public void toggleSirenSound(PluginCall call) {
        try {
            AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) {
                call.reject("Audio service unavailable");
                return;
            }
            boolean muted = audio.getStreamVolume(AudioManager.STREAM_ALARM) == 0;
            audio.adjustStreamVolume(
                AudioManager.STREAM_ALARM,
                muted ? AudioManager.ADJUST_UNMUTE : AudioManager.ADJUST_MUTE,
                0
            );
            JSObject result = new JSObject();
            result.put("sirenMuted", !muted);
            call.resolve(result);
        } catch (RuntimeException exception) {
            call.reject("audio_control_unavailable", exception);
        }
    }

    @PluginMethod
    public void cycleNotificationMode(PluginCall call) {
        try {
            android.app.NotificationManager manager = (android.app.NotificationManager)
                getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null
                    && !manager.isNotificationPolicyAccessGranted()) {
                Intent accessIntent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                accessIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(accessIntent);
                JSObject result = new JSObject();
                result.put("needsPolicyAccess", true);
                call.resolve(result);
                return;
            }

            AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) {
                call.reject("Audio service unavailable");
                return;
            }
            int current = audio.getRingerMode();
            int next = current == AudioManager.RINGER_MODE_NORMAL
                ? AudioManager.RINGER_MODE_VIBRATE
                : current == AudioManager.RINGER_MODE_VIBRATE
                    ? AudioManager.RINGER_MODE_SILENT
                    : AudioManager.RINGER_MODE_NORMAL;
            audio.setRingerMode(next);
            JSObject result = new JSObject();
            result.put("notificationMode", getNotificationMode(audio));
            call.resolve(result);
        } catch (RuntimeException exception) {
            call.reject("audio_control_unavailable", exception);
        }
    }

    @PluginMethod
    public void openRecentApps(PluginCall call) {
        JSObject result = new JSObject();
        if (NokiaAccessibilityService.openRecentApps()) {
            result.put("opened", true);
            call.resolve(result);
            return;
        }

        accessibilityConsent.request(getActivity(), call);
    }

    @PluginMethod
    public void lockScreen(PluginCall call) {
        JSObject result = new JSObject();

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            result.put("locked", false);
            result.put("supported", false);
            call.resolve(result);
            return;
        }

        if (NokiaAccessibilityService.lockScreen()) {
            result.put("locked", true);
            result.put("method", "accessibility");
            call.resolve(result);
            return;
        }

        accessibilityConsent.request(getActivity(), call);
    }

    private String getNotificationMode(AudioManager audio) {
        if (audio == null) return "active";
        if (audio.getRingerMode() == AudioManager.RINGER_MODE_VIBRATE) return "vibrate";
        if (audio.getRingerMode() == AudioManager.RINGER_MODE_SILENT) return "muted";
        return "active";
    }

    @PluginMethod
    public void vibrate(PluginCall call) {
        try {
            Context context = getContext();
            Vibrator v = null;
            if (context != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    android.os.VibratorManager vm = (android.os.VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    v = vm != null ? vm.getDefaultVibrator() : null;
                } else {
                    v = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
                }
            }
            if (v != null && v.hasVibrator()) {
                AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                    .build();

                if (call.getData().has("pattern")) {
                    JSONArray jsonPattern = call.getArray("pattern");
                    if (jsonPattern != null && jsonPattern.length() > 0) {
                        int patternLength = Math.min(jsonPattern.length(), 20);
                        long[] pattern = new long[patternLength];
                        for (int i = 0; i < patternLength; i++) {
                            pattern[i] = Math.min(1000L, Math.max(0L, jsonPattern.optLong(i, 0)));
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            int[] amplitudes = new int[pattern.length];
                            for (int i = 0; i < amplitudes.length; i++) {
                                amplitudes[i] = (i % 2 == 1) ? 160 : 0;
                            }
                            VibrationEffect effect = VibrationEffect.createWaveform(pattern, amplitudes, -1);
                            if (audioAttributes != null) {
                                v.vibrate(effect, audioAttributes);
                            } else {
                                v.vibrate(effect);
                            }
                        } else {
                            v.vibrate(pattern, -1);
                        }
                        call.resolve();
                        return;
                    }
                }

                Integer durationParam = call.getInt("duration");
                int duration = Math.min(1000, Math.max(1, durationParam != null ? durationParam : 70));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    VibrationEffect effect = VibrationEffect.createOneShot(duration, 160);
                    if (audioAttributes != null) {
                        v.vibrate(effect, audioAttributes);
                    } else {
                        v.vibrate(effect);
                    }
                } else {
                    v.vibrate(duration);
                }
            }
            call.resolve();
        } catch (Exception e) {
            call.resolve();
        }
    }

    @PluginMethod
    public void getSystemToneAccess(PluginCall call) {
        JSObject result = new JSObject();
        boolean supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        result.put("supported", supported);
        result.put("granted", supported && Settings.System.canWrite(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void syncKeyboardColor(PluginCall call) {
        String color = call.getString("color", "black");
        if (!java.util.Arrays.asList("red", "orange", "yellow", "green", "blue", "indigo", "violet", "white", "black").contains(color)) {
            call.reject("Invalid keyboard color");
            return;
        }
        executeProviderTask(call, () -> {
            boolean saved = getContext().getSharedPreferences("nokia_keyboard_appearance", Context.MODE_PRIVATE)
                .edit().putString("color", color).commit();
            JSObject result = new JSObject();
            result.put("success", saved);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void syncKeyboardSoundSettings(PluginCall call) {
        String tone = call.getString("keypadTone", "dtmf");
        if (!("dtmf".equals(tone) || "click".equals(tone) || "beep".equals(tone) || "off".equals(tone))) {
            call.reject("Invalid keyboard tone");
            return;
        }
        final String selectedTone = tone;
        final int volume = Math.max(1, Math.min(5, call.getInt("volume", 4)));
        final boolean vibrate = call.getBoolean("vibrate", true);
        executeProviderTask(call, () -> {
            boolean saved = getContext().getSharedPreferences("nokia_keyboard_sound", Context.MODE_PRIVATE)
                .edit().putString("keypadTone", selectedTone).putInt("volume", volume)
                .putBoolean("vibrate", vibrate).commit();
            JSObject result = new JSObject();
            result.put("success", saved);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void toggleFlashlight(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "flashlightPermissionCallback");
            return;
        }
        setFlashlight(call);
    }

    @PermissionCallback
    private void flashlightPermissionCallback(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            call.reject("Camera permission is required for the flashlight");
            return;
        }
        setFlashlight(call);
    }

    private void setFlashlight(PluginCall call) {
        try {
            CameraManager manager = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            String torchCameraId = null;
            if (manager != null) {
                for (String cameraId : manager.getCameraIdList()) {
                    Boolean hasFlash = manager.getCameraCharacteristics(cameraId)
                        .get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    if (Boolean.TRUE.equals(hasFlash)) {
                        torchCameraId = cameraId;
                        break;
                    }
                }
            }
            if (manager == null || torchCameraId == null) {
                JSObject result = new JSObject();
                result.put("enabled", false);
                result.put("supported", false);
                call.resolve(result);
                return;
            }
            flashlightOn = !flashlightOn;
            manager.setTorchMode(torchCameraId, flashlightOn);
            JSObject result = new JSObject();
            result.put("enabled", flashlightOn);
            result.put("supported", true);
            call.resolve(result);
        } catch (CameraAccessException | SecurityException error) {
            call.reject("flashlight_unavailable", error);
        }
    }

    @PluginMethod
    public void requestSystemToneAccess(PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            result.put("opened", false);
            result.put("supported", false);
            call.resolve(result);
            return;
        }

        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            result.put("opened", true);
            result.put("supported", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to open system-tone access: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void applySystemTone(PluginCall call) {
        withPaidCommand(call, "applySystemTone", () -> paidApplySystemTone(call));
    }

    private void paidApplySystemTone(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            JSObject result = new JSObject();
            result.put("success", false);
            result.put("supported", false);
            call.resolve(result);
            return;
        }
        if (!Settings.System.canWrite(getContext())) {
            JSObject result = new JSObject();
            result.put("success", false);
            result.put("permissionRequired", true);
            call.resolve(result);
            return;
        }

        final String rawToneType = call.getString("toneType");
        final String toneType = rawToneType != null ? rawToneType : "";
        final String rawAssetPathStr = call.getString("assetPath");
        final String rawAssetPath = rawAssetPathStr != null ? rawAssetPathStr : "";
        final String rawTitleStr = call.getString("title");
        final String rawTitle = rawTitleStr != null ? rawTitleStr : "Nokia Launcher tone";
        if (!("ringtone".equals(toneType) || "notification".equals(toneType) || "alarm".equals(toneType))) {
            call.reject("toneType must be ringtone, notification, or alarm");
            return;
        }

        if ("off".equals(rawAssetPath)) {
            executeProviderTask(call, () -> {
                try {
                    int type = "ringtone".equals(toneType) ? android.media.RingtoneManager.TYPE_RINGTONE
                        : "notification".equals(toneType) ? android.media.RingtoneManager.TYPE_NOTIFICATION
                        : android.media.RingtoneManager.TYPE_ALARM;
                    android.media.RingtoneManager.setActualDefaultRingtoneUri(getContext(), type, null);
                    JSObject result = new JSObject();
                    result.put("success", android.media.RingtoneManager.getActualDefaultRingtoneUri(getContext(), type) == null);
                    call.resolve(result);
                } catch (Exception error) {
                    call.reject("Unable to silence default tone", error);
                }
            });
            return;
        }

        String cleanAssetPath = rawAssetPath.startsWith("./")
            ? rawAssetPath.substring(2)
            : rawAssetPath;
        if (!cleanAssetPath.startsWith("sounds/")
            || cleanAssetPath.contains("..")
            || !cleanAssetPath.matches("[A-Za-z0-9_./-]+\\.(mp3|wav)")) {
            call.reject("Invalid packaged tone path");
            return;
        }

        final String assetPath = "public/" + cleanAssetPath;
        final String title = rawTitle.replaceAll("[^A-Za-z0-9 _.-]", "").trim();
        executeProviderTask(call, () -> applyPackagedSystemTone(call, toneType, assetPath, title));
    }

    private void applyPackagedSystemTone(PluginCall call, String toneType, String assetPath, String title) {
        Uri insertedUri = null;
        try {
            boolean ringtone = "ringtone".equals(toneType);
            boolean notification = "notification".equals(toneType);
            int ringtoneType = ringtone
                ? android.media.RingtoneManager.TYPE_RINGTONE
                : notification
                    ? android.media.RingtoneManager.TYPE_NOTIFICATION
                    : android.media.RingtoneManager.TYPE_ALARM;
            String extension = assetPath.toLowerCase(Locale.ROOT).endsWith(".wav") ? ".wav" : ".mp3";
            String mimeType = ".wav".equals(extension) ? "audio/wav" : "audio/mpeg";
            String safeTitle = title.isEmpty() ? "Nokia Launcher tone" : title.substring(0, Math.min(title.length(), 64));
            String fileName = "nokia_launcher_" + toneType + "_" + System.currentTimeMillis() + extension;

            android.content.ContentValues values = new android.content.ContentValues();
            values.put(android.provider.MediaStore.Audio.Media.DISPLAY_NAME, fileName);
            values.put(android.provider.MediaStore.Audio.Media.TITLE, safeTitle);
            values.put(android.provider.MediaStore.Audio.Media.MIME_TYPE, mimeType);
            values.put(android.provider.MediaStore.Audio.Media.IS_RINGTONE, ringtone ? 1 : 0);
            values.put(android.provider.MediaStore.Audio.Media.IS_ALARM, ringtone || notification ? 0 : 1);
            values.put(android.provider.MediaStore.Audio.Media.IS_NOTIFICATION, notification ? 1 : 0);
            values.put(android.provider.MediaStore.Audio.Media.IS_MUSIC, 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.put(android.provider.MediaStore.Audio.Media.RELATIVE_PATH,
                    (ringtone
                        ? android.os.Environment.DIRECTORY_RINGTONES
                        : notification
                            ? android.os.Environment.DIRECTORY_NOTIFICATIONS
                            : android.os.Environment.DIRECTORY_ALARMS)
                        + "/Nokia Launcher");
                values.put(android.provider.MediaStore.Audio.Media.IS_PENDING, 1);
            }

            Uri collection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? android.provider.MediaStore.Audio.Media.getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY)
                : android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            insertedUri = getContext().getContentResolver().insert(collection, values);
            if (insertedUri == null) throw new IllegalStateException("Unable to create system tone");

            try (java.io.InputStream input = getContext().getAssets().open(assetPath);
                 java.io.OutputStream output = getContext().getContentResolver().openOutputStream(insertedUri)) {
                if (output == null) throw new IllegalStateException("Unable to write system tone");
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) >= 0) output.write(buffer, 0, read);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                android.content.ContentValues ready = new android.content.ContentValues();
                ready.put(android.provider.MediaStore.Audio.Media.IS_PENDING, 0);
                getContext().getContentResolver().update(insertedUri, ready, null, null);
            }
            if (!permits("applySystemTone")) throw new IllegalStateException("billing_access_required");
            android.media.RingtoneManager.setActualDefaultRingtoneUri(
                getContext(), ringtoneType, insertedUri);

            String preferenceKey = "owned_system_tone_" + toneType;
            android.content.SharedPreferences preferences = getContext().getSharedPreferences(
                "nokia_launcher_tones", Context.MODE_PRIVATE);
            String previousUri = preferences.getString(preferenceKey, null);
            preferences.edit().putString(preferenceKey, insertedUri.toString()).apply();
            if (previousUri != null && !previousUri.equals(insertedUri.toString())) {
                try {
                    getContext().getContentResolver().delete(Uri.parse(previousUri), null, null);
                } catch (Exception ignored) {
                    // Delete only the exact URI previously inserted and owned by this app.
                }
            }

            JSObject result = new JSObject();
            result.put("success", true);
            result.put("uri", insertedUri.toString());
            call.resolve(result);
        } catch (Exception error) {
            if (insertedUri != null) {
                try { getContext().getContentResolver().delete(insertedUri, null, null); }
                catch (Exception ignored) {}
            }
            JSObject result = new JSObject();
            result.put("success", false);
            result.put("error", error.getMessage());
            call.resolve(result);
        }
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open notification access settings: " + e.getMessage(), e);
        }
    }


    @PluginMethod
    public void isDefaultLauncher(PluginCall call) {
        JSObject result = new JSObject();
        boolean isDefault = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            RoleManager roleManager = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
            if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_HOME)) {
                isDefault = roleManager.isRoleHeld(RoleManager.ROLE_HOME);
            }
        }
        if (!isDefault) {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            ResolveInfo resolveInfo = getContext().getPackageManager().resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
            if (resolveInfo != null && resolveInfo.activityInfo != null) {
                isDefault = getContext().getPackageName().equals(resolveInfo.activityInfo.packageName);
            }
        }
        result.put("isDefault", isDefault);
        call.resolve(result);
    }

    @PluginMethod
    public void requestDefaultLauncher(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            RoleManager roleManager = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
            if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_HOME)) {
                if (!roleManager.isRoleHeld(RoleManager.ROLE_HOME)) {
                    Intent roleIntent = roleManager.createRequestRoleIntent(RoleManager.ROLE_HOME);
                    if (getActivity() != null) {
                        getActivity().startActivity(roleIntent);
                        JSObject result = new JSObject();
                        result.put("requested", true);
                        call.resolve(result);
                        return;
                    }
                } else {
                    JSObject result = new JSObject();
                    result.put("requested", false);
                    result.put("alreadyDefault", true);
                    call.resolve(result);
                    return;
                }
            }
        }
        try {
            Intent intent = new Intent(Settings.ACTION_HOME_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("requested", true);
            call.resolve(result);
        } catch (Exception e) {
            try {
                Intent intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)
                    : new Intent(Settings.ACTION_APPLICATION_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                JSObject result = new JSObject();
                result.put("requested", true);
                call.resolve(result);
            } catch (Exception fallbackErr) {
                call.reject("Cannot open default home settings: " + fallbackErr.getMessage());
            }
        }
    }

    @PluginMethod
    public void openSystemSetting(PluginCall call) {
        String rawSetting = call.getString("setting");
        String setting = rawSetting != null ? rawSetting : "settings";
        if ("digital-wellbeing".equals(setting)) {
            openGoogleWellbeing(call);
            return;
        }
        boolean homeSetting = "default-launcher".equals(setting) || "home".equals(setting);
        Intent intent;

        switch (setting) {
            case "default-launcher":
            case "home":
                intent = new Intent(Settings.ACTION_HOME_SETTINGS);
                break;
            case "launcher-settings":
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
                break;
            case "display":
                intent = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
                break;
            case "sound":
                intent = new Intent(Settings.ACTION_SOUND_SETTINGS);
                break;
            case "privacy":
                intent = new Intent("android.settings.PRIVACY_SETTINGS");
                break;
            case "keyboard":
                intent = new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS);
                break;
            case "wifi":
                intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
                break;
            case "bluetooth":
                intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                break;
            case "vpn":
                intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? new Intent(Settings.ACTION_VPN_SETTINGS)
                    : new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                break;
            case "battery":
                intent = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
                break;
            case "network":
                intent = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                break;
            default:
                intent = new Intent(Settings.ACTION_SETTINGS);
                break;
        }

        try {
            if (intent == null) {
                call.reject(setting + " settings are not available on this device");
                return;
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (homeSetting) {
                leftForHomeSettings = false;
                pendingHomeSettingsReturn = true;
            }
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception primaryError) {
            if ("default-launcher".equals(setting) || "home".equals(setting)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS);
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(fallback);
                        call.resolve();
                        return;
                    } catch (Exception ignored) { }
                }
                pendingHomeSettingsReturn = false;
                leftForHomeSettings = false;
                call.reject("Home app settings are unavailable: " + primaryError.getMessage(), primaryError);
                return;
            }
            if ("launcher-settings".equals(setting)) {
                call.reject("Nokia Launcher app settings are unavailable: " + primaryError.getMessage(), primaryError);
                return;
            }
            if ("keyboard".equals(setting) || "digital-wellbeing".equals(setting) || "privacy".equals(setting)) {
                call.reject("Exact " + setting + " settings are unavailable: " + primaryError.getMessage(), primaryError);
                return;
            }
            try {
                Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception fallbackError) {
                call.reject("Failed to open " + setting + " settings: " + fallbackError.getMessage(), fallbackError);
            }
        }
    }

    /** Google's dashboard remains exported even when its app-list icon is hidden. */
    private void openGoogleWellbeing(PluginCall call) {
        final String pkg = "com.google.android.apps.wellbeing";
        Intent[] candidates = {
            new Intent("com.google.android.apps.wellbeing.action.HOME").setPackage(pkg),
            new Intent(Intent.ACTION_MAIN).setClassName(pkg, pkg + ".settings.TopLevelSettingsActivity"),
            new Intent("android.settings.WELLBEING_SETTINGS").setPackage(pkg),
            getContext().getPackageManager().getLaunchIntentForPackage(pkg)
        };
        for (Intent candidate : candidates) {
            if (candidate == null) continue;
            try {
                getContext().startActivity(candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                JSObject result = new JSObject(); result.put("destination", "google-wellbeing");
                call.resolve(result);
                return;
            } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                // Try Google's other public entry points; never open unrelated settings.
            }
        }
        // Devices without Google's app get its exact listing, rather than a dead button.
        Intent[] stores = {
            new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)).setPackage("com.android.vending"),
            new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg))
        };
        for (Intent store : stores) {
            try {
                getContext().startActivity(store.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                JSObject result = new JSObject(); result.put("destination", "google-play");
                call.resolve(result);
                return;
            } catch (android.content.ActivityNotFoundException | SecurityException unavailable) { }
        }
        call.reject("Google Digital Wellbeing and its Google Play listing are unavailable on this device");
    }

    @PluginMethod
    public void openWebUrl(PluginCall call) {
        withPaidCommand(call, "openWebUrl", () -> paidOpenWebUrl(call));
    }

    private void paidOpenWebUrl(PluginCall call) {
        String url = call.getString("url");
        if (dumbMode.isWebUrlBlocked(url)) { dumbMode.returnHomeAfterBlock(); call.reject("dumb_mode_blocked"); return; }
        if (url == null || url.trim().isEmpty()) {
            call.reject("url is required");
            return;
        }

        try {
            Uri uri = Uri.parse(url.trim());
            String scheme = uri.getScheme();
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                call.reject("Only http and https URLs are supported");
                return;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open web URL: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void showKeyboardSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open keyboard settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void showAccessibilitySettings(PluginCall call) {
        if (call.getData().has("acceptedDisclosureVersion")) {
            Object version = call.getData().opt("acceptedDisclosureVersion");
            if (!(version instanceof Integer) || ((Integer) version) != AccessibilityConsent.VERSION || call.getData().length() != 1) {
                call.reject("invalid_accessibility_disclosure"); return;
            }
            if (getActivity() == null) { call.reject("accessibility_host_unavailable"); return; }
            getActivity().runOnUiThread(() -> {
                if (getActivity() == null || getActivity().isFinishing() || getActivity().isDestroyed()) {
                    call.reject("accessibility_host_unavailable"); return;
                }
                AccessibilityConsent.accept(getContext());
                openConsentedAccessibilitySettings(call);
            });
            return;
        }
        accessibilityConsent.request(getActivity(), call);
    }

    private void openConsentedAccessibilitySettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                Intent details = new Intent("android.settings.ACCESSIBILITY_DETAILS_SETTINGS");
                details.putExtra(Intent.EXTRA_COMPONENT_NAME,
                    new android.content.ComponentName(getContext(), NokiaAccessibilityService.class));
                details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(details);
                call.resolve();
                return;
            } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                // Some OEMs restrict the service-detail page. Open the supported list.
            }
        }
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open accessibility settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void showKeyboardPicker(PluginCall call) {
        try {
            InputMethodManager imm = (InputMethodManager) 
                getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.showInputMethodPicker();
                call.resolve();
            } else {
                call.reject("InputMethodManager not available");
            }
        } catch (Exception e) {
            call.reject("Failed to show keyboard picker: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void startBrowser(PluginCall call) {
        withPaidCommand(call, "startBrowser", () -> paidStartBrowser(call));
    }

    private void paidStartBrowser(PluginCall call) {
        if (cameraController != null) cameraController.pauseForBackground();
        browserController().startBrowser(call);
    }

    @PluginMethod
    public void navigateBrowser(PluginCall call) {
        withPaidCommand(call, "navigateBrowser", () -> paidNavigateBrowser(call));
    }

    private void paidNavigateBrowser(PluginCall call) {
        browserController().navigate(call);
    }

    @PluginMethod
    public void controlBrowser(PluginCall call) {
        withPaidCommand(call, "controlBrowser", () -> paidControlBrowser(call));
    }

    private void paidControlBrowser(PluginCall call) {
        browserController().control(call);
    }

    @PluginMethod
    public void updateBrowserSurfaceBounds(PluginCall call) {
        withPaidCommand(call, "updateBrowserSurfaceBounds", () -> paidUpdateBrowserSurfaceBounds(call));
    }

    private void paidUpdateBrowserSurfaceBounds(PluginCall call) {
        browserController().updateSurfaceBounds(call);
    }

    @PluginMethod
    public void stopBrowser(PluginCall call) {
        browserController().stopBrowser(call);
    }

    @PluginMethod
    public void startCamera(PluginCall call) {
        withPaidCommand(call, "startCamera", () -> paidStartCamera(call));
    }

    private void paidStartCamera(PluginCall call) {
        if (browserController != null) browserController.stop();
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
            return;
        }
        cameraController().startCamera(call);
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        if (!requirePaidCommand(call, "startCamera")) return;
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            cameraController().startCamera(call);
        } else {
            call.reject("camera_permission_denied");
        }
    }

    @PluginMethod
    public void updateCameraSurfaceBounds(PluginCall call) {
        withPaidCommand(call, "updateCameraSurfaceBounds", () -> paidUpdateCameraSurfaceBounds(call));
    }

    private void paidUpdateCameraSurfaceBounds(PluginCall call) {
        cameraController().updateSurfaceBounds(call);
    }

    @PluginMethod
    public void setCameraLens(PluginCall call) {
        withPaidCommand(call, "setCameraLens", () -> paidSetCameraLens(call));
    }

    private void paidSetCameraLens(PluginCall call) {
        cameraController().setLens(call);
    }

    @PluginMethod
    public void setCameraFlash(PluginCall call) {
        withPaidCommand(call, "setCameraFlash", () -> paidSetCameraFlash(call));
    }

    private void paidSetCameraFlash(PluginCall call) {
        cameraController().setFlash(call);
    }

    @PluginMethod
    public void setCameraMode(PluginCall call) {
        withPaidCommand(call, "setCameraMode", () -> paidSetCameraMode(call));
    }

    private void paidSetCameraMode(PluginCall call) {
        cameraController().setMode(call);
    }

    @PluginMethod
    public void setCameraGrid(PluginCall call) {
        withPaidCommand(call, "setCameraGrid", () -> paidSetCameraGrid(call));
    }

    private void paidSetCameraGrid(PluginCall call) {
        cameraController().setGrid(call);
    }

    @PluginMethod
    public void capturePhoto(PluginCall call) {
        withPaidCommand(call, "capturePhoto", () -> paidCapturePhoto(call));
    }

    private void paidCapturePhoto(PluginCall call) {
        cameraController().capturePhoto(call);
    }

    @PluginMethod
    public void startVideo(PluginCall call) {
        withPaidCommand(call, "startVideo", () -> paidStartVideo(call));
    }

    private void paidStartVideo(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            cameraController().prepareVideoPermission(call);
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        cameraController().startVideo(call, true);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (!requirePaidCommand(call, "startVideo")) return;
        boolean granted = getPermissionState("microphone") == PermissionState.GRANTED;
        cameraController().startVideoAfterPermission(call, granted);
    }

    @PluginMethod
    public void stopVideo(PluginCall call) {
        cameraController().stopVideo(call);
    }

    @PluginMethod
    public void stopCamera(PluginCall call) {
        cameraController().stopCamera(call);
    }

    @PluginMethod
    public void listCameraMedia(PluginCall call) {
        withPaidCommand(call, "listCameraMedia", () -> paidListCameraMedia(call));
    }

    private void paidListCameraMedia(PluginCall call) {
        cameraController().listMedia(call);
    }

    @PluginMethod
    public void showCameraMedia(PluginCall call) {
        withPaidCommand(call, "showCameraMedia", () -> paidShowCameraMedia(call));
    }

    private void paidShowCameraMedia(PluginCall call) {
        cameraController().showMedia(call);
    }

    @PluginMethod
    public void controlCameraMedia(PluginCall call) {
        withPaidCommand(call, "controlCameraMedia", () -> paidControlCameraMedia(call));
    }

    private void paidControlCameraMedia(PluginCall call) {
        cameraController().controlMedia(call);
    }

    @PluginMethod
    public void hideCameraMedia(PluginCall call) {
        cameraController().hideMedia(call);
    }

    private void triggerNativeKeyHaptic(int durationMs) {
        try {
            Context ctx = getContext();
            if (ctx != null) {
                Vibrator vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    int duration = durationMs > 0 ? durationMs : 60;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        vibrator.vibrate(duration);
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void triggerKeyHaptic(PluginCall call) {
        int duration = call.getInt("duration", 60);
        triggerNativeKeyHaptic(duration);
        JSObject res = new JSObject();
        res.put("success", true);
        call.resolve(res);
    }

    @PluginMethod
    public void playKeypadTone(PluginCall call) {
        String key = call.getString("key", "");
        int duration = call.getInt("duration", 200);
        boolean haptic = call.getBoolean("haptic", true);

        if (haptic) {
            triggerNativeKeyHaptic(60);
        }

        int tone = -1;
        switch (key) {
            case "0":
            // Navigator + D-pad keys produce the exact same tone as 0 in Nokia 1280 Launcher
            case "GREEN":
            case "CALL":
            case "SEND":
            case "END":
            case "RED":
            case "HOME":
            case "SOFT_LEFT":
            case "SOFT_RIGHT":
            case "GOTO":
            case "BACK":
            case "DELETE":
            case "UP":
            case "DOWN":
            case "LEFT":
            case "RIGHT":
            case "SELECT":
            case "TAB":
                tone = ToneGenerator.TONE_DTMF_0;
                break;
            case "1": tone = ToneGenerator.TONE_DTMF_1; break;
            case "2": tone = ToneGenerator.TONE_DTMF_2; break;
            case "3": tone = ToneGenerator.TONE_DTMF_3; break;
            case "4": tone = ToneGenerator.TONE_DTMF_4; break;
            case "5": tone = ToneGenerator.TONE_DTMF_5; break;
            case "6": tone = ToneGenerator.TONE_DTMF_6; break;
            case "7": tone = ToneGenerator.TONE_DTMF_7; break;
            case "8": tone = ToneGenerator.TONE_DTMF_8; break;
            case "9": tone = ToneGenerator.TONE_DTMF_9; break;
            case "*":
            case "STAR":
                tone = ToneGenerator.TONE_DTMF_S;
                break;
            case "#":
            case "HASH":
                tone = ToneGenerator.TONE_DTMF_P;
                break;
            default:
                tone = -1;
                break;
        }

        keypadAudio.play(tone, duration);

        JSObject res = new JSObject();
        res.put("success", true);
        call.resolve(res);
    }

    private boolean isSystemApp(ResolveInfo resolveInfo) {
        ApplicationInfo applicationInfo = resolveInfo.activityInfo.applicationInfo;
        return (applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
    }

    private boolean isLikelyEssential(String packageName) {
        String normalized = packageName.toLowerCase(Locale.US);
        return normalized.contains("dialer")
            || normalized.contains("phone")
            || normalized.contains("contacts")
            || normalized.contains("messaging")
            || normalized.contains("messages")
            || normalized.contains("camera")
            || normalized.contains("calendar")
            || normalized.contains("maps")
            || normalized.contains("settings")
            || normalized.contains("clock");
    }

    private static class LauncherAppInfo {
        final ResolveInfo resolveInfo;
        final String label;
        final String packageName;
        final String activityName;

        LauncherAppInfo(ResolveInfo resolveInfo, String label, String packageName, String activityName) {
            this.resolveInfo = resolveInfo;
            this.label = label;
            this.packageName = packageName;
            this.activityName = activityName;
        }
    }
}
