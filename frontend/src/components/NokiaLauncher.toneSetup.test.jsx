import { act } from "react";
import { createRoot } from "react-dom/client";
import NokiaLauncher from "./NokiaLauncher";
import { ONBOARDING_KEY } from "@/features/onboarding/onboardingState";

global.IS_REACT_ACT_ENVIRONMENT = true;

const createNativePlugin = ({ granted = false } = {}) => ({
  getDeviceStatus: jest.fn().mockResolvedValue({ batteryLevel: 80 }),
  getSystemToneAccess: jest.fn().mockResolvedValue({ supported: true, granted }),
  requestSystemToneAccess: jest.fn().mockResolvedValue({ opened: true, supported: true }),
  applySystemTone: jest.fn().mockResolvedValue({ success: true }),
  vibrate: jest.fn().mockResolvedValue({}),
});

const mountLauncher = async (plugin) => {
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LauncherApps: plugin } };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<NokiaLauncher apps={[]} />));
  return { container, root };
};
const atLastGuideScreen = () => window.localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ schema: 2, stepId: "setup" }));
const tonesButton = container => [...container.querySelectorAll('[data-testid="onboarding-tones"] button')]
  .find(button => button.textContent.includes("Set Nokia tones"));

// Nokia tones are offered only on the guide's last screen ("Welcome Home"), never as a Home pop-up.
describe("Nokia tones on the last onboarding screen", () => {
  beforeEach(() => window.localStorage.clear());

  afterEach(() => {
    delete window.Capacitor;
    document.body.innerHTML = "";
  });

  test("offers tones without opening Android access until the user taps", async () => {
    atLastGuideScreen();
    const plugin = createNativePlugin();
    const { container, root } = await mountLauncher(plugin);

    expect(container.querySelector('[data-testid="onboarding-tones"]').textContent).toContain("Calls, messages and alarms");
    expect(plugin.requestSystemToneAccess).not.toHaveBeenCalled();

    await act(async () => tonesButton(container).click());

    expect(plugin.requestSystemToneAccess).toHaveBeenCalledTimes(1);
    expect(plugin.applySystemTone).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  test("applies ringtone, notification and alarm after one existing grant", async () => {
    atLastGuideScreen();
    const plugin = createNativePlugin({ granted: true });
    const { container, root } = await mountLauncher(plugin);

    await act(async () => tonesButton(container).click());

    expect(plugin.requestSystemToneAccess).not.toHaveBeenCalled();
    expect(plugin.applySystemTone.mock.calls.map(([payload]) => payload.toneType)).toEqual([
      "ringtone",
      "notification",
      "alarm",
    ]);
    expect(container.querySelector('[data-testid="onboarding-tones"]').textContent).toContain("Nokia tones are set.");
    act(() => root.unmount());
  });

  test("a finished guide never shows a tone pop-up on Home", async () => {
    window.localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ completed: true }));
    const plugin = createNativePlugin();
    const { container, root } = await mountLauncher(plugin);
    expect(container.querySelector('[data-testid="tone-setup"]')).toBeNull();
    expect(container.querySelector('[data-testid="onboarding-tones"]')).toBeNull();
    expect(plugin.requestSystemToneAccess).not.toHaveBeenCalled();
    act(() => root.unmount());
  });
});
