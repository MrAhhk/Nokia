import { CHECK_IN_KEY, LEGACY_CHECK_IN_KEY, ONE_WEEK_MS, REMINDER_MS, hasPaidAccess, claimPaidCheckIn, markCheckInEngaged, resultTone } from "./checkInState";

const memory = (seed = {}) => { const m = new Map(Object.entries(seed)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), dump: () => Object.fromEntries(m) }; };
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

test("first paid sighting records the anchor; it shows exactly once, seven days later", () => {
  const s = memory();
  expect(claimPaidCheckIn(s, NOW, { paid: true, eligible: true })).toBe(false);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY))).toEqual({ version: 1, shown: false, paidSeenAt: NOW });
  expect(claimPaidCheckIn(s, NOW + ONE_WEEK_MS - 1, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + ONE_WEEK_MS, { paid: true, eligible: false })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + ONE_WEEK_MS, { paid: true, eligible: true })).toBe("first");
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).shown).toBe(true);
  markCheckInEngaged(s);
  expect(claimPaidCheckIn(s, NOW + 2 * ONE_WEEK_MS, { paid: true, eligible: true })).toBe(false);
});

test("unpaid or trial users never show; they are only noted as seen-unpaid (no anchor)", () => {
  const s = memory();
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe(false);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY))).toEqual({ version: 1, shown: false, paidSeenAt: null });
});

test("someone seen unpaid after the update who buys later is anchored at the purchase, never the old install date", () => {
  const s = memory({ [LEGACY_CHECK_IN_KEY]: JSON.stringify({ startedAt: NOW - 30 * 86400000, shown: false }) });
  expect(claimPaidCheckIn(s, NOW, { paid: false, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, NOW + 1000, { paid: true, eligible: true })).toBe(false);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).paidSeenAt).toBe(NOW + 1000);
  expect(claimPaidCheckIn(s, NOW + 1000 + ONE_WEEK_MS, { paid: true, eligible: true })).toBe("first");
});

test("an already-installed user (legacy start > 7 days ago) sees it on the next eligible visit after update, even if the old one was shown", () => {
  const s = memory({ [LEGACY_CHECK_IN_KEY]: JSON.stringify({ startedAt: NOW - 30 * 86400000, shown: true }) });
  expect(claimPaidCheckIn(s, NOW, { paid: true, eligible: true })).toBe("first");
  expect(JSON.parse(s.getItem(LEGACY_CHECK_IN_KEY)).shown).toBe(true); // legacy key untouched
});

test("a legacy start in the future or malformed is ignored (anchor = now)", () => {
  const s = memory({ [LEGACY_CHECK_IN_KEY]: JSON.stringify({ startedAt: NOW + 1000 }) });
  expect(claimPaidCheckIn(s, NOW, { paid: true, eligible: true })).toBe(false);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).paidSeenAt).toBe(NOW);
  const t = memory({ [LEGACY_CHECK_IN_KEY]: "{oops" });
  expect(claimPaidCheckIn(t, NOW, { paid: true, eligible: true })).toBe(false);
  expect(JSON.parse(t.getItem(CHECK_IN_KEY)).paidSeenAt).toBe(NOW);
});

test("corrupt, wrong-shape or throwing storage suppresses the prompt", () => {
  expect(claimPaidCheckIn(memory({ [CHECK_IN_KEY]: "{oops" }), NOW, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(memory({ [CHECK_IN_KEY]: JSON.stringify({ version: 2, shown: false, paidSeenAt: 0 }) }), NOW, { paid: true, eligible: true })).toBe(false);
  const broken = { getItem: () => { throw Error("x"); }, setItem: () => { throw Error("x"); } };
  expect(claimPaidCheckIn(broken, NOW, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(null, NOW, { paid: true, eligible: true })).toBe(false);
});

test("result tone: Calmer, or screen time Yes / A little, is positive; everything else is other", () => {
  expect(resultTone("calmer", "notYet")).toBe("positive");
  expect(resultTone("same", "yes")).toBe("positive");
  expect(resultTone("notGreat", "little")).toBe("positive");
  expect(resultTone("same", "notYet")).toBe("other");
  expect(resultTone("notGreat", "notYet")).toBe("other");
});

test("ignored or closed without an action: shown once more 3 days later as the final time, then never", () => {
  const s = memory();
  claimPaidCheckIn(s, NOW, { paid: true, eligible: true });
  const first = NOW + ONE_WEEK_MS;
  expect(claimPaidCheckIn(s, first, { paid: true, eligible: true })).toBe("first");
  expect(JSON.parse(s.getItem(CHECK_IN_KEY))).toMatchObject({ shown: true, shownAt: first, engaged: false, final: false });
  expect(REMINDER_MS).toBe(3 * 24 * 60 * 60 * 1000);
  expect(claimPaidCheckIn(s, first + REMINDER_MS - 1, { paid: true, eligible: true })).toBe(false);
  expect(claimPaidCheckIn(s, first + REMINDER_MS, { paid: true, eligible: false })).toBe(false);
  expect(claimPaidCheckIn(s, first + REMINDER_MS, { paid: true, eligible: true })).toBe("final");
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).final).toBe(true);
  expect(claimPaidCheckIn(s, first + 30 * REMINDER_MS, { paid: true, eligible: true })).toBe(false);
});

test("tapping any action (rate, share, post, suggest) means it never comes back", () => {
  const s = memory();
  claimPaidCheckIn(s, NOW, { paid: true, eligible: true });
  expect(claimPaidCheckIn(s, NOW + ONE_WEEK_MS, { paid: true, eligible: true })).toBe("first");
  markCheckInEngaged(s);
  expect(JSON.parse(s.getItem(CHECK_IN_KEY)).engaged).toBe(true);
  expect(claimPaidCheckIn(s, NOW + ONE_WEEK_MS + 10 * REMINDER_MS, { paid: true, eligible: true })).toBe(false);
});

test("an already-shown state without a show time never re-shows; engaging with broken storage never throws", () => {
  const s = memory({ [CHECK_IN_KEY]: JSON.stringify({ version: 1, shown: true, paidSeenAt: 0 }) });
  expect(claimPaidCheckIn(s, NOW, { paid: true, eligible: true })).toBe(false);
  expect(() => markCheckInEngaged({ getItem: () => { throw Error("x"); }, setItem: () => { throw Error("x"); } })).not.toThrow();
  expect(() => markCheckInEngaged(null)).not.toThrow();
});
