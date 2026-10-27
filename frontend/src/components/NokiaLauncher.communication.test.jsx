import { act } from 'react';
import { createRoot } from 'react-dom/client';
import NokiaLauncher from './NokiaLauncher';
import * as api from '@/lib/launcherApps';
import { APPEARANCE_KEY } from '@/features/customization/appearanceStorage';
import { DEFAULT_MESSAGES_APP_KEY, DEFAULT_PHONE_APP_KEY } from '@/domain/launcherMenus';

global.IS_REACT_ACT_ENVIRONMENT = true;
const messageApp = { id: 'com.example.sms', packageName: 'com.example.sms', name: 'Messages' };
const phoneApp = { id: 'com.example.phone', packageName: 'com.example.phone', name: 'Phone' };
const secondApp = { id: 'com.example.signal', packageName: 'com.example.signal', name: 'Signal' };
let root, container;
const click = selector => act(async () => container.querySelector(selector).click());
const mount = () => act(async () => root.render(<NokiaLauncher apps={[messageApp, secondApp, phoneApp]} />));
beforeEach(() => {
  localStorage.clear(); delete window.Capacitor;
  let now = 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => now += 200);
  jest.spyOn(api, 'getDeviceStatus').mockResolvedValue({ batteryLevel: 80 });
  jest.spyOn(api, 'launchInstalledApp').mockResolvedValue({ launched: true });
  jest.spyOn(api, 'makePhoneCall').mockResolvedValue({ called: true });
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: jest.fn() });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.restoreAllMocks(); });

describe.each(['nokia', 'sidephone'])('%s communication shortcuts', appearance => {
  beforeEach(() => localStorage.setItem(APPEARANCE_KEY, appearance));
  test('first Messages tap chooses an installed app, saves it, then subsequent taps launch it', async () => {
    await mount();
    await click('[data-testid="home-menu-item-messages"]');
    expect(container.querySelector('[data-testid="screen-messages-picker"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Built-in Messages');
    expect(api.launchInstalledApp).not.toHaveBeenCalled();
    await click('[data-testid="app-list-item-com.example.sms"]');
    expect(localStorage.getItem(DEFAULT_MESSAGES_APP_KEY)).toBe(messageApp.packageName);
    expect(api.launchInstalledApp).toHaveBeenCalledWith(messageApp);
    expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
    api.launchInstalledApp.mockClear();
    await click('[data-testid="home-menu-item-messages"]');
    expect(api.launchInstalledApp).toHaveBeenCalledWith(messageApp);
    expect(container.querySelector('[data-testid="screen-messages-picker"]')).toBeNull();
  });
  test.each(['built-in-messages', 'messages'])('retired %s preference becomes unset and opens picker', async legacy => {
    localStorage.setItem(DEFAULT_MESSAGES_APP_KEY, legacy);
    await mount();
    expect(localStorage.getItem(DEFAULT_MESSAGES_APP_KEY)).toBeNull();
    await click('[data-testid="home-menu-item-messages"]');
    expect(container.querySelector('[data-testid="screen-messages-picker"]')).not.toBeNull();
    expect(api.launchInstalledApp).not.toHaveBeenCalled();
  });
  test('long press changes remembered Messages app', async () => {
    localStorage.setItem(DEFAULT_MESSAGES_APP_KEY, messageApp.packageName);
    await mount();
    await act(async () => container.querySelector('[data-testid="home-menu-item-messages"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    expect(container.querySelector('[data-testid="screen-messages-picker"]')).not.toBeNull();
    await click('[data-testid="app-list-item-com.example.signal"]');
    expect(localStorage.getItem(DEFAULT_MESSAGES_APP_KEY)).toBe(secondApp.packageName);
    expect(api.launchInstalledApp).toHaveBeenCalledWith(secondApp);
  });
  test('DOWN opens built-in Contacts despite an external Phone preference; calling stays explicit', async () => {
    localStorage.setItem(DEFAULT_PHONE_APP_KEY, 'com.example.externalphone');
    await mount();
    await click('[aria-label="Down"]');
    expect(container.querySelector('[data-testid="screen-contacts"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="screen-dial"]')).toBeNull();
    expect(container.querySelector('[data-testid="screen-phone"]')).toBeNull();
    expect(container.querySelector('[data-testid="screen-recent-calls"]')).toBeNull();
    expect(api.launchInstalledApp).not.toHaveBeenCalled();
    expect(api.makePhoneCall).not.toHaveBeenCalled();
    await click('[data-testid="keypad-btn-end"]');
    expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
    await click('[data-testid="keypad-btn-2"]');
    await click('[data-testid="keypad-btn-3"]');
    expect(container.querySelector('[data-testid="screen-dial"]').textContent).toContain('23');
    await click('[aria-label="Phone or Call"]');
    expect(api.makePhoneCall).toHaveBeenCalledWith('23');
    await click('[data-testid="keypad-btn-end"]');
    expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
  });
  test('the default Phone icon opens built-in Contacts', async()=>{
    await mount();await click('[data-testid="home-menu-item-phone"]');
    expect(container.querySelector('[data-testid="screen-contacts"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="screen-dial"]')).toBeNull();
    expect(api.launchInstalledApp).not.toHaveBeenCalled();expect(api.makePhoneCall).not.toHaveBeenCalled();
  });
  test('green opens built-in Contacts initially and the remembered Phone after changing it', async () => {
    await mount();
    await click('[data-testid="keypad-btn-tab"]');
    expect(container.querySelector('[data-testid="screen-contacts"]')).not.toBeNull();
    expect(api.makePhoneCall).not.toHaveBeenCalled();
    await click('[data-testid="keypad-btn-end"]');
    await act(async () => container.querySelector('[data-testid="home-menu-item-phone"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    await click('[data-testid="app-list-item-com.example.phone"]');
    expect(localStorage.getItem(DEFAULT_PHONE_APP_KEY)).toBe(phoneApp.packageName);
    api.launchInstalledApp.mockClear();
    // The green key in the browser must launch Phone, not toggle tabs.
    await click('[aria-label="Go to or Delete"]');
    await click('[data-testid="keypad-btn-tab"]');
    expect(api.launchInstalledApp).toHaveBeenCalledWith(phoneApp);
    expect(api.makePhoneCall).not.toHaveBeenCalled();
    // It also must not select/save a highlighted item in the Phone picker.
    await click('[data-testid="keypad-btn-end"]');
    await act(async () => container.querySelector('[data-testid="home-menu-item-phone"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    api.launchInstalledApp.mockClear();
    await click('[data-testid="keypad-btn-tab"]');
    expect(api.launchInstalledApp).toHaveBeenCalledWith(phoneApp);
    expect(localStorage.getItem(DEFAULT_PHONE_APP_KEY)).toBe(phoneApp.packageName);
    await click('[data-testid="app-list-item-default-phone"]');
    expect(container.querySelector('[data-testid="screen-contacts"]')).not.toBeNull();
    expect(localStorage.getItem(DEFAULT_PHONE_APP_KEY)).toBe('default-phone');
  });
  test('Home, Messages entry and return never fetch or subscribe to retired provider work', async () => {
    const names = ['getDeviceConversations', 'getDeviceThread', 'getDeviceNotificationConversations', 'getDeviceRecentCalls', 'subscribeToSmsUpdates', 'subscribeToNotificationMessages', 'subscribeToRecentCallsUpdates'];
    const spies = names.map(name => jest.spyOn(api, name));
    await mount();
    await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
    await click('[data-testid="home-menu-item-messages"]');
    await click('[data-testid="app-list-item-com.example.sms"]');
    await click('[aria-label="Down"]');
    spies.forEach(spy => expect(spy).not.toHaveBeenCalled());
  });
});
