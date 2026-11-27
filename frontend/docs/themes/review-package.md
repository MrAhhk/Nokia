# Theme feature review package

Baseline app HEAD 434b4e2. Excludes preexisting dirty ads/Gradle/manifest. No commits made.

diff --git a/frontend/android/app/src/main/java/com/nokialauncher/LauncherAppsPlugin.java b/frontend/android/app/src/main/java/com/nokialauncher/LauncherAppsPlugin.java
index f429605..3b8dba3 100644
--- a/frontend/android/app/src/main/java/com/nokialauncher/LauncherAppsPlugin.java
+++ b/frontend/android/app/src/main/java/com/nokialauncher/LauncherAppsPlugin.java
@@ -67,12 +67,13 @@ import org.json.JSONArray;
         @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS })
     }
 )
 @SuppressWarnings({"unused", "SpellCheckingInspection", "deprecation"})
 public class LauncherAppsPlugin extends Plugin implements com.nokialauncher.billing.BillingCommandPolicy.Authority {
     private final AccessibilityConsent accessibilityConsent = new AccessibilityConsent();
+    private com.nokialauncher.themes.MiniscreenPhotoImport miniscreenPhotoImport;
     private com.nokialauncher.billing.BillingRuntime billingRuntime;
     private com.nokialauncher.ads.BannerAdsController bannerAds;
     private com.nokialauncher.ads.InterstitialAdsController interstitialAds;
     private com.nokialauncher.ads.AppOpenAdsController appOpenAds;
     /** The page allows full-screen ads (free session, not onboarding or Dumb Mode). */
     private volatile boolean fullScreenAdsAllowedByUi;
@@ -340,12 +341,45 @@ public class LauncherAppsPlugin extends Plugin implements com.nokialauncher.bill
                 result.put("outcome", "current"); call.resolve(result); return;
             }
             activity.captureStartupSnapshot(spec, sourceMode, outcome -> { JSObject done = new JSObject(); done.put("outcome", outcome); call.resolve(done); });
         });
     }
 
+    @PluginMethod
+    public void pickMiniscreenPhoto(PluginCall call) {
+        withPaidCommand(call, "pickMiniscreenPhoto", () -> withBillingHome(call, () -> {
+            if (!requirePaidCommand(call, "pickMiniscreenPhoto")) return;
+            if (call.getData().length() != 0) { call.reject("invalid_photo_import_input"); return; }
+            if (miniscreenPhotoImport == null) {
+                miniscreenPhotoImport = new com.nokialauncher.themes.MiniscreenPhotoImport(getContext());
+            }
+            miniscreenPhotoImport.pick(call, intent -> startActivityForResult(call, intent, "onMiniscreenPhotoResult"));
+        }));
+    }
+
+    @com.getcapacitor.annotation.ActivityCallback
+    private void onMiniscreenPhotoResult(PluginCall call, androidx.activity.result.ActivityResult result) {
+        if (miniscreenPhotoImport != null) {
+            miniscreenPhotoImport.onResult(call, result, () -> !destroyed && billingHomeEligible()
+                    && permits("pickMiniscreenPhoto"));
+        }
+    }
+
+    @PluginMethod
+    public void invalidateMiniscreenSnapshot(PluginCall call) {
+        withBillingHome(call, () -> {
+            if (call.getData().length() != 0) { call.reject("invalid_snapshot_input"); return; }
+            ((MainActivity) getActivity()).clearStartupSnapshot(cleared -> {
+                if (!cleared || destroyed) { call.reject("snapshot_clear_failed"); return; }
+                JSObject result = new JSObject();
+                result.put("cleared", true);
+                call.resolve(result);
+            });
+        });
+    }
+
     /** One healthy packaged DOM signal; never initializes SDK or grants access. */
     @PluginMethod
     public void billingShellReady(PluginCall call) {
         final android.webkit.WebView source = getBridge() == null ? null : getBridge().getWebView();
         withBillingHome(call, () -> {
             if (call.getData().length() != 0) { call.reject("invalid_billing_input"); return; }
@@ -695,12 +729,16 @@ public class LauncherAppsPlugin extends Plugin implements com.nokialauncher.bill
         if (bannerAds != null) { bannerAds.destroy(); bannerAds = null; }
         if (interstitialAds != null) { interstitialAds.destroy(); interstitialAds = null; }
         if (appOpenAds != null) { appOpenAds.destroy(); appOpenAds = null; }
         if (rewardedAds != null) { rewardedAds.destroy(); rewardedAds = null; }
         if (adsConsent != null) { adsConsent.cancel(); adsConsent = null; }
         destroyed = true;
+        if (miniscreenPhotoImport != null) {
+            miniscreenPhotoImport.destroy();
+            miniscreenPhotoImport = null;
+        }
         paidHomeAuthority = false;
         billingUiForeground = false;
         unbindBillingHome();
         billingManagementReturn.clear();
         if (billingManagementRefresh != null) { billingManagementRefresh.close(); billingManagementRefresh = null; }
         if (billingUiHandle != null) { billingUiHandle.close(); billingUiHandle = null; }
diff --git a/frontend/android/app/src/main/java/com/nokialauncher/MainActivity.java b/frontend/android/app/src/main/java/com/nokialauncher/MainActivity.java
index 769441b..28e7e57 100644
--- a/frontend/android/app/src/main/java/com/nokialauncher/MainActivity.java
+++ b/frontend/android/app/src/main/java/com/nokialauncher/MainActivity.java
@@ -71,12 +71,13 @@ public class MainActivity extends BridgeActivity {
     private boolean bridgeLoadPending;
     private final long startupStartedAt = android.os.SystemClock.uptimeMillis();
     // Native picture of the resting skin (LCD content blanked), shown until the WebView has drawn.
     private static final java.util.concurrent.ExecutorService snapshotWorker = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> {
         Thread thread = new Thread(runnable, "nokia-startup-snapshot"); thread.setDaemon(true); return thread; });
     private static final long SNAPSHOT_MAX_MS = 5000;
+    private static final java.util.concurrent.atomic.AtomicInteger snapshotGeneration = new java.util.concurrent.atomic.AtomicInteger();
     private android.widget.ImageView snapshotView;
     private boolean shellShown;
     private final Runnable snapshotTimeout = this::removeStartupSnapshot;
 
     private void startupStage(String stage) {
         if (BuildConfig.DEBUG) android.util.Log.i("NokiaBoot", stage + " "
@@ -112,43 +113,43 @@ public class MainActivity extends BridgeActivity {
         getWindowManager().getDefaultDisplay().getRealMetrics(metrics);
         return metrics;
     }
 
     private void loadStartupSnapshot() {
         if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return; // capture needs PixelCopy
+        final int generation = snapshotGeneration.get();
         final android.util.DisplayMetrics metrics = realMetrics();
         final android.content.Context app = getApplicationContext();
         try {
             snapshotWorker.execute(() -> {
                 android.graphics.Bitmap bitmap;
                 try { bitmap = com.nokialauncher.home.StartupSnapshot.load(app, BuildConfig.VERSION_CODE,
                         metrics.widthPixels, metrics.heightPixels, metrics.densityDpi); }
                 catch (RuntimeException | OutOfMemoryError unavailable) { bitmap = null; }
                 if (bitmap == null) return;
                 final android.graphics.Bitmap loaded = bitmap;
-                if (!shellHandler.post(() -> showStartupSnapshot(loaded))) loaded.recycle();
+                if (!shellHandler.post(() -> showStartupSnapshot(loaded, 0, generation))) loaded.recycle();
             });
         } catch (java.util.concurrent.RejectedExecutionException unavailable) { /* first frame stays the plain window */ }
     }
 
-    private void showStartupSnapshot(android.graphics.Bitmap bitmap) { showStartupSnapshot(bitmap, 0); }
-
     /** Local rights are prepared in parallel (BillingRuntime.prepareLocal). Wait for them a few frames at most, then give up. */
-    private void showStartupSnapshot(android.graphics.Bitmap bitmap, long waitedMs) {
-        if (shellShown || snapshotView != null || isFinishing() || isDestroyed() || shellReadiness.isRecovery()) {
+    private void showStartupSnapshot(android.graphics.Bitmap bitmap, long waitedMs, int generation) {
+        if (generation != snapshotGeneration.get() || shellShown || snapshotView != null
+                || isFinishing() || isDestroyed() || shellReadiness.isRecovery()) {
             bitmap.recycle(); return;
         }
         com.nokialauncher.billing.BillingRuntime runtime = com.nokialauncher.billing.BillingRuntime.existing();
         // `true` is the packaged-home flag: passed as true because the Activity is still starting and the gate does not require it (see StartupSnapshotGateTest).
         com.nokialauncher.billing.BillingCommandPolicy.Access access = runtime == null ? null
                 : com.nokialauncher.billing.BillingCommandPolicy.Access.fromRuntime(true, runtime.read());
         switch (com.nokialauncher.home.StartupSnapshotGate.decide(BuildConfig.BILLING_ROLLOUT_ENABLED, access, waitedMs)) {
             case SHOW:
                 break;
             case WAIT:
-                if (!shellHandler.postDelayed(() -> showStartupSnapshot(bitmap, waitedMs + com.nokialauncher.home.StartupSnapshotGate.RIGHTS_STEP_MS),
+                if (!shellHandler.postDelayed(() -> showStartupSnapshot(bitmap, waitedMs + com.nokialauncher.home.StartupSnapshotGate.RIGHTS_STEP_MS, generation),
                         com.nokialauncher.home.StartupSnapshotGate.RIGHTS_STEP_MS)) {
                     bitmap.recycle(); startupStage("snapshot-skipped-no-access");
                 }
                 return;
             default:
                 bitmap.recycle(); startupStage("snapshot-skipped-no-access"); return;
@@ -211,12 +212,13 @@ public class MainActivity extends BridgeActivity {
         android.util.DisplayMetrics metrics = realMetrics();
         View decor = getWindow().getDecorView();
         if (decor.getWidth() != metrics.widthPixels || decor.getHeight() != metrics.heightPixels) { done.accept("window_mismatch"); return; }
         final String signature = com.nokialauncher.home.StartupSnapshot.signature(BuildConfig.VERSION_CODE,
                 metrics.widthPixels, metrics.heightPixels, metrics.densityDpi, spec.skin);
         final android.content.Context app = getApplicationContext();
+        final int generation = snapshotGeneration.get();
         if ("webview".equals(source)) {
             WebView liveWebView = bridge == null ? null : bridge.getWebView();
             if (!getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)
                     || liveWebView == null || !liveWebView.isAttachedToWindow()
                     || liveWebView.getVisibility() != View.VISIBLE || liveWebView.getWindowVisibility() != View.VISIBLE) {
                 done.accept("not_ready"); return;
@@ -225,29 +227,38 @@ public class MainActivity extends BridgeActivity {
             if (drawn == null || drawn.getWidth() != metrics.widthPixels || drawn.getHeight() != metrics.heightPixels) {
                 if (drawn != null) drawn.recycle(); done.accept("copy_failed"); return;
             }
             done.accept("copied");
             try {
                 snapshotWorker.execute(() -> {
-                    try { com.nokialauncher.home.StartupSnapshot.save(app, drawn, signature, spec); }
+                    try {
+                        if (generation == snapshotGeneration.get()) {
+                            com.nokialauncher.home.StartupSnapshot.save(app, drawn, signature, spec);
+                        }
+                    }
                     catch (RuntimeException failed) { com.nokialauncher.home.StartupSnapshot.clear(app); }
                     finally { drawn.recycle(); }
                 });
             } catch (java.util.concurrent.RejectedExecutionException unavailable) { drawn.recycle(); }
             return;
         }
         final android.graphics.Bitmap bitmap;
         try { bitmap = android.graphics.Bitmap.createBitmap(metrics.widthPixels, metrics.heightPixels, android.graphics.Bitmap.Config.ARGB_8888); }
         catch (OutOfMemoryError noMemory) { done.accept("no_memory"); return; }
         try {
             android.view.PixelCopy.request(getWindow(), bitmap, result -> {
                 if (result != android.view.PixelCopy.SUCCESS) { bitmap.recycle(); done.accept("copy_failed"); return; }
+                if (generation != snapshotGeneration.get()) { bitmap.recycle(); done.accept("stale"); return; }
                 done.accept("copied");
                 try {
                     snapshotWorker.execute(() -> {
-                        try { com.nokialauncher.home.StartupSnapshot.save(app, bitmap, signature, spec); }
+                        try {
+                            if (generation == snapshotGeneration.get()) {
+                                com.nokialauncher.home.StartupSnapshot.save(app, bitmap, signature, spec);
+                            }
+                        }
                         catch (RuntimeException failed) { com.nokialauncher.home.StartupSnapshot.clear(app); }
                         finally { bitmap.recycle(); }
                     });
                 } catch (java.util.concurrent.RejectedExecutionException unavailable) { bitmap.recycle(); }
             }, shellHandler);
         } catch (RuntimeException unavailable) { bitmap.recycle(); done.accept("copy_failed"); }
@@ -309,15 +320,31 @@ public class MainActivity extends BridgeActivity {
                 metrics.widthPixels, metrics.heightPixels, metrics.densityDpi, skin);
     }
 
     public boolean startupSnapshotShowing() { return snapshotView != null; }
 
     public void clearStartupSnapshot() {
+        clearStartupSnapshot(cleared -> {});
+    }
+
+    /** Main thread. Retire pending pixels before acknowledging the serialized disk clear. */
+    public void clearStartupSnapshot(java.util.function.Consumer<Boolean> done) {
+        snapshotGeneration.incrementAndGet();
+        removeStartupSnapshot();
         final android.content.Context app = getApplicationContext();
-        try { snapshotWorker.execute(() -> com.nokialauncher.home.StartupSnapshot.clear(app)); }
-        catch (java.util.concurrent.RejectedExecutionException ignored) { /* next load rejects a stale signature anyway */ }
+        try {
+            snapshotWorker.execute(() -> {
+                boolean cleared;
+                try { cleared = com.nokialauncher.home.StartupSnapshot.clear(app); }
+                catch (RuntimeException unavailable) { cleared = false; }
+                final boolean outcome = cleared;
+                shellHandler.post(() -> done.accept(outcome));
+            });
+        } catch (java.util.concurrent.RejectedExecutionException unavailable) {
+            done.accept(false);
+        }
     }
 
     /** BridgeActivity's existing inflation hook. Do not create a WebView before first window draw. */
     @Override
     public void setContentView(int layoutResID) {
         if (layoutResID == com.getcapacitor.android.R.layout.bridge_layout_main) {
diff --git a/frontend/android/app/src/main/java/com/nokialauncher/billing/BillingCommandPolicy.java b/frontend/android/app/src/main/java/com/nokialauncher/billing/BillingCommandPolicy.java
index 5d55217..0669b69 100644
--- a/frontend/android/app/src/main/java/com/nokialauncher/billing/BillingCommandPolicy.java
+++ b/frontend/android/app/src/main/java/com/nokialauncher/billing/BillingCommandPolicy.java
@@ -105,16 +105,18 @@ public final class BillingCommandPolicy {
         stopVideo(Category.CLEANUP),
         stopCamera(Category.CLEANUP),
         listCameraMedia(Category.PAID_FEATURE),
         showCameraMedia(Category.PAID_FEATURE),
         controlCameraMedia(Category.PAID_FEATURE),
         hideCameraMedia(Category.CLEANUP),
+        pickMiniscreenPhoto(Category.PAID_FEATURE),
         triggerKeyHaptic(Category.IME_AND_FEEDBACK),
         playKeypadTone(Category.IME_AND_FEEDBACK),
         // Presentation only: a picture of the resting skin for cold start; never reads or grants access.
-        updateStartupSnapshot(Category.IME_AND_FEEDBACK);
+        updateStartupSnapshot(Category.IME_AND_FEEDBACK),
+        invalidateMiniscreenSnapshot(Category.IME_AND_FEEDBACK);
         public final Category category;
         Command(Category category) { this.category = category; }
     }
     public interface Authority { boolean permits(String command); }
     public static Command command(String name) {
         if (name == null) return null;
diff --git a/frontend/android/app/src/main/java/com/nokialauncher/home/StartupSnapshot.java b/frontend/android/app/src/main/java/com/nokialauncher/home/StartupSnapshot.java
index 6bea245..0455aeb 100644
--- a/frontend/android/app/src/main/java/com/nokialauncher/home/StartupSnapshot.java
+++ b/frontend/android/app/src/main/java/com/nokialauncher/home/StartupSnapshot.java
@@ -251,16 +251,20 @@ public final class StartupSnapshot {
         } catch (IOException failed) { imageTmp.delete(); metaTmp.delete(); return false; }
         if (!imageTmp.renameTo(image)) { imageTmp.delete(); metaTmp.delete(); return false; }
         if (!metaTmp.renameTo(meta)) { metaTmp.delete(); return false; }
         return true;
     }
 
-    public static void clear(Context context) {
+    public static boolean clear(Context context) {
         File folder = dir(context);
-        for (String name : new String[]{META, IMAGE, META + ".tmp", IMAGE + ".tmp"}) //noinspection ResultOfMethodCallIgnored
-            new File(folder, name).delete();
+        boolean cleared = true;
+        for (String name : new String[]{META, IMAGE, META + ".tmp", IMAGE + ".tmp"}) {
+            File file = new File(folder, name);
+            if (file.exists() && !file.delete()) cleared = false;
+        }
+        return cleared;
     }
 
     /** Test seam for the calendar-independent format check. */
     static Date at(int year, int month, int day, int hour, int minute) {
         Calendar c = Calendar.getInstance(); c.clear(); c.set(year, month, day, hour, minute); return c.getTime();
     }
diff --git a/frontend/android/app/src/test/java/com/nokialauncher/billing/BillingCommandPolicyTest.java b/frontend/android/app/src/test/java/com/nokialauncher/billing/BillingCommandPolicyTest.java
index e8e53f4..b516fd9 100644
--- a/frontend/android/app/src/test/java/com/nokialauncher/billing/BillingCommandPolicyTest.java
+++ b/frontend/android/app/src/test/java/com/nokialauncher/billing/BillingCommandPolicyTest.java
@@ -85,12 +85,28 @@ public class BillingCommandPolicyTest {
         assertFalse(permits(true, start, () -> new Access(true, false, true, true)));
         assertFalse(permits(true, start, () -> new Access(true, true, false, true)));
         assertTrue(permits(true, start, () -> new Access(true, true, true, false)));
         assertTrue(permits(true, start, () -> new Access(true, true, true, true)));
         assertFalse(permits(true, command("futureUnauditedExport"), () -> new Access(true, true, true, true)));
     }
+
+    @Test public void miniscreenPhotoRequiresUsableHomeAndSnapshotClearOnlyClears() throws Exception {
+        assertEquals(Category.PAID_FEATURE, command("pickMiniscreenPhoto").category);
+        assertFalse(permits(true, Command.pickMiniscreenPhoto, () -> new Access(false, true, true, true)));
+        assertTrue(permits(true, Command.pickMiniscreenPhoto, () -> new Access(true, true, true, false)));
+        assertEquals(Category.IME_AND_FEEDBACK, command("invalidateMiniscreenSnapshot").category);
+        String plugin = source("LauncherAppsPlugin.java");
+        int picker = plugin.indexOf("public void pickMiniscreenPhoto(");
+        int clear = plugin.indexOf("public void invalidateMiniscreenSnapshot(");
+        assertTrue(picker >= 0 && clear > picker);
+        assertTrue(plugin.substring(picker, clear).contains("withBillingHome("));
+        assertTrue(plugin.substring(picker, clear).contains("billingHomeEligible()"));
+        String clearBody = plugin.substring(clear, plugin.indexOf("\n    }", clear));
+        assertTrue(clearBody.contains("withBillingHome("));
+        assertTrue(clearBody.contains(".clearStartupSnapshot("));
+    }
     @Test public void bannerUsesNativePaidAndHostGateBeforeCreatingAdController() throws Exception {
         String plugin = source("LauncherAppsPlugin.java");
         int eligible = plugin.indexOf("private boolean freeBannerEligible()");
         int show = plugin.indexOf("public void showLauncherBanner(PluginCall call)");
         assertTrue(eligible >= 0 && show > eligible);
         String gate = plugin.substring(eligible, show);
diff --git a/frontend/src/App.js b/frontend/src/App.js
index 18fe392..bcb0558 100644
--- a/frontend/src/App.js
+++ b/frontend/src/App.js
@@ -2,12 +2,13 @@ import LauncherApp from "@/LauncherApp";
 import "@/App.css";
 import NokiaSystemKeyboard from "@/components/NokiaSystemKeyboard";
 import BillingBootstrap from "@/features/billing/BillingBootstrap";
 import About from "@/pages/About";
 import PrivacyPolicy from "@/pages/PrivacyPolicy";
 import TermsOfService from "@/pages/TermsOfService";
+import ThemeProvider from '@/features/customization/ThemeProvider';
 
 function App() {
   const isKeyboardView = typeof window !== "undefined" && 
     new URLSearchParams(window.location.search).get("view") === "keyboard";
 
   // The IME must paint from the first local bundle. A lazy keyboard chunk can
@@ -23,10 +24,10 @@ function App() {
   if (path === '/terms') return <TermsOfService />;
   if (path === '/about') return <About />;
   if (path !== '/') return <main className="app-loading-shell">Page unavailable.</main>;
 
   // Home is the launcher critical path. Loading it eagerly avoids a blank
   // fallback during the first resume after Android has reclaimed WebView.
-  return <BillingBootstrap><LauncherApp /></BillingBootstrap>;
+  return <ThemeProvider><BillingBootstrap><LauncherApp /></BillingBootstrap></ThemeProvider>;
 }
 
 export default App;
diff --git a/frontend/src/components/NokiaFrame.jsx b/frontend/src/components/NokiaFrame.jsx
index 2aa99cb..adf1755 100644
--- a/frontend/src/components/NokiaFrame.jsx
+++ b/frontend/src/components/NokiaFrame.jsx
@@ -5,30 +5,34 @@ import useScreenEdgeFit from './useScreenEdgeFit';
 import { isNativeLauncher } from '@/lib/launcherApps';
 import { SidephoneShell } from '@/features/customization/SidephoneHardware';
 import './NokiaLauncher.css';
 import './CalmMiniscreen.css';
 import '@/features/customization/font.css';
 import '@/features/customization/keyboardColors.css';
+import { useMiniscreenTheme } from '@/features/customization/ThemeProvider';
+import '@/features/customization/miniscreenTheme.css';
 
 // The existing launcher frame, shared without mounting launcher data writers.
 // Geometry, artwork and the physical keypad remain owned by their existing CSS.
 export default function NokiaFrame({ children, appearance = 'nokia', phoneName = 'Nokia', font = 'classic', keyboardColor = 'black', guideId, onKeypadPress, dumbModeShortcutEnabled = false, holdSelectEnabled = false, speedDialEnabled = false }) {
   const native = isNativeLauncher();
+  const { theme, image, palette, ready, previewing } = useMiniscreenTheme();
   const screenEdgeRef=useScreenEdgeFit(appearance,native);
   // Android's Back key or gesture arrives from MainActivity as an event and acts as the launcher's own BACK key.
   // Left unhandled, Back finished the Home Activity and the whole launcher reloaded.
   const keypadPress = useRef(onKeypadPress); keypadPress.current = onKeypadPress;
   useEffect(() => {
     const back = () => keypadPress.current?.(KEY_INTENTS.BACK);
     window.addEventListener('nokia-back-request', back);
     return () => window.removeEventListener('nokia-back-request', back);
   }, []);
-  return <div ref={screenEdgeRef} className="nokia-launcher h-full w-full flex flex-col overflow-hidden select-none" data-testid="nokia-launcher" data-native-display={native ? 'true' : undefined} data-appearance={appearance} data-font={font} data-keyboard-color={keyboardColor} data-guide={guideId}>
+  return <div ref={screenEdgeRef} className="nokia-launcher h-full w-full flex flex-col overflow-hidden select-none" data-testid="nokia-launcher" data-native-display={native ? 'true' : undefined} data-appearance={appearance} data-font={font} data-keyboard-color={keyboardColor} data-guide={guideId}
+    data-miniscreen-theme={image ? theme.wallpaperId : 'default'} data-theme-revision={theme.revision} data-icon-set={theme.iconSet} data-icon-color={theme.colorMode} data-theme-ready={ready ? 'true' : 'false'} data-theme-preview={previewing ? 'true' : undefined}>
     <div className="nokia-shell-rim" aria-hidden="true" />
     {appearance === 'sidephone' && <SidephoneShell />}
-    <div className="nokia-launcher__screen h-1/2 w-full relative flex flex-col">{children}</div>
+    <div className="nokia-launcher__screen h-1/2 w-full relative flex flex-col" style={image ? { '--theme-image': `url("${image}")`, '--theme-ink':palette.ink, '--theme-inverse':palette.inverse, '--theme-scrim':palette.scrim, '--theme-panel':palette.panel } : undefined}>{children}</div>
     <div className="nokia-wordmark" aria-label={phoneName}>
       {phoneName.toLowerCase() === 'nokia' ? <svg viewBox="0 0 300 52" aria-hidden="true">
         <path fill="currentColor" fillRule="evenodd" d="M0 0H13L43 34V0H55V52H42L12 18V52H0ZM75 0H112Q123 0 123 11V41Q123 52 112 52H75Q64 52 64 41V11Q64 0 75 0ZM78 11Q76 11 76 14V38Q76 41 79 41H108Q111 41 111 38V14Q111 11 108 11ZM133 0H145V21L171 0H189L158 25L190 52H172L145 29V52H133ZM198 0H210V52H198ZM244 0H263L300 52H284L277 41H231L224 52H209ZM238 30H269L254 8Z" />
       </svg> : <span className="nokia-wordmark__name">{phoneName}</span>}
     </div>
     <div className="nokia-launcher__keypad h-1/2 w-full flex items-center justify-center">
diff --git a/frontend/src/components/NokiaLauncher.jsx b/frontend/src/components/NokiaLauncher.jsx
index d54c43d..1487fe2 100644
--- a/frontend/src/components/NokiaLauncher.jsx
+++ b/frontend/src/components/NokiaLauncher.jsx
@@ -5,12 +5,13 @@ import Screen from "./Screen";
 import useDumbMode from "@/features/dumbMode/useDumbMode";
 import { olderDumbModeSnapshot } from '@/features/dumbMode/snapshot';
 import HomeDumbModeLock from '@/features/dumbMode/HomeDumbModeLock';
 import { sortAlphabetically } from '@/domain/alphabetIndex';
 import { isDumbModeBlocked, visibleDumbModeApps, dumbModeSettingLabel } from "@/features/dumbMode/dumbModeVisibility";
 import CustomizationFeature from "@/features/customization/CustomizationFeature";
+import { useMiniscreenTheme } from '@/features/customization/ThemeProvider';
 import PhoneNameFeature from "@/features/customization/PhoneNameFeature";
 import FontFeature from "@/features/customization/FontFeature";
 import { loadKeyboardColor, saveKeyboardColor } from '@/features/customization/keyboardColorStorage';
 import { syncKeyboardColor } from '@/lib/launcherApps';
 import { loadFont, saveFont } from "@/features/customization/fontStorage";
 import { loadPhoneName, normalizePhoneName, savePhoneName } from "@/features/customization/phoneNameStorage";
@@ -127,12 +128,13 @@ const loadDumbModeFeature = () => {
   return dumbModeFeatureModule;
 };
 const safeLocalStorage = () => { try { return window.localStorage; } catch { return null; } };
 const HOME_APP_TARGETS = HOME_FOCUS_TARGETS.filter((target) => !["clock", "search", "dumb-mode"].includes(target));
 
 const NokiaLauncher = ({ apps: installedApps, onDrawerOpen }) => {
+  const miniscreenTheme = useMiniscreenTheme();
   const billing = useBilling();
   const [adPrivacyRequired, setAdPrivacyRequired] = useState(false);
   const billingFeatureRef = useRef(null);
   const [appearance, setAppearance] = useState(loadAppearance);
   const [keyboardColor, setKeyboardColor] = useState(loadKeyboardColor);
   const changeKeyboardColor = useCallback(async value => {
@@ -636,14 +638,14 @@ const NokiaLauncher = ({ apps: installedApps, onDrawerOpen }) => {
 
   // The cold-start picture is refreshed when anything that decides the resting Home LCD changes: skin, which Home notice shows
   // (same conditions as the homeNotice prop), the carrier name and the shortcut ids. Never the clock, battery or focus.
   const startupHomeNotice = accessibilityNotice ? "accessibility" : defaultLauncherNoticeVisible ? "default-launcher"
     : handoffVisible ? "dumb-handoff" : "";
   useStartupSnapshot(currentView === "home" && !onboarding.active, [
-    appearance, phoneName, font, keyboardColor, startupHomeNotice, deviceStatus?.carrierName || "", homeShortcuts.map((item) => `${item.state}:${item.label}`).join(","),
-  ].join("|"), deviceStatus !== null && dumbMode.state !== "LOADING" && dumbMode.state !== "ERROR");
+    appearance, phoneName, font, keyboardColor, miniscreenTheme.committed.revision, miniscreenTheme.committed.wallpaperId, miniscreenTheme.committed.iconSet, miniscreenTheme.committed.colorMode, startupHomeNotice, deviceStatus?.carrierName || "", homeShortcuts.map((item) => `${item.state}:${item.label}`).join(","),
+  ].join("|"), miniscreenTheme.ready && deviceStatus !== null && dumbMode.state !== "LOADING" && dumbMode.state !== "ERROR", miniscreenTheme.previewing);
 
   const drawerApps = useMemo(() => orderDrawerApps(apps), [apps]);
 
   const pinPickerItems = useMemo(() => {
     if (currentView !== "pin-picker" || pinSlot === null) return [];
     const filled = homeShortcuts[pinSlot]?.state !== "empty";
diff --git a/frontend/src/components/Screen.jsx b/frontend/src/components/Screen.jsx
index 6936353..1ad1d72 100644
--- a/frontend/src/components/Screen.jsx
+++ b/frontend/src/components/Screen.jsx
@@ -1,9 +1,11 @@
 import { Fragment, memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
 import AlphabetRail, { consumeAlphabetJump } from './AlphabetRail';
 import PinIcon from '@/features/homePins/PinIcon';
+import { ThemeIcon } from '@/features/customization/icons/ThemeIcon';
+import { getListIconSemantic } from '@/features/customization/icons/iconSemantics';
 import BannerSlot from '@/features/ads/BannerSlot';
 import { getAlphabetSection } from '../domain/alphabetIndex';
 import {
   BatteryCharging,
   Bell,
   BellOff,
@@ -288,12 +290,13 @@ const Screen = ({
             return (
               <Fragment key={item.id}>
               {currentView === 'menu' && (index === 0 || section !== previousSection) &&
                 <div className="alphabet-section-heading" aria-hidden="true">{section}</div>}
               <ListRow
                 item={item}
+                isSettings={isSettings}
                 isSelected={isSelected}
                 testId={isSettings ? `settings-item-${item.id}` : `app-list-item-${item.id}`}
                 onClick={() => isSettings ? onSettingClick(item) : onAppClick(item)}
                 onLongPress={currentView === "menu" && item.packageName ? () => setDrawerApp(item) : undefined}
               />
               </Fragment>
@@ -440,13 +443,15 @@ const HomeShortcut = memo(({ item, isSelected, onClick, onLongPress }) => {
       onPointerCancel={endPress}
       onPointerLeave={endPress}
       onContextMenu={handleContextMenu}
       aria-label={item.state === "empty" ? "Empty slot, add an app" : `Open ${item.label}`}
     >
       <span className="lcd-shortcut__icon">
-        <PinIcon icon={item.icon} />
+        <PinIcon icon={item.icon}
+          semantic={item.state === "builtin" ? item.entry?.id : undefined}
+          packageName={item.state === "app" ? item.app?.packageName : undefined} />
         {item.badgeCount > 0 && <b>{Math.min(item.badgeCount, 99)}</b>}
       </span>
     </button>
   );
 });
 
@@ -457,13 +462,13 @@ HomeShortcut.displayName = "HomeShortcut";
 // full list so it is never missing from the first frame.
 export const LIST_FIRST_COMMIT_ROWS = 16;
 export const firstCommitRows = (items, selectedIndex, settled) =>
   settled || items.length <= LIST_FIRST_COMMIT_ROWS || selectedIndex >= LIST_FIRST_COMMIT_ROWS
     ? items : items.slice(0, LIST_FIRST_COMMIT_ROWS);
 
-const ListRow = memo(({ item, isSelected, onClick, onLongPress, testId }) => {
+const ListRow = memo(({ item, isSelected, isSettings, onClick, onLongPress, testId }) => {
   const itemName = getAppDisplayName(item) || "Unknown item";
   const timer = useRef(null); const held = useRef(false);
   const cancelHold = () => { clearTimeout(timer.current); timer.current = null; };
   useEffect(() => cancelHold, [onLongPress]);
 
   return (
@@ -482,13 +487,14 @@ const ListRow = memo(({ item, isSelected, onClick, onLongPress, testId }) => {
       onContextMenu={event => { if (onLongPress) { event.preventDefault(); cancelHold(); held.current = true; onLongPress(); } }}
       role={typeof item.switchOn === "boolean" ? "switch" : undefined}
       aria-checked={typeof item.switchOn === "boolean" ? item.switchOn : undefined}
       aria-label={typeof item.switchOn === "boolean" ? item.switchLabel : undefined}
       className={`lcd-list-row ${isSelected ? "is-selected" : ""} ${item.id === "customization" ? "is-customization" : ""} ${item.id === "dumb-mode" && item.switchOn ? "is-dumb-mode-active" : ""}`}
     >
-      <span>{itemName}</span>
+      <span><ThemeIcon semantic={getListIconSemantic(item, isSettings)} packageName={item.packageName}
+        className="lcd-row-theme-icon" />{itemName}</span>
       {typeof item.switchOn === "boolean" && <span className={`lcd-setting-switch ${item.switchOn ? "is-on" : ""}`} aria-hidden="true"><span /></span>}
     </button>
   );
 });
 
 ListRow.displayName = "ListRow";
diff --git a/frontend/src/features/customization/CustomizationFeature.jsx b/frontend/src/features/customization/CustomizationFeature.jsx
index 3b24e15..5680e85 100644
--- a/frontend/src/features/customization/CustomizationFeature.jsx
+++ b/frontend/src/features/customization/CustomizationFeature.jsx
@@ -1,33 +1,38 @@
 import { forwardRef, useImperativeHandle, useState } from 'react';
 import { APPEARANCES } from './appearanceStorage';
 import MiniscreenClock from '@/components/MiniscreenClock';
 import KeyboardColorFeature from './KeyboardColorFeature';
 import { useRef } from 'react';
+import ThemeFeature from './ThemeFeature';
 
 const CustomizationFeature = forwardRef(({ appearance, onChange, onExit, currentTime, keyboardColor = 'black', onKeyboardColorChange }, ref) => {
   const [colorsOpen, setColorsOpen] = useState(false);
+  const [themeMode, setThemeMode] = useState(null);
+  const themeRef = useRef(null);
   const colorRef = useRef(null);
   const [selected, setSelected] = useState(APPEARANCES.indexOf(appearance));
   const [message, setMessage] = useState('');
   const choose = (value) => {
     setSelected(APPEARANCES.indexOf(value));
     setMessage(onChange(value) ? '' : 'Applied for now. Storage is unavailable.');
   };
   useImperativeHandle(ref, () => ({
     handleKey(key) {
+      if (themeMode) return themeRef.current?.handleKey(key) ?? false;
       if (colorsOpen) return colorRef.current?.handleKey(key) ?? false;
       if (['UP', 'LEFT', 'DOWN', 'RIGHT', '2', '4', '6', '8'].includes(key)) {
         const step = ['UP', 'LEFT', '2', '4'].includes(key) ? -1 : 1;
-        setSelected(index => (index + step + 3) % 3); return true;
+        setSelected(index => (index + step + 5) % 5); return true;
       }
-      if (['SELECT', 'SEND', 'GREEN', '5', 'SOFT_CENTER'].includes(key)) { if (selected === 2) setColorsOpen(true); else choose(APPEARANCES[selected]); return true; }
+      if (['SELECT', 'SEND', 'GREEN', '5', 'SOFT_CENTER'].includes(key)) { if (selected === 2) setColorsOpen(true); else if (selected >= 3) setThemeMode(selected === 3 ? 'wallpaper' : 'icons'); else choose(APPEARANCES[selected]); return true; }
       if (['SOFT_RIGHT', 'HASH', 'BACK'].includes(key)) { onExit(); return true; }
       return false;
     },
   }));
+  if (themeMode) return <ThemeFeature ref={themeRef} mode={themeMode} onExit={() => setThemeMode(null)} />;
   if (colorsOpen) return <KeyboardColorFeature ref={colorRef} color={keyboardColor} onChange={onKeyboardColorChange} currentTime={currentTime} onExit={() => setColorsOpen(false)} />;
   return <div className="lcd-screen lcd-list-screen customization-screen" data-testid="screen-customization">
     <header className="customization-header">
       <h2 className="customization-heading">Customization</h2>
       <MiniscreenClock currentTime={currentTime} />
     </header>
@@ -38,12 +43,14 @@ const CustomizationFeature = forwardRef(({ appearance, onChange, onExit, current
         onClick={() => choose(value)}>
         <span className={`customization-preview customization-preview--${value}`} aria-hidden="true" />
         <span>{value === 'nokia' ? 'Nokia Original' : 'Sidephone Classic'}</span>
         <span className="customization-check" aria-hidden="true">{appearance === value ? '✓' : '○'}</span>
       </button>)}
       <button type="button" className={`customization-choice ${selected === 2 ? 'is-focused' : ''}`} onClick={() => { setSelected(2); setColorsOpen(true); }} data-testid="open-keyboard-color">Keyboard color <span className="customization-check">›</span></button>
+      <button type="button" className={`customization-choice ${selected === 3 ? 'is-focused' : ''}`} onClick={() => { setSelected(3); setThemeMode('wallpaper'); }} data-testid="open-miniscreen-theme">Miniscreen theme <span className="customization-check">›</span></button>
+      <button type="button" className={`customization-choice ${selected === 4 ? 'is-focused' : ''}`} onClick={() => { setSelected(4); setThemeMode('icons'); }} data-testid="open-icon-style">Icon style <span className="customization-check">›</span></button>
     </div>
     {message && <p className="customization-message" role="status">{message}</p>}
-    <div className="lcd-list-softkeys"><span>↑ ↓</span><button type="button" onClick={() => selected === 2 ? setColorsOpen(true) : choose(APPEARANCES[selected])}>{selected === 2 ? 'Open' : 'Apply'}</button><button type="button" onClick={onExit}>Back</button></div>
+    <div className="lcd-list-softkeys"><span>↑ ↓</span><button type="button" onClick={() => selected === 2 ? setColorsOpen(true) : selected >= 3 ? setThemeMode(selected === 3 ? 'wallpaper' : 'icons') : choose(APPEARANCES[selected])}>{selected >= 2 ? 'Open' : 'Apply'}</button><button type="button" onClick={onExit}>Back</button></div>
   </div>;
 });
 export default CustomizationFeature;
diff --git a/frontend/src/features/homePins/PinIcon.jsx b/frontend/src/features/homePins/PinIcon.jsx
index 3bab5de..835f113 100644
--- a/frontend/src/features/homePins/PinIcon.jsx
+++ b/frontend/src/features/homePins/PinIcon.jsx
@@ -1,8 +1,9 @@
 import { useEffect, useState } from "react";
 import { GENERIC_ICONS } from "./genericIcons.generated";
+import { ThemeIcon } from "../customization/icons/ThemeIcon";
 
 // The brand subset loads once, after the first Home commit, and is shared by every slot.
 let loaded = null, pending = null;
 const listeners = new Set();
 function loadBrands() {
   if (loaded || pending) return;
@@ -16,13 +17,18 @@ export function useBrandIcons() {
   useEffect(() => { if (loaded) { setBrands(loaded); return undefined; } listeners.add(setBrands); loadBrands(); return () => { listeners.delete(setBrands); }; }, []);
   return brands;
 }
 
 const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" };
 
-export default function PinIcon({ icon, className }) {
+export default function PinIcon({ icon, className, semantic, packageName }) {
+  return <ThemeIcon semantic={semantic} packageName={packageName} className={className}
+    fallback={<DefaultPinIcon icon={icon} className={className} />} />;
+}
+
+function DefaultPinIcon({ icon, className }) {
   const brands = useBrandIcons();
   const data = (icon?.type === "brand" ? brands?.BRAND_ICONS?.[icon.slug] : null)
     || (icon?.type === "generic" ? GENERIC_ICONS[icon.name] : null) || GENERIC_ICONS["app-window"];
   const paint = data.mode === "stroke" ? STROKE : { fill: "currentColor" };
   return (
     <svg className={className} width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...paint}>
diff --git a/frontend/src/features/startupSnapshot/snapshotPayload.js b/frontend/src/features/startupSnapshot/snapshotPayload.js
index f36bfe7..ff370ad 100644
--- a/frontend/src/features/startupSnapshot/snapshotPayload.js
+++ b/frontend/src/features/startupSnapshot/snapshotPayload.js
@@ -7,14 +7,14 @@ const hash = text => {
   let h = 5381;
   for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
   return h.toString(36);
 };
 
 /** Everything visible on the resting skin that the user can change. Same inputs give the same signature. */
-export function skinSignature({ appearance, font, keyboardColor, nativeDisplay, cornerStyle, wordmark, lcdContent, width, height, dpr, corners }) {
-  const parts = [appearance, font, keyboardColor, nativeDisplay, cornerStyle, wordmark, lcdContent, width, height, dpr, corners]
+export function skinSignature({ appearance, font, keyboardColor, nativeDisplay, cornerStyle, wordmark, lcdContent, width, height, dpr, corners, themeRevision, wallpaper, iconSet, iconColor }) {
+  const parts = [appearance, font, keyboardColor, nativeDisplay, cornerStyle, wordmark, lcdContent, width, height, dpr, corners, themeRevision, wallpaper, iconSet, iconColor]
     .map(value => String(value ?? ''));
   const readable = `${parts[0]}.${parts[2]}`.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40) || 'skin';
   return `${readable}|${hash(parts.join('\u0001'))}`;
 }
 
 /** Short stable key of the resting LCD content with live values removed by the caller. */
diff --git a/frontend/src/features/startupSnapshot/snapshotPayload.test.js b/frontend/src/features/startupSnapshot/snapshotPayload.test.js
index ae7d348..dd5d9b7 100644
--- a/frontend/src/features/startupSnapshot/snapshotPayload.test.js
+++ b/frontend/src/features/startupSnapshot/snapshotPayload.test.js
@@ -1,9 +1,15 @@
 import { buildCapturePayload, lcdContentKey, liveText, opaqueColor, resolveFont, skinSignature } from './snapshotPayload';
 
 const base = { appearance: 'nokia', font: 'vt323', keyboardColor: 'black', nativeDisplay: 'true', cornerStyle: '', wordmark: 'NOKIA', width: 360, height: 800, dpr: 3 };
+test('wallpaper revisions and icon styles invalidate the native plate identity', () => {
+  const original = skinSignature(base);
+  expect(skinSignature({...base,themeRevision:'new-crop'})).not.toBe(original);
+  expect(skinSignature({...base,iconSet:'s60'})).not.toBe(original);
+  expect(skinSignature({...base,iconColor:'original'})).not.toBe(original);
+});
 const VT = { family: 'VT323', path: '/static/media/VT323-Regular.1d510e1cfdc4e09bf2b2.ttf', sizeAdjust: '133%' };
 const INTER = { family: 'Inter', path: '/static/media/inter-latin-600-normal.69a8d1d4.woff2', sizeAdjust: '' };
 const time = { kind: 'time', familyList: 'VT323, "Courier New", monospace', faces: [VT, INTER], fontSize: '20.52px', fontWeight: '400', letterSpacing: 'normal', color: 'rgb(124, 126, 18)', align: 'center', box: { left: 230, top: 252, width: 30, height: 25 } };
 const date = { ...time, kind: 'date', fontSize: '25.92px', color: 'rgb(3, 4, 0)', box: { left: 120, top: 168, width: 100, height: 26 } };
 
 test('the skin signature is stable, readable and changes with every visible skin input', () => {
diff --git a/frontend/src/features/startupSnapshot/useStartupSnapshot.js b/frontend/src/features/startupSnapshot/useStartupSnapshot.js
index 24a49cb..21252b9 100644
--- a/frontend/src/features/startupSnapshot/useStartupSnapshot.js
+++ b/frontend/src/features/startupSnapshot/useStartupSnapshot.js
@@ -16,13 +16,17 @@ const storage = () => { try { return window.localStorage; } catch { return null;
 const readStored = () => { try { return storage()?.getItem(SNAPSHOT_SKIN_KEY) || null; } catch { return null; } };
 const writeStored = value => {
   try { if (value) storage()?.setItem(SNAPSHOT_SKIN_KEY, value); else storage()?.removeItem(SNAPSHOT_SKIN_KEY); } catch { /* best effort */ }
 };
 
 let inFlight = false;
+let themeGeneration = 0;
 let sessionSkin = null;
+// Invalidate JS work before clearing the native owner. A capture waiting for frames
+// must never submit an old-theme plate after the clear request completes.
+export function invalidateThemeCapture() { themeGeneration++; sessionSkin = null; writeStored(null); }
 
 // The stored picture is only compared, cleared or captured against SETTLED Home content (device status and Home notice loaded).
 export const SETTLE_WAIT_MS = 800;
 let homeSettledNow = false;
 let resolveSettled = () => {};
 let settledPromise = null;
@@ -50,12 +54,13 @@ export function currentSkin(root) {
     appearance: d.appearance, font: d.font, keyboardColor: d.keyboardColor, nativeDisplay: d.nativeDisplay,
     cornerStyle: root.getAttribute('style') || '',
     wordmark: root.querySelector('.nokia-wordmark')?.getAttribute('aria-label') || '',
     lcdContent: lcdContentKey(restingLcdText(root)),
     width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio,
     corners: cornerRadii(),
+    themeRevision: d.themeRevision, wallpaper: d.miniscreenTheme, iconSet: d.iconSet, iconColor: d.iconColor,
   });
 }
 
 /** @font-face rules of same-origin sheets, with their source resolved to an app path. */
 export function fontFaces() {
   const faces = [];
@@ -118,83 +123,88 @@ function clearIfStale(skin) {
     sessionSkin = null;
     updateStartupSnapshot({ mode: 'clear' });
   }
 }
 
 async function capture(root, lcd, skin) {
+  const generation = themeGeneration;
   const { texts, battery } = measure(lcd);
   const payload = buildCapturePayload({ skin, texts, battery, dpr: window.devicePixelRatio });
   if (!payload) return;
   inFlight = true;
   root.setAttribute(PLATE_ATTRIBUTE, '');
   const restore = setTimeout(() => root.removeAttribute(PLATE_ATTRIBUTE), PLATE_MAX_MS);
   try {
     await frames(3);
+    if (generation !== themeGeneration || currentSkin(root) !== skin || root.querySelector('.lcd-screen.lcd-home') !== lcd) return;
     const outcome = await updateStartupSnapshot(payload);
-    if (outcome === 'copied' || outcome === 'current') { sessionSkin = skin; writeStored(skin); }
+    if (generation === themeGeneration && (outcome === 'copied' || outcome === 'current')) { sessionSkin = skin; writeStored(skin); }
   } finally {
     clearTimeout(restore);
     root.removeAttribute(PLATE_ATTRIBUTE);
     inFlight = false;
   }
 }
 
 /** Under the startup picture the user cannot see the page, so the plate can be taken without any visible change. */
 export async function captureCovered({ waitForSettle = true } = {}) {
+  const generation = themeGeneration;
   if (inFlight) return false;
   const root = document.querySelector('.nokia-launcher');
   const lcd = root?.querySelector('.lcd-screen.lcd-home');
-  if (!root || !lcd || root.dataset.guide) return false;
+  if (!root || !lcd || root.dataset.guide || root.dataset.themeReady === 'false' || root.dataset.themePreview === 'true') return false;
   if (!homeSettledNow) {
     if (!waitForSettle) return false;
     let timer;
     await Promise.race([settledPromise, new Promise(resolve => { timer = setTimeout(resolve, SETTLE_WAIT_MS); })]);
     clearTimeout(timer);
     if (!homeSettledNow || inFlight) return false;
   }
   const skin = currentSkin(root);
   inFlight = true;
   try {
     const status = await updateStartupSnapshot({ mode: 'status', skin });
+    if (generation !== themeGeneration) return false;
     if (status === 'covered-current') { sessionSkin = skin; writeStored(skin); return false; }
     if (status !== 'covered-stale') return false;
     const { texts, battery } = measure(lcd);
     const payload = buildCapturePayload({ skin, texts, battery, dpr: window.devicePixelRatio });
     if (!payload) return false;
     root.setAttribute(PLATE_ATTRIBUTE, '');
     try {
       await frames(3);
+      if (generation !== themeGeneration || currentSkin(root) !== skin || root.querySelector('.lcd-screen.lcd-home') !== lcd) return false;
       const outcome = await updateStartupSnapshot({ ...payload, source: 'webview' });
-      if (outcome === 'copied') { sessionSkin = skin; writeStored(skin); return true; }
+      if (generation === themeGeneration && outcome === 'copied') { sessionSkin = skin; writeStored(skin); return true; }
       return false;
     } finally { root.removeAttribute(PLATE_ATTRIBUTE); }
   } finally { inFlight = false; }
 }
 
-export default function useStartupSnapshot(onHome, skinKey, homeSettled) {
+export default function useStartupSnapshot(onHome, skinKey, homeSettled, themePreview = false) {
   useEffect(() => {
     if (homeSettled === true && !homeSettledNow) { homeSettledNow = true; resolveSettled(); }
   }, [homeSettled]);
 
   useEffect(() => {
-    if (!isNativeLauncher() || homeSettled !== true) return;
+    if (themePreview || !isNativeLauncher() || homeSettled !== true) return;
     clearIfStale(currentSkin(document.querySelector('.nokia-launcher')));
-  }, [skinKey, homeSettled]);
+  }, [skinKey, homeSettled, themePreview]);
 
   useEffect(() => {
-    if (!onHome || !isNativeLauncher() || homeSettled !== true) return undefined;
+    if (themePreview || !onHome || !isNativeLauncher() || homeSettled !== true) return undefined;
     clearIfStale(currentSkin(document.querySelector('.nokia-launcher')));
     const timer = setTimeout(() => {
       if (inFlight || document.visibilityState !== 'visible') return;
       const root = document.querySelector('.nokia-launcher');
       const lcd = root?.querySelector('.lcd-screen.lcd-home');
-      if (!root || !lcd || root.dataset.guide || root.querySelector('[data-pressed="true"]')) return;
+      if (!root || !lcd || root.dataset.guide || root.dataset.themeReady === 'false' || root.dataset.themePreview === 'true' || root.querySelector('[data-pressed="true"]')) return;
       const skin = currentSkin(root);
       if (!skin || skin === sessionSkin) return;
       capture(root, lcd, skin).catch(() => {});
     }, SNAPSHOT_SETTLE_MS);
     return () => clearTimeout(timer);
-  }, [onHome, skinKey, homeSettled]);
+  }, [onHome, skinKey, homeSettled, themePreview]);
 }
 
 /** Test-only reset of the per-session memo. */
 export function resetStartupSnapshotSession() { inFlight = false; sessionSkin = null; resetSettled(); }
diff --git a/frontend/src/features/startupSnapshot/useStartupSnapshot.test.jsx b/frontend/src/features/startupSnapshot/useStartupSnapshot.test.jsx
index eda39e7..f69a268 100644
--- a/frontend/src/features/startupSnapshot/useStartupSnapshot.test.jsx
+++ b/frontend/src/features/startupSnapshot/useStartupSnapshot.test.jsx
@@ -1,9 +1,9 @@
 import { act } from 'react';
 import { createRoot } from 'react-dom/client';
-import useStartupSnapshot, { captureCovered, currentSkin, resetStartupSnapshotSession, SNAPSHOT_SETTLE_MS, SNAPSHOT_SKIN_KEY } from './useStartupSnapshot';
+import useStartupSnapshot, { captureCovered, currentSkin, resetStartupSnapshotSession, SNAPSHOT_SETTLE_MS, SNAPSHOT_SKIN_KEY, invalidateThemeCapture } from './useStartupSnapshot';
 import { buildCapturePayload } from './snapshotPayload';
 import { updateStartupSnapshot } from '@/lib/launcherApps';
 
 jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => true, updateStartupSnapshot: jest.fn() }));
 jest.mock('./snapshotPayload', () => ({ ...jest.requireActual('./snapshotPayload'), buildCapturePayload: jest.fn() }));
 global.IS_REACT_ACT_ENVIRONMENT = true;
@@ -58,12 +58,21 @@ test('leaving Home before it settles captures nothing', async () => {
   await render(true);
   await act(async () => { jest.advanceTimersByTime(SNAPSHOT_SETTLE_MS - 1); });
   await render(false);
   await settle();
   expect(updateStartupSnapshot).not.toHaveBeenCalled();
 });
+test('a theme change cancels a plate waiting for animation frames before native submission', async () => {
+  await render(true);
+  await act(async () => { jest.advanceTimersByTime(SNAPSHOT_SETTLE_MS); });
+  invalidateThemeCapture();
+  for(let i=0;i<5;i++) await act(async()=>{jest.advanceTimersByTime(20);});
+  expect(updateStartupSnapshot).not.toHaveBeenCalled();
+  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
+  expect(localStorage.getItem(SNAPSHOT_SKIN_KEY)).toBeNull();
+});
 
 test('never captures during the guide, while a key is pressed, or off the resting Home screen', async () => {
   frame.dataset.guide = 'welcome';
   await render(true); await settle();
   delete frame.dataset.guide;
   const pressed = document.createElement('button'); pressed.setAttribute('data-pressed', 'true'); frame.append(pressed);
diff --git a/frontend/src/lib/launcherApps.js b/frontend/src/lib/launcherApps.js
index 51e45fa..83be075 100644
--- a/frontend/src/lib/launcherApps.js
+++ b/frontend/src/lib/launcherApps.js
@@ -706,12 +706,27 @@ export const updateStartupSnapshot = async payload => {
   const launcherApps = getLauncherAppsPlugin();
   if (!launcherApps?.updateStartupSnapshot) return null;
   try { return (await launcherApps.updateStartupSnapshot(payload))?.outcome ?? null; }
   catch (_e) { return null; }
 };
 
+export const pickMiniscreenPhoto = async () => {
+  const launcherApps = getLauncherAppsPlugin();
+  return launcherApps?.pickMiniscreenPhoto
+    ? launcherApps.pickMiniscreenPhoto()
+    : { cancelled: true };
+};
+
+export const invalidateMiniscreenSnapshot = async () => {
+  const launcherApps = getLauncherAppsPlugin();
+  if (!launcherApps) return { cleared: true };
+  const result = await launcherApps.invalidateMiniscreenSnapshot();
+  if (result?.cleared !== true) throw new Error('snapshot_clear_failed');
+  return result;
+};
+
 export const isDefaultLauncher = async () => {
   const launcherApps = getLauncherAppsPlugin();
   if (!launcherApps?.isDefaultLauncher) {
     return { isDefault: false };
   }
   try {


## NEW android/app/src/main/java/com/nokialauncher/themes/MiniscreenPhotoImport.java
`
package com.nokialauncher.themes;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.exifinterface.media.ExifInterface;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;

/**
 * One system picker and one decode per Home bridge. The system picker pauses Home normally.
 * Destroy invalidates the call and interrupts the worker. JavaScript owns the committed crop.
 */
public final class MiniscreenPhotoImport {
    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PluginCall pending;
    private CancellationSignal readSignal;

    public MiniscreenPhotoImport(Context context) {
        app = context.getApplicationContext();
    }

    public void pick(PluginCall call, java.util.function.Consumer<Intent> launch) {
        if (pending != null) {
            call.reject("photo_import_busy");
            return;
        }
        pending = call;
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            launch.accept(picker);
        } catch (RuntimeException unavailable) {
            pending = null;
            call.reject("photo_picker_unavailable");
        }
    }

    public void onResult(PluginCall call, ActivityResult result, BooleanSupplier allowed) {
        if (call == null || pending != call || readSignal != null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            finish(call, cancelled(), null);
            return;
        }
        Intent resultData = result.getData();
        Uri uri = resultData == null ? null : resultData.getData();
        if (uri == null || !"content".equals(uri.getScheme()) || !allowed.getAsBoolean()) {
            finish(call, null, "photo_import_unavailable");
            return;
        }
        CancellationSignal signal = new CancellationSignal();
        readSignal = signal;
        worker.execute(() -> {
            JSObject imported = null;
            try {
                imported = normalize(uri, signal);
            } catch (IOException | RuntimeException | OutOfMemoryError invalid) {
                // Provider and decoder errors may include photo names or paths.
            }
            JSObject photo = imported;
            main.post(() -> {
                if (pending != call) return;
                if (photo == null || !allowed.getAsBoolean()) {
                    finish(call, null, "photo_import_failed");
                } else {
                    finish(call, photo, null);
                }
            });
        });
    }

    public void destroy() {
        CancellationSignal signal = readSignal;
        finish(pending, null, "plugin_destroyed");
        worker.shutdownNow();
        if (signal != null) {
            // Content-provider cancellation and a pipe close can call into provider I/O.
            // Keep both off the Activity teardown path.
            new Thread(signal::cancel, "nokia-photo-cancel").start();
        }
    }

    private void finish(PluginCall call, JSObject result, String error) {
        if (call == null || pending != call) return;
        pending = null;
        readSignal = null;
        if (error == null) call.resolve(result);
        else call.reject(error);
    }

    private static JSObject cancelled() {
        JSObject result = new JSObject();
        result.put("cancelled", true);
        return result;
    }

    private JSObject normalize(Uri uri, CancellationSignal signal) throws IOException {
        File source = File.createTempFile("miniscreen-source-", ".tmp", app.getCacheDir());
        try {
            try (AssetFileDescriptor asset = app.getContentResolver().openAssetFileDescriptor(uri, "r", signal)) {
                if (asset == null || asset.getLength() > PhotoImportLimits.MAX_SOURCE_BYTES) {
                    throw new IOException("photo_source_limit");
                }
                try (InputStream input = asset.createInputStream(); FileOutputStream output = new FileOutputStream(source)) {
                    signal.setOnCancelListener(() -> {
                        try { input.close(); } catch (IOException ignored) {}
                    });
                    try {
                        signal.throwIfCanceled();
                        PhotoImportLimits.copy(input, output, PhotoImportLimits.MAX_SOURCE_BYTES);
                    } finally {
                        signal.setOnCancelListener(null);
                    }
                }
            }
            signal.throwIfCanceled();
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(source.getPath(), bounds);
            if (!PhotoImportLimits.validDimensions(bounds.outWidth, bounds.outHeight)) {
                throw new IOException("photo_dimensions");
            }
            BitmapFactory.Options decode = new BitmapFactory.Options();
            decode.inSampleSize = PhotoImportLimits.sampleSize(bounds.outWidth, bounds.outHeight);
            Bitmap sampled = BitmapFactory.decodeFile(source.getPath(), decode);
            if (sampled == null) throw new IOException("photo_decode_failed");
            try {
                return encode(sampled, orientation(source), signal);
            } finally {
                sampled.recycle();
            }
        } finally {
            source.delete();
        }
    }

    private static Matrix orientation(File source) {
        Matrix result = new Matrix();
        try {
            ExifInterface exif = new ExifInterface(source);
            if (exif.isFlipped()) result.setScale(-1, 1);
            result.postRotate(exif.getRotationDegrees());
        } catch (IOException | RuntimeException unsupported) {
            result.reset();
        }
        return result;
    }

    private JSObject encode(Bitmap sampled, Matrix transform, CancellationSignal signal) throws IOException {
        File jpeg = File.createTempFile("miniscreen-preview-", ".jpg", app.getCacheDir());
        try {
            int longest = Math.max(sampled.getWidth(), sampled.getHeight());
            float scale = Math.min(1f, (float) PhotoImportLimits.MAX_EDGE / longest);
            transform.postScale(scale, scale);
            for (int sizeAttempt = 0; sizeAttempt < 4; sizeAttempt++) {
                signal.throwIfCanceled();
                Bitmap preview = Bitmap.createBitmap(sampled, 0, 0, sampled.getWidth(), sampled.getHeight(), transform, true);
                try {
                    for (int quality : new int[]{90, 76, 62, 48}) {
                        signal.throwIfCanceled();
                        try (FileOutputStream output = new FileOutputStream(jpeg)) {
                            if (!preview.compress(Bitmap.CompressFormat.JPEG, quality, output)) {
                                throw new IOException("photo_encode_failed");
                            }
                        }
                        if (PhotoImportLimits.fitsDataUrl(jpeg.length())) return export(jpeg);
                    }
                } finally {
                    if (preview != sampled) preview.recycle();
                }
                transform.postScale(0.75f, 0.75f);
            }
            throw new IOException("photo_result_limit");
        } finally {
            jpeg.delete();
        }
    }

    private static JSObject export(File jpeg) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream((int) jpeg.length());
        try (FileInputStream input = new FileInputStream(jpeg)) {
            PhotoImportLimits.copy(input, bytes, (int) jpeg.length());
        }
        JSObject result = new JSObject();
        result.put("cancelled", false);
        result.put("dataUrl", PhotoImportLimits.DATA_URL_PREFIX + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        result.put("revision", UUID.randomUUID().toString());
        return result;
    }
}

`

## NEW android/app/src/main/java/com/nokialauncher/themes/PhotoImportLimits.java
`
package com.nokialauncher.themes;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

final class PhotoImportLimits {
    static final int MAX_SOURCE_BYTES = 12 * 1024 * 1024;
    static final int MAX_EDGE = 1024;
    static final String DATA_URL_PREFIX = "data:image/jpeg;base64,";
    private static final int MAX_ENCODED_JPEG_BYTES = (400 * 1024 - DATA_URL_PREFIX.length()) / 4 * 3;

    private PhotoImportLimits() {}

    static boolean validDimensions(int width, int height) {
        return width > 0 && height > 0 && (long) width * height <= 24_000_000;
    }

    static int sampleSize(int width, int height) {
        int longest = Math.max(width, height);
        int sample = 1;
        while (longest / (sample * 2) >= MAX_EDGE) sample *= 2;
        return sample;
    }

    static void copy(InputStream input, OutputStream output, int maxBytes) throws IOException {
        byte[] buffer = new byte[8192];
        int total = 0;
        for (int count; (count = input.read(buffer, 0, Math.min(buffer.length, maxBytes - total + 1))) != -1; ) {
            if (Thread.currentThread().isInterrupted() || count > maxBytes - total) {
                throw new IOException("photo_source_limit");
            }
            output.write(buffer, 0, count);
            total += count;
        }
    }

    static boolean fitsDataUrl(long bytes) {
        return bytes > 0 && bytes <= MAX_ENCODED_JPEG_BYTES;
    }
}

`

## NEW android/app/src/test/java/com/nokialauncher/themes/PhotoImportLimitsTest.java
`
package com.nokialauncher.themes;

import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import static org.junit.Assert.*;

public class PhotoImportLimitsTest {
    @Test public void dimensionsRejectUnknownAndOversizedSourcesWithoutOverflow() {
        assertTrue(PhotoImportLimits.validDimensions(6000, 4000));
        assertFalse(PhotoImportLimits.validDimensions(6001, 4000));
        assertFalse(PhotoImportLimits.validDimensions(Integer.MAX_VALUE, Integer.MAX_VALUE));
        assertFalse(PhotoImportLimits.validDimensions(0, 12));
        assertFalse(PhotoImportLimits.validDimensions(12, -1));
    }

    @Test public void subsamplingRetainsDetailWithBoundedDecode() {
        assertEquals(1, PhotoImportLimits.sampleSize(1024, 640));
        assertEquals(4, PhotoImportLimits.sampleSize(6000, 4000));
        assertEquals(2, PhotoImportLimits.sampleSize(2048, 100));
    }

    @Test public void streamedLimitHandlesExactBoundaryAndRejectsExcess() throws IOException {
        ByteArrayOutputStream copy = new ByteArrayOutputStream();
        PhotoImportLimits.copy(new ByteArrayInputStream(new byte[7]), copy, 7);
        assertEquals(7, copy.size());
        copy.reset();
        assertThrows(IOException.class, () -> PhotoImportLimits.copy(
                new ByteArrayInputStream(new byte[8]), copy, 7));
        assertTrue(copy.size() <= 7);
    }

    @Test public void base64EnvelopeIsIncludedInLimit() {
        assertTrue(PhotoImportLimits.fitsDataUrl(307182));
        assertFalse(PhotoImportLimits.fitsDataUrl(307183));
    }
}

`

## NEW src/features/customization/ThemeFeature.jsx
`
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import catalog from './themeCatalog.json';
import { useMiniscreenTheme, assetUrl } from './ThemeProvider';
import { ICON_SETS, cropRect } from './themeState';
import { importPhotoFile, loadPhoto, renderPhotoCrop } from './photoImport';
import { isNativeLauncher, pickMiniscreenPhoto } from '@/lib/launcherApps';
import { ThemeIcon, IconThemeContext } from './icons/ThemeIcon';
import './miniscreenTheme.css';
import { Phone, MessageSquare, Camera } from 'lucide-react';

const GROUPS = [['default','Default'],['nokia','Nokia classics'],['nature','Nature'],['custom','My photo']];
const ICON_LABELS = { default: 'Current icons', classic: 'Classic monochrome', s40: 'Series 40 inspired', s60: 'Symbian S60 inspired' };
const ThemeFeature = forwardRef(({ onExit, mode = 'wallpaper' }, ref) => {
  const { committed, preview, cancelPreview, apply } = useMiniscreenTheme();
  const [choice, setChoice] = useState(committed), [group, setGroup] = useState('default'), [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [crop, setCrop] = useState(null), [position, setPosition] = useState({ x: 50, y: 50, zoom: 1 });
  const picker = useRef(null), screen = useRef(null), cropCanvas = useRef(null), alive = useRef(true), working = useRef(false);
  const icons = mode === 'icons';
  const items = icons ? ICON_SETS.map(id => ({ id, label: ICON_LABELS[id] }))
    : group === 'default' ? [{ id: 'default', label: 'Original LCD' }]
    : group === 'custom' ? (choice.customImage ? [{ id: 'custom', label: 'My photo', src: choice.customImage, foreground:choice.customForeground }] : [])
    : catalog.filter(item => item.group === group);
  useEffect(() => { alive.current = true; return () => { alive.current = false; cancelPreview(); }; }, [cancelPreview]);
  useEffect(() => {
    screen.current?.querySelector('[data-theme-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  useEffect(() => {
    if (!crop || !cropCanvas.current) return;
    const canvas = cropCanvas.current, rect = cropRect(crop.image.naturalWidth, crop.image.naturalHeight, crop.ratio, position.zoom, position.x, position.y);
    canvas.width = 280; canvas.height = Math.round(280 / crop.ratio);
    canvas.getContext('2d').drawImage(crop.image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  }, [crop, position]);
  const choose = item => {
    if (working.current) return;
    const next = icons ? { ...choice, iconSet: item.id } : { ...choice, wallpaperId: item.id, foreground: item.foreground || choice.foreground };
    setChoice(next); preview(next); setMessage('Preview · Apply to keep'); setError('');
  };
  const exit = () => { if (!working.current) { cancelPreview(); onExit(); } };
  const commit = async () => {
    if (working.current) return;
    working.current = true; setBusy(true); setError('');
    try {
      if (!await apply(choice)) throw Error('Could not save the theme. Your previous theme is still saved.');
      if (alive.current) setMessage('Applied');
    } catch (e) { if (alive.current) setError(e.message || 'Could not save the theme.'); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };
  const openCrop = async src => {
    const image = await loadPhoto(src);
    if (!alive.current) return;
    const box = screen.current?.getBoundingClientRect();
    setCrop({ image, ratio: box?.width > 0 && box?.height > 0 ? box.width / box.height : 1.15 });
    setPosition({ x:50, y:50, zoom:1 }); setError('');
  };
  const importFile = async file => {
    if (!file || working.current) return;
    working.current = true; setBusy(true);
    try { await openCrop(await importPhotoFile(file)); }
    catch (e) { if (alive.current) setError(e.message); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };
  const pick = async () => {
    if (working.current) return;
    if (!isNativeLauncher()) { picker.current?.click(); return; }
    working.current = true; setBusy(true); setError('');
    try { const result = await pickMiniscreenPhoto(); if (!result.cancelled && result.dataUrl) await openCrop(result.dataUrl); }
    catch (e) { if (alive.current) setError(e.message || 'The photo picker could not open.'); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };
  const acceptCrop = () => {
    try {
      const result = renderPhotoCrop(crop.image, { ratio: crop.ratio, ...position });
      const next = { ...choice, wallpaperId: 'custom', customImage: result.dataUrl, foreground: result.foreground, customForeground: result.foreground };
      setChoice(next); preview(next); setCrop(null); setGroup('custom'); setSelected(0); setMessage('Photo preview · Apply to keep');
    } catch (e) { setError(e.message); }
  };
  const changeGroup = id => { if (!working.current) { setGroup(id); setSelected(0); } };
  const toggleColor = () => { if (working.current) return; const next={...choice,colorMode:choice.colorMode==='auto'?'original':'auto'};setChoice(next);preview(next); };
  useImperativeHandle(ref, () => ({ handleKey(key) {
    if (working.current) return true;
    if (['BACK','SOFT_RIGHT','HASH'].includes(key)) { if (crop) setCrop(null); else exit(); return true; }
    if (crop) {
      if (['SELECT','SOFT_CENTER','SEND','GREEN','5'].includes(key)) { acceptCrop(); return true; }
      const movement = { UP:['y',-5], '2':['y',-5], DOWN:['y',5], '8':['y',5], LEFT:['x',-5], '4':['x',-5], RIGHT:['x',5], '6':['x',5] }[key];
      if (movement) { setPosition(p => ({ ...p, [movement[0]]: Math.max(0,Math.min(100,p[movement[0]]+movement[1])) })); return true; }
      if (key === 'STAR' || key === '*') { setPosition(p => ({ ...p, zoom: p.zoom >= 3 ? 1 : p.zoom + .25 })); return true; }
      return true;
    }
    if (key === 'SOFT_LEFT' || key === 'DELETE') { if(icons) toggleColor(); else changeGroup(GROUPS[(GROUPS.findIndex(([id]) => id === group)+1)%GROUPS.length][0]); return true; }
    if (!icons && (key === 'STAR' || key === '*')) { setGroup('custom'); setSelected(0); pick(); return true; }
    if (['UP','DOWN','LEFT','RIGHT','2','4','6','8'].includes(key)) {
      if (!items.length) return true;
      const step = ['UP','LEFT','2','4'].includes(key) ? -1 : 1, next = (selected + step + items.length) % items.length;
      setSelected(next); choose(items[next]); return true;
    }
    if (['SELECT','SOFT_CENTER','SEND','GREEN','5'].includes(key)) { if (group === 'custom' && !items.length && !icons) pick(); else commit(); return true; }
    return false;
  }}));
  return <section ref={screen} className="lcd-screen theme-screen" data-testid={icons ? 'screen-icon-style' : 'screen-miniscreen-theme'}>
    <header className="theme-header"><h2>{crop ? 'Position photo' : icons ? 'Icon style' : 'Miniscreen theme'}</h2><small>{crop ? 'Move · Zoom · Use crop' : icons ? 'Mix with any wallpaper' : 'Preview before applying'}</small></header>
    {!icons && !crop && <nav className="theme-tabs" aria-label="Wallpaper collections">{GROUPS.map(([id,label]) => <button key={id} type="button" disabled={busy} data-theme-group={id} aria-pressed={group===id} onClick={() => changeGroup(id)}>{label}</button>)}</nav>}
    <div className="theme-body">
      {crop ? <div className="theme-crop"><canvas ref={cropCanvas} aria-label="Cropped photo preview" />{[['x','Horizontal',0,100,1],['y','Vertical',0,100,1],['zoom','Zoom',1,3,.05]].map(([id,label,min,max,step]) => <label key={id}>{label}<input type="range" min={min} max={max} step={step} value={position[id]} onChange={e=>setPosition(p=>({...p,[id]:Number(e.target.value)}))}/></label>)}</div>
      : <>
        {!icons && group === 'custom' && <button type="button" className="theme-import" disabled={busy} onClick={pick}>Choose photo from phone</button>}
        <div className={`theme-grid ${icons ? 'theme-grid--icons' : ''}`} role="group" aria-label={icons ? 'Icon styles' : 'Wallpapers'}>
          {items.map((item,index) => <button key={item.id} type="button" disabled={busy} data-icon-set={icons ? item.id : undefined} data-wallpaper-id={icons ? undefined : item.id} data-theme-selected={selected===index ? 'true' : undefined} aria-pressed={(icons ? choice.iconSet : choice.wallpaperId)===item.id} className="theme-tile" onClick={()=>{if(!working.current){setSelected(index);choose(item);}}}>
            {icons ? <IconThemeContext.Provider value={{iconSet:item.id,colorMode:choice.colorMode}}><span className={`theme-icon-sample theme-icon-sample--${item.id}`} aria-hidden="true"><ThemeIcon semantic="phone" fallback={<Phone/>}/><ThemeIcon semantic="messages" fallback={<MessageSquare/>}/><ThemeIcon semantic="camera" fallback={<Camera/>}/></span></IconThemeContext.Provider>
            : item.id === 'default' ? <span className="theme-default-preview" aria-hidden="true">12:00</span> : <img src={item.id === 'custom' ? item.src : assetUrl(item.thumbnail || item.src)} loading="lazy" decoding="async" alt=""/>}
            <span>{item.label}</span>{item.sourceUrl && <small>{item.provenanceLabel || (item.group === 'nokia' ? 'Nokia collection' : 'Nature')}</small>}
          </button>)}
        </div>
        {!items.length && group !== 'custom' && <p>No wallpapers available in this collection.</p>}
        {icons && <fieldset className="theme-color-mode" disabled={busy}><legend>Icon color</legend>{[['auto','Auto contrast'],['original','Original colors']].map(([id,label])=><label key={id}><input type="radio" name="theme-color" checked={choice.colorMode===id} onChange={()=>{if(!working.current){const next={...choice,colorMode:id};setChoice(next);preview(next);}}}/>{label}</label>)}</fieldset>}
        {icons && <p className="theme-note">Matching apps use the selected style. Other apps keep their current icons.</p>}
        {!icons && group==='custom' && <p className="theme-note">Press * to choose or replace your photo.</p>}
      </>}
      <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Import wallpaper photo" onChange={e=>{const file=e.target.files?.[0];e.target.value='';importFile(file);}}/>
    </div>
    {error ? <p className="theme-feedback" role="alert">{error}</p> : <p className="theme-feedback" role="status">{busy ? 'Preparing…' : message}</p>}
    <footer className="lcd-list-softkeys"><button type="button" disabled={busy} onClick={()=>crop?setCrop(null):icons?toggleColor():changeGroup(GROUPS[(GROUPS.findIndex(([id])=>id===group)+1)%GROUPS.length][0])}>{crop ? 'Cancel crop' : icons ? 'Color' : 'Collection'}</button><button type="button" data-testid="theme-apply" disabled={busy} onClick={crop?acceptCrop:commit}>{crop?'Use crop':busy?'Saving…':'Apply'}</button><button type="button" disabled={busy} onClick={exit}>Back</button></footer>
  </section>;
});
export default ThemeFeature;

`

## NEW src/features/customization/ThemeFeature.test.jsx
`
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import ThemeFeature from './ThemeFeature';
import { ThemeContext } from './ThemeProvider';
import { DEFAULT_THEME } from './themeState';
jest.mock('./themeCatalog.json', () => [{ id: 'nokia-test', label: 'Classic blue', group: 'nokia', src: '/themes/test.webp', thumbnail: '/themes/test.webp', foreground: '#ffffff' }], { virtual: true });
jest.mock('./icons/ThemeIcon', () => ({ IconThemeContext: require('react').createContext({}), ThemeIcon: () => null }), { virtual: true });
jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => false, pickMiniscreenPhoto: jest.fn(), invalidateMiniscreenSnapshot: jest.fn() }));
let root, container;
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });
function mount(props = {}, overrides = {}) {
  const value = { theme: DEFAULT_THEME, committed: DEFAULT_THEME, preview: jest.fn(), cancelPreview: jest.fn(), apply: jest.fn(async () => true), ...overrides };
  const onExit = jest.fn(), ref = createRef();
  act(() => root.render(<ThemeContext.Provider value={value}><ThemeFeature ref={ref} onExit={onExit} {...props} /></ThemeContext.Provider>));
  return { value, onExit, ref };
}
test('wallpaper preview is discarded by Back; Apply commits the selected wallpaper', async () => {
  const { value, ref, onExit } = mount();
  act(() => container.querySelector('[data-theme-group="nokia"]').click());
  act(() => container.querySelector('[data-wallpaper-id="nokia-test"]').click());
  expect(value.preview).toHaveBeenCalledWith(expect.objectContaining({ wallpaperId: 'nokia-test' }));
  await act(async () => { container.querySelector('[data-testid="theme-apply"]').click(); });
  expect(value.apply).toHaveBeenCalledWith(expect.objectContaining({ wallpaperId: 'nokia-test' }));
  act(() => ref.current.handleKey('BACK'));
  expect(value.cancelPreview).toHaveBeenCalled(); expect(onExit).toHaveBeenCalled();
});
test('icon reset leaves the wallpaper choice intact and keyboard Apply works', async () => {
  const { value, ref } = mount({ mode: 'icons' }, { committed: { ...DEFAULT_THEME, wallpaperId: 'nokia-test', iconSet: 's60' } });
  act(() => container.querySelector('[data-icon-set="default"]').click());
  await act(async () => { ref.current.handleKey('SELECT'); });
  expect(value.apply).toHaveBeenCalledWith(expect.objectContaining({ wallpaperId: 'nokia-test', iconSet: 'default' }));
});
test('failed persistence reports an error without exiting or claiming it was applied', async () => {
  const { onExit } = mount({}, { apply: jest.fn(async () => false) });
  await act(async () => { container.querySelector('[data-testid="theme-apply"]').click(); });
  expect(container.querySelector('[role="alert"]').textContent).toMatch(/save/i);
  expect(onExit).not.toHaveBeenCalled();
});
test('physical Soft Left DELETE reaches collections and icon color mode', () => {
  const {ref} = mount();
  act(()=>ref.current.handleKey('DELETE'));
  expect(container.querySelector('[data-theme-group="nokia"]').getAttribute('aria-pressed')).toBe('true');
  const icons = mount({mode:'icons'});
  act(()=>icons.ref.current.handleKey('DELETE'));
  expect(icons.value.preview).toHaveBeenCalledWith(expect.objectContaining({colorMode:'original'}));
});
test('choices cannot change during an in-flight Apply', async () => {
  let done;const applying=jest.fn(()=>new Promise(resolve=>{done=resolve;}));
  const {value}=mount({mode:'icons'},{apply:applying});
  act(()=>container.querySelector('[data-testid="theme-apply"]').click());
  expect(container.querySelector('[data-icon-set="s60"]').disabled).toBe(true);
  act(()=>container.querySelector('[data-icon-set="s60"]').click());
  expect(value.preview).not.toHaveBeenCalled();
  await act(async()=>done(true));
});

`

## NEW src/features/customization/ThemeProvider.jsx
`
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import catalog from './themeCatalog.json';
import { DEFAULT_THEME, normalizeTheme, themePalette } from './themeState';
import { loadTheme, saveTheme } from './themeStorage';
import { IconThemeContext } from './icons/ThemeIcon';
import { invalidateMiniscreenSnapshot } from '@/lib/launcherApps';
import { loadPhoto } from './photoImport';
import { invalidateThemeCapture } from '@/features/startupSnapshot/useStartupSnapshot';

export const assetUrl = src => `${process.env.PUBLIC_URL || ''}${src}`;
export const wallpaperFor = theme => theme.wallpaperId === 'custom' ? theme.customImage : catalog.find(item => item.id === theme.wallpaperId)?.src;
const empty = { theme: DEFAULT_THEME, committed: DEFAULT_THEME, previewing: false, ready: true, image: null, palette: themePalette('#000000'), preview: () => {}, cancelPreview: () => {}, apply: async () => false };
export const ThemeContext = createContext(empty);
export const useMiniscreenTheme = () => useContext(ThemeContext);
export default function ThemeProvider({ children }) {
  const [committed, setCommitted] = useState(() => {
    const stored = loadTheme();
    return stored.wallpaperId !== 'default' && !wallpaperFor(stored) ? normalizeTheme({ ...stored, wallpaperId: 'default' }) : stored;
  });
  const [draft, setDraft] = useState(null), [checkedSource, setCheckedSource] = useState(null), [loadedImage, setLoadedImage] = useState(null);
  const applying = useRef(false), alive = useRef(true);
  const operationGeneration = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const theme = draft || committed;
  const source = wallpaperFor(theme), image = source?.startsWith('/') ? assetUrl(source) : source;
  const ready = !image || checkedSource === image;
  const visibleImage = loadedImage === image ? loadedImage : null;
  useEffect(() => {
    let current = true;
    if (image) loadPhoto(image).then(() => { if (current) { setLoadedImage(image); setCheckedSource(image); } }).catch(() => {
      if (current) { setLoadedImage(null); setCheckedSource(image); }
    });
    return () => { current = false; };
  }, [image]);
  const preview = useCallback(next => setDraft(normalizeTheme(next)), []);
  const cancelPreview = useCallback(() => { operationGeneration.current++; setDraft(null); }, []);
  const apply = useCallback(async next => {
    if (applying.current) return false;
    applying.current = true;
    const generation = operationGeneration.current;
    try {
      const normalized = normalizeTheme({ ...next, revision: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}` });
      const src = wallpaperFor(normalized);
      if (normalized.wallpaperId !== 'default' && !src) throw Error('This wallpaper is unavailable.');
      if (src) await loadPhoto(src.startsWith('/') ? assetUrl(src) : src);
      if (!alive.current || generation !== operationGeneration.current) return false;
      // Do not persist a new theme while an old native Home plate can still be restored.
      invalidateThemeCapture();
      await invalidateMiniscreenSnapshot();
      if (!alive.current || generation !== operationGeneration.current || !saveTheme(normalized)) return false;
      setCommitted(normalized); setDraft(null); return true;
    } finally { applying.current = false; }
  }, []);
  const value = useMemo(() => ({ theme, committed, previewing: draft !== null, ready, image: visibleImage, palette: themePalette(theme.foreground), preview, cancelPreview, apply }),
    [theme, committed, draft, ready, visibleImage, preview, cancelPreview, apply]);
  const iconValue = useMemo(() => ({ iconSet: theme.iconSet, colorMode: theme.colorMode }), [theme.iconSet, theme.colorMode]);
  return <ThemeContext.Provider value={value}><IconThemeContext.Provider value={iconValue}>{children}</IconThemeContext.Provider></ThemeContext.Provider>;
}

`

## NEW src/features/customization/ThemeProvider.test.jsx
`
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ThemeProvider, { useMiniscreenTheme } from './ThemeProvider';
import { THEME_KEY } from './themeStorage';
import { invalidateMiniscreenSnapshot } from '@/lib/launcherApps';
import { loadPhoto } from './photoImport';
jest.mock('./themeCatalog.json', () => [{ id:'nokia-test',src:'/themes/test.webp' }], {virtual:true});
jest.mock('@/lib/launcherApps', () => ({ invalidateMiniscreenSnapshot: jest.fn(), updateStartupSnapshot:jest.fn(), isNativeLauncher:()=>false }));
jest.mock('./photoImport', () => ({ loadPhoto: jest.fn(async()=>({})) }));
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, host, api;
function Probe(){api=useMiniscreenTheme();return <span>{api.theme.wallpaperId}</span>;}
beforeEach(()=>{host=document.createElement('div');root=createRoot(host);localStorage.clear();loadPhoto.mockResolvedValue({});invalidateMiniscreenSnapshot.mockReset().mockResolvedValue({cleared:true});act(()=>root.render(<ThemeProvider><Probe/></ThemeProvider>));});
afterEach(()=>{act(()=>root.unmount());jest.restoreAllMocks();});
test('preview is temporary and cancellation restores committed theme',async()=>{
  await act(async()=>api.preview({...api.theme,wallpaperId:'nokia-test'}));
  expect(host.textContent).toBe('nokia-test');expect(localStorage.getItem(THEME_KEY)).toBeNull();
  act(()=>api.cancelPreview());expect(host.textContent).toBe('default');
});
test('native plate invalidation must finish before the theme is persisted',async()=>{
  let clear;invalidateMiniscreenSnapshot.mockImplementation(()=>new Promise(resolve=>{clear=resolve;}));
  let saving;act(()=>{saving=api.apply({...api.theme,iconSet:'s60'});});
  expect(localStorage.getItem(THEME_KEY)).toBeNull();expect(api.committed.iconSet).toBe('default');
  await act(async()=>{clear({cleared:true});expect(await saving).toBe(true);});
  expect(JSON.parse(localStorage.getItem(THEME_KEY)).iconSet).toBe('s60');
});
test('native clear or storage failure leaves the saved and committed theme intact',async()=>{
  invalidateMiniscreenSnapshot.mockRejectedValueOnce(Error('clear failed'));
  await act(async()=>{await expect(api.apply({...api.theme,iconSet:'s40'})).rejects.toThrow('clear failed');});
  expect(api.committed.iconSet).toBe('default');expect(localStorage.getItem(THEME_KEY)).toBeNull();
  jest.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});
  await act(async()=>{expect(await api.apply({...api.theme,iconSet:'classic'})).toBe(false);});
  expect(api.committed.iconSet).toBe('default');
});
test('leaving a preview while Apply waits prevents a late persistence commit',async()=>{
  let clear;invalidateMiniscreenSnapshot.mockImplementation(()=>new Promise(resolve=>{clear=resolve;}));
  let pending;act(()=>{pending=api.apply({...api.theme,iconSet:'s60'});api.cancelPreview();});
  await act(async()=>{clear({cleared:true});expect(await pending).toBe(false);});
  expect(localStorage.getItem(THEME_KEY)).toBeNull();expect(api.committed.iconSet).toBe('default');
});

`

## NEW src/features/customization/icons/ThemeIcon.jsx
`
import { createContext, useContext } from "react";
import { glyphs } from "./glyphs";
import { resolveIconSemantic } from "./iconSemantics";
import "./themeIcons.css";

export const IconThemeContext = createContext({ iconSet: "default", colorMode: "auto" });

const styles = {
  classic: { weight: 2, join: "miter" },
  s40: { weight: 1.85, join: "round", radius: 3 },
  s60: { weight: 1.65, join: "round", radius: 9 },
};

export function ThemeIcon({ semantic, packageName, fallback, children, className }) {
  const { iconSet, colorMode } = useContext(IconThemeContext);
  const style = Object.prototype.hasOwnProperty.call(styles, iconSet) ? styles[iconSet] : null;
  if (!style) return fallback ?? children ?? null;

  const name = resolveIconSemantic(semantic, packageName);
  const glyph = Object.prototype.hasOwnProperty.call(glyphs, name) ? glyphs[name] : null;
  if (!glyph) return fallback ?? children ?? null;

  const [path, color] = glyph;
  const colored = colorMode === "original" && style.radius;
  return (
    <svg className={className} width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"
      data-theme-icon={name} data-icon-set={iconSet}>
      {style.radius && (
        <rect x="1" y="1" width="22" height="22" rx={style.radius}
          fill={colored ? color : "none"} stroke={colored ? "#fff" : "currentColor"} strokeWidth="1" />
      )}
      <path d={path} fill="none" stroke={colored ? "#fff" : "currentColor"} strokeWidth={style.weight}
        strokeLinecap={iconSet === "classic" ? "square" : "round"} strokeLinejoin={style.join}
        transform={style.radius ? "translate(3.6 3.6) scale(.7)" : undefined} />
    </svg>
  );
}

`

## NEW src/features/customization/icons/ThemeIcon.test.jsx
`
import { act } from "react";
import { createRoot } from "react-dom/client";
import Screen from "@/components/Screen";
import { IconThemeContext, ThemeIcon } from "./ThemeIcon";

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

function render(iconSet, colorMode, content) {
  act(() => root.render(
    <IconThemeContext.Provider value={{ iconSet, colorMode }}>
      {content}
    </IconThemeContext.Provider>
  ));
}

test("default, unknown sets and non-exact packages keep the supplied fallback", () => {
  const fallback = <i>Original</i>;
  render("default", "auto", <ThemeIcon packageName="com.whatsapp" fallback={fallback} />);
  expect(container.innerHTML).toBe("<i>Original</i>");
  render("s40", "auto", <ThemeIcon packageName="com.whatsapp.copy" fallback={fallback} />);
  expect(container.innerHTML).toBe("<i>Original</i>");
  render("unknown", "auto", <ThemeIcon semantic="phone">{fallback}</ThemeIcon>);
  expect(container.innerHTML).toBe("<i>Original</i>");
});

test.each(["classic", "s40", "s60"])("%s resolves exact modern packages and launcher actions", iconSet => {
  render(iconSet, "auto", <>
    <ThemeIcon packageName="com.whatsapp" />
    <ThemeIcon packageName="com.instagram.android" />
    <ThemeIcon semantic="phone" />
  </>);
  const icons = [...container.querySelectorAll("svg")];
  expect(icons.map(icon => icon.dataset.themeIcon)).toEqual(["whatsapp", "instagram", "phone"]);
  expect(icons.every(icon => icon.dataset.iconSet === iconSet)).toBe(true);
  expect(container.innerHTML).toContain("currentColor");
  expect(container.innerHTML).not.toMatch(/#[\da-f]{3,8}\b/i);
});

test("original colors render an opaque backing for S40 and S60 artwork", () => {
  const icon = <ThemeIcon packageName="org.telegram.messenger" />;
  render("s40", "original", icon);
  const s40 = container.innerHTML;
  expect(container.querySelector("svg > rect").getAttribute("fill")).toMatch(/^#/);
  render("s60", "original", icon);
  expect(container.innerHTML.replaceAll("s60", "s40")).not.toBe(s40);
});

test("the drawer augments mapped rows only after selection and opens the original app object", () => {
  const app = { id: "wa", name: "Renamed", packageName: "com.whatsapp" };
  const unknown = { id: "unknown", name: "WhatsApp", packageName: "com.whatsapp.clone" };
  const onAppClick = jest.fn();
  const screen = <Screen currentView="menu" menuItems={[app, unknown]} selectedIndex={0}
    deviceStatus={{}} currentTime={new Date()} onAppClick={onAppClick} />;
  const row = id => container.querySelector(`[data-testid="app-list-item-${id}"]`);
  render("default", "auto", screen);
  expect(row("wa").querySelector("svg")).toBeNull();
  render("s40", "auto", screen);
  expect(row("wa").querySelector('[data-theme-icon="whatsapp"]')).not.toBeNull();
  expect(row("unknown").querySelector("svg")).toBeNull();
  act(() => row("wa").click());
  expect(onAppClick).toHaveBeenCalledWith(app);
});

test.each([
  ["settings", { id: "settings-phone-app", name: "Phone app" }, "phone"],
  ["pin-picker", { id: "pin-builtin-camera", pinEntry: { kind: "builtin", id: "camera" }, name: "Lens" }, "camera"],
  ["messages-picker", { id: "sms", packageName: "com.google.android.apps.messaging", name: "SMS" }, "messages"],
])("%s maps visible rows using their launcher action or exact package", (currentView, item, semantic) => {
  const screen = <Screen currentView={currentView} menuItems={[item]} selectedIndex={0}
    deviceStatus={{}} currentTime={new Date()} />;
  render("s60", "auto", screen);
  expect(container.querySelector(`.lcd-list-row [data-theme-icon="${semantic}"]`)).not.toBeNull();
});

test("Home pins resolve built-ins and installed apps without reinterpreting empty slots or generic fallback icons", async () => {
  const items = [
    { id: "slot-0", slot: 0, state: "builtin", entry: { id: "phone" } },
    { id: "slot-1", slot: 1, state: "app", app: { packageName: "com.whatsapp" } },
    { id: "slot-2", slot: 2, state: "empty", entry: { id: "phone" }, icon: { type: "generic", name: "plus" } },
    { id: "slot-3", slot: 3, state: "app", app: { packageName: "org.example.unknown" },
      icon: { type: "generic", name: "phone" } },
  ];
  const screen = <Screen currentView="home" menuItems={items} selectedIndex={0}
    deviceStatus={{}} currentTime={new Date()} />;
  await act(async () => render("s40", "auto", screen));
  expect([...container.querySelectorAll(".lcd-shortcut svg")].map(icon => icon.dataset.themeIcon))
    .toEqual(["phone", "whatsapp", undefined, undefined]);
});

`

## NEW src/features/customization/icons/glyphs.js
`
// Original vector illustrations designed for this launcher. S40 and S60 are era-inspired treatments.
export const glyphs = {
  phone: ["M5 3h4l2 5-2 2c1 2 3 4 5 5l2-2 5 2v4c-1 2-3 2-5 1C9 18 6 15 4 9 3 6 3 4 5 3Z", "#306643"],
  messages: ["M3 5h18v12H9l-5 4v-4H3V5Zm4 4h10M7 13h7", "#986019"],
  contacts: ["M5 3h15v18H5zM3 8h3m-3 8h3m4 1v-1c0-3 6-3 6 0v1m-1-7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z", "#885038"],
  camera: ["M3 7h5l2-3h4l2 3h5v12H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z", "#465472"],
  gallery: ["M3 4h18v16H3zM4 17l5-5 3 3 3-4 5 6m-4-9h1", "#3F6940"],
  browser: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z", "#266779"],
  music: ["M9 17V6l11-3v11M9 17c0 4-7 5-7 2s7-5 7-2Zm11-3c0 4-7 5-7 2s7-5 7-2ZM9 9l11-3", "#74457B"],
  settings: ["M9 3h6l1 3 3-1 3 5-2 2 2 2-3 5-3-1-1 3H9l-1-3-3 1-3-5 2-2-2-2 3-5 3 1zm6 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z", "#485A6D"],
  clock: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2", "#445681"],
  calendar: ["M3 6h18v15H3zM3 10h18M8 3v4m8-4v4m-9 7h2m3 0h2m3 0h1m-11 4h2m3 0h2", "#A04442"],
  calculator: ["M5 3h14v18H5zM8 6h8v4H8zM8 14h2m4 0h2m-8 4h2m4 0h2", "#44686A"],
  files: ["M3 5h7l2 3h9v12H3zM3 11h18", "#986019"],
  games: ["M7 7h10c3 0 4 5 4 8 0 4-4 3-6 0H9c-2 3-6 4-6 0 0-3 1-8 4-8zm1 2v5m-2.5-2.5h5m5.5-1.5h1m1 3h1", "#683F81"],
  email: ["M3 5h18v14H3zM3 6l9 7 9-7M3 19l6-8m12 8-6-8", "#8D4336"],
  maps: ["M19 10c0 4-7 11-7 11s-7-7-7-11a7 7 0 1 1 14 0Zm-4 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z", "#376D55"],
  assistant: ["M4 7h16v12H4zM9 11h.5m5 0h.5M9 16h6m-3-9V3m-11 8v4m22-4v4", "#50477D"],
  whatsapp: ["M5 17l-2 4 5-1a9 9 0 1 0-3-3Zm3-9 2-1 2 3-1 1 2 2 1-1 3 2-1 2c-4 0-8-4-8-8Z", "#306643"],
  facebook: ["M8 21V10c0-4 3-7 7-7h3v4h-3c-1 0-2 1-2 2v2h4l-1 4h-3v6zm-3-10h3m-3 4h3", "#375B91"],
  instagram: ["M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zm9 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm2-6h.1", "#984A69"],
  telegram: ["M3 11l18-8-4 18-5-5-4 3v-6Zm5 2 9-6-5 9", "#29657F"],
  social: ["M3 4h14v10H9l-5 4v-4H3zm9 13h4l4 4v-4h1V8h-1M7 8h6m-6 3h4", "#366881"],
  video: ["M3 5h18v14H3zM10 9l6 3-6 3z", "#A04442"],
  font: ["M3 20 9 4l6 16M5 15h8m3-1c0-2 5-3 5 0v6m0-4c-6-2-6 6 0 3", "#485A6D"],
  lock: ["M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3", "#485A6D"],
  home: ["M3 11l9-8 9 8m-16-2v12h14V9m-9 12v-6h4v6", "#885038"],
  display: ["M3 4h18v13H3zm9 13v4m-5 0h10", "#445681"],
  keyboard: ["M2 6h20v12H2zm4 4h1m4 0h1m4 0h1m-9 4h7", "#485A6D"],
  star: ["m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z", "#986019"],
  share: ["M12 15V3m-4 4 4-4 4 4M6 11H3v10h18V11h-3", "#29657F"],
  info: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v6m0-10h.1", "#445681"],
  card: ["M3 5h18v14H3zM3 10h18M6 15h5", "#3F6940"],
  remove: ["M5 12h14", "#985050"],
};

`

## NEW src/features/customization/icons/iconSemantics.js
`
const packagesBySemantic = {
  phone: ["com.android.dialer", "com.google.android.dialer", "com.samsung.android.dialer", "com.oppo.dialer", "com.miui.dialer"],
  messages: ["com.android.mms", "com.google.android.apps.messaging", "com.samsung.android.messaging"],
  contacts: ["com.android.contacts", "com.google.android.contacts", "com.samsung.android.app.contacts", "com.coloros.contacts"],
  camera: ["com.android.camera", "com.android.camera2", "com.google.android.GoogleCamera", "com.sec.android.app.camera", "com.oplus.camera", "com.oppo.camera"],
  gallery: ["com.android.gallery3d", "com.google.android.apps.photos", "com.sec.android.gallery3d", "com.miui.gallery", "com.coloros.gallery3d"],
  browser: ["com.android.browser", "com.android.chrome", "com.chrome.beta", "org.mozilla.firefox", "com.microsoft.emmx", "com.opera.browser", "com.sec.android.app.sbrowser", "com.brave.browser"],
  music: ["com.android.music", "com.google.android.apps.youtube.music", "com.spotify.music", "com.soundcloud.android", "com.sec.android.app.music"],
  settings: ["com.android.settings"],
  clock: ["com.android.deskclock", "com.google.android.deskclock", "com.sec.android.app.clockpackage", "com.coloros.alarmclock"],
  calendar: ["com.android.calendar", "com.google.android.calendar", "com.samsung.android.calendar"],
  calculator: ["com.android.calculator2", "com.google.android.calculator", "com.sec.android.app.popupcalculator", "com.coloros.calculator", "com.miui.calculator"],
  files: ["com.android.documentsui", "com.google.android.documentsui", "com.google.android.apps.nbu.files", "com.sec.android.app.myfiles", "com.coloros.filemanager", "com.mi.android.globalFileexplorer"],
  games: ["com.google.android.play.games", "com.samsung.android.game.gamehome"],
  email: ["com.android.email", "com.google.android.gm", "com.microsoft.office.outlook", "com.samsung.android.email.provider"],
  maps: ["com.google.android.apps.maps", "com.waze", "com.here.app.maps"],
  assistant: ["com.openai.chatgpt", "com.anthropic.claude", "com.google.android.apps.bard", "com.microsoft.copilot"],
  whatsapp: ["com.whatsapp", "com.whatsapp.w4b"],
  facebook: ["com.facebook.katana", "com.facebook.lite"],
  instagram: ["com.instagram.android", "com.instagram.lite"],
  telegram: ["org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram"],
  social: ["com.facebook.orca", "com.facebook.mlite", "com.viber.voip", "com.zing.zalo", "org.thoughtcrime.securesms", "com.discord", "com.twitter.android"],
  video: ["com.google.android.youtube", "com.netflix.mediaclient", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill"],
};

const packageIcons = new Map(Object.entries(packagesBySemantic).flatMap(
  ([semantic, packages]) => packages.map(packageName => [packageName, semantic])
));

export function resolveIconSemantic(semantic, packageName) {
  return semantic ?? packageIcons.get(packageName);
}

const launcherIcons = new Map(Object.entries({
  "default-phone": "phone",
  "default-messages": "messages",
  "built-in-camera": "camera",
  "default-maps": "maps",
  contacts: "contacts",
  customization: "settings",
  "phone-name": "phone",
  font: "font",
  snake: "games",
  "dumb-mode": "lock",
  "default-launcher": "home",
  "launcher-settings": "settings",
  "settings-phone-app": "phone",
  "settings-messages-app": "messages",
  "speed-dial": "phone",
  display: "display",
  sound: "music",
  "suggest-report": "messages",
  keyboard: "keyboard",
  "digital-wellbeing": "clock",
  "review-app": "star",
  "share-app": "share",
  billing: "card",
  "ad-privacy": "lock",
  privacy: "lock",
  about: "info",
  "pin-remove": "remove",
}));

export function getListIconSemantic(item, isSettings) {
  if (item.pinEntry?.kind === "builtin") return item.pinEntry.id;
  if (item.action) return launcherIcons.get(item.action);
  if (isSettings || item.id === "pin-remove") return launcherIcons.get(item.id);
}

`

## NEW src/features/customization/icons/themeIcons.css
`
.lcd-list-row .lcd-row-theme-icon {
  width: 19px;
  height: 19px;
  margin-inline-end: 7px;
  vertical-align: text-bottom;
}

`

## NEW src/features/customization/miniscreenTheme.css
`
/* Scoped to the miniscreen: hardware/wordmark/keypad never inherit theme colors. */
.nokia-launcher[data-miniscreen-theme]:not([data-miniscreen-theme="default"]) .nokia-launcher__screen {
  --ink: var(--theme-ink); --lcd: var(--theme-inverse); --lcd-dark: var(--theme-panel); --lcd-light: var(--theme-panel);
}
.nokia-launcher[data-miniscreen-theme]:not([data-miniscreen-theme="default"]) .lcd-screen {
  color: var(--theme-ink); background-color: var(--theme-panel);
  background-image: linear-gradient(var(--theme-scrim), var(--theme-scrim)), var(--theme-image);
  background-position: center; background-size: cover; background-repeat: no-repeat;
  text-shadow: none;
}
.nokia-launcher[data-miniscreen-theme]:not([data-miniscreen-theme="default"]) .lcd-screen :is(.lcd-list-search,.customization-choice,.lcd-thread-bubble) {
  background-color: transparent; color: var(--theme-ink);
}
.nokia-launcher[data-miniscreen-theme]:not([data-miniscreen-theme="default"]) .lcd-screen :is(.is-selected,.lcd-list-row.is-customization,.lcd-thread-bubble.is-selected) {
  background: var(--theme-ink); color: var(--theme-inverse);
}
.nokia-launcher[data-miniscreen-theme]:not([data-miniscreen-theme="default"]) :is(.drawer-popup,.lcd-dialog,.billing-lcd__dialog,[role="dialog"]) {
  background-color: var(--theme-panel); color: var(--theme-ink);
}
.nokia-launcher .lcd-screen.theme-screen { display:flex; flex-direction:column; gap:6px; padding:12px; font-family:var(--ui-body); }
.theme-header { display:flex; flex-direction:column; gap:3px; flex-shrink:0; border-bottom:1px solid currentColor; padding-bottom:6px; }
.theme-header h2 { font:800 20px/1.15 var(--ui-body); margin:0; }
.theme-header small { font-size:11px; }
.theme-tabs { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:3px; flex-shrink:0; }
.theme-tabs button { min-height:34px; border:1px solid currentColor; padding:3px; border-radius:5px; font-size:10px; background:transparent; color:inherit; }
.theme-tabs button[aria-pressed="true"] { background:var(--ink); color:var(--lcd); }
.theme-body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; }
.theme-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; padding:3px; }
.theme-tile { display:flex; flex-direction:column; min-width:0; align-items:stretch; gap:3px; border:1px solid currentColor; border-radius:6px; background:transparent; color:inherit; text-align:left; padding:5px; font-size:11px; }
.theme-tile[data-theme-selected="true"] { outline:2px solid currentColor; outline-offset:-3px; }
.theme-tile[aria-pressed="true"] > span:last-of-type { text-decoration:underline; text-underline-offset:2px; font-weight:800; }
.theme-tile img,.theme-default-preview { width:100%; aspect-ratio:1.25; object-fit:cover; border-radius:3px; }
.theme-tile small { font-size:9px; }
.theme-default-preview { display:grid; place-items:center; color:#030400; background:#7c7e12; font:700 28px monospace; }
.theme-icon-sample { display:flex; gap:8px; justify-content:center; padding:12px 2px; min-height:50px; }
.theme-icon-sample svg { width:24px; height:24px; }
.theme-color-mode { border:1px solid currentColor; margin:8px 3px; padding:6px; font-size:12px; }
.theme-color-mode label { display:inline-flex; align-items:center; gap:4px; margin-right:8px; min-height:30px; }
.theme-note { font-size:11px; margin:4px; }
.theme-import { width:100%; min-height:40px; border:1px solid currentColor; background:transparent; color:inherit; border-radius:6px; margin-bottom:8px; font-size:13px; }
.theme-feedback { flex-shrink:0; margin:0; min-height:15px; font-size:11px; max-height:44px; overflow:auto; }
.theme-screen .lcd-list-softkeys { flex-shrink:0; }
.theme-crop canvas { width:100%; max-height:160px; object-fit:contain; background:#222; }
.theme-crop label { display:flex; align-items:center; gap:6px; font-size:12px; min-height:32px; }
.theme-crop input { flex:1; min-width:0; accent-color:var(--ink); }
.theme-screen button:focus-visible,.theme-screen input:focus-visible { outline:2px solid currentColor; outline-offset:1px; }
.customization-choices { grid-template-rows:repeat(5,minmax(40px,1fr)); overflow:auto; }
@media (orientation:landscape) { .theme-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } .customization-choices { grid-template-columns:repeat(3,minmax(0,1fr)); grid-template-rows:auto; } }

`

## NEW src/features/customization/photoImport.js
`
import { chooseForeground, cropRect } from './themeState';
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 24 * 1000 * 1000;
// Headers are inspected before the browser is allowed to allocate a decoded bitmap.
export function imageDimensions(bytes) {
  const b = bytes, v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && b[0] === 137 && String.fromCharCode(...b.slice(1, 4)) === 'PNG' && b[4] === 13 && b[5] === 10) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (b.length >= 30 && String.fromCharCode(...b.slice(0,4)) === 'RIFF' && String.fromCharCode(...b.slice(8,12)) === 'WEBP') {
    const kind = String.fromCharCode(...b.slice(12,16));
    if (kind === 'VP8X') return { width: 1 + b[24] + (b[25] << 8) + (b[26] << 16), height: 1 + b[27] + (b[28] << 8) + (b[29] << 16) };
    if (kind === 'VP8 ' && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) return { width: v.getUint16(26,true) & 0x3fff, height: v.getUint16(28,true) & 0x3fff };
    if (kind === 'VP8L' && b[20] === 0x2f) return { width: 1 + b[21] + ((b[22] & 0x3f) << 8), height: 1 + (b[22] >> 6) + (b[23] << 2) + ((b[24] & 15) << 10) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let p = 2;
    while (p + 4 < b.length) {
      if (b[p++] !== 0xff) break;
      while (b[p] === 0xff) p++;
      const tag = b[p++]; if (tag === 0xd9 || tag === 0xda) break;
      if (tag === 1 || (tag >= 0xd0 && tag <= 0xd7)) continue;
      if (p + 2 > b.length) break;
      const length = v.getUint16(p);
      if (length < 2 || p + length > b.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(tag) && length >= 7) return { width: v.getUint16(p+5), height: v.getUint16(p+3) };
      p += length;
    }
  }
  throw Error('Choose a JPEG, PNG or WebP photo.');
}
export function validatePhotoSource(bytes, size) {
  if (size > MAX_BYTES) throw Error('This photo is too large. Choose one under 12 MB.');
  const dimensions = imageDimensions(bytes);
  if (!(dimensions.width > 0 && dimensions.height > 0) || dimensions.width * dimensions.height > MAX_PIXELS) throw Error('This photo is too large. Choose one under 24 megapixels.');
  return dimensions;
}
export function loadPhoto(src) {
  return new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(Error('This photo could not be opened.')); img.src = src; });
}
export async function importPhotoFile(file) {
  if (!file || file.size > MAX_BYTES) throw Error('This photo is too large. Choose one under 12 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer()); validatePhotoSource(bytes, file.size);
  const url = URL.createObjectURL(file);
  try {
    const image = await loadPhoto(url);
    // Normalize once; later crop previews never decode a full camera photograph.
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas'); canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .82);
  } finally { URL.revokeObjectURL(url); }
}
export function renderPhotoCrop(image, { ratio, zoom = 1, x = 50, y = 50 }) {
  const rect = cropRect(image.naturalWidth, image.naturalHeight, ratio, zoom, x, y);
  const scale = Math.min(1, 1024 / Math.max(rect.width, rect.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(rect.width * scale)); canvas.height = Math.max(1, Math.round(rect.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  const sample = document.createElement('canvas'); sample.width = 16; sample.height = 16;
  const sc = sample.getContext('2d', { willReadFrequently: true }); sc.drawImage(canvas, 0, 0, 16, 16);
  const pixels = sc.getImageData(0,0,16,16).data, mean = [0,0,0];
  for (let i = 0; i < pixels.length; i += 4) { mean[0] += pixels[i]; mean[1] += pixels[i+1]; mean[2] += pixels[i+2]; }
  let dataUrl = canvas.toDataURL('image/jpeg', .84);
  if (dataUrl.length > 540000) dataUrl = canvas.toDataURL('image/jpeg', .60);
  if (dataUrl.length > 540000) throw Error('The cropped photo is too detailed to save. Try another crop.');
  return { dataUrl, foreground: chooseForeground(mean.map(n => n / 256)) };
}

`

## NEW src/features/customization/photoImport.test.js
`
import { imageDimensions, validatePhotoSource } from './photoImport';

test('PNG dimensions are read before decoding; oversized pixel allocation is rejected', () => {
  const bytes = new Uint8Array(24); bytes.set([137,80,78,71,13,10,26,10]);
  const view = new DataView(bytes.buffer); view.setUint32(16, 10000); view.setUint32(20, 10000);
  expect(imageDimensions(bytes)).toEqual({ width: 10000, height: 10000 });
  expect(() => validatePhotoSource(bytes, 1024)).toThrow(/large/);
});
test('empty, unsupported and over-budget files are rejected without image decode', () => {
  expect(() => validatePhotoSource(new Uint8Array(), 0)).toThrow();
  expect(() => validatePhotoSource(new Uint8Array([60,115,118,103]), 100)).toThrow();
  expect(() => validatePhotoSource(new Uint8Array(), 13 * 1024 * 1024)).toThrow(/large/);
});

`

## NEW src/features/customization/themeState.js
`
// Pure wallpaper/contrast rules. No browser, storage or bridge dependencies.
export const DEFAULT_THEME = Object.freeze({ wallpaperId: 'default', customImage: null, customForeground: '#000000', foreground: '#000000', iconSet: 'default', colorMode: 'auto', revision: 'default' });
export const ICON_SETS = Object.freeze(['default', 'classic', 's40', 's60']);
export const MAX_CUSTOM_URL = 560000;
const localImage = value => typeof value === 'string' && value.length <= MAX_CUSTOM_URL && /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value);
export function normalizeTheme(input) {
  if (!input || typeof input !== 'object') return { ...DEFAULT_THEME };
  const customImage = localImage(input.customImage) ? input.customImage : null;
  let wallpaperId = /^[a-zA-Z0-9_-]{1,100}$/.test(input.wallpaperId || '') ? input.wallpaperId : 'default';
  if (wallpaperId === 'custom' && !customImage) wallpaperId = 'default';
  return { wallpaperId, customImage, customForeground: input.customForeground === '#ffffff' || (!input.customForeground && wallpaperId === 'custom' && input.foreground === '#ffffff') ? '#ffffff' : '#000000', foreground: input.foreground === '#ffffff' ? '#ffffff' : '#000000',
    iconSet: ICON_SETS.includes(input.iconSet) ? input.iconSet : 'default', colorMode: input.colorMode === 'original' ? 'original' : 'auto',
    revision: /^[a-zA-Z0-9_-]{1,80}$/.test(input.revision || '') ? input.revision : 'default' };
}
const linear = value => { const s = Math.max(0, Math.min(255, value)) / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; };
export function chooseForeground(rgb) {
  const lum = .2126 * linear(rgb[0]) + .7152 * linear(rgb[1]) + .0722 * linear(rgb[2]);
  return (lum + .05) / .05 >= 1.05 / (lum + .05) ? '#000000' : '#ffffff';
}
export function themePalette(foreground) {
  const white = foreground === '#ffffff';
  return { ink: white ? '#ffffff' : '#000000', inverse: white ? '#000000' : '#ffffff',
    // At 60% even the worst opposite-colored pixel has >4.5:1 text contrast.
    scrim: white ? 'rgba(0,0,0,.60)' : 'rgba(255,255,255,.60)', panel: white ? '#111111' : '#f7f7f7' };
}
export function cropRect(width, height, ratio, zoom = 1, x = 50, y = 50) {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  const z = Math.max(1, Math.min(3, Number(zoom) || 1));
  const w = Math.min(width, height * safeRatio) / z, h = w / safeRatio;
  return { x: (width - w) * Math.max(0, Math.min(100, Number(x) || 0)) / 100,
    y: (height - h) * Math.max(0, Math.min(100, Number(y) || 0)) / 100, width: w, height: h };
}

`

## NEW src/features/customization/themeState.test.js
`
import { DEFAULT_THEME, normalizeTheme, chooseForeground, themePalette, cropRect } from './themeState';
import { loadTheme, saveTheme, THEME_KEY } from './themeStorage';

afterEach(() => { localStorage.clear(); jest.restoreAllMocks(); });
test('corrupt and remote image settings fall back safely without changing default styling', () => {
  expect(normalizeTheme(null)).toEqual(DEFAULT_THEME);
  expect(normalizeTheme({ wallpaperId: 'custom', customImage: 'https://example.com/photo.jpg' }).wallpaperId).toBe('default');
  expect(normalizeTheme({ iconSet: 'not-a-pack', colorMode: 'script' }).iconSet).toBe('default');
  localStorage.setItem(THEME_KEY, '{broken');
  expect(loadTheme()).toEqual(DEFAULT_THEME);
});
test('black/white contrast and guaranteed scrims remain readable on worst-case backgrounds', () => {
  expect(chooseForeground([255, 255, 255])).toBe('#000000');
  expect(chooseForeground([0, 0, 0])).toBe('#ffffff');
  expect(themePalette('#ffffff')).toMatchObject({ ink: '#ffffff', inverse: '#000000' });
  expect(themePalette('#000000')).toMatchObject({ ink: '#000000', inverse: '#ffffff' });
});
test('wallpaper and icon choices persist independently; failure leaves the previous record intact', () => {
  const chosen = normalizeTheme({ wallpaperId: 'nature-lake', iconSet: 's60', colorMode: 'original', revision: 'r1' });
  expect(saveTheme(chosen)).toBe(true);
  expect(loadTheme()).toEqual(chosen);
  const resetWallpaper = normalizeTheme({ ...chosen, wallpaperId: 'default' });
  expect(resetWallpaper.iconSet).toBe('s60');
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota'); });
  expect(saveTheme(resetWallpaper)).toBe(false);
  expect(loadTheme()).toEqual(chosen);
});
test('crop respects source bounds and matches miniscreen ratio at every position and zoom', () => {
  for (const ratio of [1, 1.2, 0.8]) for (const zoom of [1, 2, 3]) {
    const r = cropRect(1000, 750, ratio, zoom, 100, 0);
    expect(r.width / r.height).toBeCloseTo(ratio);
    expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(1000.0001);
    expect(r.y + r.height).toBeLessThanOrEqual(750.0001);
  }
});

`

## NEW src/features/customization/themeStorage.js
`
import { DEFAULT_THEME, normalizeTheme, MAX_CUSTOM_URL } from './themeState';
export const THEME_KEY = 'nokia-launcher.miniscreen-theme.v1';
export function loadTheme() {
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return raw && raw.length <= MAX_CUSTOM_URL + 2000 ? normalizeTheme(JSON.parse(raw)) : { ...DEFAULT_THEME };
  } catch { return { ...DEFAULT_THEME }; }
}
export function saveTheme(theme) {
  try { window.localStorage.setItem(THEME_KEY, JSON.stringify(normalizeTheme(theme))); return true; }
  catch { return false; }
}

`
