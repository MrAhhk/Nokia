import fixture from './__fixtures__/billing-v1.json';
import { validateBillingView, selectBillingUi } from './billingContract';

const view = patch => ({ ...fixture, ...patch });
const trial = (phase, remainingHours = null) => ({ phase, remainingHours });

test('a view without a trial key is unchanged and still valid', () => {
  const result = validateBillingView(fixture);
  expect(result.ok).toBe(true);
  expect('trial' in result.value).toBe(false);
});

test.each(['unknown', 'eligible', 'used', 'unavailable', 'expired'])('%s validates with null hours', phase => {
  const result = validateBillingView(view({ trial: trial(phase) }));
  expect(result.ok).toBe(true);
  expect(result.value.trial.phase).toBe(phase);
  expect(Object.isFrozen(result.value.trial)).toBe(true);
});

test('an active trial grants access through the trial source and opens the launcher', () => {
  const active = view({ access: { full: true, sources: ['trial'] }, trial: trial('active', 70) });
  const result = validateBillingView(active);
  expect(result.ok).toBe(true);
  expect(selectBillingUi(active).surface).toBe('launcher');
});

test('an active trial may coexist with a paid source that keeps it inert', () => {
  expect(validateBillingView(view({ access: { full: true, sources: ['storeLifetime'] }, trial: trial('active', 12) })).ok).toBe(true);
});

test.each([
  ['hours without active', trial('used', 5)],
  ['active without hours', trial('active', null)],
  ['hours above 72', trial('active', 73)],
  ['negative hours', trial('active', -1)],
  ['unknown phase', trial('free-for-all')],
  ['extra field', { ...trial('used'), extra: true }],
  ['missing field', { phase: 'used' }],
])('rejects %s', (_name, value) => {
  expect(validateBillingView(view({ trial: value })).ok).toBe(false);
});

test('eligible never coexists with access or an unresolved purchase', () => {
  expect(validateBillingView(view({ access: { full: true, sources: ['storeLifetime'] }, trial: trial('eligible') })).ok).toBe(false);
  expect(validateBillingView(view({ capabilities: { ...fixture.capabilities, checkout: false },
    unresolvedPurchase: { id: 'p-1', plan: 'monthly', stage: 'pending' }, trial: trial('eligible') })).ok).toBe(false);
});

test('a trial source requires the active phase', () => {
  expect(validateBillingView(view({ access: { full: true, sources: ['trial'] }, trial: trial('expired') })).ok).toBe(false);
  expect(validateBillingView(view({ access: { full: true, sources: ['trial'] } })).ok).toBe(false);
});

test('an unknown source is still rejected', () => {
  expect(validateBillingView(view({ access: { full: true, sources: ['freebie'] } })).ok).toBe(false);
});
