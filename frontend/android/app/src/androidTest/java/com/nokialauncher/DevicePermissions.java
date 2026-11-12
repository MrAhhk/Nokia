package com.nokialauncher;

import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayDeque;

/** Exercise denial in the isolated package; never grant access to personal data. */
final class DevicePermissions {
    /** Owner-authorized camera audit only; choose the OS one-time grant. */
    static void allowCameraOnceIfPresent() {
        long deadline = SystemClock.uptimeMillis() + 2000;
        do {
            AccessibilityNodeInfo root = InstrumentationRegistry.getInstrumentation().getUiAutomation().getRootInActiveWindow();
            if (root != null && String.valueOf(root.getPackageName()).contains("permissioncontroller")) {
                java.util.List<AccessibilityNodeInfo> messages = root.findAccessibilityNodeInfosByViewId("com.android.permissioncontroller:id/permission_message");
                boolean camera = messages.stream().anyMatch(n -> String.valueOf(n.getText()).contains("take pictures and record video"));
                if (camera) for (AccessibilityNodeInfo button : root.findAccessibilityNodeInfosByViewId("com.android.permissioncontroller:id/permission_allow_one_time_button")) {
                    if (!button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) throw new AssertionError("Cannot grant one-time camera access");
                    return;
                }
            }
            SystemClock.sleep(50);
        } while (SystemClock.uptimeMillis() < deadline);
    }
    static void denyIfPresent() {
        long deadline = SystemClock.uptimeMillis() + 1500;
        do {
            AccessibilityNodeInfo root = InstrumentationRegistry.getInstrumentation().getUiAutomation().getRootInActiveWindow();
            if (root != null && String.valueOf(root.getPackageName()).contains("permissioncontroller")) {
                ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>(); queue.add(root);
                while (!queue.isEmpty()) {
                    AccessibilityNodeInfo node = queue.removeFirst();
                    String id = node.getViewIdResourceName();
                    if (id != null && (id.endsWith("/permission_deny_button") || id.endsWith("/permission_deny_and_dont_ask_again_button"))) {
                        if (!node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) throw new AssertionError("Cannot deny isolated permission prompt");
                        SystemClock.sleep(150);
                        return;
                    }
                    for (int i=0; i<node.getChildCount(); i++) { AccessibilityNodeInfo child=node.getChild(i); if(child!=null)queue.add(child); }
                }
            }
            SystemClock.sleep(50);
        } while (SystemClock.uptimeMillis() < deadline);
    }
}
