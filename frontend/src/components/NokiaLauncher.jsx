import { lazy, Suspense, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import useWeekCheckIn from "@/features/checkIn/useWeekCheckIn";
import { hasPaidAccess, markCheckInDelight, markCheckInEngaged, isCheckInEngaged } from "@/features/checkIn/checkInState";
import {
  shouldShowMuscleTip,
  recordMuscleTipUse,
  shouldShowEndowmentNudge,
  dismissEndowmentNudge,
  recordCalmHomeWake,
  recordCalmDumbSession,
  getWeeklyCalmDigest,
  dismissWeeklyCalmDigest,
} from "@/features/retention/retentionState";
import EndowmentNotice from "@/features/retention/EndowmentNotice";
import WeeklyCalmDigest from "@/features/retention/WeeklyCalmDigest";
import Screen from "./Screen";
import useDumbMode from "@/features/dumbMode/useDumbMode";
import { olderDumbModeSnapshot } from '@/features/dumbMode/snapshot';
import HomeDumbModeLock from '@/features/dumbMode/HomeDumbModeLock';
import { sortAlphabetically } from '@/domain/alphabetIndex';
import { isDumbModeBlocked, visibleDumbModeApps, dumbModeSettingLabel } from "@/features/dumbMode/dumbModeVisibility";
import CustomizationFeature from "@/features/customization/CustomizationFeature";
import { useMiniscreenTheme } from '@/features/customization/ThemeProvider';
import PhoneNameFeature from "@/features/customization/PhoneNameFeature";
import FontFeature from "@/features/customization/FontFeature";
import { loadKeyboardColor, saveKeyboardColor } from '@/features/customization/keyboardColorStorage';
import { syncKeyboardColor } from '@/lib/launcherApps';
import { loadFont, saveFont } from "@/features/customization/fontStorage";
import { loadPhoneName, normalizePhoneName, savePhoneName } from "@/features/customization/phoneNameStorage";
import NokiaFrame from "./NokiaFrame";
import { useBilling } from '@/features/billing/BillingContext';
import { selectAdsEligible } from '@/features/billing/billingContract';
import useAdFreePass from '@/features/ads/useAdFreePass';
import useHomeReturnAds from '@/features/ads/useHomeReturnAds';
import useFullScreenAdsAllowed from '@/features/ads/useFullScreenAdsAllowed';
import useQuietDayPrompt from '@/features/ads/useQuietDayPrompt';
import BillingUiBoundary from '@/features/billing/BillingUiBoundary';
import { loadAppearance, saveAppearance } from "@/features/customization/appearanceStorage";
import CameraFeature from "@/features/camera/CameraFeature";
import BrowserFeature from "@/features/browser/BrowserFeature";
import ClockFeature from "@/features/clock/ClockFeature";
import SnakeFeature from "@/features/snake/SnakeFeature";
import SoundFeature from "@/features/sound/SoundFeature";
import OnboardingGuide from "@/features/onboarding/OnboardingGuide";
import useOnboarding from "@/features/onboarding/useOnboarding";
import DumbModeHandoffNotice from "@/features/onboarding/DumbModeHandoffNotice";
import useStartupSnapshot from "@/features/startupSnapshot/useStartupSnapshot";
import DefaultLauncherNotice from "@/features/onboarding/DefaultLauncherNotice";
import AccessibilityHomeNotice from "@/features/onboarding/AccessibilityHomeNotice";
import { pauseAudioEngine, playKeypadTone, preloadKeypadAudio } from "@/features/sound/nokiaAudioEngine";
import { loadSoundSettings, SOUND_SETTINGS_CHANGED_EVENT, _resetSoundSettingsCache } from "@/features/sound/soundStorage";
import {
  TONE_SETUP_STATES,
  buildSystemToneSelections,
  loadToneSetupState,
  saveToneSetupState,
} from "@/features/sound/toneSetupState";
import { BROWSER_START_URL } from "@/features/browser/browserAddress";
import {
  cycleNotificationMode,
  activateDumbMode,
  getDumbModeApps,
  getDumbModeState,
  prepareDumbMode,
  cancelDumbModeSetup,
  applySystemTone,
  getDeviceContacts,
  subscribeToNotificationCounts,
  subscribeToDumbModeBlocked,
  getDeviceStatus,
  getSystemToneAccess,
  launchInstalledApp,
  openAppRemovalSettings,
  makePhoneCall,
  callVoicemail,
  openNotificationAccessSettings,
  openSystemSetting,
  openWebUrl,
  openAppReview,
  shareLauncherApp,
  requestSystemToneAccess,
  toggleSirenSound,
  toggleFlashlight,
  lockScreen,
  openRecentApps,
  subscribeToAccessibilityDisclosureRequests,
  triggerHaptic,
  syncKeyboardSoundSettings,
  getAdPrivacyOptionsStatus,
  showAdPrivacyOptions,
  subscribeToAdPrivacyOptionsUpdates,
} from "@/lib/launcherApps";
import { createMultiTapComposer } from "@/domain/multiTapComposer";
import {
  KEY_INTENTS,
  NOKIA_MULTI_TAP_CYCLES,
  CASE_MODES,
  resolveNextCaseMode,
  formatCharForCase,
  dispatchKey,
  resolveContextualIntent,
  parseSpeedDialIntent,
} from "@/domain/keyGrammar";
import {
  HOME_FOCUS_TARGETS,
  SETTINGS_ITEMS,
  orderSettingsItems,
  filterAppsByCategory,
  getDefaultApp,
  setDefaultApp,
  moveHomeFocus,
  moveListSelection,
  orderDrawerApps,
  rankSearchResults,
  resolveSettingAction,
} from "@/domain/launcherMenus";
import { resolvePins, defaultPins, pinApp, entryForApp, pinPickerApps, isGameApp } from "@/features/homePins/homePinsState";
import { loadPins, savePins } from "@/features/homePins/homePinsStorage";
import { pinIconFor } from "@/features/homePins/pinIconMatch";
import { useBrandIcons } from "@/features/homePins/PinIcon";
import SpeedDialFeature from "@/features/speedDial/SpeedDialFeature";
import { assignContact, removeAssignment, resolveSpeedDial } from "@/features/speedDial/speedDialState";
import { loadSpeedDial, saveSpeedDial } from "@/features/speedDial/speedDialStorage";
import "./NokiaLauncher.css";
import "./AgedHardwareTheme.css";
import "./ReferenceHardware.css";
import "@/features/customization/customization.css";
import "@/features/customization/sidephone.css";
import "@/features/retention/retention.css";
import "./CalmMiniscreen.css";

// How long (ms) of inactivity before the pending char is auto-committed
const MULTI_TAP_DELAY = 250;
const WeekCheckIn = lazy(() => import("@/features/checkIn/WeekCheckIn"));
const BillingPaywall = lazy(() => import('@/features/billing/BillingPaywall'));
const QuietDayPrompt = lazy(() => import('@/features/ads/QuietDayPrompt'));
let dumbModeFeatureModule;
const loadDumbModeFeature = () => {
  dumbModeFeatureModule ||= import("@/features/dumbMode/DumbModeFeature").catch((error) => {
    dumbModeFeatureModule = null;
    throw error;
  });
  return dumbModeFeatureModule;
};
const safeLocalStorage = () => { try { return window.localStorage; } catch { return null; } };
const HOME_APP_TARGETS = HOME_FOCUS_TARGETS.filter((target) => !["clock", "search", "dumb-mode"].includes(target));

const NokiaLauncher = ({ apps: installedApps, onDrawerOpen }) => {
  const miniscreenTheme = useMiniscreenTheme();
  const billing = useBilling();
  const [adPrivacyRequired, setAdPrivacyRequired] = useState(false);
  const billingFeatureRef = useRef(null);
  const [appearance, setAppearance] = useState(loadAppearance);
  const [keyboardColor, setKeyboardColor] = useState(loadKeyboardColor);
  const changeKeyboardColor = useCallback(async value => {
    setKeyboardColor(value);
    const saved = saveKeyboardColor(value);
    try { return (await syncKeyboardColor(value)).success && saved; } catch { return false; }
  }, []);
  const customizationFeatureRef = useRef(null);
  const phoneNameFeatureRef = useRef(null);
  const fontFeatureRef = useRef(null);
  const [font, setFont] = useState(loadFont);
  const changeFont = useCallback(value => {
    const persisted = saveFont(value);
    setFont(value);
    return persisted;
  }, []);
  const [phoneName, setPhoneName] = useState(loadPhoneName);
  const changePhoneName = useCallback(value => {
    const next = normalizePhoneName(value);
    if (!savePhoneName(next)) return false;
    setPhoneName(next); setCurrentView('settings'); return true;
  }, []);
  const changeAppearance = useCallback((value) => {
    const persisted = saveAppearance(value);
    setAppearance(value);
    return persisted;
  }, []);
  const { snapshot: dumbMode, acceptSnapshot: acceptDumbMode } = useDumbMode();
  const [lockTransition, setLockTransition] = useState(null);
  const [quickDumbBusy, setQuickDumbBusy] = useState(false);
  const [quickDumbError, setQuickDumbError] = useState('');
  const blockedNoticeTimer = useRef(null);
  const quickDumbWorking = useRef(false), previousDumbActive = useRef(null), previousCompletedSessions = useRef(null), launcherAlive = useRef(true);
  const [showMuscleTip, setShowMuscleTip] = useState(() => shouldShowMuscleTip(safeLocalStorage()));
  const [retentionTick, setRetentionTick] = useState(0);
  const bumpMuscleTip = useCallback(() => {
    setShowMuscleTip(recordMuscleTipUse(safeLocalStorage()));
  }, []);
  useEffect(() => { launcherAlive.current = true; return () => { launcherAlive.current = false; }; }, []);
  useEffect(() => {
    recordCalmHomeWake(safeLocalStorage());
    const onWake = () => {
      if (document.visibilityState === 'visible') recordCalmHomeWake(safeLocalStorage());
    };
    document.addEventListener('visibilitychange', onWake);
    return () => document.removeEventListener('visibilitychange', onWake);
  }, []);
  useEffect(() => {
    if (dumbMode.state === 'LOADING' || dumbMode.revision < 0) return;
    if (previousDumbActive.current !== null && previousDumbActive.current !== dumbMode.active) {
      setLockTransition({ id: dumbMode.revision, direction: dumbMode.active ? 'closing' : 'opening' });
    }
    previousDumbActive.current = dumbMode.active;
    const completed = Number.isFinite(dumbMode.completedSessions) ? dumbMode.completedSessions : 0;
    if (previousCompletedSessions.current !== null && completed > previousCompletedSessions.current) {
      const store = safeLocalStorage();
      markCheckInDelight(store);
      recordCalmDumbSession(store);
      setRetentionTick((v) => v + 1);
    }
    previousCompletedSessions.current = completed;
  }, [dumbMode.active, dumbMode.completedSessions, dumbMode.revision, dumbMode.state]);
  const finishLockTransition = useCallback(() => setLockTransition(null), []);
  const apps = useMemo(() => visibleDumbModeApps(installedApps, dumbMode), [installedApps, dumbMode]);
  const dumbModeFeatureRef = useRef(null);
  const settingsItems = useMemo(() => orderSettingsItems((billing ? [...SETTINGS_ITEMS, { id: 'billing', label: 'Remove Ads & Payments', internalView: 'billing' }] : SETTINGS_ITEMS)
    .concat(adPrivacyRequired ? [{ id: 'ad-privacy', label: 'Ad privacy choices' }] : [])
    .filter((item) => !isDumbModeBlocked(item, dumbMode))
    .map((item) => item.id === "dumb-mode" ? { ...item, label: "Dumb Mode", switchOn: Boolean(dumbMode.active), switchLabel: dumbModeSettingLabel(dumbMode) } : item)
    ), [dumbMode, billing, adPrivacyRequired]);
  const onboarding = useOnboarding();
  const onboardingGuideRef = useRef(null);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const [homeNoticeDismissed, setHomeNoticeDismissed] = useState(false);
  const [accessibilityNotice, setAccessibilityNotice] = useState(false);
  const [homeSetupAttempted, setHomeSetupAttempted] = useState(false);
  const {
    active: onboardingActive,
    choosing: onboardingChoosing,
    next: nextOnboardingStep,
    setChoosing: setOnboardingChoosing,
  } = onboarding;
  const [currentView, setCurrentView] = useState("home");
  useEffect(() => {
    if (currentView !== 'settings' || typeof getAdPrivacyOptionsStatus !== 'function') return undefined;
    let active = true;
    const refresh = () => getAdPrivacyOptionsStatus()
      .then(result => { if (active) setAdPrivacyRequired(result?.required === true); })
      .catch(() => { if (active) setAdPrivacyRequired(false); });
    const unsubscribe = typeof subscribeToAdPrivacyOptionsUpdates === 'function'
      ? subscribeToAdPrivacyOptionsUpdates(refresh) : () => {};
    refresh();
    return () => { active = false; unsubscribe(); };
  }, [currentView]);
  const [DumbModeComponent, setDumbModeComponent] = useState(null);
  const [dumbModeEntry, setDumbModeEntry] = useState(null);
  const dumbSnapshotRef = useRef(dumbMode); dumbSnapshotRef.current = dumbMode;
  const dumbCatalog = useRef(null), dumbEntryRequest = useRef(0);
  useEffect(() => { dumbEntryRequest.current += 1; }, [currentView]);
  useEffect(() => { dumbCatalog.current = null; }, [installedApps, dumbMode.revision, dumbMode.inventoryRevision]);
  useEffect(() => {
    if (currentView === "menu") onDrawerOpen?.();
  }, [currentView, onDrawerOpen]);
  const currentViewRef = useRef(currentView);
  currentViewRef.current = currentView;
  const openDumbMode = useCallback(async (options = {}) => {
    const origin = currentViewRef.current, request = ++dumbEntryRequest.current;
    const valid = () => launcherAlive.current && currentViewRef.current === origin && request === dumbEntryRequest.current;
    let prepared;
    try {
      // Resolve both code and authoritative rows before committing the route.
      // Cache catalog rows only; current policy and saved selection always win.
      const modulePromise = loadDumbModeFeature();
      modulePromise.catch(() => {});
      let state = dumbSnapshotRef.current;
      if (state.revision < 0) state = await getDumbModeState();
      let inventory = { apps: [] };
      if (!state.storageUnavailableBlock) {
        let inventoryReady = false;
        for (let refresh = 0; refresh < 3; refresh += 1) {
          // Suggestions depend on the durable seen/selection revision as well
          // as installed packages. Never reuse a suggestion after it was declined.
          if (!dumbCatalog.current || dumbCatalog.current.revision !== state.revision || dumbCatalog.current.inventoryRevision !== (state.inventoryRevision || 0)) {
            const entry = { revision: state.revision, inventoryRevision: state.inventoryRevision || 0, pending: getDumbModeApps() };
            dumbCatalog.current = entry;
            entry.pending.catch(() => { if (dumbCatalog.current === entry) dumbCatalog.current = null; });
          }
          const entry = dumbCatalog.current;
          try { inventory = await entry.pending; }
          catch (failure) { if (!state.active) throw failure; inventoryReady = true; break; }
          if (!valid()) return;
          const latestState = dumbSnapshotRef.current;
          if (olderDumbModeSnapshot(state, latestState)) {
            state = latestState;
            if (state.storageUnavailableBlock) { inventory = { apps: [] }; inventoryReady = true; break; }
            continue;
          }
          if (dumbCatalog.current !== entry) continue;
          inventoryReady = true;
          break;
        }
        if (!inventoryReady) throw new Error('dumb_mode_inventory_changed');
      }
      if (!valid()) return;
      state = !olderDumbModeSnapshot(dumbSnapshotRef.current, state) ? dumbSnapshotRef.current : state;
      if (inventory.snapshot && olderDumbModeSnapshot(state, inventory.snapshot)) { state = inventory.snapshot; acceptDumbMode(state); }
      if (options.confirmSaved && !state.active && !state.storageUnavailableBlock) {
        const selectedIds = (inventory.apps || []).filter(app => app.id !== 'snake' &&
          (app.mandatory || (state.hasSavedSelection ? (state.savedIds?.includes(app.id) || app.newlySuggested === true) : app.selected))).map(app => app.id);
        prepared = await prepareDumbMode({ selectedIds, expectedRevision: state.revision });
        state = prepared.snapshot;
      }
      const { default: Component } = await modulePromise;
      if (!valid()) { if (prepared) cancelDumbModeSetup({setupId:prepared.setupId}).catch(()=>{}); return; }
      acceptDumbMode(state);
      setDumbModeComponent(() => Component);
      setDumbModeEntry({inventory:{apps:inventory.apps || []}, setup:prepared});
      setCurrentView("dumb-mode");
    } catch (error) {
      if (prepared) cancelDumbModeSetup({setupId:prepared.setupId}).catch(()=>{});
      if (valid()) setQuickDumbError('Could not open Dumb Mode. Try again.');
      console.error("Unable to open Dumb Mode:", error);
    }
  }, [acceptDumbMode]);
  const [selectedIndex, setSelectedIndex] = useState(
    HOME_FOCUS_TARGETS.indexOf("slot-0")
  );
  const [savedPins, setSavedPins] = useState(() => loadPins(safeLocalStorage()));
  const [pinSlot, setPinSlot] = useState(null);
  const brandIcons = useBrandIcons();
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;

  const [currentTime, setCurrentTime] = useState(new Date());
  const [settingsReturnView, setSettingsReturnView] = useState("home");
  const [cameraReturnView, setCameraReturnView] = useState("home");
  const [defaultAppsVersion, setDefaultAppsVersion] = useState(0);
  const lastViewChangeTimeRef = useRef(Date.now());

  // Hard outer window lock: absolute zero scroll offset on outer viewport
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    lastViewChangeTimeRef.current = Date.now();
  }, [currentView]);
  const cameraFeatureRef = useRef(null);
  const browserFeatureRef = useRef(null);
  const clockFeatureRef = useRef(null);
  const snakeFeatureRef = useRef(null);
  const soundFeatureRef = useRef(null);
  const speedDialFeatureRef = useRef(null);
  const [speedDial, setSpeedDial] = useState(() => loadSpeedDial(safeLocalStorage()));
  // promptKey: the empty key held on Home; returnView: where Back leaves the speed dial view.
  const [speedDialEntry, setSpeedDialEntry] = useState({ promptKey: null, returnView: "settings" });
  const [deviceContacts, setDeviceContacts] = useState([]);

  useEffect(() => {
    if (onboarding.active || currentView !== "contacts") return;
    let active = true;
    const refreshContacts = () => getDeviceContacts(true).then((loaded) => {
      if (!active) return;
      if (Array.isArray(loaded)) {
        setDeviceContacts(sortAlphabetically(loaded, contact => contact.name));
      }
    }).catch((err) => console.warn("Failed to load device contacts:", err));
    refreshContacts();
    window.addEventListener("focus", refreshContacts);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshContacts);
    };
  }, [onboarding.active, currentView]);

  const prevViewRef = useRef(currentView);
  const pendingHomeFocusRef = useRef(null);
  const pickerReturnViewRef = useRef(null);
  const pendingViewIndexRef = useRef(null);
  const soundPrefsRef = useRef(loadSoundSettings());

  useEffect(() => {
    syncKeyboardSoundSettings(soundPrefsRef.current).catch(() => {});
    const handleStorage = () => {
      _resetSoundSettingsCache();
      soundPrefsRef.current = loadSoundSettings();
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(SOUND_SETTINGS_CHANGED_EVENT, handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(SOUND_SETTINGS_CHANGED_EVENT, handleStorage);
    };
  }, []);

  // searchActive as both state (for UI re-render) and ref (for sync reads inside callbacks)
  const [searchActive, setSearchActive] = useState(false);
  const searchActiveRef = useRef(false);

  // committedText: fully confirmed characters | pendingChar: character being cycled right now
  const [committedText, setCommittedText] = useState("");
  const [pendingChar, setPendingChar] = useState("");
  const [caseMode, setCaseMode] = useState(CASE_MODES.LOWER); // "abc" | "Abc" | "ABC"
  const caseModeRef = useRef(caseMode);
  caseModeRef.current = caseMode;
  const lastHashPressRef = useRef(0);
  const wordCapitalizedRef = useRef(false);

  // Dialer state for home screen numbers
  const [dialActive, setDialActive] = useState(false);
  const dialActiveRef = useRef(false);
  dialActiveRef.current = dialActive;
  const [dialNumber, setDialNumber] = useState("");
  const [isCalling, setIsCalling] = useState(false);
  const [openBrowserTabs, setOpenBrowserTabs] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState(null);
  const nativeToneSetupAvailable = Boolean(window.Capacitor?.Plugins?.LauncherApps);
  const [toneSetupState, setToneSetupState] = useState(() =>
    nativeToneSetupAvailable ? loadToneSetupState() : TONE_SETUP_STATES.SKIPPED
  );
  const [toneSetupBusy, setToneSetupBusy] = useState(false);
  const [toneSetupMessage, setToneSetupMessage] = useState("");

  const defaultLauncherNoticeVisible = currentView === "home" && !onboarding.active && !homeNoticeDismissed
    && dumbMode.defaultLauncherAvailable === false && dumbMode.state !== "LOADING" && dumbMode.state !== "ERROR"
    && !searchActive && !dialActive && !dialNumber;
  // Home prompts form one queue, each shown only while no earlier one is on screen:
  // accessibility → "Make Nokia your Home" → Dumb Mode handoff → one-week check-in.
  // No session-long flags: answering or leaving a prompt lets the next one appear. A prompt waits until the
  // native Home-role answer is known (a boolean), so a later "Make Nokia your Home" never replaces one already
  // on screen (that swap was the visible flicker). Nokia tones are offered on the guide's last screen instead.
  const homeRoleKnown = typeof dumbMode.defaultLauncherAvailable === "boolean";
  const handoffVisible = currentView === "home" && !onboarding.active && !accessibilityNotice && !defaultLauncherNoticeVisible
    && homeRoleKnown && onboarding.finishedThisSession && !handoffDismissed && !dumbMode.active
    && dumbMode.state !== "LOADING" && dumbMode.state !== "ERROR" && !searchActive && !dialActive && !dialNumber;
  const toneSetup = nativeToneSetupAvailable ? { state: toneSetupState, busy: toneSetupBusy, message: toneSetupMessage } : null;

  // "Set as Home app" pauses Home prompts only while the user is in Android Settings: cleared when they come back
  // or when Android reports Nokia as the Home app.
  useEffect(() => {
    if (!homeSetupAttempted) return undefined;
    if (dumbMode.defaultLauncherAvailable === true) { setHomeSetupAttempted(false); return undefined; }
    let left = false;
    const onVisibility = () => { if (document.hidden) left = true; else if (left) setHomeSetupAttempted(false); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [homeSetupAttempted, dumbMode.defaultLauncherAvailable]);
  // A pending Dumb Mode invitation is moot once Dumb Mode is already on; clear it so it never blocks later prompts.
  const { finishedThisSession: handoffPending, acknowledgeHandoff } = onboarding;
  useEffect(() => { if (handoffPending && dumbMode.active) acknowledgeHandoff(); }, [handoffPending, dumbMode.active, acknowledgeHandoff]);

  const checkInPaid = hasPaidAccess(billing);
  const { visible: weekCheckInVisible, final: weekCheckInFinal, dismiss: dismissWeekCheckIn, engage: engageWeekCheckIn } = useWeekCheckIn(currentView === "home" && dumbMode.state !== "LOADING" && !onboarding.active && !handoffVisible && !homeSetupAttempted && !dialActive && !dialNumber && !searchActive, checkInPaid);
  const checkInRef = useRef(null);

  // Shared multi-tap module keeps timing/cycling out of the launcher controller.
  const multiTapComposerRef = useRef(null);
  if (multiTapComposerRef.current === null) {
    multiTapComposerRef.current = createMultiTapComposer({
      cycles: NOKIA_MULTI_TAP_CYCLES,
      delay: MULTI_TAP_DELAY,
      onPreview: (character) => {
        const isFirstChar = !wordCapitalizedRef.current;
        setPendingChar(formatCharForCase(character, caseModeRef.current, isFirstChar));
      },
      onCommit: (character) => {
        const isFirstChar = !wordCapitalizedRef.current;
        const formatted = formatCharForCase(character, caseModeRef.current, isFirstChar);
        setCommittedText((text) => text + formatted);
        if (caseModeRef.current === CASE_MODES.TITLE) {
          wordCapitalizedRef.current = true;
        }
      },
    });
  }

  // The LCD only displays hours/minutes. Align updates to minute boundaries so
  // the entire launcher does not re-render every second while idle.
  useEffect(() => {
    let interval = null;
    let timeout = null;
    const scheduleClock = () => {
      clearTimeout(timeout);
      clearInterval(interval);
      if (document.visibilityState === "hidden") return;
      setCurrentTime(new Date());
      timeout = setTimeout(() => {
        setCurrentTime(new Date());
        interval = setInterval(() => setCurrentTime(new Date()), 60_000);
      }, 60_000 - (Date.now() % 60_000));
    };
    scheduleClock();
    document.addEventListener("visibilitychange", scheduleClock);
    return () => {
      clearTimeout(timeout);
      if (interval !== null) clearInterval(interval);
      document.removeEventListener("visibilitychange", scheduleClock);
    };
  }, []);

  const applyInitialSystemTones = useCallback(async () => {
    setToneSetupBusy(true);
    setToneSetupMessage("Setting phone tones");
    const tones = buildSystemToneSelections(loadSoundSettings());
    try {
      for (const tone of tones) {
        const result = await applySystemTone(tone.toneType, tone.assetPath, tone.title);
        if (!result?.success) throw new Error("tone-apply-failed");
      }
      saveToneSetupState(TONE_SETUP_STATES.APPLIED);
      setToneSetupState(TONE_SETUP_STATES.APPLIED);
    } catch (_error) {
      setToneSetupMessage("Could not set every tone");
    } finally {
      setToneSetupBusy(false);
    }
  }, []);

  const acceptToneSetup = useCallback(async () => {
    if (toneSetupBusy) return;
    setToneSetupBusy(true);
    setToneSetupMessage("Checking Android access");
    try {
      const access = await getSystemToneAccess();
      if (!access?.supported) {
        setToneSetupMessage("Not supported on this phone");
        return;
      }
      if (!access.granted) {
        saveToneSetupState(TONE_SETUP_STATES.AWAITING_ACCESS);
        setToneSetupState(TONE_SETUP_STATES.AWAITING_ACCESS);
        setToneSetupMessage("Allow access, then return");
        await requestSystemToneAccess();
        return;
      }
      await applyInitialSystemTones();
    } catch (_error) {
      setToneSetupMessage("Could not open tone access");
    } finally {
      setToneSetupBusy(false);
    }
  }, [applyInitialSystemTones, toneSetupBusy]);

  useEffect(() => {
    if (toneSetupState !== TONE_SETUP_STATES.AWAITING_ACCESS) return undefined;
    const finishAfterGrant = () => {
      if (document.visibilityState !== "visible") return;
      getSystemToneAccess()
        .then((access) => {
          if (access?.granted) return applyInitialSystemTones();
          setToneSetupMessage("Access not granted");
          return null;
        })
        .catch(() => setToneSetupMessage("Could not check tone access"));
    };
    document.addEventListener("visibilitychange", finishAfterGrant);
    finishAfterGrant();
    return () => document.removeEventListener("visibilitychange", finishAfterGrant);
  }, [applyInitialSystemTones, toneSetupState]);

  useEffect(() => {
    preloadKeypadAudio();
    const pauseWhenHidden = () => {
      if (document.visibilityState === "hidden") pauseAudioEngine();
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      pauseAudioEngine();
    };
  }, []);

  const refreshDeviceStatus = useCallback(() => {
    getDeviceStatus().then(setDeviceStatus).catch((error) =>
      console.warn("Device status unavailable:", error)
    );
  }, []);

  const handleSirenToggle = useCallback(() => {
    toggleSirenSound().then(refreshDeviceStatus).catch((error) =>
      console.error("Unable to toggle siren sound:", error)
    );
  }, [refreshDeviceStatus]);

  const handleNotificationModeCycle = useCallback(() => {
    cycleNotificationMode().then(refreshDeviceStatus).catch((error) =>
      console.error("Unable to change notification mode:", error)
    );
  }, [refreshDeviceStatus]);

  useEffect(() => {
    let active = true;
    const refresh = () => getDeviceStatus()
      .then((status) => active && setDeviceStatus(status))
      .catch((error) => console.warn("Device status unavailable:", error));
    refresh();
    const unsubscribeCounts = subscribeToNotificationCounts((event) => {
      if (!active || !event) return;
      setDeviceStatus((prev) => {
        if (!prev) return prev;
        const nextTotal = typeof event.totalCount === "number" ? event.totalCount : prev.notificationCount;
        const nextPkg = event.packageNotificationCounts || prev.packageNotificationCounts || {};
        const prevPkg = prev.packageNotificationCounts || {};
        if (prev.notificationCount === nextTotal) {
          const prevKeys = Object.keys(prevPkg);
          const nextKeys = Object.keys(nextPkg);
          if (prevKeys.length === nextKeys.length && prevKeys.every((k) => prevPkg[k] === nextPkg[k])) {
            return prev;
          }
        }
        return {
          ...prev,
          notificationCount: nextTotal,
          packageNotificationCounts: nextPkg,
        };
      });
    });
    return () => {
      active = false;
      unsubscribeCounts();
    };
  }, []);

  const homeShortcuts = useMemo(
    () => {
      void defaultAppsVersion;
      // Defaults come from the unfiltered list: Dumb Mode visibility is applied below by resolvePins, never baked into the pins.
      // Games are never pinnable, so they must not win the keyword fallback either (e.g. a "World Map" game before Maps).
      const pinnable = savedPins ? null : (installedApps || []).filter((app) => !isGameApp(app, dumbMode.mandatoryIds || []));
      const pins = savedPins || defaultPins({ ai: getDefaultApp("ai", pinnable), maps: getDefaultApp("maps", pinnable) });
      const pkgCounts = deviceStatus?.packageNotificationCounts || {};
      const slots = resolvePins(pins, apps, {
        mandatoryIds: dumbMode.mandatoryIds || [],
        isBlocked: (target) => isDumbModeBlocked(target, dumbMode),
      });
      const savedMessages = getDefaultApp("messages", installedApps);
      // Builtin Messages follows Dumb Mode like its app did before pins: display empty, keep the stored entry.
      const messagesBlocked = Boolean(savedMessages) && isDumbModeBlocked(savedMessages, dumbMode);
      return slots.map((item) => {
        let label = "", badgeCount = 0;
        if (item.state === "builtin" && item.entry.id === "messages" && messagesBlocked) {
          return { ...item, state: "empty", id: `slot-${item.slot}`, label, badgeCount, icon: pinIconFor({ ...item, state: "empty" }, brandIcons) };
        }
        if (item.state === "app") {
          label = item.app.name || item.app.packageName;
          badgeCount = pkgCounts[item.app.packageName] || 0;
        } else if (item.state === "builtin" && item.entry.id === "phone") {
          label = "Phone";
          const preferred = getDefaultApp("phone", apps);
          const pkg = preferred?.packageName || filterAppsByCategory(apps, "phone").find((a) => a.packageName)?.packageName;
          badgeCount = (pkg && pkgCounts[pkg]) || pkgCounts["com.android.contacts"] || pkgCounts["com.google.android.dialer"]
            || pkgCounts["com.android.server.telecom"] || pkgCounts["com.android.phone"] || 0;
        } else if (item.state === "builtin" && item.entry.id === "messages") {
          label = "Messages";
          const pkg = getDefaultApp("messages", apps)?.packageName;
          badgeCount = (pkg && pkgCounts[pkg]) || 0;
        } else if (item.state === "builtin") {
          label = "Camera";
        }
        return { ...item, id: `slot-${item.slot}`, label, badgeCount, icon: pinIconFor(item, brandIcons) };
      });
    },
    [apps, installedApps, savedPins, dumbMode, defaultAppsVersion, deviceStatus?.packageNotificationCounts, brandIcons]
  );

  // Stored entries, including ones that currently resolve empty (Dumb Mode, uninstalled), so an edit elsewhere keeps them.
  const homePins = useMemo(() => homeShortcuts.map((item) => item.entry || null), [homeShortcuts]);
  const updatePin = useCallback((slot, entry) => {
    // Derived defaults are only trustworthy once the installed list and Dumb Mode state are known. Ignore an edit made in that
    // sub-second startup window instead of letting a later edit persist defaults derived from an incomplete list.
    if (!savedPins && !(installedApps?.length > 0 && dumbMode.state !== "LOADING")) return;
    const next = pinApp(homePins, slot, entry);
    savePins(safeLocalStorage(), next);
    setSavedPins(next);
  }, [homePins, savedPins, installedApps, dumbMode.state]);

  const drawerApps = useMemo(() => orderDrawerApps(apps), [apps]);

  const pinPickerItems = useMemo(() => {
    if (currentView !== "pin-picker" || pinSlot === null) return [];
    const filled = homeShortcuts[pinSlot]?.state !== "empty";
    return [
      ...(filled ? [{ id: "pin-remove", name: "Remove from Home", pinAction: "remove" }] : []),
      { id: "pin-builtin-phone", name: "Phone", pinEntry: { kind: "builtin", id: "phone" } },
      { id: "pin-builtin-messages", name: "Messages", pinEntry: { kind: "builtin", id: "messages" } },
      { id: "pin-builtin-camera", name: "Camera", pinEntry: { kind: "builtin", id: "camera" } },
      ...pinPickerApps(apps, { mandatoryIds: dumbMode.mandatoryIds || [], ownPackage: "com.nokialauncher" })
        .filter((a) => !isDumbModeBlocked(a, dumbMode)),
    ];
  }, [currentView, pinSlot, homeShortcuts, apps, dumbMode]);

  const categoryFilteredApps = useMemo(() => {
    void defaultAppsVersion;
    if (currentView === "phone") {
      const currentDefault = getDefaultApp("phone", apps);
      const list = filterAppsByCategory(apps, "phone");
      if (!currentDefault) return list;
      const isMatch = (app) =>
        (app.id && app.id === currentDefault.id) ||
        (app.action && app.action === currentDefault.action) ||
        (app.packageName && app.packageName === currentDefault.packageName);
      const defaultItem = list.find(isMatch);
      const otherItems = list.filter((app) => !isMatch(app));
      const sorted = defaultItem ? [defaultItem, ...otherItems] : list;
      return sorted.map((app) =>
        isMatch(app) ? { ...app, name: `${app.name} [Default]` } : app
      );
    }
    if (currentView === "cameras") {
      const currentDefault = getDefaultApp("camera", apps);
      const list = filterAppsByCategory(apps, "camera");
      if (!currentDefault) return list;
      const isMatch = (app) =>
        (app.id && app.id === currentDefault.id) ||
        (app.action && app.action === currentDefault.action) ||
        (app.packageName && app.packageName === currentDefault.packageName);
      const defaultItem = list.find(isMatch);
      const otherItems = list.filter((app) => !isMatch(app));
      const sorted = defaultItem ? [defaultItem, ...otherItems] : list;
      return sorted.map((app) =>
        isMatch(app) ? { ...app, name: `${app.name} [Default]` } : app
      );
    }
    if (currentView === "messages-picker") {
      const currentDefault = getDefaultApp("messages", apps);
      const list = filterAppsByCategory(apps, "messages");
      if (!currentDefault) return list;
      const isMatch = (app) =>
        (app.id && app.id === currentDefault.id) ||
        (app.action && app.action === currentDefault.action) ||
        (app.packageName && app.packageName === currentDefault.packageName);
      const defaultItem = list.find(isMatch);
      const otherItems = list.filter((app) => !isMatch(app));
      const sorted = defaultItem ? [defaultItem, ...otherItems] : list;
      return sorted.map((app) =>
        isMatch(app) ? { ...app, name: `${app.name} [Default]` } : app
      );
    }
    if (currentView === "ai") {
      const currentDefault = getDefaultApp("ai", apps);
      const list = filterAppsByCategory(apps, "ai");
      if (!currentDefault) return list;
      const defaultItem = list.find((app) => app.id === currentDefault.id || app.packageName === currentDefault.packageName);
      const otherItems = list.filter((app) => app.id !== currentDefault.id && app.packageName !== currentDefault.packageName);
      const sorted = defaultItem ? [defaultItem, ...otherItems] : list;
      return sorted.map((app) =>
        app.id === currentDefault.id || app.packageName === currentDefault.packageName
          ? { ...app, name: `${app.name} [Default]` }
          : app
      );
    }
    if (currentView === "maps") {
      const currentDefault = getDefaultApp("maps", apps);
      const list = filterAppsByCategory(apps, "maps");
      if (!currentDefault) return list;
      const defaultItem = list.find((app) => app.id === currentDefault.id || app.packageName === currentDefault.packageName);
      const otherItems = list.filter((app) => app.id !== currentDefault.id && app.packageName !== currentDefault.packageName);
      const sorted = defaultItem ? [defaultItem, ...otherItems] : list;
      return sorted.map((app) =>
        app.id === currentDefault.id || app.packageName === currentDefault.packageName
          ? { ...app, name: `${app.name} [Default]` }
          : app
      );
    }
    return null;
  }, [currentView, apps, defaultAppsVersion]);

  const menuItems = useMemo(() => {
    return currentView === "home"
      ? homeShortcuts
      : currentView === "settings"
        ? settingsItems
        : currentView === "contacts"
          ? deviceContacts
          : currentView === "pin-picker"
            ? pinPickerItems
            : currentView === "ai" || currentView === "maps" || currentView === "phone" || currentView === "cameras" || currentView === "messages-picker"
              ? (categoryFilteredApps || [])
              : drawerApps;
  }, [currentView, homeShortcuts, settingsItems, deviceContacts, categoryFilteredApps, drawerApps, pinPickerItems]);

  // Reset selection before the new LCD view is painted. A passive effect lets
  // Home/Menu/Settings show the previous view's selected row for one frame.
  useLayoutEffect(() => {
    if (prevViewRef.current === currentView) return;
    prevViewRef.current = currentView;

    if (currentView === "home") {
      const focus = pendingHomeFocusRef.current;
      pendingHomeFocusRef.current = null;
      setSelectedIndex(HOME_FOCUS_TARGETS.indexOf(focus === null ? "slot-0" : `slot-${focus}`));
      return;
    }

    const index = pendingViewIndexRef.current ?? 0;
    pendingViewIndexRef.current = null;
    setSelectedIndex(index);
  }, [currentView]);

  // ── Helpers ────────────────────────────────────────────────────────────────

  // Clears pending state WITHOUT committing (used on cancel / deactivate)
  const clearPending = useCallback(() => {
    multiTapComposerRef.current.reset();
  }, []);

  // Commits whatever character is currently pending.
  const commitPending = useCallback(() => {
    multiTapComposerRef.current.commit();
  }, []);

  useEffect(() => () => multiTapComposerRef.current?.dispose(), []);

  // Activates search mode — sync both the state and the ref
  const activateSearch = useCallback(() => {
    searchActiveRef.current = true;
    setSearchActive(true);
    setCommittedText("");
    clearPending();
    setSelectedIndex(0);
  }, [clearPending]);

  const openBuiltInBrowser = useCallback(() => {
    setOpenBrowserTabs(false);
    setCurrentView("browser");
  }, []);

  const openBuiltInTabs = useCallback(() => {
    setOpenBrowserTabs(true);
    setCurrentView("browser");
  }, []);

  const closeBuiltInBrowser = useCallback(() => {
    setOpenBrowserTabs(false);
    setCurrentView("home");
  }, []);

  const restoreHome = useCallback(() => {
    setOnboardingChoosing(false);
    searchActiveRef.current = false;
    setSearchActive(false);
    setCommittedText("");
    clearPending();
    dialActiveRef.current = false;
    setDialActive(false);
    setDialNumber("");
    setIsCalling(false);
    setOpenBrowserTabs(false);
    setCaseMode(CASE_MODES.LOWER);
    caseModeRef.current = CASE_MODES.LOWER;
    wordCapitalizedRef.current = false;
    pickerReturnViewRef.current = null;
    setCurrentView("home");
    setSelectedIndex(HOME_FOCUS_TARGETS.indexOf("slot-0"));
  }, [clearPending, setOnboardingChoosing]);

  const adFreePass = useAdFreePass();
  // Confirmed-free flag (never true for paid/lifetime/subscription/legacy-gift users).
  const confirmedFreeUser = selectAdsEligible(billing?.billingView);
  // A rewarded 1-day pass suppresses every placement, like a purchase; native enforces it too.
  const adsEligible = confirmedFreeUser && !adFreePass.active;
  const homeAdsEligible = adsEligible && currentView === "home" && !onboardingActive && !dumbMode?.active
    && !weekCheckInVisible && !handoffVisible && !dialActive && !dialNumber && !searchActive;
  const { visible: quietDayVisible, dismiss: dismissQuietDay } = useQuietDayPrompt(homeAdsEligible);
  const fullScreenAdsEnabled = homeAdsEligible && !quietDayVisible;
  useHomeReturnAds(dialActive || dialNumber ? "dial" : currentView, fullScreenAdsEnabled);
  useFullScreenAdsAllowed(fullScreenAdsEnabled);
  const quietDayRef = useRef(null);

  const calmNoticeEligible = currentView === "home" && !onboarding.active && !accessibilityNotice
    && !defaultLauncherNoticeVisible && !handoffVisible && !homeSetupAttempted
    && !weekCheckInVisible && !quietDayVisible
    && dumbMode.state !== "LOADING" && dumbMode.state !== "ERROR"
    && !searchActive && !dialActive && !dialNumber;
  const customizedTheme = miniscreenTheme.committed.wallpaperId !== "default" || miniscreenTheme.committed.iconSet !== "default";
  const weeklyDigest = useMemo(() => {
    void retentionTick;
    return getWeeklyCalmDigest(safeLocalStorage(), currentTime, { eligible: calmNoticeEligible });
  }, [calmNoticeEligible, currentTime, retentionTick]);
  const endowmentVisible = useMemo(() => {
    void retentionTick;
    return !weeklyDigest && shouldShowEndowmentNudge(safeLocalStorage(), currentTime.getTime(), {
      customizedTheme,
      customizedPins: Boolean(savedPins),
      eligible: calmNoticeEligible,
    });
  }, [weeklyDigest, calmNoticeEligible, currentTime, customizedTheme, savedPins, retentionTick]);
  const muscleTipVisible = showMuscleTip && calmNoticeEligible && !weeklyDigest && !endowmentVisible;

  // The cold-start picture is refreshed when anything that decides the resting Home LCD changes: skin, which Home notice shows
  // (same conditions as the homeNotice prop), the carrier name and the shortcut ids. Never the clock, battery or focus.
  const startupHomeNotice = accessibilityNotice ? "accessibility" : defaultLauncherNoticeVisible ? "default-launcher"
    : handoffVisible ? "dumb-handoff" : weeklyDigest ? `digest-${weeklyDigest.windowKey}`
    : endowmentVisible ? "endowment" : muscleTipVisible ? "muscle-tip" : "";
  useStartupSnapshot(currentView === "home" && !onboarding.active, [
    appearance, phoneName, font, keyboardColor, miniscreenTheme.committed.revision, miniscreenTheme.committed.wallpaperId, miniscreenTheme.committed.iconSet, miniscreenTheme.committed.colorMode, startupHomeNotice, deviceStatus?.carrierName || "", homeShortcuts.map((item) => `${item.state}:${item.label}`).join(","),
  ].join("|"), miniscreenTheme.ready && deviceStatus !== null && dumbMode.state !== "LOADING" && dumbMode.state !== "ERROR", miniscreenTheme.previewing);

  useEffect(() => {
    window.addEventListener("nokia-home-request", restoreHome);
    return () => window.removeEventListener("nokia-home-request", restoreHome);
  }, [restoreHome]);

  useEffect(() => {
    const unsubscribe = subscribeToDumbModeBlocked(() => {
      restoreHome();
      setQuickDumbError('Blocked');
      clearTimeout(blockedNoticeTimer.current);
      blockedNoticeTimer.current = setTimeout(() => {
        blockedNoticeTimer.current = null;
        setQuickDumbError(value => value === 'Blocked' ? '' : value);
      }, 1800);
    });
    return () => {
      unsubscribe?.();
      clearTimeout(blockedNoticeTimer.current);
      blockedNoticeTimer.current = null;
    };
  }, [restoreHome]);

  useEffect(() => subscribeToAccessibilityDisclosureRequests(() => {
    dismissWeekCheckIn();
    restoreHome();
    setAccessibilityNotice(true);
  }), [restoreHome, dismissWeekCheckIn]);

  const openSettings = useCallback((returnView = currentView) => {
    searchActiveRef.current = false;
    setSearchActive(false);
    setCommittedText("");
    clearPending();
    setSettingsReturnView(returnView === "settings" ? "home" : returnView);
    setCurrentView("settings");
  }, [clearPending, currentView]);

  // ── Visible/filtered menu items ────────────────────────────────────────────
  const fullInput = committedText + pendingChar; // what the user has typed so far

  const visibleMenuItems = useMemo(() => {
    if (!["menu", "settings", "contacts", "ai", "maps", "phone", "cameras", "messages-picker", "pin-picker"].includes(currentView) || !fullInput) return menuItems;

    if (currentView === "contacts") {
      const q = fullInput.trim().toLowerCase();
      const normalize = (str) =>
        (str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const normQ = normalize(q);

      return menuItems
        .map((c, index) => {
          const name = (c.name || "").toLowerCase();
          const normName = normalize(c.name);
          const num = (c.number || "").replace(/[^0-9+]/g, "");
          let rank = Number.POSITIVE_INFINITY;
          if (name.startsWith(q) || normName.startsWith(normQ)) rank = 0;
          else if (name.split(/\s+/).some((w) => w.startsWith(q)) || normName.split(/\s+/).some((w) => w.startsWith(normQ))) rank = 1;
          else if (name.includes(q) || normName.includes(normQ)) rank = 2;
          else if (num.includes(q)) rank = 3;
          return { item: c, index, rank };
        })
        .filter(({ rank }) => Number.isFinite(rank))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .map(({ item }) => item);
    }
    return rankSearchResults(menuItems, fullInput);
  }, [currentView, menuItems, fullInput]);

  useEffect(() => {
    if (currentView === "settings" && visibleMenuItems[selectedIndex]?.id === "dumb-mode") {
      loadDumbModeFeature();
    }
  }, [currentView, selectedIndex, visibleMenuItems]);

  // Reset selection to first item ONLY when typing an active search query in a list view
  useLayoutEffect(() => {
    if (fullInput && searchActive) {
      setSelectedIndex(0);
    }
  }, [fullInput, searchActive, currentView]);

  // Ensure selectedIndex is safely clamped within visible menu bounds
  useLayoutEffect(() => {
    if (["home", "camera", "browser", "clock", "snake", "sound", "dumb-mode"].includes(currentView)) return;
    const maxLen = visibleMenuItems.length;
    if (maxLen > 0 && selectedIndex >= maxLen) {
      setSelectedIndex(maxLen - 1);
    }
  }, [currentView, visibleMenuItems.length, selectedIndex]);

  // ── Navigation ─────────────────────────────────────────────────────────────
  const handleNavigation = useCallback(
    (direction) => {
      setSelectedIndex((prev) => {
        const len = visibleMenuItems.length;
        if (currentView === "home") {
          return moveHomeFocus(prev, direction);
        }
        return moveListSelection(prev, len, direction);
      });
    },
    [currentView, visibleMenuItems.length]
  );

  const handleHomeCursor = useCallback((direction) => {
    setSelectedIndex((previous) => {
      const targets = HOME_APP_TARGETS.filter((id) => homeShortcuts.some((item) => item.id === id));
      if (!targets.length) return HOME_FOCUS_TARGETS.indexOf("clock");
      const currentTarget = HOME_FOCUS_TARGETS[previous];
      const currentAppIndex = Math.max(0, targets.indexOf(currentTarget));
      const nextAppIndex = direction === "left"
        ? (currentAppIndex > 0 ? currentAppIndex - 1 : targets.length - 1)
        : (currentAppIndex < targets.length - 1 ? currentAppIndex + 1 : 0);
      return HOME_FOCUS_TARGETS.indexOf(targets[nextAppIndex]);
    });
  }, [homeShortcuts]);

  const openPreferredPhone = useCallback(() => {
    const defaultPhoneApp = getDefaultApp("phone", apps);
    if (!defaultPhoneApp || defaultPhoneApp.action === "default-phone" || defaultPhoneApp.id === "default-phone") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      setCurrentView("contacts");
    } else {
      launchInstalledApp(defaultPhoneApp).catch((err) => console.error("Error opening phone:", err));
    }
  }, [apps, clearPending]);

  const lastOpenAppTimeRef = useRef(0);
  const handleOpenApp = useCallback((app) => {
    if (!app) return;
    if (isDumbModeBlocked(app, dumbMode)) { openDumbMode(); return; }
    if (currentView === "pin-picker") {
      if (pinSlot !== null) updatePin(pinSlot, app.pinAction === "remove" ? null : (app.pinEntry || entryForApp(app)));
      pendingHomeFocusRef.current = pinSlot;
      setCurrentView("home");
      setPinSlot(null);
      return;
    }
    if (onboardingActive && onboardingChoosing && currentView === "messages-picker") {
      setDefaultApp("messages", app);
      setDefaultAppsVersion((v) => v + 1);
      setCurrentView("home");
      nextOnboardingStep();
      return;
    }
    const now = Date.now();
    if (now - lastOpenAppTimeRef.current < 150) {
      return;
    }
    lastOpenAppTimeRef.current = now;
    if (currentView === "phone" || currentView === "messages-picker") {
      const returnView = pickerReturnViewRef.current;
      if (returnView) {
        pickerReturnViewRef.current = null;
        setDefaultApp(currentView === "phone" ? "phone" : "messages", app);
        setDefaultAppsVersion((v) => v + 1);
        setCurrentView(returnView);
        return;
      }
    }
    if (currentView === "phone") {
      setDefaultApp("phone", app);
      setDefaultAppsVersion((v) => v + 1);
      setCurrentView("home");
      if (app.action === "default-phone" || app.id === "default-phone") {
        setSearchActive(false);
        setCommittedText("");
        clearPending();
        setSelectedIndex(0);
        setCurrentView("contacts");
      } else {
        launchInstalledApp(app).catch((err) => console.error("Error launching phone app:", err));
      }
      return;
    }
    if (currentView === "messages-picker") {
      setDefaultApp("messages", app);
      setDefaultAppsVersion((v) => v + 1);
      setCurrentView("home");
      launchInstalledApp(app).catch((err) => console.error("Error launching message app:", err));
      return;
    }
    if (currentView === "cameras") {
      setDefaultApp("camera", app);
      setDefaultAppsVersion((v) => v + 1);
      setCurrentView("home");
      if (app.action === "built-in-camera" || app.id === "built-in-camera") {
        setCameraReturnView("home");
        setCurrentView("camera");
      } else {
        launchInstalledApp(app).catch((err) => console.error("Error launching camera app:", err));
      }
      return;
    }
    if (currentView === "ai") {
      setDefaultApp("ai", app);
      setDefaultAppsVersion((v) => v + 1);
      setCurrentView("home");
      launchInstalledApp(app).catch((err) => console.error("Error launching AI app:", err));
      return;
    }
    if (currentView === "maps") {
      setDefaultApp("maps", app);
      setDefaultAppsVersion((v) => v + 1);
      setCurrentView("home");
      launchInstalledApp(app).catch((err) => console.error("Error launching maps app:", err));
      return;
    }
    if (app.id === "messages" || app.action === "default-messages") {
      const defaultMsgApp = getDefaultApp("messages", apps);
      // The saved app exists but Dumb Mode hides it: answer like any blocked launch and never offer the chooser, which would overwrite the saved app.
      if (!defaultMsgApp && isDumbModeBlocked(getDefaultApp("messages", installedApps), dumbMode)) { openDumbMode(); return; }
      if (defaultMsgApp) {
        launchInstalledApp(defaultMsgApp).catch((err) => console.error("Error launching message app:", err));
      } else {
        setSearchActive(false);
        setCommittedText("");
        clearPending();
        setSelectedIndex(0);
        pickerReturnViewRef.current = null;
        setCurrentView("messages-picker");
      }
      return;
    }
    if (app.id === "ai") {
      const defaultAiApp = getDefaultApp("ai", apps);
      if (defaultAiApp) {
        launchInstalledApp(defaultAiApp).catch((err) => console.error("Error opening AI:", err));
      } else {
        setSearchActive(false);
        setCommittedText("");
        clearPending();
        setSelectedIndex(0);
        setCurrentView("ai");
      }
      return;
    }
    if (app.id === "contacts" || app.action === "contacts" || app.name?.toLowerCase() === "contacts" || app.name?.toLowerCase() === "danh bạ") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      setCurrentView("contacts");
      return;
    }
    if (app.action === "default-phone" || app.id === "phone" || app.id === "default-phone") {
      openPreferredPhone();
      return;
    }
    if (app.action === "default-maps" || app.id === "maps") {
      const defaultMapsApp = getDefaultApp("maps", apps);
      if (defaultMapsApp) {
        launchInstalledApp(defaultMapsApp).catch((err) => console.error("Error opening maps:", err));
      } else {
        setSearchActive(false);
        setCommittedText("");
        clearPending();
        setSelectedIndex(0);
        setCurrentView("maps");
      }
      return;
    }
    if (app.action === "built-in-camera" || app.id === "camera") {
      const defaultCameraApp = getDefaultApp("camera", apps);
      if (!defaultCameraApp || defaultCameraApp.action === "built-in-camera" || defaultCameraApp.id === "built-in-camera") {
        setCameraReturnView(currentView === "camera" ? "home" : currentView);
        setCurrentView("camera");
      } else {
        launchInstalledApp(defaultCameraApp).catch((err) => console.error("Error launching camera:", err));
      }
      return;
    }
    if (currentView === "menu" && searchActiveRef.current) bumpMuscleTip();
    launchInstalledApp(app).catch((err) => console.error("Error launching app:", err));
  }, [currentView, apps, installedApps, dumbMode, openDumbMode, clearPending, openPreferredPhone, onboardingActive, onboardingChoosing, nextOnboardingStep, pinSlot, updatePin, bumpMuscleTip]);

  const openPinPicker = useCallback((slot) => {
    triggerHaptic(65);
    setSearchActive(false); setCommittedText(""); clearPending();
    setPinSlot(slot);
    // A filled slot starts on its first real option so a stray Centre press cannot remove the pin.
    pendingViewIndexRef.current = homeShortcuts[slot]?.state !== "empty" ? 1 : 0;
    setSelectedIndex(pendingViewIndexRef.current);
    setCurrentView("pin-picker");
  }, [clearPending, homeShortcuts]);

  const openPinSlotItem = useCallback((item) => {
    if (!item || item.state === "empty") { openPinPicker(item?.slot ?? 0); return; }
    if (item.state === "app") { handleOpenApp(item.app); return; }
    if (item.entry.id === "phone") { openPreferredPhone(); return; }
    if (item.entry.id === "messages") { handleOpenApp({ id: "messages" }); return; }
    const defaultCameraApp = getDefaultApp("camera", apps);
    if (!defaultCameraApp || defaultCameraApp.action === "built-in-camera" || defaultCameraApp.id === "built-in-camera") {
      setCameraReturnView("home"); setCurrentView("camera");
    } else launchInstalledApp(defaultCameraApp).catch((err) => console.error("Error opening camera:", err));
  }, [openPinPicker, handleOpenApp, openPreferredPhone, apps]);

  const handleAppLongPress = useCallback((item) => {
    if (!item) return;
    triggerHaptic(65);
    if (typeof item.id === "string" && item.id.startsWith("slot-")) { openPinPicker(item.slot); return; }
    if (item.id === "phone") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      pickerReturnViewRef.current = null;
      setCurrentView("phone");
      return;
    }
    if (item.id === "camera") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      setCurrentView("cameras");
      return;
    }
    if (item.id === "messages") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      pickerReturnViewRef.current = null;
      setCurrentView("messages-picker");
      return;
    }
    if (item.id === "ai") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      setCurrentView("ai");
      return;
    }
    if (item.id === "maps") {
      setSearchActive(false);
      setCommittedText("");
      clearPending();
      setSelectedIndex(0);
      setCurrentView("maps");
      return;
    }
  }, [clearPending, openPinPicker]);

  const activateSetting = useCallback((setting) => {
    if (isDumbModeBlocked(setting, dumbMode)) { openDumbMode(); return; }
    if (setting?.id === 'ad-privacy') {
      showAdPrivacyOptions().catch(error => console.error('Ad privacy options could not open:', error));
      return;
    }
    const action = resolveSettingAction(setting);
    if (!action) return;

    if (action.type === "internal-feature") {
      if (setting?.id === "dumb-mode") { openDumbMode(); return; }
      if (action.view === "phone" || action.view === "messages-picker") pickerReturnViewRef.current = "settings";
      if (action.view === "speed-dial") setSpeedDialEntry({ promptKey: null, returnView: "settings" });
      setCurrentView(action.view);
      return;
    }

    const request = action.type === "app-action"
      ? (action.action === "review" ? (markCheckInEngaged(safeLocalStorage()), openAppReview()) : shareLauncherApp())
      : action.type === "web-url"
      ? openWebUrl(action.url)
      : openSystemSetting(action.setting);

    request.catch((error) =>
      console.error(`Error opening ${setting.id}:`, error)
    );
  }, [dumbMode, openDumbMode]);

  const isCallingRef = useRef(false);

  const handleMakeCall = useCallback((number) => {
    if (!number || isCallingRef.current) return;
    isCallingRef.current = true;
    setIsCalling(true);
    makePhoneCall(number)
      .catch((err) => {
        console.error("Error making direct phone call:", err);
      })
      .finally(() => {
        setTimeout(() => {
          isCallingRef.current = false;
          setIsCalling(false);
        }, 600);
      });
  }, []);

  // Speed dial owns its rules; the controller only routes the result.
  const handleSpeedDial = useCallback((digit) => {
    bumpMuscleTip();
    const outcome = resolveSpeedDial(speedDial, digit);
    if (!outcome) return;
    if (outcome.type === "call") { triggerHaptic(65); handleMakeCall(outcome.contact.number); return; }
    if (outcome.type === "voicemail") {
      triggerHaptic(65);
      callVoicemail().catch((error) => console.error("Unable to call voicemail:", error));
      return;
    }
    setSpeedDialEntry({ promptKey: outcome.key, returnView: "home" });
    setCurrentView("speed-dial");
  }, [speedDial, handleMakeCall, bumpMuscleTip]);

  const assignSpeedDial = useCallback((key, contact) => {
    const next = assignContact(speedDial, key, contact);
    setSpeedDial(next);
    return saveSpeedDial(safeLocalStorage(), next);
  }, [speedDial]);

  const removeSpeedDial = useCallback((key) => {
    const next = removeAssignment(speedDial, key);
    setSpeedDial(next);
    return saveSpeedDial(safeLocalStorage(), next);
  }, [speedDial]);

  const exitSpeedDial = useCallback(() => {
    const target = speedDialEntry.returnView;
    setSpeedDialEntry({ promptKey: null, returnView: "settings" });
    if (target === "home") restoreHome(); else setCurrentView("settings");
  }, [speedDialEntry, restoreHome]);

  const handleSelect = useCallback(() => {
    if (currentView === "home") {
      const target = HOME_FOCUS_TARGETS[selectedIndex];
      if (target === "dumb-mode") openDumbMode();
      else if (target === "clock") setCurrentView("clock");
      else if (target === "search") openBuiltInBrowser();
      else if (target?.startsWith("slot-")) openPinSlotItem(homeShortcuts[Number(target.slice(5))]);
    } else if ((currentView === "menu" || currentView === "ai" || currentView === "maps" || currentView === "phone" || currentView === "cameras" || currentView === "messages-picker" || currentView === "pin-picker") && visibleMenuItems[selectedIndex]) {
      handleOpenApp(visibleMenuItems[selectedIndex]);
    } else if (currentView === "settings" && visibleMenuItems[selectedIndex]) {
      activateSetting(visibleMenuItems[selectedIndex]);
    } else if (currentView === "contacts" && visibleMenuItems[selectedIndex]) {
      const contact = visibleMenuItems[selectedIndex];
      if (contact?.number) {
        handleMakeCall(contact.number);
      }
    }
  }, [currentView, selectedIndex, visibleMenuItems, handleOpenApp, homeShortcuts, openBuiltInBrowser, activateSetting, handleMakeCall, openDumbMode, openPinSlotItem]);

  const handleBack = useCallback(() => {

    if (currentView === "menu") {
      if (pendingChar) { clearPending(); return; }
      if (committedText) { setCommittedText(""); return; }
      if (searchActive) {
        searchActiveRef.current = false;
        setSearchActive(false);
        return;
      }
      setCurrentView("home");
      return;
    }
    if (currentView === "settings") {
      if (pendingChar) { clearPending(); return; }
      if (committedText) { setCommittedText(""); return; }
      if (searchActive) {
        searchActiveRef.current = false;
        setSearchActive(false);
        return;
      }
      setCurrentView(settingsReturnView);
      return;
    }
    if (currentView === "contacts" || currentView === "ai" || currentView === "maps" || currentView === "phone" || currentView === "cameras" || currentView === "messages-picker" || currentView === "pin-picker") {
      if (pendingChar) { clearPending(); return; }
      if (committedText) { setCommittedText(""); return; }
      if (searchActive) {
        searchActiveRef.current = false;
        setSearchActive(false);
        return;
      }
      if (currentView === "pin-picker") pendingHomeFocusRef.current = pinSlot;
      const returnView = (currentView === "phone" || currentView === "messages-picker") ? pickerReturnViewRef.current : null;
      pickerReturnViewRef.current = null;
      setPinSlot(null);
      setCurrentView(returnView || "home");
      return;
    }
  }, [currentView, pinSlot, searchActive, committedText, pendingChar, clearPending, settingsReturnView]);

  const handleMultiTapInput = useCallback(
    (key) => {
      if (!searchActiveRef.current) return false;
      const cycle = NOKIA_MULTI_TAP_CYCLES[key];
      if (cycle) return multiTapComposerRef.current.press(key);
      if (key === "*") {
        commitPending();
        setCommittedText((text) => text + "*");
        return true;
      }
      if (key === "0") {
        commitPending();
        setCommittedText((text) => text + " ");
        if (caseModeRef.current === CASE_MODES.TITLE) {
          setCaseMode(CASE_MODES.LOWER);
          caseModeRef.current = CASE_MODES.LOWER;
          wordCapitalizedRef.current = false;
        }
        return true;
      }
      return false;
    },
    [commitPending]
  );

  const handleMultiTapDelete = useCallback(() => {
    if (!searchActiveRef.current) return false;
    if (!committedText && !pendingChar) return false;
    if (!multiTapComposerRef.current.cancelPending()) {
      setCommittedText((text) => {
        const nextText = text.slice(0, -1);
        if (caseModeRef.current === CASE_MODES.TITLE) {
          if (!nextText || nextText.endsWith(" ")) {
            wordCapitalizedRef.current = false;
          }
        }
        return nextText;
      });
    }
    return true;
  }, [committedText, pendingChar]);

  const featureRefsByView = useMemo(() => ({
    billing: billingFeatureRef,
    customization: customizationFeatureRef,
    'phone-name': phoneNameFeatureRef,
    font: fontFeatureRef,
    camera: cameraFeatureRef,
    clock: clockFeatureRef,
    browser: browserFeatureRef,
    snake: snakeFeatureRef,
    sound: soundFeatureRef,
    "speed-dial": speedDialFeatureRef,
    "dumb-mode": dumbModeFeatureRef,
  }), []);

  const returnHome = useCallback(() => {
    restoreHome();
  }, [restoreHome]);

  const handleUniversalDelete = useCallback(() => {
    if (dialActive || dialActiveRef.current || dialNumber) {
      setIsCalling(false);
      // Like a Nokia: Clear removes one digit; clearing the last one (or Clear on an empty number) returns to
      // the standby Home. Before, an empty dial screen could only be left with the Home gesture.
      const next = dialNumber ? dialNumber.slice(0, -1) : "";
      if (!next) {
        dialActiveRef.current = false;
        setDialActive(false);
      }
      setDialNumber(next);
      return;
    }

    if (handleMultiTapDelete()) return;

    featureRefsByView[currentView]?.current?.handleKey(KEY_INTENTS.DELETE);
  }, [currentView, dialActive, dialNumber, featureRefsByView, handleMultiTapDelete]);

  const handleUniversalBack = useCallback(() => {
    if (dialActive || dialActiveRef.current) {
      handleUniversalDelete();
      return;
    }
    const featureRef = featureRefsByView[currentView];
    if (featureRef) {
      // The lazy payment module may be loading or caught by its error boundary.
      // Physical Back must still leave the empty feature ref.
      if (currentView === 'billing' && !featureRef.current) { setCurrentView('settings'); return; }
      featureRef.current?.handleKey(KEY_INTENTS.BACK);
      return;
    }
    handleBack();
  }, [currentView, dialActive, featureRefsByView, handleBack, handleUniversalDelete]);

  const handleUniversalRecentApps = useCallback(() => {
    triggerHaptic([0, 30, 20, 30]);
    openRecentApps().catch((err) => console.error("Error opening recent apps:", err));
  }, []);

  const handleUniversalSelect = useCallback(() => {
    const featureRef = featureRefsByView[currentView];
    if (featureRef) {
      featureRef.current?.handleKey("SELECT");
      return;
    }
    if (dialActive || dialActiveRef.current) {
      if (dialNumber) {
        handleMakeCall(dialNumber);
      }
      return;
    }

    handleSelect();
  }, [currentView, dialActive, dialNumber, featureRefsByView, handleSelect, handleMakeCall]);

  const handleUniversalDirection = useCallback((key) => {
    const featureRef = featureRefsByView[currentView];
    if (featureRef) {
      featureRef.current?.handleKey(key);
      return;
    }
    if (dialActive || dialActiveRef.current) {
      return;
    }

    if (currentView === "home") {
      const homeDirection = {
        UP: () => setCurrentView("menu"),
        LEFT: () => handleHomeCursor("left"),
        RIGHT: () => handleHomeCursor("right"),
        DOWN: () => {
          setSearchActive(false);
          setCommittedText("");
          clearPending();
          setSelectedIndex(0);
          dialActiveRef.current = false;
          setDialActive(false);
          setDialNumber("");
          setCurrentView("contacts");
        },
      }[key];
      homeDirection?.();
      return;
    }
    handleNavigation(key.toLowerCase());
  }, [currentView, dialActive, featureRefsByView, handleHomeCursor, handleNavigation, clearPending]);

  const handleUniversalTab = useCallback(() => {
    if (currentView === "browser") {
      browserFeatureRef.current?.handleKey("TAB");
      return;
    }
    handleUniversalRecentApps();
  }, [currentView, handleUniversalRecentApps]);

  const handleUniversalSend = useCallback(() => {
    const featureRef = featureRefsByView[currentView];
    if (featureRef) {
      featureRef.current?.handleKey("SEND");
      return;
    }
    if (dialActive || dialActiveRef.current) {
      if (dialNumber) {
        handleMakeCall(dialNumber);
      }
      return;
    }
    const sendAction = {
      home: () => setCurrentView("menu"),
      menu: () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),

      ai: () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),
      maps: () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),
      phone: () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),
      cameras: () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),
      "messages-picker": () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),
      "pin-picker": () => visibleMenuItems[selectedIndex] && handleOpenApp(visibleMenuItems[selectedIndex]),

      contacts: () => {
        const contact = visibleMenuItems[selectedIndex];
        if (contact?.number) {
          handleMakeCall(contact.number);
        }
      },

    }[currentView];
    sendAction?.();
  }, [currentView, dialActive, dialNumber, featureRefsByView, handleOpenApp, selectedIndex, visibleMenuItems, handleMakeCall]);

  const handleSettingClick = useCallback((setting) => {
    if (!setting) return;
    const index = visibleMenuItems.findIndex((item) => item.id === setting.id);
    if (index >= 0) setSelectedIndex(index);
    activateSetting(setting);
  }, [activateSetting, visibleMenuItems]);

  // Deactivate search → reset everything
  useEffect(() => {
    if (!searchActive) {
      setCommittedText("");
      clearPending();
      setCaseMode(CASE_MODES.LOWER);
      caseModeRef.current = CASE_MODES.LOWER;
      wordCapitalizedRef.current = false;
    }
  }, [searchActive, clearPending]);

  // ── Main keypad dispatcher ─────────────────────────────────────────────────
  const dumbShortcutEnabled = currentView === 'home' && !dialActive && !dialNumber && !searchActive && !onboardingActive && !weekCheckInVisible && !quietDayVisible;
  const quickDumbMode = useCallback(async () => {
    if (!dumbShortcutEnabled || quickDumbWorking.current || dumbMode.state === 'LOADING') return;
    if (dumbMode.active || dumbMode.storageUnavailableBlock) { openDumbMode(); return; }
    if (!dumbMode.hasSavedSelection || !dumbMode.enforcementAvailable) { openDumbMode({ confirmSaved: Boolean(dumbMode.hasSavedSelection) }); return; }
    quickDumbWorking.current = true; setQuickDumbBusy(true); setQuickDumbError('');
    try {
      const next = await activateDumbMode({ reuseSaved: true, expectedRevision: dumbMode.revision });
      bumpMuscleTip();
      if (launcherAlive.current) acceptDumbMode(next);
    } catch (_) {
      if (launcherAlive.current) setQuickDumbError('Could not turn on. Tap the lock to check settings.');
    } finally {
      quickDumbWorking.current = false; if (launcherAlive.current) setQuickDumbBusy(false);
    }
  }, [dumbShortcutEnabled, dumbMode, openDumbMode, acceptDumbMode, bumpMuscleTip]);

  const handleKeypadPress = useCallback(
    (key) => {
      // Tour practice keys use the same sound and haptic path as normal typing.
      const soundPrefs = soundPrefsRef.current || loadSoundSettings();
      playKeypadTone(key, soundPrefs.keypadTone, soundPrefs.volume, soundPrefs.vibrate);
      const appOptions = currentView === "menu" && document.querySelector('[data-testid="drawer-options"]');
      if (appOptions) {
        const controls = [...appOptions.querySelectorAll('[data-app-options-choice]:not(:disabled)')];
        if ([KEY_INTENTS.SELECT, KEY_INTENTS.GREEN].includes(key)) (controls.includes(document.activeElement) ? document.activeElement : appOptions.querySelector('[data-app-options-cancel]'))?.click();
        else if ([KEY_INTENTS.SOFT_LEFT, KEY_INTENTS.DELETE].includes(key)) appOptions.querySelector('[data-app-options-delete]')?.click();
        else if ([KEY_INTENTS.UP, KEY_INTENTS.LEFT, KEY_INTENTS.DOWN, KEY_INTENTS.RIGHT].includes(key)) {
          const step = [KEY_INTENTS.UP, KEY_INTENTS.LEFT].includes(key) ? -1 : 1;
          controls[(Math.max(0, controls.indexOf(document.activeElement)) + step + controls.length) % controls.length]?.focus();
        } else if ([KEY_INTENTS.BACK, KEY_INTENTS.SOFT_RIGHT, KEY_INTENTS.END, KEY_INTENTS.HOME].includes(key)) appOptions.querySelector('[data-app-options-cancel]')?.click();
        return;
      }
      if (quietDayVisible) {
        quietDayRef.current?.handleKey(key);
        return;
      }
      if (weekCheckInVisible) {
        const intent = resolveContextualIntent(key, "check-in");
        if ([KEY_INTENTS.BACK, KEY_INTENTS.HOME, KEY_INTENTS.END].includes(intent)) dismissWeekCheckIn();
        else checkInRef.current?.handleKey(intent);
        return;
      }
      const handoff = currentView === "home" && document.activeElement?.closest?.('[data-home-notice]');
      if (handoff) {
        const controls = [...handoff.querySelectorAll('button')];
        if ([KEY_INTENTS.SELECT, KEY_INTENTS.LONG_SELECT, KEY_INTENTS.GREEN].includes(key)) { document.activeElement.click(); return; }
        if ([KEY_INTENTS.UP, KEY_INTENTS.DOWN, KEY_INTENTS.LEFT, KEY_INTENTS.RIGHT].includes(key)) {
          controls[(controls.indexOf(document.activeElement) + 1) % controls.length]?.focus(); return;
        }
        if ([KEY_INTENTS.HOME, KEY_INTENTS.END, KEY_INTENTS.BACK, KEY_INTENTS.SOFT_RIGHT].includes(key)) { handoff.querySelector('[data-notice-dismiss]')?.click(); return; }
      }
      if (onboardingActive && !onboardingChoosing) {
        onboardingGuideRef.current?.handleKey(key);
        return;
      }
      if (onboardingActive && onboardingChoosing && [KEY_INTENTS.HOME, KEY_INTENTS.END, KEY_INTENTS.SOFT_RIGHT, KEY_INTENTS.BACK].includes(key)) {
        setCurrentView("home");
        setOnboardingChoosing(false);
        return;
      }
      if (onboardingActive && onboardingChoosing && ![KEY_INTENTS.UP, KEY_INTENTS.DOWN, KEY_INTENTS.LEFT, KEY_INTENTS.RIGHT, KEY_INTENTS.SELECT].includes(key)) return;

      const alphabetSlider = document.activeElement?.closest?.('[data-alphabet-rail]')?.querySelector('[role="slider"]');
      const railKeys = { UP: 'ArrowUp', DOWN: 'ArrowDown', SELECT: 'Enter', LEFT: 'ArrowLeft', BACK: 'Escape', SOFT_RIGHT: 'Escape' };
      if (alphabetSlider && railKeys[key]) {
        alphabetSlider.dispatchEvent(new KeyboardEvent('keydown', { key: railKeys[key], bubbles: true, cancelable: true })); return;
      }
      if (key === KEY_INTENTS.RIGHT && ['menu','settings','contacts'].includes(currentView) && !searchActiveRef.current) {
        const rail = document.querySelector('[data-alphabet-rail] [role="slider"]'); if (rail) { rail.focus(); return; }
      }
      const isDialing = Boolean(dialActive || dialActiveRef.current || dialNumber);
      const keyContext = isDialing
        ? "dial"
        : currentView === "home"
          ? "home"
          : currentView;
      const semanticKey = resolveContextualIntent(key, keyContext);

      const speedDialDigit = parseSpeedDialIntent(semanticKey);
      if (speedDialDigit) {
        // The keypad only offers holds on resting Home; anything else is a stale gesture.
        if (currentView === "home" && !isDialing) handleSpeedDial(speedDialDigit);
        return;
      }

      const universalHandlers = {
        [KEY_INTENTS.DUMB_MODE]: quickDumbMode,
        [KEY_INTENTS.HOME]: returnHome,
        [KEY_INTENTS.END]: returnHome,
        [KEY_INTENTS.BACK]: handleUniversalBack,
        [KEY_INTENTS.DELETE]: handleUniversalDelete,
        [KEY_INTENTS.SELECT]: handleUniversalSelect,
        [KEY_INTENTS.LONG_SELECT]: () => {
          const target = HOME_FOCUS_TARGETS[selectedIndex];
          if (currentView === "home" && target?.startsWith("slot-")) openPinPicker(Number(target.slice(5)));
          else handleUniversalSelect();
        },
        [KEY_INTENTS.SEND]: handleUniversalSend,
        [KEY_INTENTS.PHONE]: openPreferredPhone,
        [KEY_INTENTS.TAB]: handleUniversalTab,
        [KEY_INTENTS.RECENT_APPS]: handleUniversalRecentApps,
        [KEY_INTENTS.UP]: () => handleUniversalDirection(KEY_INTENTS.UP),
        [KEY_INTENTS.DOWN]: () => handleUniversalDirection(KEY_INTENTS.DOWN),
        [KEY_INTENTS.LEFT]: () => handleUniversalDirection(KEY_INTENTS.LEFT),
        [KEY_INTENTS.RIGHT]: () => handleUniversalDirection(KEY_INTENTS.RIGHT),
        [KEY_INTENTS.GOTO]: openBuiltInBrowser,
        [KEY_INTENTS.SETTINGS]: () => openSettings(currentView),
        [KEY_INTENTS.FLASHLIGHT]: () => toggleFlashlight().catch((error) => console.error("Unable to toggle flashlight:", error)),
        [KEY_INTENTS.NOTIFICATION_MODE]: handleNotificationModeCycle,
        [KEY_INTENTS.LOCK_SCREEN]: () => {
          triggerHaptic([0, 50, 20, 50]);
          lockScreen().catch((error) => console.error("Unable to lock screen:", error));
        },
      };
      if (dispatchKey(semanticKey, universalHandlers)) {
        return;
      }

      const featureRef = featureRefsByView[currentView];
      if (dispatchKey(semanticKey, featureRef && {
        [semanticKey]: () => featureRef.current?.handleKey(semanticKey),
      })) {
        return;
      }

      const dialHandlers = isDialing ? {
        ...Object.fromEntries("0123456789".split("").map((digit) => [
          digit,
          () => setDialNumber((prev) => prev + digit),
        ])),
        "*": () => setDialNumber((prev) => prev + "*"),
        [KEY_INTENTS.HASH]: () => setDialNumber((prev) => prev + "#"),
      } : null;
      if (dispatchKey(semanticKey, dialHandlers)) {
        return;
      }
      if (isDialing) {
        return;
      }

      const homeDialHandlers = currentView === "home" ? {
        ...Object.fromEntries("0123456789*".split("").map((dialKey) => [
          dialKey,
          () => {
            dialActiveRef.current = true;
            setDialActive(true);
            setDialNumber((prev) => (prev ? prev + dialKey : dialKey));
          },
        ])),
        [KEY_INTENTS.HASH]: () => {
          dialActiveRef.current = true;
          setDialActive(true);
          setDialNumber((prev) => (prev ? prev + "#" : "#"));
        },
      } : null;
      if (dispatchKey(semanticKey, homeDialHandlers)) {
        return;
      }

      const isSearchOrComposeTextActive =
        ["menu", "settings", "contacts", "ai", "maps", "phone", "cameras", "messages-picker", "pin-picker"].includes(currentView);

      const textHandlers = isSearchOrComposeTextActive
        ? {
          [KEY_INTENTS.CAPS_LOCK]: () => {

            commitPending();
            const now = Date.now();
            const nextMode = resolveNextCaseMode(
              caseModeRef.current,
              lastHashPressRef.current,
              now,
              600
            );
            lastHashPressRef.current = now;
            setCaseMode(nextMode);
            caseModeRef.current = nextMode;
            wordCapitalizedRef.current = false;
          },
          ...Object.fromEntries([...Object.keys(NOKIA_MULTI_TAP_CYCLES), "0", "*"].map((textKey) => [
            textKey,
            () => {

              if (!searchActiveRef.current) activateSearch();
              handleMultiTapInput(textKey);
            },
          ])),
        }
        : null;
      if (dispatchKey(semanticKey, textHandlers)) {
        return;
      }

      const navigationHandlers = {
        "2": () => handleNavigation("up"),
        "4": () => handleNavigation("left"),
        "5": handleSelect,
        "6": () => handleNavigation("right"),
        "8": () => handleNavigation("down"),
      };
      dispatchKey(semanticKey, navigationHandlers);
    },
    [
      currentView,
      dialActive,
      dialNumber,
      quickDumbMode,
      activateSearch,
      handleMultiTapInput,
      commitPending,
      handleNavigation,
      handleSelect,
      openSettings,
      openBuiltInBrowser,
      featureRefsByView,
      handleUniversalBack,
      handleUniversalDelete,
      handleUniversalDirection,
      handleUniversalSelect, openPinPicker, selectedIndex,
      handleUniversalSend,
      handleUniversalTab,
      openPreferredPhone,
      handleUniversalRecentApps,
      handleNotificationModeCycle,
      returnHome,
      onboardingActive, onboardingChoosing, setOnboardingChoosing,
      weekCheckInVisible, dismissWeekCheckIn,
      quietDayVisible,
      handleSpeedDial,
    ]
  );

  const handleKeypadPressRef = useRef(handleKeypadPress);
  handleKeypadPressRef.current = handleKeypadPress;

  const stableKeypadPress = useCallback((key) => {
    handleKeypadPressRef.current?.(key);
  }, []);

  // Holds (Centre pin picker, speed dial) exist only on resting Home, never during number entry.
  const homeHoldEnabled = currentView === "home" && !onboarding.active && !weekCheckInVisible && !quietDayVisible && !dialActive && !dialNumber && !searchActive;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <NokiaFrame appearance={appearance} phoneName={phoneName} font={font} keyboardColor={keyboardColor} guideId={onboarding.active ? onboarding.step.id : undefined} onKeypadPress={stableKeypadPress} dumbModeShortcutEnabled={dumbShortcutEnabled} holdSelectEnabled={homeHoldEnabled} speedDialEnabled={homeHoldEnabled}>
        <div className="h-full w-full min-h-0" inert={(onboarding.active && !onboarding.choosing) || weekCheckInVisible || quietDayVisible ? true : undefined}>
        {currentView === 'billing' && billing ? (
          <BillingUiBoundary fallback={<section className="lcd-screen"><p>Payments could not open.</p><button onClick={() => setCurrentView('settings')}>Back to Settings</button></section>}>
          <Suspense fallback={<section className="lcd-screen"><p>Loading payments…</p><button onClick={() => setCurrentView('settings')}>Back to Settings</button></section>}>
            <BillingPaywall ref={billingFeatureRef} {...billing} initialPage="management" keypadFeedback={false}
              onExit={() => setCurrentView('settings')} />
          </Suspense>
          </BillingUiBoundary>
        ) : currentView === 'font' ? (
          <FontFeature ref={fontFeatureRef} font={font} currentTime={currentTime} onChange={changeFont} onExit={() => setCurrentView('settings')} />
        ) : currentView === 'phone-name' ? (
          <PhoneNameFeature ref={phoneNameFeatureRef} name={phoneName} currentTime={currentTime} onSave={changePhoneName} onExit={() => setCurrentView('settings')} />
        ) : currentView === "customization" ? (
          <CustomizationFeature ref={customizationFeatureRef} appearance={appearance} currentTime={currentTime}
            keyboardColor={keyboardColor} onKeyboardColorChange={changeKeyboardColor}
            adGated={confirmedFreeUser} onOpenRemoveAds={billing ? () => setCurrentView("billing") : undefined}
            onChange={changeAppearance} onExit={() => setCurrentView("settings")} />
        ) : currentView === "camera" ? (
          <CameraFeature
            currentTime={currentTime}
            ref={cameraFeatureRef}
            onExit={() => setCurrentView(cameraReturnView)}
          />
        ) : currentView === "browser" ? (
          <BrowserFeature
            ref={browserFeatureRef}
            initialUrl={BROWSER_START_URL}
            openTabs={openBrowserTabs}
            onExit={closeBuiltInBrowser}
          />
        ) : currentView === "dumb-mode" && DumbModeComponent ? (
          <DumbModeComponent ref={dumbModeFeatureRef} dumbModeSnapshot={dumbMode} onStateChange={acceptDumbMode} initialInventory={dumbModeEntry?.inventory} initialSetup={dumbModeEntry?.setup}
            onExit={() => setCurrentView("home")} />
        ) : currentView === "clock" ? (
          <ClockFeature
            ref={clockFeatureRef}
            onExit={() => setCurrentView("home")}
          />
        ) : currentView === "snake" ? (
          <SnakeFeature
            ref={snakeFeatureRef}
            currentTime={currentTime}
            deviceStatus={deviceStatus}
            onExit={() => setCurrentView("settings")}
          />
        ) : currentView === "speed-dial" ? (
          <SpeedDialFeature
            key={speedDialEntry.promptKey || "settings"}
            ref={speedDialFeatureRef}
            assignments={speedDial}
            promptKey={speedDialEntry.promptKey}
            currentTime={currentTime}
            loadContacts={getDeviceContacts}
            onAssign={assignSpeedDial}
            onRemove={removeSpeedDial}
            onExit={exitSpeedDial}
          />
        ) : currentView === "sound" ? (
          <SoundFeature
            currentTime={currentTime}
            ref={soundFeatureRef}
            onExit={() => setCurrentView("settings")}
          />
        ) : <Screen
          currentView={currentView}
          homeDumbLock={<HomeDumbModeLock snapshot={dumbMode} onOpen={openDumbMode} selected={HOME_FOCUS_TARGETS[selectedIndex] === 'dumb-mode'} transition={lockTransition} onTransitionDone={finishLockTransition} busy={quickDumbBusy} error={quickDumbError} />}
          muscleTip={muscleTipVisible ? "Tip: Menu + 2–9 search · Hold 2–9 Speed Dial" : null}
          onListJump={setSelectedIndex}
          homeNotice={accessibilityNotice ?
            <AccessibilityHomeNotice onDismiss={() => setAccessibilityNotice(false)} /> : defaultLauncherNoticeVisible ?
            <DefaultLauncherNotice onDismiss={() => setHomeNoticeDismissed(true)} onSetup={() => setHomeSetupAttempted(true)} /> :
            handoffVisible ?
            <DumbModeHandoffNotice onStart={() => { onboarding.acknowledgeHandoff(); setHandoffDismissed(true); openDumbMode(); }} onDismiss={() => { onboarding.acknowledgeHandoff(); setHandoffDismissed(true); }} /> :
            weeklyDigest ?
            <WeeklyCalmDigest
              digest={weeklyDigest}
              showRateCta={!isCheckInEngaged(safeLocalStorage())}
              onRate={() => {
                const store = safeLocalStorage();
                markCheckInEngaged(store);
                dismissWeeklyCalmDigest(store, weeklyDigest.windowKey, currentTime);
                setRetentionTick((v) => v + 1);
                openAppReview().catch((error) => console.error("Unable to open review:", error));
              }}
              onDismiss={() => {
                dismissWeeklyCalmDigest(safeLocalStorage(), weeklyDigest.windowKey, currentTime);
                setRetentionTick((v) => v + 1);
              }}
            /> :
            endowmentVisible ?
            <EndowmentNotice
              onCustomize={() => {
                dismissEndowmentNudge(safeLocalStorage());
                setRetentionTick((v) => v + 1);
                setSettingsReturnView("home");
                setCurrentView("customization");
              }}
              onDismiss={() => {
                dismissEndowmentNudge(safeLocalStorage());
                setRetentionTick((v) => v + 1);
              }}
            /> : null}
          menuItems={visibleMenuItems}
          selectedIndex={selectedIndex}
          selectedHomeTarget={currentView === "home" ? HOME_FOCUS_TARGETS[selectedIndex] : null}
          currentTime={currentTime}
          searchActive={searchActive}
          searchQuery={fullInput}
          onSearchFocus={() => { triggerHaptic(65); openBuiltInBrowser(); }}
          onClockClick={() => { triggerHaptic(65); setCurrentView("clock"); }}
          onAppClick={(app) => { if (currentView === "home" && app?.id?.startsWith?.("slot-")) { if (app.state !== "empty") triggerHaptic(65); openPinSlotItem(app); } else { triggerHaptic(65); handleOpenApp(app); } }}
          onAppLongPress={handleAppLongPress}
          onDeleteApp={openAppRemovalSettings}
          onContactClick={(contact) => {
            triggerHaptic(65);
            if (contact?.number) {
              handleMakeCall(contact.number);
            }
          }}

          caseMode={caseMode}

          onOpenMenu={() => { triggerHaptic(65); setCurrentView("menu"); }}
          onOpenSettings={() => { triggerHaptic(65); openSettings(currentView); }}
          onSettingClick={(s) => { triggerHaptic(65); handleSettingClick(s); }}
          onListSearchFocus={() => { triggerHaptic(65); activateSearch(); }}
          onBack={() => { triggerHaptic(65); if (onboardingChoosing) restoreHome(); else handleBack(); }}
          dialActive={dialActive}
          dialNumber={dialNumber}
          adsEligible={adsEligible}
          isCalling={isCalling}
          onCall={(num) => { handleUniversalSend(); triggerHaptic(65); }}
          onDelete={() => { handleUniversalDelete(); triggerHaptic(65); }}

          deviceStatus={deviceStatus}
          onNotificationStatusClick={() => { triggerHaptic(65); openNotificationAccessSettings(); }}
          onSirenToggle={() => { triggerHaptic(65); handleSirenToggle(); }}
          onNotificationModeCycle={() => { triggerHaptic(65); handleNotificationModeCycle(); }}
          onStatusIconClick={(type) => { triggerHaptic(65); openSystemSetting(type); }}
        />}
        </div>
        {/* Overlay, never a replacement: Home stays mounted, so showing or answering it costs no Home rebuild. */}
        {quietDayVisible && <Suspense fallback={null}><QuietDayPrompt ref={quietDayRef} onClose={dismissQuietDay} onOpenBilling={() => setCurrentView("billing")} /></Suspense>}
        {weekCheckInVisible && <Suspense fallback={null}><WeekCheckIn ref={checkInRef} onClose={dismissWeekCheckIn} onEngaged={engageWeekCheckIn} final={weekCheckInFinal} /></Suspense>}
        {onboarding.active && <OnboardingGuide ref={onboardingGuideRef} tour={onboarding} toneSetup={toneSetup} onToneSetup={acceptToneSetup}
          onChoose={() => { handleAppLongPress({ id: "messages" }); onboarding.setChoosing(true); }}
          onFinish={() => { restoreHome(); onboarding.finish(); }}
          onNext={() => { if (onboarding.choosing) restoreHome(); onboarding.next(); }}
          onBack={() => { if (onboarding.choosing) restoreHome(); onboarding.back(); }}
        />}
    </NokiaFrame>
  );
};

export default NokiaLauncher;
