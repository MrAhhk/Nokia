import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import QuietDayPrompt from './QuietDayPrompt';
import {
  QUIET_DAY_TRIGGER_COUNT,
  markQuietDayPromptShownToday,
  recordDailyInterstitialDismissal,
  wasQuietDayPromptShownToday,
} from './useQuietDayPrompt';

jest.mock('@/lib/launcherApps', () => ({
  showRewardedAdFree: jest.fn(),
  subscribeToInterstitialDismissed: jest.fn(() => () => {}),
}));
const api = require('@/lib/launcherApps');

let root, container;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  api.showRewardedAdFree.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test('daily interstitial dismissal counter triggers at 2 and caps prompt to once per day', () => {
  expect(recordDailyInterstitialDismissal('2026-11-25')).toBe(1);
  expect(recordDailyInterstitialDismissal('2026-11-25')).toBe(QUIET_DAY_TRIGGER_COUNT);
  expect(wasQuietDayPromptShownToday('2026-11-25')).toBe(false);
  markQuietDayPromptShownToday('2026-11-25');
  expect(wasQuietDayPromptShownToday('2026-11-25')).toBe(true);
  expect(wasQuietDayPromptShownToday('2026-11-26')).toBe(false);
  expect(recordDailyInterstitialDismissal('2026-11-26')).toBe(1);
});

test('QuietDayPrompt explains Settings path + Lifetime unlimited themes and runs rewarded or opens billing', async () => {
  const onClose = jest.fn();
  const onOpenBilling = jest.fn();
  const ref = createRef();
  api.showRewardedAdFree.mockResolvedValueOnce({ granted: true, active: true, expiresAtMs: Date.now() + 86400000 });

  await act(async () => root.render(<QuietDayPrompt ref={ref} onClose={onClose} onOpenBilling={onOpenBilling} />));
  expect(container.textContent).toContain('Settings → Remove Ads & Payments');
  expect(container.textContent).toContain('Lifetime');
  expect(container.textContent).toContain('unlimited themes');

  await act(async () => { container.querySelector('[data-testid="quiet-day-billing"]').click(); });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onOpenBilling).toHaveBeenCalledTimes(1);

  await act(async () => { container.querySelector('[data-testid="quiet-day-watch"]').click(); });
  expect(api.showRewardedAdFree).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(2);
});
