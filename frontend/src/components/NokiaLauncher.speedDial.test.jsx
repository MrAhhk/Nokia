import { act } from "react";
import { createRoot } from "react-dom/client";
import NokiaLauncher from "@/components/NokiaLauncher";
import * as native from "@/lib/launcherApps";
import { ONBOARDING_KEY } from "@/features/onboarding/onboardingState";
import { SPEED_DIAL_KEY } from "@/features/speedDial/speedDialStorage";

global.IS_REACT_ACT_ENVIRONMENT = true;
const CONTACTS = [{ id: "1", name: "Alex Moore", number: "555 0101" }, { id: "2", name: "Jane Doe", number: "+1 555 0100" }];
let root, container;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ completed: true }));
  window.Capacitor = { isNativePlatform: () => true };
  jest.spyOn(native, "getDeviceStatus").mockResolvedValue({});
  jest.spyOn(native, "getDeviceContacts").mockResolvedValue(CONTACTS);
  jest.spyOn(native, "getDeviceConversations").mockResolvedValue([]);
  jest.spyOn(native, "makePhoneCall").mockResolvedValue();
  jest.spyOn(native, "callVoicemail").mockResolvedValue();
  jest.spyOn(native, "getDumbModeState").mockResolvedValue({ state: "OFF", active: false, revision: 1, blockedIds: [], mandatoryIds: [], defaultLauncherAvailable: true });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); delete window.Capacitor; jest.restoreAllMocks(); jest.useRealTimers(); });
const mount = () => act(async () => root.render(<NokiaLauncher apps={[]} />));
const btn = (n) => container.querySelector(`[data-testid="keypad-btn-${n}"]`);
const press = async (n, ms) => {
  jest.useFakeTimers();
  act(() => btn(n).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
  act(() => jest.advanceTimersByTime(ms));
  act(() => { btn(n).dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); btn(n).dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, detail: 1 })); });
  jest.useRealTimers();
  await act(async () => {});
};
const screen = (id) => container.querySelector(`[data-testid="screen-${id}"]`);

test("holding an assigned key on Home calls that contact through the phone facade", async () => {
  localStorage.setItem(SPEED_DIAL_KEY, JSON.stringify({ version: 1, assignments: { 5: { name: "Jane Doe", number: "+1 555 0100" } } }));
  await mount();
  await press("5", 450);
  expect(native.makePhoneCall).toHaveBeenCalledWith("+1 555 0100");
  expect(screen("home")).not.toBeNull();
});

test("holding 1 on Home opens voicemail", async () => {
  await mount();
  await press("1", 450);
  expect(native.callVoicemail).toHaveBeenCalledTimes(1);
  expect(native.makePhoneCall).not.toHaveBeenCalled();
});

test("a short press on Home still starts number entry with that digit", async () => {
  await mount();
  await press("5", 60);
  expect(native.makePhoneCall).not.toHaveBeenCalled();
  expect(screen("speed-dial")).toBeNull();
  expect(container.querySelector(".nokia-launcher__screen").textContent).toContain("5");
});

test("holding an empty key offers to assign; picking a contact saves it locally and the next hold calls", async () => {
  await mount();
  await press("7", 450);
  expect(screen("speed-dial").dataset.mode).toBe("prompt");
  await act(async () => btn("select").click());
  await act(async () => {});
  expect(screen("speed-dial").dataset.mode).toBe("picker");
  await act(async () => container.querySelectorAll('[data-testid="speed-dial-contact"]')[1].click());
  expect(screen("home")).not.toBeNull();
  expect(JSON.parse(localStorage.getItem(SPEED_DIAL_KEY)).assignments).toEqual({ 7: { name: "Jane Doe", number: "+1 555 0100" } });
  await press("7", 450);
  expect(native.makePhoneCall).toHaveBeenCalledWith("+1 555 0100");
});
