package com.nokialauncher.ads;

import android.content.Context;
import android.content.SharedPreferences;

/** Small per-device ad state that must survive the process: no user data, only counters and sizes. */
public final class AdsPrefs {
    private static final String FILE = "nokia_ads";
    private static final String KEY_FREE_LAST_SESSION = "free_last_session";
    private static final String KEY_BANNER_W = "banner_slot_w";
    private static final String KEY_BANNER_H = "banner_slot_h";
    private static final String KEY_HOME_RETURNS = "home_returns";

    private AdsPrefs() { }

    static SharedPreferences get(Context context) {
        return context.getApplicationContext().getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    /** The last confirmed session was free (ads allowed). Gates every request made before billing is known. */
    public static boolean freeLastSession(Context context) { return get(context).getBoolean(KEY_FREE_LAST_SESSION, false); }

    public static void setFreeLastSession(Context context, boolean free) {
        get(context).edit().putBoolean(KEY_FREE_LAST_SESSION, free).apply();
    }

    private static final String KEY_PASS_GRANTED = "pass_granted_at";
    private static final String KEY_PASS_EXPIRES = "pass_expires_at";

    /** {grantedAtMs, expiresAtMs} of the rewarded ad-free pass (zeros when none). */
    static long[] adFreePass(Context context) {
        SharedPreferences p = get(context);
        return new long[] { p.getLong(KEY_PASS_GRANTED, 0), p.getLong(KEY_PASS_EXPIRES, 0) };
    }

    static void setAdFreePass(Context context, long grantedAtMs, long expiresAtMs) {
        get(context).edit().putLong(KEY_PASS_GRANTED, grantedAtMs).putLong(KEY_PASS_EXPIRES, expiresAtMs).commit();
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

    /** Persisted Home-return interstitial cadence count so OEM process kills do not reset progress. */
    static int homeReturns(Context context) {
        return Math.max(0, get(context).getInt(KEY_HOME_RETURNS, 0));
    }

    static void setHomeReturns(Context context, int count) {
        get(context).edit().putInt(KEY_HOME_RETURNS, Math.max(0, count)).apply();
    }
}
