package com.nokialauncher.ads;

import android.content.Context;
import android.content.SharedPreferences;

/** Small per-device ad state that must survive the process: no user data, only counters and sizes. */
final class AdsPrefs {
    private static final String FILE = "nokia_ads";
    private static final String KEY_FREE_LAST_SESSION = "free_last_session";
    private static final String KEY_BANNER_W = "banner_slot_w";
    private static final String KEY_BANNER_H = "banner_slot_h";

    private AdsPrefs() { }

    static SharedPreferences get(Context context) {
        return context.getApplicationContext().getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    /** The last confirmed session was free (ads allowed). Gates every request made before billing is known. */
    static boolean freeLastSession(Context context) { return get(context).getBoolean(KEY_FREE_LAST_SESSION, false); }

    static void setFreeLastSession(Context context, boolean free) {
        get(context).edit().putBoolean(KEY_FREE_LAST_SESSION, free).apply();
    }

    /** Last bound banner slot size in px, or null. */
    static int[] bannerSlot(Context context) {
        SharedPreferences p = get(context);
        int w = p.getInt(KEY_BANNER_W, 0), h = p.getInt(KEY_BANNER_H, 0);
        return w > 0 && h > 0 ? new int[] { w, h } : null;
    }

    static void setBannerSlot(Context context, int width, int height) {
        get(context).edit().putInt(KEY_BANNER_W, width).putInt(KEY_BANNER_H, height).apply();
    }
}
