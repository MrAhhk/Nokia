package com.nokialauncher.dumbmode;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Exact UI controls only. Never interpret delete/clear/account actions as window dismissal. */
public final class DumbModeDismissPolicy {
    private static final Set<String> CLOSE_IDS = new HashSet<>(Arrays.asList(
        "close_window", "close_window_button", "caption_close", "close_floating_window",
        "floating_window_close", "zoom_close", "zoom_close_button", "close_zoom_window",
        "chat_head_close_button", "close_chat_head", "bubble_dismiss", "bubble_dismiss_button", "bubble_dismiss_icon"
    ));
    private static final Set<String> CLOSE_DESCRIPTIONS = new HashSet<>(Arrays.asList(
        "close window", "close floating window", "close popup", "dismiss popup",
        "close chat head", "close chat heads", "close bubble", "dismiss bubble"
    ));

    public static boolean isCloseControl(String resourceId, String description) {
        if (resourceId != null) {
            int separator = resourceId.indexOf(":id/");
            if (separator >= 0 && CLOSE_IDS.contains(resourceId.substring(separator + 4))) return true;
        }
        return description != null && CLOSE_DESCRIPTIONS.contains(description.trim().toLowerCase(Locale.ROOT));
    }

    private DumbModeDismissPolicy() {}
}
