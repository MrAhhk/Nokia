import { slotBounds } from './BannerSlot';
import { selectAdsEligible } from '@/features/billing/billingContract';

test('slot bounds are reported in device pixels and an unlaid slot reports nothing', () => {
  const el = { getBoundingClientRect: () => ({ left: 10.4, top: 20, width: 330, height: 54 }) };
  expect(slotBounds(el, 3)).toEqual({ x: 31, y: 60, width: 990, height: 162 });
  expect(slotBounds({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 54 }) }, 3)).toBeNull();
  expect(slotBounds(null, 3)).toBeNull();
});

test('ad slots never for buyers, early installers or pending purchases', () => {
  const free = { access: { full: false }, legacy: { persisted: true, status: 'ineligible' }, unresolvedPurchase: null, issue: 'none',
    store: { verification: 'remote', lifetimeActive: false, subscriptionActive: false, billingProblem: false } };
  const v = (patch = {}, store = {}) => ({ ...free, ...patch, store: { ...free.store, ...store } });
  expect(selectAdsEligible(v())).toBe(true);
  expect(selectAdsEligible(v({ issue: 'offline' }))).toBe(true);
  // Lifetime / subscription buyers.
  expect(selectAdsEligible(v({ access: { full: true } }, { lifetimeActive: true }))).toBe(false);
  expect(selectAdsEligible(v({ access: { full: true } }, { subscriptionActive: true }))).toBe(false);
  expect(selectAdsEligible(v({}, { subscriptionActive: true }))).toBe(false); // period unproven offline
  expect(selectAdsEligible(v({}, { lifetimeActive: true }))).toBe(false);
  expect(selectAdsEligible(v({}, { billingProblem: true }))).toBe(false);
  // Early installers (before the paywall) and unresolved install history.
  expect(selectAdsEligible(v({ access: { full: true }, legacy: { persisted: true, status: 'eligible' } }))).toBe(false);
  expect(selectAdsEligible(v({ legacy: { persisted: true, status: 'needs_recovery' } }))).toBe(false);
  expect(selectAdsEligible(v({ legacy: { persisted: false, status: 'ineligible' } }))).toBe(false);
  // Play not read yet: the page may reserve a slot (fallback shows); native AdEntitlement refuses every ad.
  expect(selectAdsEligible(v({}, { verification: 'unverified' }))).toBe(true);
  // Pending or uncertain purchases.
  expect(selectAdsEligible(v({ unresolvedPurchase: { id: 'x', plan: 'lifetime', stage: 'pending' } }))).toBe(false);
  for (const issue of ['pending', 'uncertain', 'unknown_subscription', 'verification', 'storage'])
    expect(selectAdsEligible(v({ issue }))).toBe(false);
  expect(selectAdsEligible(null)).toBe(false);
});
