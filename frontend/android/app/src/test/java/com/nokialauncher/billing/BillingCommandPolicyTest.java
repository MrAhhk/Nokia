package com.nokialauncher.billing;

import org.junit.Test;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import static com.nokialauncher.billing.BillingCommandPolicy.*;
import static org.junit.Assert.*;

/** Actual exported source inventory plus typed, live access evaluation. No store fixture
 * is claimed to prove provider/device behavior or packaged WebView authority at runtime.
 */
public class BillingCommandPolicyTest {
    @Test public void revokedSnapshotRetiresOwnersBeforeAllUiPublicationPaths() throws Exception {
        String plugin = source("LauncherAppsPlugin.java");
        int event = plugin.indexOf("billingUiHandle = billingRuntime.subscribe");
        assertTrue(plugin.indexOf("retireRevokedResources(state.snapshot)", event)
                < plugin.indexOf("notifyListeners(\"billingStateChanged\"", event));
        int completion = plugin.indexOf("private void finishBillingCall(");
        assertTrue(plugin.indexOf("retireRevokedResources(snapshot)", completion)
                < plugin.indexOf("call.resolve(billingJson(snapshot))", completion));
        int read = plugin.indexOf("public void getBillingSnapshot(");
        assertTrue(plugin.indexOf("retireRevokedResources(snapshot)", read)
                < plugin.indexOf("call.resolve(billingJson(snapshot))", read));
        int start = plugin.indexOf("private void retireRevokedResources(");
        String cleanup = plugin.substring(start, plugin.indexOf("\n    }", start));
        assertTrue(cleanup.contains("state.writersMayStart()"));
        assertTrue(cleanup.contains("cameraController.pauseForBackground()"));
        assertTrue(cleanup.contains("browserController.stop()"));
        assertFalse(cleanup.contains("DumbMode"));
        assertFalse(cleanup.contains("requireBillingRuntime"));
    }
    private static String source(String relative) throws Exception {
        Path path = Paths.get("src/main/java/com/nokialauncher", relative);
        if (!Files.exists(path)) path = Paths.get("app/src/main/java/com/nokialauncher", relative);
        return new String(Files.readAllBytes(path), StandardCharsets.UTF_8).replace("\r\n", "\n");
    }
    @Test public void everyActualPluginExportHasOneAuditedClassificationAndEveryPaidEntryIsGuarded() throws Exception {
        String plugin = source("LauncherAppsPlugin.java");
        Matcher exports = Pattern.compile("@PluginMethod\\s+public void (\\w+)\\(PluginCall call\\)\\s*\\{").matcher(plugin);
        Set<String> actual = new HashSet<>();
        while (exports.find()) {
            String name = exports.group(1); assertTrue("Duplicate export: " + name, actual.add(name));
            Command command = command(name); assertNotNull("Unclassified export: " + name, command);
            if (command.category == Category.PAID_FEATURE) {
                String body = plugin.substring(exports.end());
                assertTrue("Unguarded entry: " + name, body.matches("(?s)^\\s*withPaidCommand\\(call, \\\"" + name + "\\\",.*"));
            }
        }
        Set<String> classified = new HashSet<>();
        for (Command command : Command.values()) classified.add(command.name());
        assertFalse(actual.isEmpty()); assertEquals(actual, classified);
    }
    @Test public void retiredExportsAlwaysRejectWithoutReadingBillingAuthority() throws Exception {
        String plugin = source("LauncherAppsPlugin.java");
        for (Command command : Command.values()) {
            if (command.category != Category.RETIRED) continue;
            for (boolean rollout : new boolean[] { false, true }) {
                assertFalse(permits(rollout, command, () -> { throw new AssertionError("Retired command read rights"); }));
            }
            int start = plugin.indexOf("public void " + command.name() + "(PluginCall call) {");
            assertTrue(start >= 0);
            String body = plugin.substring(plugin.indexOf("{", start) + 1, plugin.indexOf("\n    }", start)).trim();
            assertEquals("call.reject(\"communications_feature_retired\");", body);
        }
    }
    @Test public void rolloutOffNeverReadsOrInitializesAuthorityEvenForPaidCommands() {
        for (Command command : Command.values()) {
            assertEquals(command.category != Category.RETIRED,
                    permits(false, command, () -> { throw new AssertionError("No runtime read"); }));
        }
    }
    @Test public void freeFeaturesRequireActualHomeAndEstablishedLocalDecision() {
        Command start = Command.startCamera;
        assertFalse(permits(true, start, () -> null));
        assertFalse(permits(true, start, () -> new Access(false, true, true, true)));
        assertFalse(permits(true, start, () -> new Access(true, false, true, true)));
        assertFalse(permits(true, start, () -> new Access(true, true, false, true)));
        assertTrue(permits(true, start, () -> new Access(true, true, true, false)));
        assertTrue(permits(true, start, () -> new Access(true, true, true, true)));
        assertFalse(permits(true, command("futureUnauditedExport"), () -> new Access(true, true, true, true)));
    }

    @Test public void miniscreenPhotoRequiresUsableHomeAndSnapshotClearOnlyClears() throws Exception {
        assertEquals(Category.PAID_FEATURE, command("pickMiniscreenPhoto").category);
        assertFalse(permits(true, Command.pickMiniscreenPhoto, () -> new Access(false, true, true, true)));
        assertTrue(permits(true, Command.pickMiniscreenPhoto, () -> new Access(true, true, true, false)));
        assertEquals(Category.IME_AND_FEEDBACK, command("invalidateMiniscreenSnapshot").category);
        String plugin = source("LauncherAppsPlugin.java");
        int picker = plugin.indexOf("public void pickMiniscreenPhoto(");
        int clear = plugin.indexOf("public void invalidateMiniscreenSnapshot(");
        assertTrue(picker >= 0 && clear > picker);
        assertTrue(plugin.substring(picker, clear).contains("withBillingHome("));
        assertTrue(plugin.substring(picker, clear).contains("billingHomeEligible()"));
        String clearBody = plugin.substring(clear, plugin.indexOf("\n    }", clear));
        assertTrue(clearBody.contains("withBillingHome("));
        assertTrue(clearBody.contains(".clearStartupSnapshot("));
    }

    @Test public void nativeThemeSyncRequiresPackagedHomeAndDoesNotReadBilling() throws Exception {
        assertEquals(Category.IME_AND_FEEDBACK, command("setMiniscreenNativeTheme").category);
        assertTrue(permits(true, Command.setMiniscreenNativeTheme,
                () -> { throw new AssertionError("Theme palette must not read billing"); }));
        String plugin = source("LauncherAppsPlugin.java");
        int start = plugin.indexOf("public void setMiniscreenNativeTheme(");
        assertTrue(start >= 0);
        assertTrue(plugin.substring(start, plugin.indexOf("\n    }", start)).contains("withBillingHome("));
    }
    @Test public void bannerUsesNativePaidAndHostGateBeforeCreatingAdController() throws Exception {
        String plugin = source("LauncherAppsPlugin.java");
        int eligible = plugin.indexOf("private boolean freeBannerEligible()");
        int show = plugin.indexOf("public void showLauncherBanner(PluginCall call)");
        assertTrue(eligible >= 0 && show > eligible);
        String gate = plugin.substring(eligible, show);
        assertTrue(gate.contains("!billingHomeEligible()"));
        assertTrue(gate.contains("state.writersMayStart()"));
        // Confirmed free only (AdEntitlement): ad-free access, early installers and unread Play state all refuse.
        assertTrue(gate.contains("AdEntitlement.confirmedFree(state.snapshot)"));
        String entitlement = source("ads/AdEntitlement.java");
        assertTrue(entitlement.contains("if (adFreeAccess) return false;"));
        assertTrue(entitlement.contains("legacy != LegacyStatus.INELIGIBLE"));
        assertTrue(entitlement.contains("verification != Verification.REMOTE"));
        String body = plugin.substring(show, plugin.indexOf("public void hideLauncherBanner", show));
        // A rewarded 1-day pass also suppresses every placement.
        assertTrue(gate.contains("return freeBannerEligible() && host != null"));
        assertTrue(gate.contains("RewardedAdFreeController.activePassExpiry(host) == 0"));
        int refuse = body.indexOf("if (!adsAllowedNow())");
        assertTrue(refuse >= 0 && refuse < body.indexOf(".bind("));
        // Before billing is known, only a session last confirmed free with stored consent may request a banner.
        String banner = source("ads/BannerAdsController.java");
        int prewarm = banner.indexOf("public void prewarm()");
        String prewarmBody = banner.substring(prewarm, banner.indexOf("public void onEntitlementChanged", prewarm));
        assertTrue(prewarmBody.indexOf("AdsPrefs.freeLastSession(activity)") < prewarmBody.indexOf("createAndLoad();"));
        assertTrue(prewarmBody.indexOf("consent.canRequestAds()") < prewarmBody.indexOf("createAndLoad();"));
    }
    @Test public void queuedPermissionAndOwnerWorkReReadsRevokedRightsInsteadOfHoldingOldSuccess() {
        AtomicReference<Access> latest = new AtomicReference<>(new Access(true, true, true, true));
        AtomicInteger starts = new AtomicInteger();
        assertTrue(permits(true, Command.activateDumbMode, latest::get));
        Runnable deferredOwner = () -> { if (permits(true, Command.activateDumbMode, latest::get)) starts.incrementAndGet(); };
        latest.set(new Access(true, false, false, false)); deferredOwner.run(); assertEquals(0, starts.get());
        assertTrue(permits(true, Command.unlockDumbMode, latest::get));
        assertTrue(permits(true, Command.stopVideo, latest::get));
        assertTrue(permits(true, Command.verifyDumbModeUnlockChallenge, latest::get));
        latest.set(new Access(true, true, true, true)); deferredOwner.run(); assertEquals(1, starts.get());
    }
    @Test public void actualRuntimeLocalSealPreservesEligibleSessionButBlocksFailedFreshSealWithoutAnyProviderWork() {
        for (BillingSnapshot.LegacyStatus status : Arrays.asList(BillingSnapshot.LegacyStatus.ELIGIBLE,
                BillingSnapshot.LegacyStatus.INELIGIBLE, BillingSnapshot.LegacyStatus.NEEDS_RECOVERY)) {
            AtomicInteger seals = new AtomicInteger();
            BillingRuntime runtime = new BillingRuntime(new BillingRuntime.Dependencies() {
                public BillingSnapshot.Legacy seal(String capture) {
                    seals.incrementAndGet(); return new BillingSnapshot.Legacy(status, false);
                }
                public boolean configured() { return false; }
                public BillingRuntime.Session configure() { throw new AssertionError("No SDK configuration"); }
            }, Runnable::run, Runnable::run);
            assertFalse(permits(true, Command.startBrowser, () -> Access.fromRuntime(true, runtime.read())));
            runtime.start("bounded-native-capture");
            for (int key = 0; key < 20; key++) {
                assertEquals(status == BillingSnapshot.LegacyStatus.ELIGIBLE,
                        permits(true, Command.startBrowser, () -> Access.fromRuntime(true, runtime.read())));
            }
            assertEquals(1, seals.get()); assertFalse(runtime.read().sdkAvailable);
        }
    }
    @Test public void recoveryAndCleanupDoNotReadRightsWhileFreeFeaturesRequireLocalSeal() {
        for (Command command : Arrays.asList(Command.stopCamera, Command.stopBrowser, Command.stopVideo,
                Command.beginDumbModeUnlockChallenge, Command.verifyDumbModeUnlockChallenge, Command.cancelDumbModeUnlockChallenge,
                Command.cancelDumbModeSetup, Command.unlockDumbMode, Command.getDumbModeState,
                Command.makePhoneCall, Command.openDefaultPhone, Command.openSystemSetting,
                Command.requestDefaultLauncher, Command.showKeyboardSettings, Command.showKeyboardPicker,
                Command.syncKeyboardSoundSettings, Command.playKeypadTone, Command.billingShellReady)) {
            assertTrue(command.name(), permits(true, command, () -> { throw new AssertionError("Safety must not wait for billing"); }));
        }
        for (Command command : Arrays.asList(Command.getDumbModeApps, Command.prepareDumbMode,
                Command.activateDumbMode, Command.startBrowser,
                Command.startVideo, Command.capturePhoto, Command.launchApp)) {
            assertEquals(command.name(), Category.PAID_FEATURE, command.category);
            assertTrue(permits(true, command, () -> new Access(true, true, true, false)));
        }
    }
    @Test public void friendQrAndClipboardCodeCommandsHaveNoCallableClassificationOrExport() throws Exception {
        String plugin = source("LauncherAppsPlugin.java");
        for (String retired : Arrays.asList("beginFriendPairing", "getHeldFriendCode", "startFriendPairingScan", "getFriendAuthenticatorState", "shareDumbModeCode", "pasteDumbModeCode")) {
            assertNull(command(retired)); assertFalse(plugin.contains("void " + retired + "("));
        }
        String dumb = source("dumbmode/DumbModeController.java");
        assertFalse(dumb.contains("FriendAuthenticatorController"));
        assertTrue(dumb.contains("requireChallenge(call, owner).consume("));
    }
    @Test public void actualDeferredResourceOwnersRecheckAndCleanupDoesNotConsultPaidGate() throws Exception {
        String camera = source("camera/BuiltInCameraController.java");
        String browser = source("browser/BuiltInBrowserController.java");
        String dumb = source("dumbmode/DumbModeController.java");
        assertTrue(camera.contains("private void bindUseCases(PluginCall call) {\n        bindUseCases(call, null);"));
        assertTrue(camera.contains("private void bindUseCases(PluginCall call, Runnable onBound) {\n        if (!requirePaid(call)) return;"));
        assertTrue(camera.contains("if (!requirePaid(call)) { removePreview(); return; }"));
        String browserStart = browser.substring(browser.indexOf("public void startBrowser("), browser.indexOf("public void navigate("));
        assertTrue(browserStart.indexOf("if (!requirePaid(call)) return;") < browserStart.indexOf("active = true;"));
        assertTrue(browserStart.indexOf("if (!requirePaid(call)) return;") < browserStart.indexOf("ensureBrowserView();"));
        assertTrue(browser.contains("private void openExternally() {\n        if (!paidAccess.getAsBoolean()) { stop(); return; }"));
        assertTrue(browser.contains("if (!\"Close\".equals(title) && !paidAccess.getAsBoolean()) { stop(); return true; }"));
        assertTrue(browser.contains("private void switchToTab(int index) {\n        if (!paidAccess.getAsBoolean()) { stop(); return; }"));
        assertTrue(dumb.contains("requirePaid(owner, \"activateDumbMode\");\n        paymentLaunchGate.reserveActivation();"));
        for (String method : Arrays.asList("stopVideo", "stopCamera", "hideMedia")) {
            int start = camera.indexOf("public void " + method + "(");
            assertTrue(start >= 0);
            int end = camera.indexOf("\n    }", start);
            assertFalse(camera.substring(start, end).contains("requirePaid"));
        }
        String plugin = source("LauncherAppsPlugin.java");
        assertTrue(plugin.contains("((MainActivity) getActivity()).permitsPackagedShell(getBridge().getWebView())"));
        int retirement = plugin.indexOf("public void enterNativeRecovery()");
        String hook = plugin.substring(retirement, plugin.indexOf("\n    }", retirement));
        assertTrue(hook.indexOf("paidHostRetired = true") < hook.indexOf("cameraController.pauseForBackground()"));
        assertTrue(hook.contains("browserController.stop()"));
        assertFalse(hook.contains("requireBillingRuntime"));
        assertFalse(hook.contains("new BuiltIn"));
    }
}
