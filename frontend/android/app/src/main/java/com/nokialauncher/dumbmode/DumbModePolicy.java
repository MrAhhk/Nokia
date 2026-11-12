package com.nokialauncher.dumbmode;

import java.util.HashSet;
import java.util.Set;
import java.util.Map;

/** Pure category policy: Android metadata only, never app-name or package-name guesses. */
public final class DumbModePolicy {
    private DumbModePolicy() {}
    /** The legacy game flag wins over the declared category; missing metadata remains unknown. */
    public static int resolveCategory(String id, int declaredCategory, boolean legacyGame) {
        return legacyGame ? 0 : declaredCategory >= 0 ? declaredCategory : -1;
    }
    static boolean hasCorroboratedGameEvidence(String library, boolean cocosActivity, boolean gameTrackingProvider) {
        return cocosActivity && gameTrackingProvider && library != null && !library.trim().isEmpty();
    }
    public static String group(int category) {
        switch (category) {
            case 0: return "games";
            case 1: return "audio";
            case 2: return "video";
            case 3: return "photography";
            case 4: return "social";
            case 5: return "news";
            case 6: return "maps";
            case 7: return "productivity";
            case 8: return "accessibility";
            case -1: return "unclassified";
            default: return "unclassified";
        }
    }
    public static boolean defaultBlocked(int category) {
        return category == 0 || category == 2 || category == 4 || category == 5;
    }
    /** New defaults are suggestions until an explicit prepared cohort records an opt-out. */
    public static boolean newlySuggested(String id, int category, Set<String> seen) {
        return !"snake".equals(id) && !seen.contains(id) && defaultBlocked(category);
    }
    public static Set<String> rememberSeen(Set<String> seen, Set<String> current) {
        Set<String> result = new HashSet<>(seen); result.addAll(current); return result;
    }
    /** Only mandatory games are consumed automatically; other new apps remain future picker suggestions. */
    public static Set<String> rememberClassifiedSeen(Set<String> seen, Map<String,Integer> current) {
        Set<String> result = new HashSet<>(seen);
        for (Map.Entry<String,Integer> app : current.entrySet())
            if (!"snake".equals(app.getKey()) && Integer.valueOf(0).equals(app.getValue())) result.add(app.getKey());
        return result;
    }
    /** Picker rows cannot revoke an earlier selection for a currently uninstalled app. */
    public static Set<String> preserveMissingSelection(Set<String> selected, Set<String> previous, Set<String> current) {
        Set<String> result = new HashSet<>(selected);
        for (String id : previous) if (!"snake".equals(id) && !current.contains(id)) result.add(id);
        return result;
    }
    public static Set<String> reconcile(Set<String> blocked, Set<String> seen,
            java.util.Map<String, Integer> current) {
        Set<String> result = new HashSet<>(blocked);
        result.remove("snake");
        for (java.util.Map.Entry<String, Integer> app : current.entrySet()) {
            int category = app.getValue() == null ? -1 : app.getValue();
            if (!"snake".equals(app.getKey()) && (category == 0 || newlySuggested(app.getKey(), category, seen))) {
                result.add(app.getKey());
            }
        }
        return result;
    }
    /** Running/saved activation preserves explicit choices and adds only mandatory games. */
    public static Set<String> reconcileGames(Set<String> blocked, Map<String,Integer> current) {
        Set<String> result = new HashSet<>(blocked);
        result.remove("snake");
        for (Map.Entry<String,Integer> app : current.entrySet())
            if (!"snake".equals(app.getKey()) && Integer.valueOf(0).equals(app.getValue())) result.add(app.getKey());
        return result;
    }
}
