import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('@/lib/launcherApps', () => ({ setFullScreenAdsAllowed: jest.fn() }));
const { setFullScreenAdsAllowed } = require('@/lib/launcherApps');
const useFullScreenAdsAllowed = require('./useFullScreenAdsAllowed').default;

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const Probe = ({ allowed }) => { useFullScreenAdsAllowed(allowed); return null; };

test('pushes each change of the page gate to native, and only changes', () => {
  setFullScreenAdsAllowed.mockReset(); setFullScreenAdsAllowed.mockResolvedValue({ allowed: true });
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe, { allowed: false })));
  act(() => root.render(createElement(Probe, { allowed: true })));
  act(() => root.render(createElement(Probe, { allowed: true })));
  act(() => root.render(createElement(Probe, { allowed: false })));
  expect(setFullScreenAdsAllowed.mock.calls.map(c => c[0])).toEqual([false, true, false]);
  act(() => root.unmount());
});
