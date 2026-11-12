import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import BillingPaywall from './BillingPaywall';
import fixture from './__fixtures__/billing-v1.json';
import { startTrial } from './trialFlow';

jest.mock('@/lib/launcherApps', () => ({ purchaseBillingPlan: jest.fn(), restoreBillingPurchases: jest.fn(), reconcileBillingPurchase: jest.fn(), refreshBillingCatalog: jest.fn(), getBillingSnapshot: jest.fn(), refreshBilling: jest.fn(), openBillingManagement: jest.fn(), getBillingSupportSummary: jest.fn(), openBillingRecovery: jest.fn() }));
jest.mock('@/features/sound/nokiaAudioEngine', () => ({ playKeypadTone: jest.fn() }));
jest.mock('./trialFlow', () => ({ startTrial: jest.fn() }));
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, container, publish;
const trial = (phase, remainingHours = null) => ({ phase, remainingHours });
const render = async (patch, props = {}) => act(async () => root.render(
  <BillingPaywall ref={createRef()} billingView={{ ...fixture, ...patch }} onBillingView={publish} keypadFeedback={false} {...props} />));
const startButton = () => [...container.querySelectorAll('button')].find(node => node.textContent === 'Start free trial');

beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); publish = jest.fn(); jest.clearAllMocks(); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

test('eligible shows the promise exactly and one Start action', async () => {
  await render({ trial: trial('eligible') });
  expect(container.textContent).toContain('3-day free trial');
  expect(container.textContent).toContain('No card required. No auto-renewal.');
  expect(startButton()).toBeTruthy();
  expect(container.textContent).not.toContain('Connect once');
});

test.each(['used', 'unavailable', 'expired'])('%s never shows the promo or a Start button', async phase => {
  await render({ trial: trial(phase) });
  expect(container.textContent).not.toContain('3-day free trial');
  expect(container.textContent).not.toContain('No auto-renewal');
  expect(container.textContent).not.toContain('Start free trial');
  expect(container.textContent).toContain('Lifetime');
});

test('unknown (before native has loaded the trial) shows nothing and never a connect hint', async () => {
  await render({ trial: trial('unknown') });
  expect(container.textContent).not.toContain('Connect once');
  expect(container.textContent).not.toContain('3-day free trial');
  expect(startButton()).toBeFalsy();
});

test('with the feature off (no trial key) nothing about a trial appears', async () => {
  await render({});
  expect(container.textContent).not.toMatch(/free trial|No card/i);
});

test('rapid presses start the flow once and publish the native view', async () => {
  const started = { ...fixture, access: { full: true, sources: ['trial'] }, trial: trial('active', 72) };
  startTrial.mockResolvedValue({ view: started, outcome: 'started' });
  await render({ trial: trial('eligible') });
  await act(async () => { startButton().click(); startButton().click(); });
  expect(startTrial).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ trial: expect.objectContaining({ phase: 'active' }) }));
});

test('a failed start shows an error and never grants access', async () => {
  startTrial.mockRejectedValue(new Error('trial_start_failed'));
  await render({ trial: trial('eligible') });
  await act(async () => startButton().click());
  expect(container.querySelector('[role="alert"]').textContent).toContain('The free trial could not start.');
  expect(publish).not.toHaveBeenCalled();
});

test('Settings shows the remaining hours while the trial is the access source', async () => {
  await render({ access: { full: true, sources: ['trial'] }, trial: trial('active', 30) }, { initialPage: 'management' });
  expect(container.textContent).toContain('Free trial: about 30 hours of use left.');
  expect(container.textContent).toContain('Review plans');
});

test('a paid source hides the trial line', async () => {
  await render({ access: { full: true, sources: ['storeLifetime'] }, trial: trial('active', 30) }, { initialPage: 'management' });
  expect(container.textContent).not.toContain('Free trial:');
});

test('Settings uses the singular for exactly one remaining hour', async () => {
  await render({ access: { full: true, sources: ['trial'] }, trial: trial('active', 1) }, { initialPage: 'management' });
  expect(container.textContent).toContain('Free trial: about 1 hour of use left.');
});

test('the trial banner takes the intro line\'s place so the prices never move down', async () => {
  await render({ trial: trial('eligible') });
  expect(container.querySelector('.billing-lcd__trial')).not.toBeNull();
  expect(container.querySelector('.billing-lcd__intro')).toBeNull();
  expect(container.querySelector('.billing-lcd__trial').textContent).toContain('Try every feature');
});

test('after the trial ends the plans page says so in the same slots (title + one line), prices unchanged', async () => {
  await render({ trial: trial('expired') });
  expect(container.querySelector('.billing-lcd h2').textContent).toBe('Make it yours.');
  expect(container.querySelector('.billing-lcd__intro').textContent).toBe('Your free trial has ended.');
  expect(container.textContent).toContain('Lifetime');
});

test('without an ended trial the plans page keeps its usual title and line', async () => {
  await render({ trial: trial('used') });
  expect(container.querySelector('.billing-lcd h2').textContent).toBe('Keep the calm.');
  expect(container.querySelector('.billing-lcd__intro').textContent).toBe('Every plan includes all features.');
});
