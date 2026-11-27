package com.nokialauncher.billing;

import java.util.function.Supplier;

/** Audited launcher bridge classification. PAID_FEATURE is the historical enum name;
 * launcher features are now available on both free and ad-free sealed sessions.
 * Billing recovery retains its existing host/input guards.
 * New bridge exports must be classified explicitly; the source coverage test enforces it.
 * Settings/Home/dialer/flashlight remain system escape/utility operations.
 * Native Dumb Mode exit retains its owner/session-bound challenge even after paid access ends.
 */
public final class BillingCommandPolicy {
    private BillingCommandPolicy() { }
    public enum Category { BILLING_RECOVERY, DUMB_MODE_RECOVERY, CLEANUP,
        SYSTEM_SAFETY, PREPAYMENT_SETUP, IME_AND_FEEDBACK, ADVERTISING, PAID_FEATURE, RETIRED }
    public enum Command {
        getBillingBootstrapPolicy(Category.BILLING_RECOVERY),
        initializeBilling(Category.BILLING_RECOVERY),
        getBillingSnapshot(Category.BILLING_RECOVERY),
        refreshBilling(Category.BILLING_RECOVERY),
        refreshBillingCatalog(Category.BILLING_RECOVERY),
        restoreBillingPurchases(Category.BILLING_RECOVERY),
        billingShellReady(Category.BILLING_RECOVERY),
        purchaseBillingPlan(Category.BILLING_RECOVERY),
        reconcileBillingPurchase(Category.BILLING_RECOVERY),
        getBillingSupportSummary(Category.BILLING_RECOVERY),
        trialStart(Category.BILLING_RECOVERY),
        openBillingManagement(Category.BILLING_RECOVERY),
        openBillingRecovery(Category.BILLING_RECOVERY),
        showLauncherBanner(Category.ADVERTISING),
        hideLauncherBanner(Category.ADVERTISING),
        reportHomeReturn(Category.ADVERTISING),
        setFullScreenAdsAllowed(Category.ADVERTISING),
        getAdPrivacyOptionsStatus(Category.ADVERTISING),
        showAdPrivacyOptions(Category.ADVERTISING),
        getAdFreePass(Category.ADVERTISING),
        prepareRewardedAdFree(Category.ADVERTISING),
        showRewardedAdFree(Category.ADVERTISING),
        showRewardedUnlock(Category.ADVERTISING),
        releaseRewardedAdFree(Category.ADVERTISING),
        getDumbModeState(Category.DUMB_MODE_RECOVERY),
        getDumbModeApps(Category.PAID_FEATURE),
        prepareDumbMode(Category.PAID_FEATURE),
        activateDumbMode(Category.PAID_FEATURE),
        setDumbModeSchedule(Category.PAID_FEATURE),
        cancelDumbModeSetup(Category.CLEANUP),
        unlockDumbMode(Category.DUMB_MODE_RECOVERY),
        beginDumbModeUnlockChallenge(Category.DUMB_MODE_RECOVERY),
        verifyDumbModeUnlockChallenge(Category.DUMB_MODE_RECOVERY),
        cancelDumbModeUnlockChallenge(Category.CLEANUP),
        getInstalledApps(Category.PAID_FEATURE),
        launchApp(Category.PAID_FEATURE),
        openAppRemovalSettings(Category.PAID_FEATURE),
        openAppReview(Category.PAID_FEATURE),
        shareApp(Category.PAID_FEATURE),
        makePhoneCall(Category.SYSTEM_SAFETY),
        getContacts(Category.PAID_FEATURE),
        getRecentCalls(Category.RETIRED),
        deleteRecentCall(Category.RETIRED),
        simulateIncomingSms(Category.RETIRED),
        getConversations(Category.RETIRED),
        getThreadMessages(Category.RETIRED),
        markConversationRead(Category.RETIRED),
        sendSms(Category.RETIRED),
        getNotificationConversations(Category.RETIRED),
        replyNotificationMessage(Category.RETIRED),
        deleteConversation(Category.RETIRED),
        deleteMessage(Category.RETIRED),
        checkNotificationAccess(Category.PREPAYMENT_SETUP),
        simulateIncomingNotification(Category.RETIRED),
        openDefaultPhone(Category.SYSTEM_SAFETY),
        openDefaultMaps(Category.PAID_FEATURE),
        selectDefaultApp(Category.PAID_FEATURE),
        getDeviceStatus(Category.PREPAYMENT_SETUP),
        toggleSirenSound(Category.SYSTEM_SAFETY),
        cycleNotificationMode(Category.SYSTEM_SAFETY),
        openRecentApps(Category.SYSTEM_SAFETY),
        lockScreen(Category.SYSTEM_SAFETY),
        vibrate(Category.IME_AND_FEEDBACK),
        getSystemToneAccess(Category.PREPAYMENT_SETUP),
        syncKeyboardColor(Category.IME_AND_FEEDBACK),
        syncKeyboardSoundSettings(Category.IME_AND_FEEDBACK),
        toggleFlashlight(Category.SYSTEM_SAFETY),
        requestSystemToneAccess(Category.PREPAYMENT_SETUP),
        applySystemTone(Category.PAID_FEATURE),
        openNotificationAccessSettings(Category.PREPAYMENT_SETUP),
        isDefaultLauncher(Category.PREPAYMENT_SETUP),
        requestDefaultLauncher(Category.PREPAYMENT_SETUP),
        openSystemSetting(Category.SYSTEM_SAFETY),
        openWebUrl(Category.PAID_FEATURE),
        showKeyboardSettings(Category.PREPAYMENT_SETUP),
        showAccessibilitySettings(Category.SYSTEM_SAFETY),
        showKeyboardPicker(Category.PREPAYMENT_SETUP),
        startBrowser(Category.PAID_FEATURE),
        navigateBrowser(Category.PAID_FEATURE),
        controlBrowser(Category.PAID_FEATURE),
        updateBrowserSurfaceBounds(Category.PAID_FEATURE),
        stopBrowser(Category.CLEANUP),
        startCamera(Category.PAID_FEATURE),
        updateCameraSurfaceBounds(Category.PAID_FEATURE),
        setCameraLens(Category.PAID_FEATURE),
        setCameraFlash(Category.PAID_FEATURE),
        setCameraMode(Category.PAID_FEATURE),
        setCameraGrid(Category.PAID_FEATURE),
        capturePhoto(Category.PAID_FEATURE),
        startVideo(Category.PAID_FEATURE),
        stopVideo(Category.CLEANUP),
        stopCamera(Category.CLEANUP),
        listCameraMedia(Category.PAID_FEATURE),
        showCameraMedia(Category.PAID_FEATURE),
        controlCameraMedia(Category.PAID_FEATURE),
        hideCameraMedia(Category.CLEANUP),
        pickMiniscreenPhoto(Category.PAID_FEATURE),
        triggerKeyHaptic(Category.IME_AND_FEEDBACK),
        playKeypadTone(Category.IME_AND_FEEDBACK),
        // Presentation only: a picture of the resting skin for cold start; never reads or grants access.
        updateStartupSnapshot(Category.IME_AND_FEEDBACK),
        invalidateMiniscreenSnapshot(Category.IME_AND_FEEDBACK),
        setMiniscreenNativeTheme(Category.IME_AND_FEEDBACK);
        public final Category category;
        Command(Category category) { this.category = category; }
    }
    public interface Authority { boolean permits(String command); }
    public static Command command(String name) {
        if (name == null) return null;
        try { return Command.valueOf(name); } catch (IllegalArgumentException unknown) { return null; }
    }
    public static final class Access {
        public final boolean packagedHome, localDecisionSealed, legacyPersistedOrEligible, full;
        public Access(boolean home, boolean sealed, boolean legacyReady, boolean full) {
            packagedHome = home; localDecisionSealed = sealed;
            legacyPersistedOrEligible = legacyReady; this.full = full;
        }
        public static Access fromRuntime(boolean home, BillingRuntime.State state) {
            return new Access(home, state != null && state.localDecisionSealed,
                    state != null && state.writersMayStart(),
                    state != null && state.snapshot != null && state.snapshot.access.full);
        }
    }
    /** Re-read at the actual native owner entry after queues, permissions and provider futures.
     * The supplier must use existing in-memory state only. Rollout-off does not read it.
     */
    public static boolean permits(boolean rollout, Command command, Supplier<Access> latest) {
        if (command != null && command.category == Category.RETIRED) return false;
        if (!rollout) return true;
        if (command == null) return false;
        if (command.category != Category.PAID_FEATURE) return true;
        Access access = latest.get();
        return access != null && access.packagedHome && access.localDecisionSealed
                && access.legacyPersistedOrEligible;
    }
}
