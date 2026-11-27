package com.nokialauncher;

import android.annotation.TargetApi;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.FrameLayout;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.LifecycleRegistry;
import androidx.lifecycle.LifecycleEventObserver;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.ActivityResultCallback;
import androidx.activity.result.contract.ActivityResultContract;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.WebViewOutcomeReceiver;
import androidx.webkit.WebViewStartUpConfig;
import androidx.webkit.WebViewStartUpResult;
import androidx.webkit.WebViewStartupException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.PluginHandle;
import com.nokialauncher.billing.BillingRecoveryView;
import com.nokialauncher.billing.BillingShellReadiness;

public class MainActivity extends BridgeActivity {
    private com.nokialauncher.home.DisplayCornerAdapter displayCorners;
    private final BridgeResults bridgeResults = new BridgeResults();
    private int bridgeResultIndex;
    private static final class BridgeResults implements LifecycleOwner {
        private final LifecycleRegistry lifecycle = new LifecycleRegistry(this);
        private boolean ready;
        @Override public Lifecycle getLifecycle() { return lifecycle; }
        void sync(Lifecycle.State state) {
            if (ready || state == Lifecycle.State.DESTROYED) lifecycle.setCurrentState(state);
        }
        void ready(Lifecycle.State state) { ready = true; sync(state); }
    }

    @Override
    public <I, O> ActivityResultLauncher<I> registerForBridgeActivityResult(
        ActivityResultContract<I, O> contract, ActivityResultCallback<O> callback
    ) {
        return getActivityResultRegistry().register("nokia-bridge-result-" + bridgeResultIndex++, bridgeResults, contract, callback);
    }
    private static final ThreadPoolExecutor webViewStartupWorker = new ThreadPoolExecutor(
        0, 1, 10, TimeUnit.SECONDS, new ArrayBlockingQueue<>(8), runnable -> {
            Thread thread = new Thread(runnable, "nokia-webview-startup");
            thread.setDaemon(true);
            return thread;
        }
    );
    private final BillingShellReadiness shellReadiness = new BillingShellReadiness();
    private final Handler shellHandler = new Handler(Looper.getMainLooper());
    private BillingRecoveryView recoveryView;
    private boolean bridgeLoadPending;
    private boolean recreated;
    private boolean topResumed;
    private final long startupStartedAt = android.os.SystemClock.uptimeMillis();
    // Native picture of the resting skin (LCD content blanked), shown until the WebView has drawn.
    private static final java.util.concurrent.ExecutorService snapshotWorker = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "nokia-startup-snapshot"); thread.setDaemon(true); return thread; });
    private static final long SNAPSHOT_MAX_MS = 5000;
    private static final java.util.concurrent.atomic.AtomicInteger snapshotGeneration = new java.util.concurrent.atomic.AtomicInteger();
    private android.widget.ImageView snapshotView;
    private boolean shellShown;
    private final Runnable snapshotTimeout = this::removeStartupSnapshot;

    private android.widget.ImageView idleCover;
    private int coverGeneration;
    private boolean coverPending;
    private java.util.function.Consumer<String> coverCompletion;
    private final Runnable coverTimeout = () -> {
        WebView source = bridge == null ? null : bridge.getWebView();
        if (idleCover == null || source == null || isDestroyed()) { discardIdleCover(); return; }
        // Best-effort recovery also restores the page before exposing it. The
        // ordinary JS path restores after <=1s; this only handles stalled work.
        try {
            source.evaluateJavascript("document.querySelector('.nokia-launcher')?.removeAttribute('data-startup-plate')", ignored -> {});
            releaseIdleCover(source, ignored -> {});
        } catch (RuntimeException unavailable) { discardIdleCover(); }
    };

    private boolean canCover(WebView source, int width, int height) {
        View decor = getWindow().getDecorView();
        return permitsPackagedShell(source) && !startupSnapshotShowing() && hasWindowFocus()
                && getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)
                && width > 0 && height > 0 && decor.getWidth() == width && decor.getHeight() == height
                && source.isShown() && source.getWidth() == width && source.getHeight() == height;
    }

    public void prepareIdleCover(WebView source, java.util.function.Consumer<String> done) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) { done.accept("unsupported"); return; }
        android.util.DisplayMetrics metrics = realMetrics();
        int width = metrics.widthPixels, height = metrics.heightPixels;
        if (coverPending || idleCover != null || !canCover(source, width, height)) { done.accept("not_ready"); return; }
        final android.graphics.Bitmap pixels;
        try { pixels = android.graphics.Bitmap.createBitmap(width, height, android.graphics.Bitmap.Config.ARGB_8888); }
        catch (OutOfMemoryError exhausted) { done.accept("no_memory"); return; }
        int generation = ++coverGeneration;
        coverPending = true;
        coverCompletion = done;
        shellHandler.postDelayed(coverTimeout, 1500);
        try {
            android.view.PixelCopy.request(getWindow(), pixels, status -> {
                if (generation != coverGeneration) { pixels.recycle(); return; }
                coverPending = false;
                if (status != android.view.PixelCopy.SUCCESS || !canCover(source, width, height)) {
                    completeCover("not_ready"); discardIdleCover(); pixels.recycle(); return;
                }
                android.widget.ImageView cover = new android.widget.ImageView(this);
                cover.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                cover.setScaleType(android.widget.ImageView.ScaleType.FIT_XY);
                cover.setImageBitmap(pixels);
                ((ViewGroup) getWindow().getDecorView()).addView(cover, new ViewGroup.LayoutParams(width, height));
                idleCover = cover;
                startupStage("snapshot-idle-covered");
                // Acknowledge on the next traversal after the cover received its first draw.
                cover.getViewTreeObserver().addOnDrawListener(new android.view.ViewTreeObserver.OnDrawListener() {
                    private boolean scheduled;
                    @Override public void onDraw() {
                        if (scheduled) return;
                        scheduled = true;
                        cover.post(() -> {
                            if (cover.getViewTreeObserver().isAlive()) cover.getViewTreeObserver().removeOnDrawListener(this);
                            if (generation != coverGeneration) return;
                            completeCover(idleCover == cover ? "capture-covered" : "stale");
                        });
                    }
                });
            }, shellHandler);
        } catch (RuntimeException failed) {
            completeCover("copy_failed"); discardIdleCover(); pixels.recycle();
        }
    }

    private void completeCover(String outcome) {
        java.util.function.Consumer<String> done = coverCompletion;
        coverCompletion = null;
        if (done != null) done.accept(outcome);
    }

    private void discardIdleCover() {
        completeCover("stale");
        ++coverGeneration;
        coverPending = false;
        shellHandler.removeCallbacks(coverTimeout);
        android.widget.ImageView cover = idleCover;
        idleCover = null;
        if (cover == null) return;
        if (cover.getParent() instanceof ViewGroup) ((ViewGroup) cover.getParent()).removeView(cover);
        // Hardware display lists can still reference the bitmap until a later render pass.
        cover.setImageDrawable(null);
        startupStage("snapshot-idle-uncovered");
    }

    public void releaseIdleCover(WebView source, java.util.function.Consumer<String> done) {
        int generation = coverGeneration;
        java.util.concurrent.atomic.AtomicBoolean completed = new java.util.concurrent.atomic.AtomicBoolean();
        Runnable finish = () -> {
            if (!completed.compareAndSet(false, true)) return;
            if (generation == coverGeneration) discardIdleCover();
            done.accept("capture-uncovered");
        };
        if (idleCover != null && WebViewFeature.isFeatureSupported(WebViewFeature.VISUAL_STATE_CALLBACK)) {
            try {
                shellHandler.postDelayed(finish, 250);
                WebViewCompat.postVisualStateCallback(source, generation, id -> {
                    shellHandler.removeCallbacks(finish);
                    finish.run();
                });
                return;
            } catch (RuntimeException unavailable) { /* Remove immediately. */ }
        }
        finish.run();
    }

    private void startupStage(String stage) {
        if (BuildConfig.DEBUG) android.util.Log.i("NokiaBoot", stage + " "
            + (android.os.SystemClock.uptimeMillis() - startupStartedAt) + "ms");
    }
    private final Runnable bootDeadline = () -> {
        if (isFinishing() || isDestroyed()) return;
        if (bridge == null) shellReadiness.rendererGone();
        if (shellReadiness.isRecovery() || shellReadiness.deadline()) showNativeRecovery();
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        recreated = savedInstanceState != null;
        // Only background-capable engine tasks: overlap plugin/cache/layout setup.
        startWebView(true);
        registerPlugin(LauncherAppsPlugin.class);
        registerPlugin(PlayIntegrityPlugin.class);
        sanitizeIntent(getIntent());
        if (BuildConfig.BILLING_ROLLOUT_ENABLED)
            com.nokialauncher.billing.BillingRuntime.get(this,
                com.nokialauncher.billing.BillingProviderConfig.fromBuild()).prepareLocal();
        bridgeResults.lifecycle.setCurrentState(Lifecycle.State.CREATED);
        getLifecycle().addObserver((LifecycleEventObserver) (owner, event) ->
            bridgeResults.sync(owner.getLifecycle().getCurrentState()));
        super.onCreate(savedInstanceState);
        installSystemBackHandler();
        configureImmersiveWindow();
        loadStartupSnapshot();
    }

    private android.util.DisplayMetrics realMetrics() {
        android.util.DisplayMetrics metrics = new android.util.DisplayMetrics();
        getWindowManager().getDefaultDisplay().getRealMetrics(metrics);
        return metrics;
    }

    private void loadStartupSnapshot() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return; // capture needs PixelCopy
        final int generation = snapshotGeneration.get();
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
                if (!shellHandler.post(() -> showStartupSnapshot(loaded, 0, generation))) loaded.recycle();
            });
        } catch (java.util.concurrent.RejectedExecutionException unavailable) { /* first frame stays the plain window */ }
    }

    /** Local rights are prepared in parallel (BillingRuntime.prepareLocal). Wait for them a few frames at most, then give up. */
    private void showStartupSnapshot(android.graphics.Bitmap bitmap, long waitedMs, int generation) {
        if (generation != snapshotGeneration.get() || shellShown || snapshotView != null
                || isFinishing() || isDestroyed() || shellReadiness.isRecovery()) {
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
                if (!shellHandler.postDelayed(() -> showStartupSnapshot(bitmap, waitedMs + com.nokialauncher.home.StartupSnapshotGate.RIGHTS_STEP_MS, generation),
                        com.nokialauncher.home.StartupSnapshotGate.RIGHTS_STEP_MS)) {
                    bitmap.recycle(); startupStage("snapshot-skipped-no-access");
                }
                return;
            default:
                bitmap.recycle(); startupStage("snapshot-skipped-no-access"); return;
        }
        android.widget.ImageView view = new android.widget.ImageView(this);
        view.setScaleType(android.widget.ImageView.ScaleType.FIT_XY);
        view.setImageBitmap(bitmap);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        ((ViewGroup) getWindow().getDecorView()).addView(view,
                new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        snapshotView = view;
        startupStage("snapshot-shown");
        shellHandler.postDelayed(snapshotTimeout, SNAPSHOT_MAX_MS);
    }

    /** Called once the page reports its first contentful paint, fonts and skin textures are ready. The picture stays
     * until Android confirms that state is drawn; the timeout set when it was shown remains the backstop. */
    public void revealStartupSnapshot(WebView webView) {
        startupStage("snapshot-reveal-requested");
        shellShown = true;
        if (snapshotView == null) return;
        if (webView != null && WebViewFeature.isFeatureSupported(WebViewFeature.VISUAL_STATE_CALLBACK)) {
            try { WebViewCompat.postVisualStateCallback(webView, 1, requestId -> removeStartupSnapshot()); return; }
            catch (RuntimeException unavailable) { /* fall through */ }
        }
        removeStartupSnapshot();
    }

    private void removeStartupSnapshot() {
        shellHandler.removeCallbacks(snapshotTimeout);
        android.widget.ImageView view = snapshotView;
        if (view == null) return;
        snapshotView = null;
        ViewParent parent = view.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
        android.graphics.drawable.Drawable drawable = view.getDrawable();
        view.setImageDrawable(null);
        if (drawable instanceof android.graphics.drawable.BitmapDrawable) {
            android.graphics.Bitmap bitmap = ((android.graphics.drawable.BitmapDrawable) drawable).getBitmap();
            if (bitmap != null) bitmap.recycle();
        }
        startupStage("snapshot-removed");
    }

    /** Main thread, packaged Home only. Captures the visible window (the page hides its live LCD values for this
     * frame), reports "copied" as soon as the pixels are taken so the page can show them again, then saves off-thread. */
    public void captureStartupSnapshot(com.nokialauncher.home.StartupSnapshot.Spec spec,
            java.util.function.Consumer<String> done) {
        captureStartupSnapshot(spec, "window", done);
    }

    /** Source is "window" (PixelCopy of the whole window) or "webview" (WebView.draw, native overlays excluded). */
    public void captureStartupSnapshot(com.nokialauncher.home.StartupSnapshot.Spec spec, String source,
            java.util.function.Consumer<String> done) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) { done.accept("unsupported"); return; }
        if (isFinishing() || isDestroyed() || shellReadiness.isRecovery()
                || (!"webview".equals(source) && (snapshotView != null || !hasWindowFocus()))) {
            done.accept("not_ready"); return;
        }
        android.util.DisplayMetrics metrics = realMetrics();
        View decor = getWindow().getDecorView();
        if (decor.getWidth() != metrics.widthPixels || decor.getHeight() != metrics.heightPixels) { done.accept("window_mismatch"); return; }
        final String signature = com.nokialauncher.home.StartupSnapshot.signature(BuildConfig.VERSION_CODE,
                metrics.widthPixels, metrics.heightPixels, metrics.densityDpi, spec.skin);
        final android.content.Context app = getApplicationContext();
        final int generation = snapshotGeneration.get();
        if ("webview".equals(source)) {
            WebView liveWebView = bridge == null ? null : bridge.getWebView();
            if ((snapshotView == null && idleCover == null)
                    || !getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)
                    || liveWebView == null || !liveWebView.isAttachedToWindow()
                    || liveWebView.getVisibility() != View.VISIBLE || liveWebView.getWindowVisibility() != View.VISIBLE) {
                done.accept("not_ready"); return;
            }
            android.graphics.Bitmap drawn = drawWebView();
            if (drawn == null || drawn.getWidth() != metrics.widthPixels || drawn.getHeight() != metrics.heightPixels) {
                if (drawn != null) drawn.recycle(); done.accept("copy_failed"); return;
            }
            done.accept("copied");
            try {
                snapshotWorker.execute(() -> {
                    try {
                        if (generation == snapshotGeneration.get()) {
                            com.nokialauncher.home.StartupSnapshot.save(app, drawn, signature, spec);
                        }
                    }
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
                if (generation != snapshotGeneration.get()) { bitmap.recycle(); done.accept("stale"); return; }
                done.accept("copied");
                try {
                    snapshotWorker.execute(() -> {
                        try {
                            if (generation == snapshotGeneration.get()) {
                                com.nokialauncher.home.StartupSnapshot.save(app, bitmap, signature, spec);
                            }
                        }
                        catch (RuntimeException failed) { com.nokialauncher.home.StartupSnapshot.clear(app); }
                        finally { bitmap.recycle(); }
                    });
                } catch (java.util.concurrent.RejectedExecutionException unavailable) { bitmap.recycle(); }
            }, shellHandler);
        } catch (RuntimeException unavailable) { bitmap.recycle(); done.accept("copy_failed"); }
    }

    /** Pixels of the WebView alone (native overlays excluded). Main thread. Null when unavailable. */
    private android.graphics.Bitmap drawWebView() {
        WebView webView = bridge == null ? null : bridge.getWebView();
        if (webView == null || webView.getWidth() <= 0 || webView.getHeight() <= 0) return null;
        android.graphics.Bitmap bitmap;
        try { bitmap = android.graphics.Bitmap.createBitmap(webView.getWidth(), webView.getHeight(), android.graphics.Bitmap.Config.ARGB_8888); }
        catch (OutOfMemoryError noMemory) { return null; }
        try { webView.draw(new android.graphics.Canvas(bitmap)); }
        catch (RuntimeException failed) { bitmap.recycle(); return null; }
        return bitmap;
    }

    /** Debug builds only: the same frame captured both ways, for the C1 fidelity gate. The window copy is requested
     * first and the WebView is drawn inside its callback (main thread) so both come from the same state. */
    public void debugFidelityDump(java.util.function.Consumer<String> done) {
        if (!BuildConfig.DEBUG || Build.VERSION.SDK_INT < Build.VERSION_CODES.O || snapshotView != null) { done.accept("unsupported"); return; }
        final java.io.File dir = getApplicationContext().getNoBackupFilesDir();
        final java.io.File windowFile = new java.io.File(dir, "fidelity-window.png");
        final java.io.File webViewFile = new java.io.File(dir, "fidelity-webview.png");
        windowFile.delete(); webViewFile.delete();
        android.util.DisplayMetrics metrics = realMetrics();
        final android.graphics.Bitmap window;
        try { window = android.graphics.Bitmap.createBitmap(metrics.widthPixels, metrics.heightPixels, android.graphics.Bitmap.Config.ARGB_8888); }
        catch (OutOfMemoryError noMemory) { done.accept("no_memory"); return; }
        try {
            android.view.PixelCopy.request(getWindow(), window, result -> {
                if (result != android.view.PixelCopy.SUCCESS) { window.recycle(); done.accept("copy_failed"); return; }
                final android.graphics.Bitmap drawn = drawWebView();
                if (drawn == null) { window.recycle(); done.accept("unsupported"); return; }
                try {
                    snapshotWorker.execute(() -> {
                        boolean saved = false;
                        try (java.io.FileOutputStream a = new java.io.FileOutputStream(windowFile);
                             java.io.FileOutputStream b = new java.io.FileOutputStream(webViewFile)) {
                            saved = window.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, a)
                                    && drawn.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, b);
                        } catch (java.io.IOException | RuntimeException failed) { saved = false; }
                        finally { window.recycle(); drawn.recycle(); }
                        if (!saved) { windowFile.delete(); webViewFile.delete(); }
                        final String outcome = saved ? "dumped" : "save_failed";
                        shellHandler.post(() -> done.accept(outcome));
                    });
                } catch (RuntimeException unavailable) {
                    window.recycle(); drawn.recycle(); done.accept("save_failed");
                }
            }, shellHandler);
        } catch (RuntimeException unavailable) { window.recycle(); done.accept("copy_failed"); }
    }

    /** The stored signature (null when none), read off the main thread by the caller's worker. */
    public String startupSnapshotSignature(String skin) {
        android.util.DisplayMetrics metrics = realMetrics();
        return com.nokialauncher.home.StartupSnapshot.signature(BuildConfig.VERSION_CODE,
                metrics.widthPixels, metrics.heightPixels, metrics.densityDpi, skin);
    }

    public boolean startupSnapshotShowing() { return snapshotView != null; }

    public void clearStartupSnapshot() {
        clearStartupSnapshot(cleared -> {});
    }

    /** Main thread. Retire pending pixels before acknowledging the serialized disk clear. */
    public void clearStartupSnapshot(java.util.function.Consumer<Boolean> done) {
        snapshotGeneration.incrementAndGet();
        discardIdleCover();
        removeStartupSnapshot();
        final android.content.Context app = getApplicationContext();
        try {
            snapshotWorker.execute(() -> {
                boolean cleared;
                try { cleared = com.nokialauncher.home.StartupSnapshot.clear(app); }
                catch (RuntimeException unavailable) { cleared = false; }
                final boolean outcome = cleared;
                shellHandler.post(() -> done.accept(outcome));
            });
        } catch (java.util.concurrent.RejectedExecutionException unavailable) {
            done.accept(false);
        }
    }

    /** BridgeActivity's existing inflation hook. Do not create a WebView before first window draw. */
    @Override
    public void setContentView(int layoutResID) {
        if (layoutResID == com.getcapacitor.android.R.layout.bridge_layout_main) {
            FrameLayout placeholder = new FrameLayout(this);
            placeholder.setBackgroundResource(R.drawable.launcher_window_background);
            placeholder.setFocusableInTouchMode(true);
            placeholder.setClickable(true);
            super.setContentView(placeholder);
            placeholder.requestFocus();
            startupStage("native-window-attached");
            return;
        }
        super.setContentView(layoutResID);
    }

    /** Retain Capacitor's plugin loader and bridge builder; only defer their existing load seam. */
    @Override
    protected void load() {
        // Native focus is the actual readiness condition. Waiting two animation
        // frames after it adds avoidable cold latency on busy/low-refresh devices.
        bridgeLoadPending = true;
    }

    private void startWebView() { startWebView(false); }

    private void startWebView(boolean backgroundOnly) {
        if (isFinishing() || isDestroyed() || shellReadiness.isRecovery()) return;
        // A locked/background window is not a failed renderer. Start the user-
        // visible deadline when full startup is requested after native focus.
        if (!backgroundOnly) shellHandler.postDelayed(bootDeadline, BillingShellReadiness.BOOT_DEADLINE_MS);
        startupStage(backgroundOnly ? "engine-background-requested" : "engine-start-requested");
        try {
            WebViewCompat.startUpWebView(getApplicationContext(),
                new WebViewStartUpConfig.Builder(this::executeWebViewStartup)
                    .setShouldRunUiThreadStartUpTasks(!backgroundOnly).build(),
                new WebViewOutcomeReceiver<WebViewStartUpResult, WebViewStartupException>() {
                    @Override public void onResult(WebViewStartUpResult result) {
                        if (backgroundOnly) { startupStage("engine-background-ready"); return; }
                        startupStage("engine-ready");
                        createDeferredBridge();
                    }
                    @Override public void onError(WebViewStartupException error) {
                        if (backgroundOnly) return; // Full startup owns recovery; no retry loop.
                        if (BuildConfig.DEBUG) android.util.Log.e("NokiaStartup", "WebView engine startup failed", error);
                        failWebViewStartup();
                    }
                });
        } catch (RuntimeException unavailable) {
            if (backgroundOnly) return;
            if (BuildConfig.DEBUG) android.util.Log.e("NokiaStartup", "WebView startup unavailable", unavailable);
            failWebViewStartup();
        }
    }

    private void failWebViewStartup() {
        if (isFinishing() || isDestroyed()) return;
        shellReadiness.rendererGone();
        showNativeRecovery();
    }

    private void executeWebViewStartup(Runnable startup) {
        webViewStartupWorker.execute(() -> {
            try { startup.run(); }
            catch (RuntimeException unavailable) {
                // Provider/classloader failure can escape AndroidX before its error callback.
                if (BuildConfig.DEBUG) android.util.Log.e("NokiaStartup", "WebView provider unavailable", unavailable);
                shellHandler.post(this::failWebViewStartup);
            }
        });
    }

    private void createDeferredBridge() {
        if (isFinishing() || isDestroyed() || shellReadiness.isRecovery()) return;
        // Keep the existing assembled renderer, following the MIT preload-browser
        // preload/reuse approach. See assets/notices/preload-browser-MIT.txt.
        if (bridge != null && bridge.getWebView() != null) return;
        try {
            super.setContentView(com.getcapacitor.android.R.layout.bridge_layout_main);
            startupStage("view-inflated");
            super.load();
            startupStage("bridge-created");
            // The real WebView owns first content. No branded cover or reveal wait.
        } catch (RuntimeException unavailable) {
            if (BuildConfig.DEBUG) android.util.Log.e("NokiaStartup", "Deferred bridge creation failed", unavailable);
            failWebViewStartup(); return;
        }
        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            displayCorners = new com.nokialauncher.home.DisplayCornerAdapter(webView, getWindow().getDecorView());
            webView.getSettings().setAllowContentAccess(true);
            webView.getSettings().setAllowFileAccess(true);
            // Draw the same lightweight surface inside the WebView itself while
            // Chromium restores after a long background interval. Using a
            // drawable avoids a transparent hardware surface and its extra
            // compositing cost while preventing an opaque black first frame.
            webView.setBackgroundResource(R.drawable.launcher_window_background);
        }
        installRecoveringWebViewClient();
        configureImmersiveWindow();
        boolean bridgePresent = bridge != null && bridge.getWebView() != null;
        shellReadiness.start(BuildConfig.BILLING_ROLLOUT_ENABLED, bridgePresent);
        if (shellReadiness.isRecovery()) {
            showNativeRecovery();
            return;
        }
        bridgeResults.ready(getLifecycle().getCurrentState());
        // Parent callbacks already ran while the bridge was absent. Catch up only live phases.
        if (bridgePresent && getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) bridge.onStart();
        if (bridgePresent && getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
            bridge.getApp().fireStatusChange(true);
            bridge.onResume();
        }
    }

    /** Called by the packaged-shell PluginMethod on the UI thread, with its native WebView. */
    public boolean markPackagedShellReady(WebView source) {
        if (!permitsPackagedShell(source) || !shellReadiness.ready(source.getUrl(), true)) return false;
        startupStage("access-ui-ready");
        shellHandler.removeCallbacks(bootDeadline);
        shellShown = true; // a picture that finishes loading after this point is never shown
        return true;
    }

    /** Main-thread authority check for every native command from the current packaged Home. */
    public boolean permitsPackagedShell(WebView source) {
        if (Looper.myLooper() != Looper.getMainLooper() || isFinishing() || isDestroyed()) return false;
        boolean sameWebView = source != null && bridge != null && bridge.getWebView() == source;
        return shellReadiness.permits(sameWebView ? source.getUrl() : null, sameWebView);
    }

    private void showNativeRecovery() {
        discardIdleCover();
        shellHandler.removeCallbacks(bootDeadline);
        removeStartupSnapshot();
        if (recoveryView != null || isFinishing() || isDestroyed()) return;
        // Existing instance only: this lookup must never initialize a plugin, SDK or storage.
        PluginHandle plugin = bridge == null ? null : bridge.getPlugin("LauncherApps");
        if (plugin != null && plugin.getInstance() instanceof LauncherAppsPlugin) {
            ((LauncherAppsPlugin) plugin.getInstance()).enterNativeRecovery();
        }
        recoveryView = new BillingRecoveryView(this);
        // Replace this Activity's content only. A call/settings Activity above Home stays above it.
        setContentView(recoveryView);
    }

    @Override
    public void onStop() {
        discardIdleCover();
        super.onStop();
    }

    @Override
    public void onDestroy() {
        discardIdleCover();
        if (displayCorners != null) displayCorners.close();
        bridgeResults.sync(Lifecycle.State.DESTROYED);
        shellHandler.removeCallbacks(bootDeadline);
        shellReadiness.destroy();
        removeStartupSnapshot();
        recoveryView = null;
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            configureImmersiveWindow();
            startPendingBridge();
        }
    }

    @TargetApi(Build.VERSION_CODES.Q)
    @Override
    public void onTopResumedActivityChanged(boolean isTopResumedActivity) {
        super.onTopResumedActivityChanged(isTopResumedActivity);
        topResumed = isTopResumedActivity;
        if (!topResumed || !recreated || !bridgeLoadPending) return;
        // Relaunch can keep the focused window token without dispatching a new focus event.
        View decor = getWindow().getDecorView();
        decor.postOnAnimation(() -> decor.postOnAnimation(() -> {
            if (topResumed && getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                startPendingBridge();
            }
        }));
    }

    private void startPendingBridge() {
        if (!bridgeLoadPending || bridge != null || isFinishing() || isDestroyed()) return;
        bridgeLoadPending = false;
        startWebView();
    }

    @Override
    public void onResume() {
        super.onResume();
        configureImmersiveWindow();
    }

    /**
     * Let the launcher occupy the complete display, including the regions
     * normally reserved for the status and navigation bars. The React shell
     * already owns the full window, so this keeps the physical handset frame
     * continuous instead of leaving black system-bar bands above and below it.
     */
    private void configureImmersiveWindow() {
        WindowCompat.enableEdgeToEdge(getWindow());
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.hide(WindowInsetsCompat.Type.systemBars());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        sanitizeIntent(intent);
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.hasCategory(Intent.CATEGORY_HOME)) {
            dispatchHomeRequest();
        }
    }

    /**
     * The system Back key or gesture must never finish Home. Finishing made Android start a second MainActivity in a new
     * task, which rebuilt the WebView and reloaded the whole launcher (seconds of waiting, measured 2026-11-11 on OPPO
     * CPH2237). Back is delivered to the page as the launcher's own BACK key instead.
     */
    private void installSystemBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { dispatchBackRequest(); }
        });
    }

    private void dispatchBackRequest() {
        if (shellReadiness.isRecovery() || bridge == null || bridge.getWebView() == null) return;
        WebView webView = bridge.getWebView();
        webView.post(() -> {
            if (shellReadiness.isRecovery() || bridge == null || bridge.getWebView() != webView) return;
            webView.evaluateJavascript("window.dispatchEvent(new Event('nokia-back-request'));", null);
        });
    }

    private void dispatchHomeRequest() {
        if (shellReadiness.isRecovery() || bridge == null || bridge.getWebView() == null) return;
        PluginHandle plugin = bridge.getPlugin("LauncherApps");
        if (plugin != null && plugin.getInstance() instanceof LauncherAppsPlugin) {
            ((LauncherAppsPlugin) plugin.getInstance()).dismissBrowserForHome();
        }
        WebView webView = bridge.getWebView();
        webView.post(() -> {
            if (shellReadiness.isRecovery() || bridge == null || bridge.getWebView() != webView) return;
            webView.evaluateJavascript(
                "window.dispatchEvent(new Event('nokia-home-request'));",
                null
            );
        });
    }

    @TargetApi(Build.VERSION_CODES.O)
    private void installRecoveringWebViewClient() {
        if (bridge == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                if (displayCorners != null) displayCorners.onPageReady();
            }
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (displayCorners != null) { displayCorners.close(); displayCorners = null; }
                ViewParent parent = view.getParent();
                if (parent instanceof ViewGroup) {
                    ((ViewGroup) parent).removeView(view);
                }
                view.destroy();
                if (shellReadiness.rendererGone()) showNativeRecovery();
                return true;
            }
        });
    }

    private void sanitizeIntent(Intent intent) {
        if (intent != null && intent.getData() != null) {
            String dataString = intent.getData().toString();
            if (dataString.contains("view=keyboard")) {
                String cleanUrl = dataString.replace("view=keyboard", "view=launcher");
                intent.setData(Uri.parse(cleanUrl));
            }
        }
    }
}
