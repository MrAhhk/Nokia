import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('@/lib/launcherApps', () => ({ reportHomeReturn: jest.fn(() => Promise.resolve({ shown: false })) }));
const { reportHomeReturn } = require('@/lib/launcherApps');
const useHomeReturnAds = require('./useHomeReturnAds').default;
const { HOME_RETURN_SETTLE_MS } = require('./useHomeReturnAds');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const Probe = ({ view, enabled }) => { useHomeReturnAds(view, enabled); return null; };
const render = (view, enabled = true) => act(() => root.render(createElement(Probe, { view, enabled })));
const settle = () => act(() => { jest.advanceTimersByTime(HOME_RETURN_SETTLE_MS + 10); });

beforeEach(() => {
  jest.useFakeTimers();
  reportHomeReturn.mockReset();
  reportHomeReturn.mockResolvedValue({ shown: false });
  host = document.createElement('div');
  root = createRoot(host);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

test('an in-launcher return to Home is reported once', () => {
  render('home'); render('menu'); render('home'); settle();
  expect(reportHomeReturn).toHaveBeenCalledTimes(1);
});

test('a system Home press returning from another app is reported once, even with a view reset', () => {
  render('home');
  act(() => { window.dispatchEvent(new Event('nokia-home-request')); });
  settle();
  render('settings');
  act(() => { window.dispatchEvent(new Event('nokia-home-request')); });
  render('home'); settle();
  expect(reportHomeReturn).toHaveBeenCalledTimes(2);
  expect(reportHomeReturn.mock.calls.map(c => c[0])).toEqual([{ systemHomeOnHome: true }, { systemHomeOnHome: false }]);
});

test('a reset while an app opens (page hidden) and disabled sessions are not reported', () => {
  render('menu'); render('home');
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  settle();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  render('contacts', false); render('home', false); settle();
  expect(reportHomeReturn).not.toHaveBeenCalled();
});
