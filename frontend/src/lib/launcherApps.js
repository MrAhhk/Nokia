import { validateBillingView, validateBillingRefreshReason, validateBillingRecoveryInput, validateBillingPurchaseInput, validateBillingOperationAcknowledgement } from '@/features/billing/billingContract';

const getLauncherAppsPlugin = () => {
  return window.Capacitor?.Plugins?.LauncherApps ?? null;
};
export const isNativeLauncher = () => Boolean(window.Capacitor?.isNativePlatform?.());
export const showLauncherBanner = async bounds => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.showLauncherBanner !== 'function') return { shown: false };
  return plugin.showLauncherBanner(bounds);
};
export const hideLauncherBanner = async ({ slotId }) => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.hideLauncherBanner !== 'function') return { hidden: false };
  return plugin.hideLauncherBanner({ slotId });
};
export const setFullScreenAdsAllowed = async allowed => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.setFullScreenAdsAllowed !== 'function') return { allowed: false };
  return plugin.setFullScreenAdsAllowed({ allowed: allowed === true });
};
export const reportHomeReturn = async ({ systemHomeOnHome = false } = {}) => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.reportHomeReturn !== 'function') return { shown: false };
  return plugin.reportHomeReturn({ systemHomeOnHome: systemHomeOnHome === true });
};
const NO_PASS = Object.freeze({ active: false, expiresAtMs: 0, offered: false, ready: false });
// Rewarded "Ad-free for 1 day": native owns eligibility (confirmed free only), the video and the pass.
export const getAdFreePass = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.getAdFreePass !== 'function') return NO_PASS;
  return plugin.getAdFreePass();
};
export const prepareRewardedAdFree = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.prepareRewardedAdFree !== 'function') return NO_PASS;
  return plugin.prepareRewardedAdFree();
};
export const releaseRewardedAdFree = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.releaseRewardedAdFree !== 'function') return { released: false };
  return plugin.releaseRewardedAdFree();
};
export const showRewardedAdFree = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.showRewardedAdFree !== 'function') return { ...NO_PASS, granted: false, reason: 'not_eligible' };
  return plugin.showRewardedAdFree();
};
export const showRewardedUnlock = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.showRewardedUnlock !== 'function') return { granted: false, reason: 'not_eligible' };
  return plugin.showRewardedUnlock();
};
export const subscribeToInterstitialDismissed = callback => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.addListener !== 'function') return () => {};
  let removed = false;
  let handle = null;
  Promise.resolve(plugin.addListener('interstitialDismissed', payload => { if (!removed) callback?.(payload); }))
    .then(h => { if (removed) h?.remove?.(); else handle = h; })
    .catch(() => {});
  return () => { removed = true; handle?.remove?.(); };
};
export const getAdPrivacyOptionsStatus = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.getAdPrivacyOptionsStatus !== 'function') return { required: false };
  return plugin.getAdPrivacyOptionsStatus();
};
export const showAdPrivacyOptions = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.showAdPrivacyOptions !== 'function') throw new Error('ad_privacy_unavailable');
  return plugin.showAdPrivacyOptions();
};
export const syncKeyboardColor = async color => {
  const plugin = getLauncherAppsPlugin();
  if (!plugin?.syncKeyboardColor) return { success: !isNativeLauncher() };
  return plugin.syncKeyboardColor({ color });
};

// Billing never manufactures access when its native owner is unavailable.
const billingCall = async (method, input) => {
  const plugin = getLauncherAppsPlugin();
  if (!isNativeLauncher() || typeof plugin?.[method] !== 'function') throw new Error('billing_unavailable');
  return plugin[method](input);
};
const billingView = value => {
  const result = validateBillingView(value);
  if (!result.ok) throw new Error('billing_invalid_view');
  return result.value;
};
const billingField = (input, key) => {
  if (!input || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Reflect.ownKeys(input).length !== 1) throw new Error('billing_invalid_input');
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw new Error('billing_invalid_input');
  return descriptor.value;
};
export const getBillingBootstrapPolicy = async () => {
  if (!isNativeLauncher()) return Object.freeze({ enabled: false });
  const value = await billingCall('getBillingBootstrapPolicy');
  if (!value || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Reflect.ownKeys(value).some(key => !['enabled', 'snapshot'].includes(key))) throw new Error('billing_invalid_policy');
  const field = Object.getOwnPropertyDescriptor(value, 'enabled');
  if (!field || !Object.prototype.hasOwnProperty.call(field, 'value') || typeof field.value !== 'boolean') throw new Error('billing_invalid_policy');
    if (Object.prototype.hasOwnProperty.call(value, 'snapshot')) {
      const snapshot = Object.getOwnPropertyDescriptor(value, 'snapshot');
      if (!field.value || !snapshot || !Object.prototype.hasOwnProperty.call(snapshot, 'value')) throw new Error('billing_invalid_policy');
      return Object.freeze({ enabled: true, snapshot: billingView(snapshot.value) });
    }
    return Object.freeze({ enabled: field.value });
};
export const initializeBilling = async input => {
  const captureJson = billingField(input, 'captureJson');
  if (captureJson !== null && (typeof captureJson !== 'string' || captureJson.length > 1024 || /[^\x00-\x7f]/.test(captureJson))) throw new Error('billing_invalid_capture');
  return billingView(await billingCall('initializeBilling', { captureJson }));
};
// Explicit plan presentation refresh; native SDK offerings may be cache-backed.
export const refreshBillingCatalog = async () => billingView(await billingCall('refreshBillingCatalog'));
export const getBillingSnapshot = async () => billingView(await billingCall('getBillingSnapshot'));
// Committed packaged Home DOM only. No provider startup or access decision.
export const billingShellReady = async () => {
  if (billingField(await billingCall('billingShellReady'), 'ready') !== true) throw new Error('billing_shell_not_ready');
  return Object.freeze({ ready: true });
};
// User-triggered only; never called from startup or an idle refresh.
const billingAcknowledgement = value => {
  const result = validateBillingOperationAcknowledgement(value);
  if (!result.ok) throw new Error('billing_invalid_acknowledgement');
  return result.value;
};
export const restoreBillingPurchases = async () => billingAcknowledgement(await billingCall('restoreBillingPurchases'));
export const purchaseBillingPlan = async input => {
  const result = validateBillingPurchaseInput(input);
  if (!result.ok || (result.value.plan === 'lifetime' && !result.value.acceptedImmediateCharge)) {
    throw new Error('billing_invalid_purchase');
  }
  return billingAcknowledgement(await billingCall('purchaseBillingPlan', result.value));
};
// Requesting reconciliation never proves completion or permits another charge.
export const reconcileBillingPurchase = async () => {
  if (billingField(await billingCall('reconcileBillingPurchase'), 'requested') !== true) {
    throw new Error('billing_reconciliation_unavailable');
  }
  return Object.freeze({ requested: true });
};
export const openBillingManagement = async () => {
  const opened = await billingCall('openBillingManagement');
  if (billingField(opened, 'opened') !== true) throw new Error('billing_management_unavailable');
  return Object.freeze({ opened: true });
};
export const getBillingSupportSummary = async () => {
  const text = billingField(await billingCall('getBillingSupportSummary'), 'text');
  if (typeof text !== 'string' || !text || text.length > 2048 || !/^[\x20-\x7e\n]+$/.test(text)) {
    throw new Error('billing_invalid_support_summary');
  }
  return Object.freeze({ text });
};
export const refreshBilling = async input => {
  const reason = billingField(input, 'reason');
  if (!validateBillingRefreshReason(reason).ok) throw new Error('billing_invalid_reason');
  return billingView(await billingCall('refreshBilling', { reason }));
};

export const openBillingRecovery = async input => {
  const result = validateBillingRecoveryInput(input);
  if (!result.ok) throw new Error('billing_invalid_recovery');
  const opened = await billingCall('openBillingRecovery', result.value);
  if (billingField(opened, 'opened') !== true) throw new Error('billing_recovery_unavailable');
  return Object.freeze({ opened: true });
};
// Callers await ready before initializing, and can dispose before registration resolves.
export const subscribeToBillingUpdates = callback => {
  let disposed = false;
  let handle;
  const remove = item => { try { Promise.resolve(item?.remove?.()).catch(() => {}); } catch (_) {} };
  const ready = Promise.resolve().then(() => {
    const plugin = getLauncherAppsPlugin();
    if (!isNativeLauncher() || typeof plugin?.addListener !== 'function') throw new Error('billing_unavailable');
    return plugin.addListener('billingStateChanged', event => {
      const validated = validateBillingView(event);
      if (!disposed && validated.ok) callback(validated.value);
    });
  }).then(item => {
    if (!item || typeof item.remove !== 'function') throw new Error('billing_invalid_listener');
    if (disposed) remove(item); else handle = item;
  });
  return { ready, remove: () => { disposed = true; remove(handle); handle = null; } };
};

// Dumb mode never simulates a successful lock when the native implementation is absent.
const dumbModeCall = (method, input) => {
  const plugin = getLauncherAppsPlugin();
  if (typeof plugin?.[method] !== "function") return Promise.reject(new Error("dumb_mode_unavailable"));
  return Promise.resolve().then(() => plugin[method](input));
};
export const getDumbModeState = () => dumbModeCall("getDumbModeState");
export const getDumbModeApps = () => dumbModeCall("getDumbModeApps");
export const prepareDumbMode = (input) => dumbModeCall("prepareDumbMode", input);
export const activateDumbMode = (input) => dumbModeCall("activateDumbMode", input);
export const setDumbModeSchedule = (input) => dumbModeCall("setDumbModeSchedule", input);
export const cancelDumbModeSetup = (input) => dumbModeCall("cancelDumbModeSetup", input);
export const unlockDumbMode = (input) => dumbModeCall("unlockDumbMode", input);
export const beginDumbModeUnlockChallenge = input => dumbModeCall("beginDumbModeUnlockChallenge", input);
export const verifyDumbModeUnlockChallenge = input => dumbModeCall("verifyDumbModeUnlockChallenge", input);
export const cancelDumbModeUnlockChallenge = input => dumbModeCall("cancelDumbModeUnlockChallenge", input);
const accessibilityResult = result => {
  if (result?.needsDisclosure) window.dispatchEvent(new Event('nokia-accessibility-disclosure-request'));
  return result;
};
export const subscribeToAccessibilityDisclosureRequests = listener => {
  window.addEventListener('nokia-accessibility-disclosure-request', listener);
  return () => window.removeEventListener('nokia-accessibility-disclosure-request', listener);
};
export const openDumbModeAccessibilitySettings = () => dumbModeCall("showAccessibilitySettings").then(accessibilityResult);
// Call only from the affirmative disclosure button in onboarding or Home.
export const acceptAccessibilityDisclosure = (version) => dumbModeCall("showAccessibilitySettings", { acceptedDisclosureVersion: version });
export const APP_STORE_URL = "https://play.google.com/store/apps/details?id=com.nokialauncher";
export const APP_SHARE_TEXT = "Try Nokia Launcher — a calmer way to use your phone. Make more room for life beyond the screen.";

export const openAppReview = async () => {
  const plugin = getLauncherAppsPlugin();
  if (plugin?.openAppReview) return plugin.openAppReview();
  try { window.open?.(APP_STORE_URL, "_blank", "noopener,noreferrer"); } catch { /* Non-browser test host */ }
};

export const CHECK_IN_SHARE_TEXT = Object.freeze({
  friend: "hey — I turned my phone into basically an old Nokia with this launcher. sounds silly but I've barely been scrolling this week. if you want to try it:",
  social: "a week ago I made my phone boring on purpose (it looks like an old Nokia now). didn't think it'd stick, but I pick it up way less. this is the one I use:",
});

export const shareLauncherApp = async (kind = "friend") => {
  const copy = CHECK_IN_SHARE_TEXT[kind] || CHECK_IN_SHARE_TEXT.friend;
  const plugin = getLauncherAppsPlugin();
  if (plugin?.shareApp) return plugin.shareApp({ text: `${copy}\n\n${APP_STORE_URL}` });
  if (navigator.share) return navigator.share({ title: "Nokia Launcher", text: copy, url: APP_STORE_URL });
  throw new Error("Sharing is unavailable on this device");
};
export { requestPlayIntegrityCheck } from "./playIntegrity";

const STATIC_FALLBACK_APPS = [
  { id: "phone", name: "Phone", icon: "Phone", category: "important", is_system: true },
  { id: "messages", name: "Messages", icon: "MessageSquare", category: "important", is_system: true },
  { id: "contacts", name: "Contacts", icon: "Users", category: "important", is_system: true },
  { id: "whatsapp", name: "WhatsApp", icon: "MessageCircle", category: "important", is_system: false },
  { id: "messenger", name: "Messenger", icon: "Send", category: "important", is_system: false },
  { id: "maps", name: "Maps", icon: "Map", category: "important", is_system: false },
  { id: "camera", name: "Camera", icon: "Camera", category: "important", is_system: true },
  { id: "gallery", name: "Gallery", icon: "Image", category: "important", is_system: true },
  { id: "clock", name: "Clock", icon: "Clock", category: "important", is_system: true },
  { id: "calendar", name: "Calendar", icon: "Calendar", category: "important", is_system: true },
  { id: "calculator", name: "Calculator", icon: "Calculator", category: "important", is_system: true },
  { id: "settings", name: "Settings", icon: "Settings", category: "important", is_system: true },
  { id: "youtube", name: "YouTube", icon: "Youtube", category: "unimportant", is_system: false },
  { id: "facebook", name: "Facebook", icon: "Facebook", category: "unimportant", is_system: false },
  { id: "tiktok", name: "TikTok", icon: "Video", category: "unimportant", is_system: false },
  { id: "instagram", name: "Instagram", icon: "Instagram", category: "unimportant", is_system: false },
  { id: "twitter", name: "Twitter", icon: "Twitter", category: "unimportant", is_system: false },
  { id: "spotify", name: "Spotify", icon: "Music", category: "unimportant", is_system: false },
  { id: "games", name: "Games", icon: "Gamepad2", category: "unimportant", is_system: false },
  { id: "snake", name: "Snake", icon: "Gamepad", category: "unimportant", is_system: true },
];

let installedAppsCache = null;
let installedAppsRequest = null;
let installedAppsGeneration = 0;
const INSTALLED_APPS_STORAGE_KEY = "nokia-launcher.installed-apps.v1";

const validInstalledApps = (apps) => Array.isArray(apps) ? apps.filter((app) =>
  app && typeof app === "object" && typeof app.id === "string" &&
  (!isNativeLauncher() || (typeof app.packageName === "string" && app.packageName.trim()))
) : [];

export const getCachedInstalledApps = () => {
  if (typeof window === "undefined") return [];
  try {
    const cached = JSON.parse(window.localStorage.getItem(INSTALLED_APPS_STORAGE_KEY) || "[]");
    return validInstalledApps(cached);
  } catch (_error) {
    return [];
  }
};

const persistInstalledApps = (apps) => {
  if (typeof window === "undefined" || !Array.isArray(apps)) return;
  try {
    window.localStorage.setItem(INSTALLED_APPS_STORAGE_KEY, JSON.stringify(apps));
  } catch (_error) {
    // Storage can be unavailable in restricted WebViews; in-memory caching still works.
  }
};

export const getInstalledApps = async () => {
  if (installedAppsCache) {
    return installedAppsCache;
  }

  if (installedAppsRequest) {
    return installedAppsRequest;
  }

  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    if (isNativeLauncher()) return getCachedInstalledApps();
    console.warn("LauncherApps plugin unavailable, falling back to backend API or static mock apps");
    
    let backendUrl = process.env.REACT_APP_BACKEND_URL || "";
    if (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
      backendUrl = "http://localhost:8000";
    }
    
    const url = `${backendUrl.replace(/\/+$/, "")}/api/apps`;
    
    installedAppsRequest = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
      })
      .then((data) => {
        installedAppsCache = Array.isArray(data?.apps) ? data.apps : [];
        if (installedAppsCache.length === 0) {
          installedAppsCache = STATIC_FALLBACK_APPS;
        }
        persistInstalledApps(installedAppsCache);
        return installedAppsCache;
      })
      .catch((error) => {
        console.error("Error fetching apps from backend, using static mock fallback:", error);
        installedAppsCache = STATIC_FALLBACK_APPS;
        return STATIC_FALLBACK_APPS;
      })
      .finally(() => {
        installedAppsRequest = null;
      });

    return installedAppsRequest;
  }

  // Capacitor native bridge is present
  installedAppsRequest = (async () => {
      // Only one scan in flight. If packages change during the scan, discard
      // that result and fetch the new generation before publishing it.
      let generation, result;
      do {
        generation = installedAppsGeneration;
        result = await launcherApps.getInstalledApps();
      } while (generation !== installedAppsGeneration);
      installedAppsCache = validInstalledApps(result?.apps);
      persistInstalledApps(installedAppsCache);
      return installedAppsCache;
    })()
    .catch((error) => {
      console.error("Error loading native apps; retaining the last real app list:", error);
      // Do not cache failures: a later request must be able to recover.
      return getCachedInstalledApps();
    })
    .finally(() => {
      installedAppsRequest = null;
    });

  return installedAppsRequest;
};

// Starts Android's uninstall confirmation for one app (settings page only when no uninstaller resolves).
export const openAppRemovalSettings = async (app) => {
  const plugin = getLauncherAppsPlugin();
  if (!app?.packageName || typeof plugin?.openAppRemovalSettings !== 'function') throw new Error('app_removal_unavailable');
  return plugin.openAppRemovalSettings({ packageName: app.packageName });
};

export const launchInstalledApp = async (app) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    console.log(`Mock launching app: ${app?.name || app?.id}`);
    if (typeof window !== "undefined") {
      window.alert(`Mock launching app: ${app?.name || app?.id}`);
    }
    return;
  }

  if (!app?.packageName) {
    throw new Error("Selected app has no packageName");
  }

  await launcherApps.launchApp({
    packageName: app.packageName,
    activityName: app.activityName,
  });
};

export const makePhoneCall = async (number) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    console.log(`Mock calling phone number: ${number}`);
    if (typeof window !== "undefined") {
      window.alert(`Mock calling phone number: ${number}`);
    }
    return;
  }

  await launcherApps.makePhoneCall({
    number: number,
  });
};

// Speed dial key 1. Uses the same native call method with Android's voicemail: URI,
// so the Phone app decides whether a voicemail number exists.
export const callVoicemail = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    console.log("Mock calling voicemail");
    return;
  }

  await launcherApps.makePhoneCall({ voicemail: true });
};

export const openWebUrl = async (url) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
    return;
  }

  await launcherApps.openWebUrl({ url });
};

export const showKeyboardSettings = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    console.log("Mock showKeyboardSettings");
    if (typeof window !== "undefined") {
      window.alert("Mock showKeyboardSettings: Open Android Settings to enable keyboard");
    }
    return;
  }
  await launcherApps.showKeyboardSettings();
};

export const showKeyboardPicker = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    console.log("Mock showKeyboardPicker");
    if (typeof window !== "undefined") {
      window.alert("Mock showKeyboardPicker: Open Keyboard selection menu");
    }
    return;
  }
  await launcherApps.showKeyboardPicker();
};

const callCameraMethod = async (method, options, fallback) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.[method]) return fallback;
  return launcherApps[method](options || {});
};

const callBrowserMethod = async (method, options, fallback) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.[method]) return fallback;
  return launcherApps[method](options || {});
};

export const startBuiltInBrowser = (options = {}) =>
  callBrowserMethod("startBrowser", options, { started: false, native: false });

export const navigateBuiltInBrowser = (url) =>
  callBrowserMethod("navigateBrowser", { url }, { url, native: false });

export const controlBuiltInBrowser = (command, options = {}) =>
  callBrowserMethod("controlBrowser", { command, ...options }, { handled: false, native: false });

export const updateBrowserSurfaceBounds = (bounds) =>
  callBrowserMethod("updateBrowserSurfaceBounds", bounds, { updated: false, native: false });

export const stopBuiltInBrowser = () =>
  callBrowserMethod("stopBrowser", {}, { stopped: true, native: false });

export const addBrowserStateListener = async (handler) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.addListener) return { remove: async () => {} };
  return launcherApps.addListener("browserState", handler);
};

export const startBuiltInCamera = (options = {}) =>
  callCameraMethod("startCamera", options, { sessionId: "browser-camera" });

export const captureCameraPhoto = () =>
  callCameraMethod("capturePhoto", {}, { media: null });

export const startCameraVideo = (options = {}) =>
  callCameraMethod("startVideo", options, { recording: false });

export const stopCameraVideo = () =>
  callCameraMethod("stopVideo", {}, { media: null });

export const stopBuiltInCamera = () =>
  callCameraMethod("stopCamera", {}, { stopped: true });

export const listCameraMedia = (options = {}) =>
  callCameraMethod("listCameraMedia", options, { media: [] });

export const updateCameraSurfaceBounds = (bounds) =>
  callCameraMethod("updateCameraSurfaceBounds", bounds, { updated: false });

export const setCameraLens = (lens) =>
  callCameraMethod("setCameraLens", { lens }, { lens });

export const setCameraFlash = (mode) =>
  callCameraMethod("setCameraFlash", { mode }, { mode });

export const setCameraMode = (mode) =>
  callCameraMethod("setCameraMode", { mode }, { mode });

export const setCameraGrid = (enabled) =>
  callCameraMethod("setCameraGrid", { enabled }, { enabled });

export const addCameraControlListener = async (handler) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.addListener) return { remove: async () => {} };
  return launcherApps.addListener("cameraControl", handler);
};

export const openDefaultPhone = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) return;
  await launcherApps.openDefaultPhone();
};

export const openDefaultMaps = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    if (typeof window !== "undefined") window.open("https://maps.google.com", "_blank", "noopener,noreferrer");
    return;
  }
  await launcherApps.openDefaultMaps();
};

export const selectDefaultApp = async (type) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) {
    console.log(`Mock selecting default app for: ${type}`);
    if (typeof window !== "undefined") {
      window.alert(`Select default ${type} app`);
    }
    return;
  }
  await launcherApps.selectDefaultApp({ type });
};

export const getDeviceStatus = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.getDeviceStatus) {
    return {
      wifi: navigator.onLine,
      bluetooth: null,
      vpn: false,
      charging: false,
      powerSave: false,
      silent: false,
      batteryLevel: 100,
      notificationCount: 0,
      packageNotificationCounts: {},
      notificationAccess: false,
    };
  }
  return launcherApps.getDeviceStatus();
};

export const openNotificationAccessSettings = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.openNotificationAccessSettings) return;
  await launcherApps.openNotificationAccessSettings();
};

export const openSystemSetting = async (setting) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.openSystemSetting) return;
  await launcherApps.openSystemSetting({ setting });
};

export const toggleSirenSound = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.toggleSirenSound) return { sirenMuted: false };
  return launcherApps.toggleSirenSound();
};

export const cycleNotificationMode = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.cycleNotificationMode) return { notificationMode: "active" };
  return launcherApps.cycleNotificationMode();
};

export const toggleFlashlight = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.toggleFlashlight) return { enabled: false, supported: false };
  return launcherApps.toggleFlashlight();
};

export const lockScreen = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.lockScreen) return { locked: false, supported: false };
  return accessibilityResult(await launcherApps.lockScreen());
};

export const openRecentApps = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.openRecentApps) return { opened: false, supported: false };
  return accessibilityResult(await launcherApps.openRecentApps());
};

export const showCameraMedia = (media) =>
  callCameraMethod("showCameraMedia", media, { shown: false });

export const controlCameraMedia = (action = "toggle") =>
  callCameraMethod("controlCameraMedia", { action }, { controlled: false });

export const hideCameraMedia = () =>
  callCameraMethod("hideCameraMedia", {}, { hidden: true });

export const triggerHaptic = async (durationMs = 95) => {
  const isPattern = Array.isArray(durationMs);
  const sanitizeDuration = (value) => Math.min(1000, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0));
  const pattern = isPattern ? durationMs.slice(0, 20).map(sanitizeDuration) : null;
  const dur = isPattern ? (pattern.find((d) => d > 0) || 95) : (sanitizeDuration(durationMs) || 95);

  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(isPattern ? pattern : dur);
      return true;
    } catch (_e) {}
  }

  if (typeof window !== "undefined") {
    if (isPattern && window.NokiaIMEBridge?.triggerHapticPattern) {
      try {
        window.NokiaIMEBridge.triggerHapticPattern(JSON.stringify(pattern));
        return true;
      } catch (_e) {}
    } else if (window.NokiaIMEBridge?.triggerHaptic) {
      try {
        window.NokiaIMEBridge.triggerHaptic(dur);
        return true;
      } catch (_e) {}
    }
  }

  const launcherApps = getLauncherAppsPlugin();
  if (launcherApps?.vibrate) {
    try {
      if (isPattern) {
        await launcherApps.vibrate({ pattern });
      } else {
        await launcherApps.vibrate({ duration: dur });
      }
      return true;
    } catch (_e) {}
  }
  return false;
};

export const getSystemToneAccess = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.getSystemToneAccess) {
    return { supported: false, granted: false };
  }
  return launcherApps.getSystemToneAccess();
};

export const syncKeyboardSoundSettings = async (settings) => {
  const plugin = getLauncherAppsPlugin();
  if (!plugin?.syncKeyboardSoundSettings) return { success: true, supported: false };
  return plugin.syncKeyboardSoundSettings({ keypadTone: settings.keypadTone, volume: settings.volume, vibrate: settings.vibrate });
};

export const requestSystemToneAccess = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.requestSystemToneAccess) {
    return { opened: false, supported: false };
  }
  return launcherApps.requestSystemToneAccess({});
};

export const applySystemTone = async (toneType, assetPath, title) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.applySystemTone) {
    return { success: false, supported: false };
  }
  return launcherApps.applySystemTone({ toneType, assetPath, title });
};

export const playNativeKeypadTone = async (key, duration = 200, haptic = true) => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.playKeypadTone) {
    return false;
  }
  try {
    await launcherApps.playKeypadTone({ key: String(key), duration, haptic });
    return true;
  } catch (_e) {
    return false;
  }
};

export const triggerKeyHaptic = async (duration = 60) => {
  const launcherApps = getLauncherAppsPlugin();
  if (launcherApps?.triggerKeyHaptic) {
    try {
      await launcherApps.triggerKeyHaptic({ duration });
      return true;
    } catch (_e) {}
  }
  return triggerHaptic([0, duration]);
};


// Presentation only: native stores or clears the cold-start skin picture. Never grants access.
export const updateStartupSnapshot = async payload => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.updateStartupSnapshot) return null;
  try { return (await launcherApps.updateStartupSnapshot(payload))?.outcome ?? null; }
  catch (_e) { return null; }
};

export const pickMiniscreenPhoto = async () => {
  const launcherApps = getLauncherAppsPlugin();
  return launcherApps?.pickMiniscreenPhoto
    ? launcherApps.pickMiniscreenPhoto()
    : { cancelled: true };
};

export const invalidateMiniscreenSnapshot = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) return { cleared: true };
  const result = await launcherApps.invalidateMiniscreenSnapshot();
  if (result?.cleared !== true) throw new Error('snapshot_clear_failed');
  return result;
};

export const syncMiniscreenNativeTheme = async palette => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps) return { applied: true };
  const result = await launcherApps.setMiniscreenNativeTheme(palette);
  if (result?.applied !== true) throw new Error('miniscreen_palette_failed');
  return result;
};

export const isDefaultLauncher = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.isDefaultLauncher) {
    return { isDefault: false };
  }
  try {
    return await launcherApps.isDefaultLauncher();
  } catch (_e) {
    return { isDefault: false };
  }
};

export const requestDefaultLauncher = async () => {
  const launcherApps = getLauncherAppsPlugin();
  if (!launcherApps?.requestDefaultLauncher) {
    return { requested: false };
  }
  try {
    return await launcherApps.requestDefaultLauncher();
  } catch (_e) {
    return { requested: false };
  }
};

export const STATIC_FALLBACK_CONTACTS = [
  { id: "1", name: "An Na", number: "0915231765" },
  { id: "2", name: "Anh Bình. pbqlto..", number: "0796359718" },
  { id: "3", name: "Anh Châu. cơm", number: "0918404949" },
  { id: "4", name: "Anh Khôi", number: "0913893896" },
  { id: "5", name: "Anh Sinh", number: "0908123456" },
];

let deviceContactsCache = null;
let deviceContactsRequest = null;

export const getDeviceContacts = async (forceRefresh = false) => {
  if (deviceContactsRequest) return deviceContactsRequest;
  if (!forceRefresh && deviceContactsCache !== null) return deviceContactsCache;
  const request = Promise.resolve().then(async () => {
    const plugin = getLauncherAppsPlugin();
    if (!plugin || typeof plugin.getContacts !== "function") return STATIC_FALLBACK_CONTACTS;
    try {
      const result = await plugin.getContacts();
      return Array.isArray(result?.contacts) ? result.contacts : [];
    } catch (_) { return null; }
  }).then((contacts) => {
    if (contacts !== null) deviceContactsCache = contacts;
    return contacts ?? [];
  });
  deviceContactsRequest = request;
  request.then(
    () => { if (deviceContactsRequest === request) deviceContactsRequest = null; },
    () => { if (deviceContactsRequest === request) deviceContactsRequest = null; }
  );
  return request;
};

// Stable compatibility exports for retired communications features. These never
// reach native providers, retain conversation content, or fabricate preview history.
export const COMMUNICATIONS_RETIRED = "communications_feature_retired";
const retiredCommunicationsResult = () => ({
  success: false, sent: false, unsupported: true, error: COMMUNICATIONS_RETIRED,
});
export const STATIC_FALLBACK_RECENT_CALLS = [];
export const STATIC_FALLBACK_CONVERSATIONS = [];
export const STATIC_FALLBACK_THREADS = {};
export const getDeviceRecentCalls = async () => [];
export const deleteDeviceRecentCall = async () => retiredCommunicationsResult();
export const clearRecentCallsCache = () => {};
export const getDeviceConversations = async () => [];
export const getDeviceThread = async () => [];
export const clearSmsCaches = () => {};

const subscribeNativeEvent = (name, callback) => {
  const plugin = getLauncherAppsPlugin();
  if (!plugin?.addListener) return () => {};
  let disposed = false;
  let handle;
  const remove = (item) => {
    try { Promise.resolve(item?.remove?.()).catch(() => {}); } catch (_) {}
  };
  try {
    Promise.resolve(plugin.addListener(name, (event) => {
      if (!disposed) callback?.(event);
    })).then((item) => {
      if (disposed) remove(item);
      else handle = item;
    }).catch(() => {});
  } catch (_) {}
  return () => { disposed = true; remove(handle); handle = null; };
};

export const subscribeToSmsUpdates = () => () => {};

export const subscribeToDumbModeUpdates = (callback) => subscribeNativeEvent("dumbModeChanged", callback);
export const subscribeToDumbModeBlocked = (callback) => subscribeNativeEvent("dumbModeBlocked", callback);
export const subscribeToSystemSettingReturns = callback => subscribeNativeEvent("systemSettingReturned", callback);
export const subscribeToAdPrivacyOptionsUpdates = callback => subscribeNativeEvent("adPrivacyOptionsChanged", callback);

export const subscribeToInstalledAppsUpdates = (callback) => subscribeNativeEvent("installedAppsChanged", () => {
  installedAppsGeneration += 1;
  installedAppsCache = null;
  callback?.();
});

export const subscribeToRecentCallsUpdates = () => () => {};
export const sendDeviceSms = async () => retiredCommunicationsResult();
export const markDeviceConversationRead = async () => retiredCommunicationsResult();
export const getDeviceNotificationConversations = async () => [];
export const replyDeviceNotification = async () => retiredCommunicationsResult();
export const deleteDeviceConversation = async () => retiredCommunicationsResult();
export const deleteDeviceMessage = async () => retiredCommunicationsResult();
export const subscribeToNotificationMessages = () => () => {};

export const subscribeToNotificationCounts = (callback) =>
  subscribeNativeEvent("notificationCountsChanged", callback);

export const checkNotificationAccess = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!plugin || typeof plugin.checkNotificationAccess !== "function") {
    return false;
  }
  try {
    const res = await plugin.checkNotificationAccess();
    return Boolean(res?.hasAccess);
  } catch (_e) {
    return false;
  }
};

export const openNotificationListenerSettings = async () => {
  const plugin = getLauncherAppsPlugin();
  if (!plugin || typeof plugin.openNotificationAccessSettings !== "function") {
    return;
  }
  try {
    await plugin.openNotificationAccessSettings();
  } catch (err) {
    console.warn("Failed to open notification settings:", err);
  }
};
