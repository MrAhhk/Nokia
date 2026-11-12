package com.nokialauncher;

import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/** Counts notifications and dismisses blocked-app notifications/bubbles locally. Never reads their content. */
public class NokiaNotificationListener extends NotificationListenerService {
    private final Handler countMain = new Handler(Looper.getMainLooper());
    private final ExecutorService countWorker = Executors.newSingleThreadExecutor(runnable ->
        new Thread(runnable, "nokia-notification-count"));
    // Main-thread lifecycle state; at most one provider query can exist, plus one latest refresh.
    private boolean refreshQueued;
    private com.nokialauncher.dumbmode.DumbModeController mode;
    private final Runnable restrictionChanged = this::suppressBlockedNotifications;
    private void suppressBlockedNotifications() {
        if (instance != this || mode == null) return;
        try { countWorker.execute(() -> {
            if (instance != this) return;
            try { StatusBarNotification[] items = getActiveNotifications();
                if (items != null) for (StatusBarNotification item : items) dismissIfBlocked(item);
            } catch (RuntimeException revoked) { /* Access remains optional and can be revoked. */ }
            countMain.post(() -> { if (instance == this) requestRefresh(); });
        }); } catch (RejectedExecutionException stopped) {}
    }
    private boolean dismissIfBlocked(StatusBarNotification item) {
        if (item == null || mode == null || !mode.isBlocked(item.getPackageName())) return false;
        try { cancelNotification(item.getKey()); return true; } catch (RuntimeException revoked) { return false; }
    }
    private long refreshGeneration;
    private static volatile int activeNotificationCount;
    public static volatile NokiaNotificationListener instance;
    private static volatile NotificationCountListener countListener;
    private static final Map<String, Integer> packageNotificationCounts = new ConcurrentHashMap<>();
    private static volatile int lastReportedTotalCount = -1;
    private static final Map<String, Integer> lastReportedPackageCounts = new ConcurrentHashMap<>();

    public interface NotificationCountListener {
        void onNotificationCountsChanged(Map<String, Integer> counts, int totalCount);
    }

    public static synchronized void setCountListener(NotificationCountListener listener) {
        countListener = listener;
    }

    public static synchronized void clearCountListener(NotificationCountListener listener) {
        if (countListener == listener) countListener = null;
    }

    public static void ensureBound(Context context) {
        if (context != null && instance == null && hasAccess(context)
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try { requestRebind(new ComponentName(context, NokiaNotificationListener.class)); }
            catch (RuntimeException ignored) {}
        }
    }

    @Override public void onListenerConnected() {
        instance = this;
        mode = com.nokialauncher.dumbmode.DumbModeController.get(this);
        mode.addEnforcementListener(restrictionChanged);
        suppressBlockedNotifications();
        requestRefresh();
    }

    @Override public void onNotificationPosted(StatusBarNotification notification) { dismissIfBlocked(notification); requestRefresh(); }
    @Override public void onNotificationRemoved(StatusBarNotification notification) { requestRefresh(); }

    public static Map<String, Integer> getPackageNotificationCounts() {
        return new HashMap<>(packageNotificationCounts);
    }

    private void cleanupState() {
        if (instance != this) return; // An old service must not erase a replacement's status.
        refreshGeneration++;
        if (mode != null) mode.removeEnforcementListener(restrictionChanged);
        instance = null;
        activeNotificationCount = 0;
        lastReportedTotalCount = -1;
        lastReportedPackageCounts.clear();
        packageNotificationCounts.clear();
        NotificationCountListener listener = countListener;
        if (listener != null) {
            try { listener.onNotificationCountsChanged(new HashMap<>(), 0); }
            catch (RuntimeException ignored) {}
        }
    }

    @Override public void onListenerDisconnected() {
        cleanupState();
        ensureBound(this);
    }

    @Override public void onDestroy() {
        cleanupState();
        countMain.removeCallbacksAndMessages(null);
        countWorker.shutdownNow(); // Never wait for a stalled system Binder call.
        super.onDestroy();
    }

    private void requestRefresh() {
        refreshGeneration++;
        scheduleRefresh();
    }

    private void scheduleRefresh() {
        if (instance != this || refreshQueued) return;
        refreshQueued = true;
        final long generation = refreshGeneration;
        try { countWorker.execute(() -> {
            Map<String, Integer> counts = new HashMap<>();
            int total = 0;
            boolean denied = false, failed = false;
            try {
                StatusBarNotification[] notifications = getActiveNotifications();
                total = notifications == null ? 0 : notifications.length;
                if (notifications != null) {
                    for (StatusBarNotification sbn : notifications) {
                        if (sbn != null && sbn.getPackageName() != null) {
                            String pkg = sbn.getPackageName();
                            Integer cur = counts.get(pkg);
                            counts.put(pkg, (cur == null ? 0 : cur) + 1);
                        }
                    }
                }
            } catch (SecurityException revoked) { denied = true; }
              catch (RuntimeException unavailable) { failed = true; }
            final int resultTotal = total;
            final boolean accessDenied = denied, unavailable = failed;
            countMain.post(() -> {
                refreshQueued = false;
                if (instance != this) return;
                if (generation != refreshGeneration) { scheduleRefresh(); return; }
                if (accessDenied) cleanupState();
                else if (!unavailable) publishCounts(counts, resultTotal);
            });
        }); } catch (RejectedExecutionException destroyed) { refreshQueued = false; }
    }

    private void publishCounts(Map<String, Integer> counts, int total) {
            activeNotificationCount = total;
            packageNotificationCounts.clear();
            packageNotificationCounts.putAll(counts);
            if (activeNotificationCount == lastReportedTotalCount && counts.equals(lastReportedPackageCounts)) {
                return;
            }
            lastReportedTotalCount = activeNotificationCount;
            lastReportedPackageCounts.clear();
            lastReportedPackageCounts.putAll(counts);

            NotificationCountListener listener = countListener;
            if (listener != null) {
                try {
                    listener.onNotificationCountsChanged(counts, activeNotificationCount);
                } catch (Exception ignored) {}
            }
    }

    public static int getActiveNotificationCount() {
        return activeNotificationCount;
    }

    public static boolean hasAccess(Context context) {
        if (context == null) return false;
        try {
            String enabled = Settings.Secure.getString(
                context.getContentResolver(),
                "enabled_notification_listeners"
            );
            if (enabled == null) return false;
            ComponentName component = new ComponentName(context, NokiaNotificationListener.class);
            for (String value : enabled.split(":")) {
                if (component.equals(ComponentName.unflattenFromString(value))) return true;
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }
}
