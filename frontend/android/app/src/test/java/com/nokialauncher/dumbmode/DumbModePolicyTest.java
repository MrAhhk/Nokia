package com.nokialauncher.dumbmode;

import org.junit.Test;
import java.security.SecureRandom;
import java.util.*;
import static org.junit.Assert.*;

public class DumbModePolicyTest {
    @Test public void engineRequiresCorroboratingGameSdkAndNativeLibrary() {
        assertTrue(DumbModePolicy.hasCorroboratedGameEvidence("MyGame", true, true));
        assertFalse(DumbModePolicy.hasCorroboratedGameEvidence("MyGame", true, false));
        assertFalse(DumbModePolicy.hasCorroboratedGameEvidence("MyGame", false, true));
        assertFalse(DumbModePolicy.hasCorroboratedGameEvidence(" ", true, true));
    }
    @Test public void detailedCategoriesHaveOneUnknownFallback() {
        assertEquals("photography", DumbModePolicy.group(3));
        assertEquals("maps", DumbModePolicy.group(6));
        assertEquals("productivity", DumbModePolicy.group(7));
        assertEquals("accessibility", DumbModePolicy.group(8));
        assertEquals("unclassified", DumbModePolicy.group(99));
    }
    @Test public void unknownAndAudioAreNotAutomaticallySelected() {
        assertFalse(DumbModePolicy.defaultBlocked(-1)); assertFalse(DumbModePolicy.defaultBlocked(1));
        assertFalse(DumbModePolicy.defaultBlocked(3)); assertEquals("unclassified", DumbModePolicy.group(-1));
        assertEquals("games", DumbModePolicy.group(0)); assertEquals("social", DumbModePolicy.group(4));
    }
    @Test public void reconcilePreservesOptOutsAndAddsOnlyNewRecognizedDistractions() {
        Set<String> blocked = new HashSet<>(Arrays.asList("old.blocked"));
        Set<String> seen = new HashSet<>(Arrays.asList("opt.out", "old.blocked", "became.game"));
        Map<String,Integer> current = new HashMap<>();
        current.put("opt.out",4); current.put("old.blocked",1); current.put("became.game",0);
        current.put("new.social",4); current.put("new.news",5); current.put("new.video",2); current.put("new.unknown",-1);
        Set<String> result = DumbModePolicy.reconcile(blocked,seen,current);
        assertTrue(result.containsAll(Arrays.asList("old.blocked","became.game")));
        assertFalse(result.contains("snake"));
        assertTrue(result.contains("new.social")); assertTrue(result.contains("new.news")); assertTrue(result.contains("new.video"));
        assertFalse(result.contains("opt.out")); assertFalse(result.contains("new.unknown"));
        assertEquals(Collections.singleton("old.blocked"),blocked);
    }
    @Test public void migratedSnakeRestrictionIsAlwaysRemovedWhileOtherLegacyRestrictionsSurvive() {
        Set<String> blocked = new HashSet<>(Arrays.asList("snake", "old.social", "old.game"));
        Map<String,Integer> current = new HashMap<>(); current.put("snake", 0); current.put("new.game", 0);
        Set<String> migrated = DumbModePolicy.reconcile(blocked, Collections.emptySet(), current);
        assertEquals(new HashSet<>(Arrays.asList("old.social", "old.game", "new.game")), migrated);
        assertTrue(blocked.contains("snake"));
    }
    @Test public void removalAndReinstallCannotEraseHistory() {
        Set<String> blocked = new HashSet<>(Arrays.asList("removed"));
        Set<String> seen = new HashSet<>(Arrays.asList("removed","optout"));
        Set<String> afterRemoval = DumbModePolicy.reconcile(blocked,seen,Collections.emptyMap());
        Map<String,Integer> reinstalled = new HashMap<>(); reinstalled.put("removed",-1); reinstalled.put("optout",4);
        Set<String> result = DumbModePolicy.reconcile(afterRemoval,seen,reinstalled);
        assertTrue(result.contains("removed")); assertFalse(result.contains("optout"));
    }
    @Test public void activationPreservesExplicitChoicesAndAddsOnlyLateGames() {
        Set<String> historical = new HashSet<>(Arrays.asList("old.optout", "old.selected"));
        Map<String,Integer> atPrepare = new HashMap<>();
        atPrepare.put("old.optout", 4); atPrepare.put("old.selected", 1); atPrepare.put("new.unchecked", 4);
        Set<String> pendingSeen = DumbModePolicy.rememberSeen(historical, atPrepare.keySet());
        Set<String> explicitSelection = new HashSet<>(Collections.singleton("old.selected"));
        Map<String,Integer> atActivation = new HashMap<>(atPrepare);
        atActivation.put("installed.after.prepare", 2); atActivation.put("new.game", 0); atActivation.put("snake", 0);
        Set<String> result = DumbModePolicy.reconcileGames(explicitSelection, atActivation);
        assertFalse(result.contains("new.unchecked"));
        assertFalse(result.contains("old.optout"));
        assertFalse(result.contains("installed.after.prepare"));
        assertTrue(result.contains("new.game")); assertFalse(result.contains("snake"));
        Set<String> nextSeen = DumbModePolicy.rememberClassifiedSeen(pendingSeen, atActivation);
        assertFalse(nextSeen.contains("installed.after.prepare"));
        assertTrue(DumbModePolicy.newlySuggested("installed.after.prepare", 2, nextSeen));
    }
    @Test public void offCatalogSuggestsNewSocialButSavedShortcutAddsOnlyGames() {
        Set<String> saved = new HashSet<>(Collections.singleton("old.selected"));
        Set<String> seen = new HashSet<>(Arrays.asList("old.selected", "old.optout"));
        Map<String,Integer> current = new HashMap<>();
        current.put("old.selected", 1); current.put("old.optout", 4); current.put("new.social", 4); current.put("new.game", 0);
        Set<String> offeredAndActivated = DumbModePolicy.reconcile(saved, seen, current);
        assertTrue(offeredAndActivated.contains("new.social"));
        assertTrue(DumbModePolicy.newlySuggested("new.social",4,seen));
        Set<String> reused = DumbModePolicy.reconcileGames(saved, current);
        assertFalse(reused.contains("new.social")); assertFalse(reused.contains("old.optout"));
        assertTrue(reused.contains("new.game")); assertTrue(reused.contains("old.selected"));
        assertFalse(DumbModePolicy.newlySuggested("old.optout",4,seen));
        assertEquals(new HashSet<>(Arrays.asList("old.selected", "old.optout")), seen);
        // Merely obtaining a suggestion must not turn it into historical knowledge.
        assertTrue(DumbModePolicy.newlySuggested("new.social",4,seen));
    }
    @Test public void rememberedHistoryRetainsRemovedOptOutsAndPreparedUninstalls() {
        Set<String> seen = new HashSet<>(Arrays.asList("removed.optout", "kept"));
        Set<String> prepared = DumbModePolicy.rememberSeen(seen,new HashSet<>(Arrays.asList("kept", "new.unchecked")));
        Set<String> atActivation = DumbModePolicy.rememberSeen(prepared,Collections.singleton("kept"));
        Map<String,Integer> reinstalled = new HashMap<>();
        reinstalled.put("removed.optout",4); reinstalled.put("new.unchecked",4); reinstalled.put("new.distraction",5);
        Set<String> result = DumbModePolicy.reconcile(Collections.emptySet(),atActivation,reinstalled);
        assertFalse(result.contains("removed.optout")); assertFalse(result.contains("new.unchecked"));
        assertTrue(result.contains("new.distraction"));
        assertEquals(new HashSet<>(Arrays.asList("removed.optout","kept")),seen);
    }
    @Test public void newUnknownAudioPhotoAndToolsNeverUseNameGuesses() {
        Map<String,Integer> current = new HashMap<>();
        current.put("unknown", -1); current.put("audio",1); current.put("photo",3); current.put("tool",7); current.put("unknown.future",99);
        assertTrue(DumbModePolicy.reconcile(Collections.emptySet(),Collections.emptySet(),current).isEmpty());
        assertFalse(DumbModePolicy.newlySuggested("snake",0,Collections.emptySet()));
    }
    @Test public void missingSavedSelectionSurvivesPickerButVisibleUncheckDoesNotGetReadded() {
        Set<String> saved = new HashSet<>(Arrays.asList("removed.selected", "visible.unchecked", "snake"));
        Set<String> selected = new HashSet<>(Collections.singleton("visible.checked"));
        Set<String> current = new HashSet<>(Arrays.asList("visible.unchecked", "visible.checked", "snake"));
        Set<String> result = DumbModePolicy.preserveMissingSelection(selected, saved, current);
        assertTrue(result.contains("removed.selected")); assertFalse(result.contains("visible.unchecked"));
        assertFalse(result.contains("snake")); assertTrue(result.contains("visible.checked"));
        assertEquals(Collections.singleton("visible.checked"),selected);
    }
    @Test public void categoryResolutionUsesPlatformMetadataWithoutPackageCatalogs() {
        assertEquals(4, DumbModePolicy.resolveCategory("arbitrary.first", 4, false));
        assertEquals(2, DumbModePolicy.resolveCategory("arbitrary.second", 2, false));
        assertEquals(7, DumbModePolicy.resolveCategory("arbitrary.first", 7, false));
        assertEquals(1, DumbModePolicy.resolveCategory("arbitrary.second", 1, false));
        assertEquals(0, DumbModePolicy.resolveCategory("game.without.category", -1, true));
        assertEquals(0, DumbModePolicy.resolveCategory("legacy.game", 7, true));
        assertEquals(99, DumbModePolicy.resolveCategory("arbitrary.first", 99, false));
    }
    @Test public void unrecognizedPackagesAreNeverClassifiedByNameOrBroadPurpose() {
        for (String id : Arrays.asList("com.example.video.tools", "com.example.game.guide", "com.example.music.player")) {
            assertEquals(id, -1, DumbModePolicy.resolveCategory(id, -1, false));
        }
    }
    @Test public void passiveUnknownOrAllowedSightingsDoNotBecomeExplicitOptOuts() {
        Map<String,Integer> first = new HashMap<>();
        first.put("late.category", -1); first.put("became.social", 7); first.put("video", 2); first.put("new.game", 0); first.put("snake", 0);
        Set<String> historical = new HashSet<>(Collections.singleton("explicit.optout"));
        Set<String> observed = DumbModePolicy.rememberClassifiedSeen(historical, first);
        assertEquals(new HashSet<>(Arrays.asList("explicit.optout", "new.game")), observed);
        Map<String,Integer> later = new HashMap<>(first);
        later.put("late.category", 4); later.put("became.social", 4); later.put("explicit.optout", 4);
        Set<String> reconciled = DumbModePolicy.reconcile(Collections.singleton("video"), observed, later);
        assertTrue(reconciled.contains("late.category")); assertTrue(reconciled.contains("became.social"));
        assertFalse(reconciled.contains("explicit.optout")); assertFalse(reconciled.contains("snake"));
        assertEquals(Collections.singleton("explicit.optout"), historical);
    }
    @Test public void activeInstallAddsGamesOnlyAndKeepsOtherAppsForLaterOffSuggestions() {
        Map<String,Integer> installed = new HashMap<>();
        installed.put("new.game", 0); installed.put("new.social", 4); installed.put("new.video", 2);
        installed.put("unknown", -1); installed.put("snake", 0);
        Set<String> selected = new HashSet<>(Arrays.asList("old.selected", "snake"));
        Set<String> active = DumbModePolicy.reconcileGames(selected, installed);
        assertEquals(new HashSet<>(Arrays.asList("old.selected", "new.game")), active);
        Set<String> seen = DumbModePolicy.rememberClassifiedSeen(Collections.singleton("old.optout"), installed);
        assertFalse(seen.contains("new.social")); assertFalse(seen.contains("new.video")); assertFalse(seen.contains("unknown"));
        assertTrue(DumbModePolicy.newlySuggested("new.social", 4, seen));
        assertTrue(DumbModePolicy.newlySuggested("new.video", 2, seen));
        assertFalse(DumbModePolicy.newlySuggested("snake", 0, seen));
    }
}
