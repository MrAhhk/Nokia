package com.nokialauncher;

import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Counts notifications for launcher status. Never reads notification content or reply actions. */
public class NokiaNotificationListener extends NotificationListenerService {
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
        refreshCount();
    }

    @Override public void onNotificationPosted(StatusBarNotification notification) { refreshCount(); }
    @Override public void onNotificationRemoved(StatusBarNotification notification) { refreshCount(); }

    public static Map<String, Integer> getPackageNotificationCounts() {
        return new HashMap<>(packageNotificationCounts);
    }

    private void cleanupState() {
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
        super.onDestroy();
    }

    private void refreshCount() {
        try {
            StatusBarNotification[] notifications = getActiveNotifications();
            activeNotificationCount = notifications == null ? 0 : notifications.length;
            Map<String, Integer> counts = new HashMap<>();
            if (notifications != null) {
                for (StatusBarNotification sbn : notifications) {
                    if (sbn != null && sbn.getPackageName() != null) {
                        String pkg = sbn.getPackageName();
                        Integer cur = counts.get(pkg);
                        counts.put(pkg, (cur == null ? 0 : cur) + 1);
                    }
                }
            }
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
        } catch (SecurityException ignored) {
            cleanupState();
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
            String flat1 = component.flattenToString();
            String flat2 = component.flattenToShortString();
            return enabled.contains(flat1) || enabled.contains(flat2) || enabled.contains(context.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }
}
