import { act } from 'react';
import { createRoot } from 'react-dom/client';
import useOnboarding from './useOnboarding';
import { HANDOFF_KEY, ONBOARDING_KEY } from './onboardingState';

jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => true }));
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, container, api;
function Probe() { api = useOnboarding(); return null; }
const mount = async () => { container = document.createElement('div'); root = createRoot(container); await act(async () => root.render(<Probe />)); };
beforeEach(() => localStorage.clear());
afterEach(async () => { await act(async () => root.unmount()); });

test('finishing the guide leaves a handoff flag that a LATER instance (after billing) still sees', async () => {
  await mount();
  expect(api.finishedThisSession).toBe(false);
  await act(async () => api.finish());
  expect(localStorage.getItem(HANDOFF_KEY)).toBe('1');
  await act(async () => root.unmount());
  await mount(); // the launcher mounts its own instance after the billing screen
  expect(api.active).toBe(false);
  expect(api.finishedThisSession).toBe(true);
});

test('acknowledging the handoff clears it for the next launch', async () => {
  await mount();
  await act(async () => api.finish());
  await act(async () => api.acknowledgeHandoff());
  expect(localStorage.getItem(HANDOFF_KEY)).toBeNull();
  await act(async () => root.unmount());
  await mount();
  expect(api.finishedThisSession).toBe(false);
});

test('an existing user who already completed the guide never gets the handoff', async () => {
  localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ completed: true, index: 0 }));
  await mount();
  expect(api.active).toBe(false);
  expect(api.finishedThisSession).toBe(false);
});

test('leaving the guide midway keeps it active and sets no handoff', async () => {
  await mount();
  await act(async () => api.next());
  expect(api.active).toBe(true);
  expect(localStorage.getItem(HANDOFF_KEY)).toBeNull();
});
