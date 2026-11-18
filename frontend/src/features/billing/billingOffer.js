// Owner-supplied USD campaign. Native catalog prices and checkout remain authoritative.
// Disable manually when the offer ends; no invented deadline or countdown.
const CAMPAIGN = Object.freeze({
  monthly: Object.freeze({ referenceCents: 399, priceCents: 199, basis: 'Regular Monthly price' }),
  yearly: Object.freeze({ referenceCents: 399 * 12, priceCents: 499, basis: 'Compared with 12 × $3.99 Monthly' }),
  // Play Console lists 5.55; Google's US price conventions charge 5.49 (RevenueCat, 2026-11-18). Match what Play charges.
  lifetime: Object.freeze({ referenceCents: 3000, priceCents: 549, basis: 'Regular Lifetime price' }),
});
const usd = cents => `$${(cents / 100).toFixed(2)}`;

export function billingOffer(entry) {
  const campaign = CAMPAIGN[entry?.key];
  // A dollar symbol may mean AUD, CAD, etc. Never parse localized priceText.
  if (!campaign || !entry.available || entry.currencyCode !== 'USD'
      || entry.priceAmountMicros !== campaign.priceCents * 10000) return null;
  const saved = campaign.referenceCents - campaign.priceCents;
  return Object.freeze({ referenceText: usd(campaign.referenceCents), savingsText: usd(saved),
    percentText: `${(Math.round(saved * 1000 / campaign.referenceCents) / 10).toFixed(1)}%`, basis: campaign.basis });
}

// Snapshot of an explicitly named hardware alternative, not a claim of equivalent products.
export const DUMBPHONE_COMPARISON = Object.freeze({
  text: 'Light Phone III: $899 hardware. Keep your phone.',
  source: 'https://www.thelightphone.com/lightiii', checkedOn: '2026-10-29',
});
