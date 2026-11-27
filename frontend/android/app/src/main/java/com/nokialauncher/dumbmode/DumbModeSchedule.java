package com.nokialauncher.dumbmode;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import java.util.Calendar;
import java.util.Locale;

/**
 * Pure recurring daily schedule for Dumb Mode plus small SharedPreferences store.
 * Supports same-day windows (e.g. Work 9 AM – 5 PM) and overnight windows (e.g. Night 10 PM – 7 AM).
 */
public final class DumbModeSchedule {
    public static final String PRESET_OFF = "off";
    public static final String PRESET_WORK = "work";
    public static final String PRESET_NIGHT = "night";
    public static final String PRESET_CUSTOM = "custom";

    public static final int WORK_START = 9 * 60;   // 9:00 AM
    public static final int WORK_END = 17 * 60;    // 5:00 PM
    public static final int NIGHT_START = 22 * 60; // 10:00 PM
    public static final int NIGHT_END = 7 * 60;    // 7:00 AM

    private static final String PREFS = "nokia_dumb_mode_schedule";

    public final boolean enabled;
    public final String preset;
    public final int startMinutes;
    public final int endMinutes;
    public final boolean scheduledSession;
    public final String skippedWindowKey;
    public final int completedSessions;

    public DumbModeSchedule(boolean enabled, String preset, int startMinutes, int endMinutes,
                            boolean scheduledSession, String skippedWindowKey, int completedSessions) {
        this.enabled = enabled && startMinutes != endMinutes;
        this.preset = normalizePreset(preset, this.enabled);
        this.startMinutes = clampMinutes(startMinutes);
        this.endMinutes = clampMinutes(endMinutes);
        this.scheduledSession = scheduledSession;
        this.skippedWindowKey = skippedWindowKey == null ? "" : skippedWindowKey;
        this.completedSessions = Math.max(0, completedSessions);
    }

    public static DumbModeSchedule defaults() {
        return new DumbModeSchedule(false, PRESET_OFF, WORK_START, WORK_END, false, "", 0);
    }

    public static int clampMinutes(int value) {
        if (value < 0) return 0;
        if (value > 1439) return 1439;
        return value;
    }

    public static String normalizePreset(String raw, boolean enabled) {
        if (!enabled) return PRESET_OFF;
        if (PRESET_WORK.equals(raw) || PRESET_NIGHT.equals(raw) || PRESET_CUSTOM.equals(raw)) return raw;
        return PRESET_CUSTOM;
    }

    /** True when minuteOfDay [0..1439] falls inside [startMinutes, endMinutes), including overnight wrap. */
    public static boolean isInWindow(int minuteOfDay, int startMinutes, int endMinutes) {
        if (startMinutes == endMinutes) return false;
        if (startMinutes < endMinutes) {
            return minuteOfDay >= startMinutes && minuteOfDay < endMinutes;
        }
        return minuteOfDay >= startMinutes || minuteOfDay < endMinutes;
    }

    public boolean isInWindowNow(Calendar now) {
        if (!enabled) return false;
        int minute = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        return isInWindow(minute, startMinutes, endMinutes);
    }

    /** Unique key for the currently active window occurrence anchored to the window's start date. */
    public String windowKey(Calendar now) {
        Calendar startDay = (Calendar) now.clone();
        int minute = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        if (startMinutes > endMinutes && minute < endMinutes) {
            startDay.add(Calendar.DAY_OF_YEAR, -1);
        }
        return String.format(Locale.US, "%04d-%02d-%02d:%d-%d",
                startDay.get(Calendar.YEAR),
                startDay.get(Calendar.MONTH) + 1,
                startDay.get(Calendar.DAY_OF_MONTH),
                startMinutes, endMinutes);
    }

    /** Milliseconds until the next start or end minute boundary, bounded to [1s, 6h]. */
    public long nextBoundaryDelayMs(Calendar now) {
        if (!enabled || startMinutes == endMinutes) return -1L;
        int targetMinutes = isInWindowNow(now) ? endMinutes : startMinutes;
        Calendar next = (Calendar) now.clone();
        next.set(Calendar.HOUR_OF_DAY, targetMinutes / 60);
        next.set(Calendar.MINUTE, targetMinutes % 60);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 150);
        if (next.getTimeInMillis() <= now.getTimeInMillis()) {
            next.add(Calendar.DAY_OF_YEAR, 1);
        }
        long diff = next.getTimeInMillis() - now.getTimeInMillis();
        return Math.max(1_000L, Math.min(diff, 6L * 60L * 60_000L));
    }

    public DumbModeSchedule withConfig(boolean nextEnabled, String nextPreset, int nextStart, int nextEnd) {
        int resolvedStart = clampMinutes(nextStart);
        int resolvedEnd = clampMinutes(nextEnd);
        if (PRESET_WORK.equals(nextPreset)) { resolvedStart = WORK_START; resolvedEnd = WORK_END; }
        else if (PRESET_NIGHT.equals(nextPreset)) { resolvedStart = NIGHT_START; resolvedEnd = NIGHT_END; }
        boolean activeEnabled = nextEnabled && !PRESET_OFF.equals(nextPreset) && resolvedStart != resolvedEnd;
        // Changing or re-enabling a schedule clears any manual skip from an earlier window.
        return new DumbModeSchedule(activeEnabled, normalizePreset(nextPreset, activeEnabled),
                resolvedStart, resolvedEnd, scheduledSession, "", completedSessions);
    }

    public DumbModeSchedule withSessionState(boolean nextScheduledSession, String nextSkippedKey, int nextCompleted) {
        return new DumbModeSchedule(enabled, preset, startMinutes, endMinutes,
                nextScheduledSession, nextSkippedKey, nextCompleted);
    }

    public JSObject toJson() {
        JSObject json = new JSObject();
        json.put("enabled", enabled);
        json.put("preset", preset);
        json.put("startMinutes", startMinutes);
        json.put("endMinutes", endMinutes);
        json.put("scheduledSession", scheduledSession);
        return json;
    }

    public static DumbModeSchedule load(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean enabled = p.getBoolean("enabled", false);
        String preset = p.getString("preset", PRESET_OFF);
        int start = p.getInt("startMinutes", WORK_START);
        int end = p.getInt("endMinutes", WORK_END);
        boolean scheduled = p.getBoolean("scheduledSession", false);
        String skipped = p.getString("skippedWindowKey", "");
        int completed = p.getInt("completedSessions", 0);
        return new DumbModeSchedule(enabled, preset, start, end, scheduled, skipped, completed);
    }

    public void save(Context context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean("enabled", enabled)
                .putString("preset", preset)
                .putInt("startMinutes", startMinutes)
                .putInt("endMinutes", endMinutes)
                .putBoolean("scheduledSession", scheduledSession)
                .putString("skippedWindowKey", skippedWindowKey)
                .putInt("completedSessions", completedSessions)
                .apply();
    }
}
