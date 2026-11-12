import { act } from "react";
import { createRoot } from "react-dom/client";
import NokiaLauncher from "@/components/NokiaLauncher";
import * as native from "@/lib/launcherApps";
import { HOME_PINS_KEY } from "@/features/homePins/homePinsStorage";
import { ONBOARDING_KEY } from "@/features/onboarding/onboardingState";
import { DEFAULT_MESSAGES_APP_KEY } from "@/domain/launcherMenus";
import { CHECK_IN_KEY, ONE_WEEK_MS } from "@/features/checkIn/checkInState";

global.IS_REACT_ACT_ENVIRONMENT = true;
const app = (packageName, name, extra = {}) => ({ id: `${packageName}/${packageName}.Main`, name, packageName, activityName: `${packageName}.Main`, categoryGroup: "other", ...extra });
const APPS = [app("com.spotify.music", "Spotify"), app("com.zing.zalo", "Zalo"), app("com.game.one", "Fun Game", { categoryGroup: "games" }), app("com.openai.chatgpt", "ChatGPT"), app("com.google.android.apps.maps", "Maps")];
let root, container;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ completed: true }));
  window.Capacitor = { isNativePlatform: () => true };
  jest.spyOn(native, "getDeviceStatus").mockResolvedValue({});
  jest.spyOn(native, "getDeviceContacts").mockResolvedValue([]);
  jest.spyOn(native, "getDeviceConversations").mockResolvedValue([]);
  jest.spyOn(native, "launchInstalledApp").mockResolvedValue({});
  jest.spyOn(native, "getDumbModeState").mockResolvedValue({ state: "OFF", active: false, revision: 1, blockedIds: [], mandatoryIds: [], defaultLauncherAvailable: true });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); delete window.Capacitor; jest.restoreAllMocks(); });
const mount = () => act(async () => root.render(<NokiaLauncher apps={APPS} />));
const slot = (n) => container.querySelector(`[data-testid="home-slot-${n}"]`);
const states = () => [0, 1, 2, 3, 4].map((n) => slot(n).dataset.pinState);
const row = (id) => container.querySelector(`[data-testid="app-list-item-${id}"]`);
const hold = async (el) => { jest.useFakeTimers(); act(() => el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }))); act(() => jest.advanceTimersByTime(450)); act(() => el.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 }))); jest.useRealTimers(); await act(async () => {}); };

test("an existing user sees today's five shortcuts as five pins, nothing written until an edit", async () => {
  await mount();
  expect(states()).toEqual(["builtin", "builtin", "app", "app", "builtin"]);
  expect(localStorage.getItem(HOME_PINS_KEY)).toBeNull();
});

test("hold a filled slot: the picker opens with Remove first and no games; picking an app pins and saves it", async () => {
  await mount();
  await hold(slot(2));
  expect(container.querySelector('[data-testid="screen-pin-picker"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="screen-pin-picker"] .lcd-list-row').textContent).toBe("Remove from Home");
  expect(row("com.game.one/com.game.one.Main")).toBeNull();
  await act(async () => row("com.spotify.music/com.spotify.music.Main").click());
  expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
  expect(JSON.parse(localStorage.getItem(HOME_PINS_KEY)).pins[2]).toEqual({ kind: "app", packageName: "com.spotify.music", activityName: "com.spotify.music.Main" });
  expect(slot(2).getAttribute("aria-label")).toBe("Open Spotify");
});

test("Remove from Home leaves the slot empty; tapping an empty slot opens the picker; every slot may be empty", async () => {
  await mount();
  for (const n of [0, 1, 2, 3, 4]) { await hold(slot(n)); await act(async () => row("pin-remove").click()); }
  expect(states()).toEqual(["empty", "empty", "empty", "empty", "empty"]);
  await act(async () => slot(3).click());
  expect(container.querySelector('[data-testid="screen-pin-picker"]')).not.toBeNull();
  expect(row("pin-remove")).toBeNull();
});

test("tapping a pinned app launches it; a saved game pin shows as empty", async () => {
  localStorage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins: [{ kind: "app", packageName: "com.zing.zalo", activityName: "com.zing.zalo.Main" }, { kind: "app", packageName: "com.game.one", activityName: null }, null, null, null] }));
  await mount();
  expect(states()).toEqual(["app", "empty", "empty", "empty", "empty"]);
  await act(async () => slot(0).click());
  expect(native.launchInstalledApp).toHaveBeenCalledWith(expect.objectContaining({ packageName: "com.zing.zalo" }));
});

test("keypad focus walks all five slots, including empty ones, and Centre on an empty slot opens the picker", async () => {
  localStorage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins: [null, null, null, null, null] }));
  await mount();
  await act(async () => container.querySelector('[data-testid="keypad-btn-select"]').click());
  expect(container.querySelector('[data-testid="screen-pin-picker"]')).not.toBeNull();
});

const selectedRows = () => [...container.querySelectorAll('[data-testid="screen-pin-picker"] .lcd-list-row')].map((r) => r.classList.contains("is-selected"));

test("after picking an app Home focus is on the slot that was edited, not slot 0", async () => {
  await mount();
  await hold(slot(3));
  await act(async () => row("com.zing.zalo/com.zing.zalo.Main").click());
  expect(slot(3).classList.contains("is-selected")).toBe(true);
  expect(slot(0).classList.contains("is-selected")).toBe(false);
});

test("Back from the picker returns focus to the slot it was opened for and leaves storage unchanged", async () => {
  await mount();
  await hold(slot(3));
  await act(async () => container.querySelector('[aria-label="Settings or Back"]').click());
  expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
  expect(slot(3).classList.contains("is-selected")).toBe(true);
  expect(localStorage.getItem(HOME_PINS_KEY)).toBeNull();
});

test("the picker for a filled slot starts on the first real option, an empty slot starts on row 0", async () => {
  localStorage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins: [null, { kind: "builtin", id: "messages" }, null, null, null] }));
  await mount();
  await hold(slot(1));
  expect(container.querySelector('[data-testid="screen-pin-picker"] .lcd-list-row').textContent).toBe("Remove from Home");
  expect(selectedRows().indexOf(true)).toBe(1);
  await act(async () => container.querySelector('[aria-label="Settings or Back"]').click());
  await hold(slot(0));
  expect(selectedRows().indexOf(true)).toBe(0);
});

test("a saved all-null pins array renders five empty slots", async () => {
  localStorage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins: [null, null, null, null, null] }));
  await mount();
  expect(states()).toEqual(["empty", "empty", "empty", "empty", "empty"]);
});

test("holding Centre on a filled Home slot opens the picker for that slot", async () => {
  await mount();
  jest.useFakeTimers();
  const select = container.querySelector('[data-testid="keypad-btn-select"]');
  act(() => select.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
  act(() => jest.advanceTimersByTime(400));
  act(() => { select.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); select.click(); });
  jest.useRealTimers(); await act(async () => {});
  expect(container.querySelector('[data-testid="screen-pin-picker"] .lcd-list-row').textContent).toBe("Remove from Home");
});

test("holding Centre while the tone-setup prompt is visible does not open the pin picker, even after the prompt is skipped", async () => {
  const plugin = { getDeviceStatus: jest.fn().mockResolvedValue({}), getSystemToneAccess: jest.fn().mockResolvedValue({ supported: true, granted: false }), requestSystemToneAccess: jest.fn().mockResolvedValue({ opened: true, supported: true }), applySystemTone: jest.fn().mockResolvedValue({ success: true }), vibrate: jest.fn().mockResolvedValue({}) };
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LauncherApps: plugin } };
  await mount();
  expect(container.querySelector('[data-tone-choice="accept"]')).not.toBeNull();
  jest.useFakeTimers();
  const select = container.querySelector('[data-testid="keypad-btn-select"]');
  act(() => select.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
  act(() => jest.advanceTimersByTime(450));
  act(() => { select.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); select.click(); });
  jest.useRealTimers(); await act(async () => {});
  await act(async () => container.querySelector('[data-tone-choice="skip"]').click());
  expect(container.querySelector('[data-testid="screen-pin-picker"]')).toBeNull();
  expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
});

const dumbOn = (blockedIds) => ({ state: "ACTIVE", active: true, revision: 1, blockedIds, mandatoryIds: [], enforcementAvailable: true, defaultLauncherAvailable: true });
const WHATSAPP = "com.whatsapp", ZALO = "com.zing.zalo", AI = "com.openai.chatgpt";

test("a saved Messages app does not turn the default Messages slot into an app pin", async () => {
  localStorage.setItem(DEFAULT_MESSAGES_APP_KEY, ZALO);
  native.getDeviceStatus.mockResolvedValue({ packageNotificationCounts: { [ZALO]: 2, [WHATSAPP]: 4 } });
  await act(async () => root.render(<NokiaLauncher apps={[...APPS, app(WHATSAPP, "WhatsApp")]} />));
  expect(slot(1).dataset.pinState).toBe("builtin");
  expect(slot(1).getAttribute("aria-label")).toBe("Open Messages");
  expect(slot(1).querySelector("b").textContent).toBe("2");
  await hold(slot(3));
  await act(async () => row("com.spotify.music/com.spotify.music.Main").click());
  expect(JSON.parse(localStorage.getItem(HOME_PINS_KEY)).pins[1]).toEqual({ kind: "builtin", id: "messages" });
  await act(async () => container.querySelector('[aria-label="Settings or Back"]').click());
  await act(async () => container.querySelector('[data-testid="settings-item-settings-messages-app"]').click());
  await act(async () => row(`${WHATSAPP}/${WHATSAPP}.Main`).click());
  expect(localStorage.getItem(DEFAULT_MESSAGES_APP_KEY)).toBe(WHATSAPP);
  await act(async () => container.querySelector('[data-testid="keypad-btn-end"]').click());
  expect(slot(1).querySelector("b").textContent).toBe("4");
  jest.spyOn(Date, "now").mockReturnValue(Date.now() + 10000); // past the rapid-open guard
  await act(async () => slot(1).click());
  expect(native.launchInstalledApp).toHaveBeenCalledWith(expect.objectContaining({ packageName: WHATSAPP }));
});

test("Dumb Mode blocking the AI app does not bake an empty AI slot into storage when another slot is edited", async () => {
  native.getDumbModeState.mockResolvedValue(dumbOn([AI]));
  await mount();
  expect(slot(2).dataset.pinState).toBe("empty");
  await hold(slot(0));
  await act(async () => row("com.spotify.music/com.spotify.music.Main").click());
  expect(JSON.parse(localStorage.getItem(HOME_PINS_KEY)).pins[2]).toEqual({ kind: "app", packageName: AI, activityName: `${AI}.Main` });
  expect(slot(2).dataset.pinState).toBe("empty");
});

test("with Dumb Mode still LOADING an edit is ignored and does not persist derived defaults", async () => {
  native.getDumbModeState.mockReturnValue(new Promise(() => {}));
  await mount();
  await hold(slot(0));
  await act(async () => row("pin-remove").click());
  expect(slot(0).dataset.pinState).toBe("builtin");
  expect(localStorage.getItem(HOME_PINS_KEY)).toBeNull();
});

test("a Messages app blocked by Dumb Mode leaves the Messages slot empty, keeps the saved app and never opens the Messages chooser", async () => {
  localStorage.setItem(DEFAULT_MESSAGES_APP_KEY, ZALO);
  native.getDumbModeState.mockResolvedValue(dumbOn([ZALO]));
  await mount();
  expect(slot(1).dataset.pinState).toBe("empty");
  await hold(slot(3));
  await act(async () => row("com.spotify.music/com.spotify.music.Main").click());
  expect(JSON.parse(localStorage.getItem(HOME_PINS_KEY)).pins[1]).toEqual({ kind: "builtin", id: "messages" });
  await act(async () => slot(1).click());
  expect(container.querySelector('[data-testid="screen-messages-picker"]')).toBeNull();
  expect(localStorage.getItem(DEFAULT_MESSAGES_APP_KEY)).toBe(ZALO);
});

test("tapping an empty slot gives one haptic, not two", async () => {
  localStorage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins: [null, null, null, null, null] }));
  await mount();
  const haptic = jest.spyOn(native, "triggerHaptic").mockResolvedValue();
  await act(async () => slot(3).click());
  expect(container.querySelector('[data-testid="screen-pin-picker"]')).not.toBeNull();
  expect(haptic).toHaveBeenCalledTimes(1);
});

test("the Camera slot never shows a badge, even when a camera package has notifications", async () => {
  const camera = app("com.android.camera", "Camera", { categoryGroup: "camera" });
  native.getDeviceStatus.mockResolvedValue({ packageNotificationCounts: { "com.android.camera": 5, [ZALO]: 3 } });
  localStorage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins: [null, null, { kind: "app", packageName: ZALO, activityName: `${ZALO}.Main` }, null, { kind: "builtin", id: "camera" }] }));
  await act(async () => root.render(<NokiaLauncher apps={[...APPS, camera]} />));
  expect(slot(2).querySelector("b").textContent).toBe("3");
  expect(slot(4).dataset.pinState).toBe("builtin");
  expect(slot(4).querySelector("b")).toBeNull();
});

test("holding Centre while the one-week check-in is open acts as a plain select, never the pin picker", async () => {
  localStorage.setItem(CHECK_IN_KEY, JSON.stringify({ version: 1, shown: false, paidSeenAt: Date.now() - ONE_WEEK_MS }));
  await mount();
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
  jest.useFakeTimers();
  const select = container.querySelector('[data-testid="keypad-btn-select"]');
  act(() => select.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
  act(() => jest.advanceTimersByTime(450));
  act(() => { select.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); select.click(); });
  jest.useRealTimers(); await act(async () => {});
  expect(container.querySelector('[data-testid="screen-pin-picker"]')).toBeNull();
  // The select acted on the popup (it advanced past the first question) and never opened the picker.
  expect(container.querySelector('[data-check-in-step]').dataset.checkInStep).not.toBe("feel");
});

test("a game whose name contains 'map' never becomes the derived Maps default; the real Maps app does", async () => {
  const withMapGame = [app("com.app4joy.mapmaker", "A+ World Map Editor", { categoryGroup: "games" }), ...APPS];
  await act(async () => root.render(<NokiaLauncher apps={withMapGame} />));
  expect(slot(3).dataset.pinState).toBe("app");
  expect(slot(3).getAttribute("aria-label")).toBe("Open Maps");
});
