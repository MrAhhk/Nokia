import {
  CHECK_IN_KEY,
  LEGACY_CHECK_IN_KEY,
  THREE_DAYS_MS,
  DELIGHT_MIN_AGE_MS,
  REMINDER_MS,
  hasPaidAccess,
  claimPaidCheckIn,
  markCheckInDelight,
  markCheckInEngaged,
  resultTone,
} from "./checkInState";

const memory = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
};
const view = (sources) => ({ billingView: { access: { full: sources.length > 0, sources } } });
const NOW = 1_800_000_000_000;

test("paid means a store, subscription or legacy grant; trial and none are not; billing disabled counts as unlocked", () => {
  expect(hasPaidAccess(view(["storeLifetime"]))).toBe(true);
  expect(hasPaidAccess(view(["subscription"]))).toBe(true);
  expect(hasPaidAccess(view(["legacyDevice"]))).toBe(true);
  expect(hasPaidAccess(view(["trial"]))).toBe(false);
  expect(hasPaidAccess(view([]))).toBe(false);
  expect(hasPaidAccess(null)).toBe(true);
  expect(hasPaidAccess({ billingView: null })).toBe(false);
});

test("free users are anchored on first sighting and eligible after 3 days of real use", () => {
  const s = memory();
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe(false);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY))).toEqual({ version: 1, shown: false, firstSeenAt: NOW, delighted: false });
  expect(claimPaidCheckIn(s, NOW + THREE_DAYS_MS - 1, { paid: false, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + THREE_DAYS_MS, { paid: false, eligible: false })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + THREE_DAYS_MS, { paid: false, eligible: true })).toBe("first");
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).shown).toBe(true);
  markCheckInEngaged(s);
  expect(claimPaidCheckIn(s, NOW + 2 * THREE_DAYS_MS, { paid: false, eligible: true })).toBe(false);
});

test("peak-delight moment (theme unlock or paid upgrade) fast-tracks eligibility to 24 hours", () => {
  const s = memory();
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe(false);
  markCheckInDelight(s, NOW + 1000);
  expect(claimPaidCheckIn(s, NOW + DELIGHT_MIN_AGE_MS - 1, { paid: false, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + DELIGHT_MIN_AGE_MS, { paid: false, eligible: true })).toBe("first");
});

test("paid users get the 24-hour fast-track automatically", () => {
  const s = memory();
  expect(claimPaidCheckIn(s, NOW, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + DELIGHT_MIN_AGE_MS - 1, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + DELIGHT_MIN_AGE_MS, { paid: true, eligible: true })).toBe("first");
});

test("migrates older v1 records with paidSeenAt: null (unpaid) cleanly using legacyStart or now", () => {
  const s = memory({
    [CHECK_IN_KEY]: JSON.stringify({ version: 1, shown: false, paidSeenAt: null }),
    [LEGACY_CHECK_IN_KEY]: JSON.stringify({ startedAt: NOW - 5 * 86400000, shown: false }),
  });
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe("first");
});

test("an already-installed user (legacy start > 3 days ago) sees it on the next eligible visit after update", () => {
  const s = memory({ [LEGACY_CHECK_IN_KEY]: JSON.stringify({ startedAt: NOW - 30 * 86400000, shown: true }) });
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe("first");
  expect(JSON.parse(s.getItem(LEGACY_CHECK_IN_KEY)).shown).toBe(true);
});

test("a legacy start in the future or malformed is ignored (anchor = now)", () => {
  const s = memory({ [LEGACY_CHECK_IN_KEY]: JSON.stringify({ startedAt: NOW + 1000 }) });
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe(false);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).firstSeenAt).toBe(NOW);
  const t = memory({ [LEGACY_CHECK_IN_KEY]: "{oops" });
  expect(claimPaidCheckIn(t, NOW, { paid: false, eligible: true })).toBe(false);
  expect(JSON.parse(t.getItem(CHECK_IN_KEY)).firstSeenAt).toBe(NOW);
});

test("corrupt, wrong-shape or throwing storage suppresses the prompt", () => {
  expect(claimPaidCheckIn(memory({ [CHECK_IN_KEY]: "{oops" }), NOW, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(memory({ [CHECK_IN_KEY]: JSON.stringify({ version: 2, shown: false, firstSeenAt: 0 }) }), NOW, { paid: true, eligible: true })).toBe(false);
  const broken = { getItem: () => { throw Error("x"); }, setItem: () => { throw Error("x"); } };
  expect(claimPaidCheckIn(broken, NOW, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(null, NOW, { paid: true, eligible: true })).toBe(false);
});

test("result tone: Calmer is positive; everything else is other", () => {
  expect(resultTone("calmer")).toBe("positive");
  expect(resultTone("same")).toBe("other");
  expect(resultTone("notGreat")).toBe("other");
});

test("ignored or closed without an action: shown once more 3 days later as the final time, then never", () => {
  const s = memory();
  claimPaidCheckIn(s, NOW, { paid: false, eligible: true });
  const first = NOW + THREE_DAYS_MS;
  expect(claimPaidCheckIn(s, first, { paid: false, eligible: true })).toBe("first");
  expect(JSON.parse(s.getItem(CHECK_IN_KEY))).toMatchObject({ shown: true, shownAt: first, engaged: false, final: false });
  expect(REMINDER_MS).toBe(3 * 24 * 60 * 60 * 1000);
  expect(claimPaidCheckIn(s, first + REMINDER_MS - 1, { paid: false, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, first + REMINDER_MS, { paid: false, eligible: false })).toBe(false);
  expect(claimPaidCheckIn(s, first + REMINDER_MS, { paid: false, eligible: true })).toBe("final");
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).final).toBe(true);
  expect(claimPaidCheckIn(s, first + 30 * REMINDER_MS, { paid: false, eligible: true })).toBe(false);
});

test("tapping any action (rate, share, suggest) means it never comes back", () => {
  const s = memory();
  claimPaidCheckIn(s, NOW, { paid: false, eligible: true });
  expect(claimPaidCheckIn(s, NOW + THREE_DAYS_MS, { paid: false, eligible: true })).toBe("first");
  markCheckInEngaged(s);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).engaged).toBe(true);
  expect(claimPaidCheckIn(s, NOW + THREE_DAYS_MS + 10 * REMINDER_MS, { paid: false, eligible: true })).toBe(false);
});

test("an already-shown state without a show time never re-shows; engaging or delighting with broken storage never throws", () => {
  const s = memory({ [CHECK_IN_KEY]: JSON.stringify({ version: 1, shown: true, firstSeenAt: 0 }) });
  expect(claimPaidCheckIn(s, NOW, { paid: true, eligible: true })).toBe(false);
  expect(() => markCheckInEngaged({ getItem: () => { throw Error("x"); }, setItem: () => { throw Error("x"); } })).not.toThrow();
  expect(() => markCheckInEngaged(null)).not.toThrow();
  expect(() => markCheckInDelight(null)).not.toThrow();
});
