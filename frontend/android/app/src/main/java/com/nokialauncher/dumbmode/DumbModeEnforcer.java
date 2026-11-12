package com.nokialauncher.dumbmode;

import android.accessibilityservice.AccessibilityService;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Event-driven app/site rejection and real window dismissal. Creates no covering window or UI.
 * Bounded accessibility reads stay off the main thread. No idle polling, page-text matching,
 * browsing history, retained roots or extra Activity/WebView.
 */
public final class DumbModeEnforcer implements AutoCloseable {
    private static volatile DumbModeEnforcer current;
    private volatile long scans, browserScans, addressNodes, blockedAddresses, lastScanMs;
    private volatile long dismissalActions, acceptedDismissals;
    private volatile String lastBrowser = "", lastAddressId = "", lastAddressKind = "";
    private volatile boolean lastAddressVisible;
    private final AccessibilityService service;
    private final DumbModeController mode;
    private final BooleanSupplier consent;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> new Thread(r, "nokia-block-windows"));
    // App identity never queues behind popup-tree traversal or browser inspection.
    private final ExecutorService foregroundWorker = Executors.newSingleThreadExecutor(r -> new Thread(r, "nokia-block-foreground"));
    private final DumbModeRejectionPolicy appRejection = new DumbModeRejectionPolicy();
    private final DumbModeRejectionPolicy webRejection = new DumbModeRejectionPolicy();
    private final Set<String> popupEpisodes = new HashSet<>();
    private final Map<Integer, String> windowPackages = new HashMap<>();
    private final Set<Integer> customTabWindows = new HashSet<>();
    private volatile long homeRequests;
    private volatile long foregroundScans, lastForegroundMs, fastEventRequests;
    private final ArrayDeque<Long> homeAckMs = new ArrayDeque<>();
    private String measuredEntry;
    private long measuredSince;
    private final Runnable policyChanged = this::refresh;
    private final Runnable retry = this::requestForeground;
    private final Runnable popupRetry = this::requestScan;
    private volatile boolean closed;
    private boolean running, dirty, foregroundRunning, foregroundDirty;
    private int popupRetries;
    private volatile long generation;
    private volatile long webGeneration;
    private volatile long acceptedExternalTabCloses;

    private static final class Rejection {
        final String pkg;
        final int id;
        final boolean foreground;
        Rejection(String pkg, int id, boolean foreground) {
            this.pkg = pkg; this.id = id; this.foreground = foreground;
        }
    }

    public static com.getcapacitor.JSObject diagnostics() {
        DumbModeEnforcer e = current;
        com.getcapacitor.JSObject d = new com.getcapacitor.JSObject();
        if (e != null) {
            d.put("scans", e.scans); d.put("browserScans", e.browserScans);
            d.put("addressNodes", e.addressNodes); d.put("blockedAddresses", e.blockedAddresses);
            d.put("lastScanMs", e.lastScanMs); d.put("running", e.running);
            d.put("lastBrowser", e.lastBrowser); d.put("lastAddressId", e.lastAddressId);
            d.put("lastAddressVisible", e.lastAddressVisible); d.put("lastAddressKind", e.lastAddressKind);
            d.put("dismissalActions", e.dismissalActions); d.put("acceptedDismissals", e.acceptedDismissals);
            d.put("homeRequests", e.homeRequests);
            d.put("foregroundScans", e.foregroundScans); d.put("lastForegroundMs", e.lastForegroundMs);
            d.put("fastEventRequests", e.fastEventRequests);
            d.put("acceptedExternalTabCloses", e.acceptedExternalTabCloses);
            synchronized (e.homeAckMs) { d.put("appHomeAckMs", new org.json.JSONArray(e.homeAckMs)); }
        }
        return d;
    }

    public DumbModeEnforcer(AccessibilityService service, DumbModeController mode, BooleanSupplier consent) {
        this.service = service; this.mode = mode; this.consent = consent;
        current = this; mode.addEnforcementListener(policyChanged); refresh();
    }

    public void refresh() {
        if (closed) return;
        generation++; // Policy/lifecycle changes only. UI event churn cannot starve app rejection.
        webGeneration++;
        main.removeCallbacks(retry); main.removeCallbacks(popupRetry);
        appRejection.reset(); webRejection.reset(); popupEpisodes.clear(); windowPackages.clear();
        customTabWindows.clear();
        measuredEntry = null;
        if (!consent.getAsBoolean() || !mode.hasRestrictions()) {
            return;
        }
        popupRetries = 0; requestForeground(); requestScan();
    }

    private boolean available() { return !closed && mode.hasRestrictions() && consent.getAsBoolean(); }

    public void event(AccessibilityEvent e) {
        if (!available()) return;
        String pkg = e.getPackageName() == null ? "" : e.getPackageName().toString();
        int type = e.getEventType();
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && DumbModeWebPolicy.isBrowser(pkg)) {
            String clazz = e.getClassName() == null ? "" : e.getClassName().toString();
            if ("org.chromium.chrome.browser.customtabs.CustomTabActivity".equals(clazz)
                    || "org.chromium.chrome.browser.customtabs.TranslucentCustomTabActivity".equals(clazz)) customTabWindows.add(e.getWindowId());
            else if (clazz.endsWith("Activity")) customTabWindows.remove(e.getWindowId());
        }
        if (DumbModeWebPolicy.isBrowser(pkg) && (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
                || type == AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED || type == AccessibilityEvent.TYPE_VIEW_FOCUSED
                || type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)) {
            AccessibilityNodeInfo source = e.getSource();
            try {
                // Keep URL-observation cancellation separate from app rejection. Ordinary
                // webpage content churn must not invalidate a stable address observation.
                if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
                        || (source == null && type == AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED)
                        || (source != null && DumbModeWebPolicy.isAddressField(pkg, source.getViewIdResourceName()))) webGeneration++;
            } finally { if (source != null) source.recycle(); }
        }
        boolean transition = type == AccessibilityEvent.TYPE_WINDOWS_CHANGED || type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED;
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && !pkg.isEmpty()) {
            // A package event alone is not foreground proof (bubbles emit these).
            // Match it to the actual focused application window; no tree read is required.
            String knownOwner = windowPackages.get(e.getWindowId());
            if (!isSystemDecor(pkg) && (knownOwner == null || knownOwner.equals(pkg)) && focusedWindow(e.getWindowId())) {
                windowPackages.put(e.getWindowId(), pkg);
                observeApp(pkg, e.getWindowId());
                if (mode.isBlocked(pkg)) fastEventRequests++;
            }
        }
        if (transition || mode.isBlocked(pkg) || DumbModeWebPolicy.isBrowser(pkg)) requestForeground();
        if (transition || mode.isBlocked(pkg) || type == AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) {
            requestScan();
        }
    }

    /** Window metadata only. Never let an old accessibility-active app beat focused Home. */
    private boolean focusedWindow(int id) {
        try {
            for (AccessibilityWindowInfo window : service.getWindows())
                if (window.getId() == id && window.isFocused()
                        && window.getType() == AccessibilityWindowInfo.TYPE_APPLICATION) return true;
        } catch (RuntimeException unavailable) { /* Bounded identity worker retries below. */ }
        return false;
    }

    private void observeApp(String pkg, int id) {
        long now = SystemClock.uptimeMillis();
        mode.observeForegroundPackage(pkg);
        if (mode.isBlocked(pkg)) {
            if (!key(pkg, id).equals(measuredEntry)) { measuredEntry = key(pkg, id); measuredSince = now; }
            if (appRejection.observeBlocked(key(pkg, id), now)) redirect();
        } else {
            if (measuredEntry != null && service.getPackageName().equals(pkg)) synchronized (homeAckMs) {
                if (homeAckMs.size() == 16) homeAckMs.removeFirst();
                homeAckMs.addLast(now - measuredSince);
            }
            measuredEntry = null;
            appRejection.observeAllowed(key(pkg, id));
        }
        if (mode.isBlocked(pkg) || !DumbModeWebPolicy.isBrowser(pkg)) webRejection.observeAllowed(key(pkg, id));
        scheduleVerification();
    }

    private void scheduleVerification() {
        main.removeCallbacks(retry);
        if (!available()) return;
        long now = SystemClock.uptimeMillis();
        long app = appRejection.nextCheckDelayMs(now), web = webRejection.nextCheckDelayMs(now);
        long delay = app < 0 ? web : web < 0 ? app : Math.min(app, web);
        if (delay >= 0) main.postDelayed(retry, Math.max(1, delay));
    }

    /** Resolve only one foreground root; no popup traversal on the app/Home path. */
    private void requestForeground() {
        if (!available()) return;
        if (foregroundRunning) { foregroundDirty = true; return; }
        foregroundRunning = true; foregroundDirty = false;
        final long epoch = generation;
        final long addressEpoch = webGeneration;
        final Map<Integer, String> hints = new HashMap<>(windowPackages);
        final Set<Integer> customTabs = new HashSet<>(customTabWindows);
        try {
            foregroundWorker.execute(() -> {
                long started = SystemClock.uptimeMillis(); foregroundScans++;
                int id = -1; String pkg = null; Boolean website = null; boolean externalClose = false;
                Set<Integer> present = new HashSet<>();
                try {
                    AccessibilityWindowInfo target = null;
                    List<AccessibilityWindowInfo> windows = service.getWindows();
                    for (int i = 0; i < windows.size() && i < 16; i++) {
                        AccessibilityWindowInfo w = windows.get(i); present.add(w.getId());
                        if (w.getType() == AccessibilityWindowInfo.TYPE_INPUT_METHOD
                                || w.getType() == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) continue;
                        if (w.isFocused()) target = w;
                        if (target == null && w.isActive()) target = w;
                    }
                    if (target != null) {
                        id = target.getId();
                        AccessibilityNodeInfo root = target.getRoot();
                        if (root != null) try {
                            pkg = root.getPackageName() == null ? null : root.getPackageName().toString();
                            // Publish package rejection before URL inspection, using a separate callback.
                            final String identity = pkg; final int windowId = id;
                            if (identity != null && !isSystemDecor(identity)) main.post(() -> {
                                if (epoch == generation && available() && focusedWindow(windowId)) observeApp(identity, windowId);
                            });
                            if (pkg != null && !mode.isBlocked(pkg) && DumbModeWebPolicy.isBrowser(pkg)) {
                                website = blockedAddress(root, pkg);
                                if (Boolean.TRUE.equals(website) && customTabs.contains(id))
                                    externalClose = closeExternalCustomTab(root, pkg, id, epoch, addressEpoch);
                            }
                        } finally { root.recycle(); }
                        else pkg = hints.get(id); // Validated window-state identity survives unavailable UI trees.
                    }
                } catch (RuntimeException transientWindow) { /* Independent per-entry readiness budget. */ }
                final int observedId = id; final String observed = pkg; final Boolean blockedSite = website;
                final boolean closeAccepted = externalClose;
                lastForegroundMs = SystemClock.uptimeMillis() - started;
                main.post(() -> {
                    foregroundRunning = false;
                    if (!available()) return;
                    if (epoch != generation) { requestForeground(); return; }
                    windowPackages.keySet().retainAll(present);
                    customTabWindows.retainAll(present);
                    if (closeAccepted) {
                        // The scoped close action intentionally changes focus before Home.
                        // Do not mistake that resulting transition for a stale URL callback.
                        webRejection.observeAllowed("closed-custom-tab");
                        redirect(); requestForeground(); return;
                    }
                    // Do not invalidate a valid app result for unrelated window/content events.
                    if (observed != null && !isSystemDecor(observed) && focusedWindow(observedId)) {
                        windowPackages.put(observedId, observed);
                        observeApp(observed, observedId);
                        if (!mode.isBlocked(observed) && DumbModeWebPolicy.isBrowser(observed) && addressEpoch != webGeneration) {
                            // A newer URL in this same window supersedes both stale blocked
                            // and stale allowed results. Re-read without delaying app rejection.
                            webRejection.observeUnavailable("address:" + observedId, SystemClock.uptimeMillis());
                            foregroundDirty = true;
                        } else if (!mode.isBlocked(observed) && blockedSite != null) {
                            if (blockedSite) {
                                if (webRejection.observeBlocked(key(observed, observedId), SystemClock.uptimeMillis())) redirect();
                            } else webRejection.observeAllowed(key(observed, observedId));
                        } else if (!mode.isBlocked(observed) && DumbModeWebPolicy.isBrowser(observed))
                            webRejection.observeUnavailable("address:" + observedId, SystemClock.uptimeMillis());
                    } else {
                        String transition = "window:" + observedId;
                        appRejection.observeUnavailable(transition, SystemClock.uptimeMillis());
                        webRejection.observeUnavailable(transition, SystemClock.uptimeMillis());
                    }
                    scheduleVerification();
                    if (foregroundDirty) { foregroundDirty = false; requestForeground(); }
                });
            });
        } catch (RejectedExecutionException stopped) { foregroundRunning = false; }
    }

    private void requestScan() {
        if (closed || !consent.getAsBoolean() || !mode.hasRestrictions()) return;
        if (running) { dirty = true; return; }
        running = true; dirty = false;
        final long epoch = generation;
        try {
            worker.execute(() -> {
                final long started = SystemClock.uptimeMillis(); scans++;
                List<Rejection> found = new ArrayList<>();
                boolean complete = true;
                try {
                    List<AccessibilityWindowInfo> windows = service.getWindows();
                    if (windows.isEmpty()) complete = false;
                    for (int i = 0; i < windows.size() && i < 16; i++) {
                        AccessibilityWindowInfo window = windows.get(i);
                        if (window.getType() == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY
                                || window.getType() == AccessibilityWindowInfo.TYPE_INPUT_METHOD) continue;
                        AccessibilityNodeInfo root = window.getRoot();
                        if (root == null) { if (window.isActive() || window.isFocused()) complete = false; continue; }
                        try {
                            if (!root.isVisibleToUser()) { if (window.isFocused()) complete = false; continue; }
                            String pkg = String.valueOf(root.getPackageName());
                            boolean foreground = window.isActive() || window.isFocused();
                            String blockedPackage = mode.isBlocked(pkg) ? pkg : null;
                            // Android's caption/decor can own the root of an application window.
                            // Only application windows get this package-only descendant check; never a mixed notification shade.
                            if (blockedPackage == null && window.getType() == AccessibilityWindowInfo.TYPE_APPLICATION
                                    && isSystemDecor(pkg)) blockedPackage = blockedDescendant(root);
                            if (blockedPackage == null) continue;
                            Rect bounds = new Rect(); window.getBoundsInScreen(bounds);
                            // Ordinary full-screen Activities are already rejected by the fast lane.
                            // Searching their entire tree for a popup close button only adds Binder latency.
                            android.util.DisplayMetrics display = service.getResources().getDisplayMetrics();
                            if (window.getType() == AccessibilityWindowInfo.TYPE_APPLICATION
                                    && (android.os.Build.VERSION.SDK_INT < 26 || !window.isInPictureInPictureMode())
                                    && bounds.width() >= display.widthPixels * 0.8f
                                    && bounds.height() >= display.heightPixels * 0.8f) continue;
                            if (blockedPackage != null && epoch == generation && !closed && consent.getAsBoolean()
                                    && mode.isBlocked(blockedPackage)) {
                                final String targetPackage = blockedPackage;
                                dismissWindow(root, bounds, () -> epoch == generation && !closed
                                        && consent.getAsBoolean() && mode.isBlocked(targetPackage));
                            }
                            found.add(new Rejection(blockedPackage,
                                    window.getId(), foreground));
                        } finally { root.recycle(); }
                    }
                } catch (RuntimeException unavailable) { complete = false; }
                lastScanMs = SystemClock.uptimeMillis() - started;
                final boolean scanned = complete;
                main.post(() -> {
                    running = false;
                    if (closed) return;
                    if (epoch != generation) { requestScan(); return; }
                    if (!consent.getAsBoolean() || !mode.hasRestrictions()) { popupEpisodes.clear(); return; }
                    Set<String> visibleRejections = new HashSet<>();
                    for (Rejection r : found) {
                        visibleRejections.add(key(r.pkg, r.id));
                    }
                    if (scanned) popupEpisodes.retainAll(visibleRejections);
                    boolean exit = false;
                    // A persistent popup remains a dismissal target, not a reason to
                    // keep restarting Home after Home has already become foreground.
                    for (Rejection r : found) {
                        if (popupEpisodes.add(key(r.pkg, r.id))) { popupRetries = 0; exit = true; }
                    }
                    if (exit) redirect();
                    // A finite verification burst checks HOME/dismissal delivery. No recurring idle scan.
                    if ((!found.isEmpty() || !scanned) && popupRetries++ < 4) {
                        main.removeCallbacks(popupRetry); main.postDelayed(popupRetry, 80);
                    }
                    if (dirty) { dirty = false; requestScan(); }
                });
            });
        } catch (RejectedExecutionException stopped) { running = false; }
    }

    private static boolean isSystemDecor(String pkg) {
        return "android".equals(pkg) || "com.android.systemui".equals(pkg)
                || "com.oplus.systemui".equals(pkg) || "com.oplus.zoomwindow".equals(pkg);
    }

    /** Only a browser-owned, visible toolbar close control. Never open a tab switcher,
     * press Back through history, close all tabs, or match webpage text. */
    private boolean closeExternalCustomTab(AccessibilityNodeInfo root, String pkg, int windowId, long epoch, long addressEpoch) {
        List<AccessibilityNodeInfo> controls = root.findAccessibilityNodeInfosByViewId(pkg + ":id/close_button");
        Rect window = new Rect(); root.getBoundsInScreen(window);
        int toolbarHeight = (int) (128 * service.getResources().getDisplayMetrics().density);
        boolean accepted = false;
        for (AccessibilityNodeInfo control : controls) try {
            Rect bounds = new Rect(); control.getBoundsInScreen(bounds);
            if (!accepted && control.isVisibleToUser() && control.isClickable()
                    && pkg.contentEquals(control.getPackageName() == null ? "" : control.getPackageName())
                    && window.contains(bounds.centerX(), bounds.centerY()) && bounds.centerY() <= window.top + toolbarHeight
                    && available() && epoch == generation && addressEpoch == webGeneration && focusedWindow(windowId)) {
                accepted = control.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                if (accepted) acceptedExternalTabCloses++;
            }
        } finally { control.recycle(); }
        return accepted;
    }

    private String blockedDescendant(AccessibilityNodeInfo root) {
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(AccessibilityNodeInfo.obtain(root));
        try {
            int visited = 0;
            while (!queue.isEmpty() && visited++ < 48) {
                AccessibilityNodeInfo node = queue.removeFirst();
                try {
                    String pkg = String.valueOf(node.getPackageName());
                    if (mode.isBlocked(pkg)) return pkg;
                    for (int i = 0; i < node.getChildCount() && queue.size() < 48; i++) {
                        AccessibilityNodeInfo child = node.getChild(i); if (child != null) queue.addLast(child);
                    }
                } finally { node.recycle(); }
            }
            return null;
        } finally { while (!queue.isEmpty()) queue.removeFirst().recycle(); }
    }

    /** All actions are scoped to a currently visible, selected blocked window. */
    private boolean dismissWindow(AccessibilityNodeInfo root, Rect windowBounds, BooleanSupplier valid) {
        dismissalActions++;
        if (!valid.getAsBoolean()) return false;
        if (root.performAction(AccessibilityNodeInfo.ACTION_DISMISS)) { acceptedDismissals++; return true; }
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(AccessibilityNodeInfo.obtain(root));
        try {
            int visited = 0;
            while (!queue.isEmpty() && visited++ < 64) {
                AccessibilityNodeInfo node = queue.removeFirst();
                try {
                    if (node.isVisibleToUser()) {
                        if (!valid.getAsBoolean()) return false;
                        if (node.isDismissable() && valid.getAsBoolean() && node.performAction(AccessibilityNodeInfo.ACTION_DISMISS)) {
                            acceptedDismissals++; return true;
                        }
                        CharSequence description = node.getContentDescription();
                        if (DumbModeDismissPolicy.isCloseControl(node.getViewIdResourceName(),
                                description == null ? null : description.toString()) && clickCloseControl(node, windowBounds, valid)) {
                            acceptedDismissals++; return true;
                        }
                    }
                    for (int i = 0; i < node.getChildCount() && queue.size() < 64; i++) {
                        AccessibilityNodeInfo child = node.getChild(i); if (child != null) queue.addLast(child);
                    }
                } finally { node.recycle(); }
            }
            return false;
        } finally { while (!queue.isEmpty()) queue.removeFirst().recycle(); }
    }

    private boolean clickCloseControl(AccessibilityNodeInfo control, Rect windowBounds, BooleanSupplier valid) {
        AccessibilityNodeInfo node = AccessibilityNodeInfo.obtain(control);
        try {
            for (int i = 0; i < 3 && node != null; i++) {
                Rect bounds = new Rect(); node.getBoundsInScreen(bounds);
                if (!windowBounds.contains(bounds.centerX(), bounds.centerY())) return false;
                if (!valid.getAsBoolean()) return false;
                if (node.isClickable() && valid.getAsBoolean() && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
                AccessibilityNodeInfo parent = node.getParent(); node.recycle(); node = parent;
            }
            return false;
        } finally { if (node != null) node.recycle(); }
    }

    private Boolean blockedAddress(AccessibilityNodeInfo root, String pkg) {
        browserScans++; lastBrowser = pkg;
        boolean addressKnown = false;
        for (String id : DumbModeWebPolicy.addressIds(pkg)) {
            List<AccessibilityNodeInfo> matches = root.findAccessibilityNodeInfosByViewId(id);
            addressNodes += matches.size(); if (!matches.isEmpty()) lastAddressId = id;
            boolean blocked = false;
            for (AccessibilityNodeInfo node : matches) {
                try {
                    String address = node.getText() == null ? null : node.getText().toString();
                    if (DumbModeWebPolicy.hasAddressHost(address)) addressKnown = true;
                    lastAddressVisible = node.isVisibleToUser();
                    // Hidden browser toolbars can still expose the current exact address node.
                    if (com.nokialauncher.BuildConfig.DEBUG) {
                        String lower = address == null ? "" : address.toLowerCase(Locale.ROOT);
                        lastAddressKind = lower.contains("youtube") ? "youtube" : lower.contains("facebook") ? "facebook"
                                : lower.contains("threads") ? "threads" : lower.contains("example.com") ? "example" : "other";
                    }
                    if (mode.isWebUrlBlocked(address)) blocked = true;
                } finally { node.recycle(); }
            }
            if (blocked) { blockedAddresses++; return true; }
        }
        return addressKnown ? Boolean.FALSE : null;
    }

    private static String key(String pkg, int windowId) { return pkg + ":" + windowId; }

    private void redirect() { homeRequests++; mode.returnHomeAfterBlock(); }

    @Override public void close() {
        if (closed) return;
        closed = true; if (current == this) current = null; generation++;
        mode.removeEnforcementListener(policyChanged); main.removeCallbacksAndMessages(null);
        appRejection.reset(); webRejection.reset(); popupEpisodes.clear(); windowPackages.clear();
        customTabWindows.clear();
        worker.shutdownNow(); foregroundWorker.shutdownNow();
    }
}
