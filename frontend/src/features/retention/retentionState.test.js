import {
  shouldShowMuscleTip,
  recordMuscleTipUse,
  shouldShowEndowmentNudge,
  dismissEndowmentNudge,
  recordCalmHomeWake,
  recordCalmDumbSession,
  getWeeklyCalmDigest,
  dismissWeeklyCalmDigest,
  formatUsTimeMinutes,
  ENDOWMENT_WAIT_MS,
  MIN_DIGEST_HISTORY_MS,
} from "./retentionState";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe("retentionState pure rules", () => {
  test("muscle memory tip shows initially and hides permanently after 3 uses", () => {
    const store = memoryStorage();
    expect(shouldShowMuscleTip(store)).toBe(true);
    expect(recordMuscleTipUse(store)).toBe(true); // 1
    expect(shouldShowMuscleTip(store)).toBe(true);
    expect(recordMuscleTipUse(store)).toBe(true); // 2
    expect(shouldShowMuscleTip(store)).toBe(true);
    expect(recordMuscleTipUse(store)).toBe(false); // 3 -> auto-dismissed
    expect(shouldShowMuscleTip(store)).toBe(false);
  });

  test("endowment nudge waits 24h and skips users who already customized theme or pins", () => {
    const store = memoryStorage();
    const t0 = new Date("2026-11-27T10:00:00Z").getTime();
    expect(shouldShowEndowmentNudge(store, t0, { eligible: true })).toBe(false);
    expect(shouldShowEndowmentNudge(store, t0 + ENDOWMENT_WAIT_MS + 1000, { eligible: true })).toBe(true);
    dismissEndowmentNudge(store);
    expect(shouldShowEndowmentNudge(store, t0 + ENDOWMENT_WAIT_MS + 2000, { eligible: true })).toBe(false);

    const customizedStore = memoryStorage();
    expect(shouldShowEndowmentNudge(customizedStore, t0, { customizedTheme: true, eligible: true })).toBe(false);
    expect(shouldShowEndowmentNudge(customizedStore, t0 + ENDOWMENT_WAIT_MS + 5000, { eligible: true })).toBe(false);
  });

  test("weekly calm digest appears on Sunday evening or Monday with % drop and dismisses cleanly", () => {
    const store = memoryStorage();
    // Week 1: Wed Nov 18, 2026 (20 unlocks)
    const w1 = new Date(2026, 10, 18, 12, 0, 0).getTime();
    for (let i = 0; i < 20; i += 1) {
      recordCalmHomeWake(store, w1 + i * 60_000);
    }
    // Week 2: Fri Nov 27, 2026 (12 unlocks -> 40% fewer unlocks, 4 Dumb Mode sessions)
    const w2 = new Date(2026, 10, 27, 12, 0, 0).getTime();
    for (let i = 0; i < 12; i += 1) {
      recordCalmHomeWake(store, w2 + i * 60_000);
    }
    for (let s = 0; s < 4; s += 1) {
      recordCalmDumbSession(store, w2 + s * 60_000);
    }

    // Friday midday -> not Sunday evening or Monday -> null
    expect(getWeeklyCalmDigest(store, new Date(2026, 10, 27, 14, 0, 0), { eligible: true })).toBeNull();

    // Sunday evening Nov 29, 2026 at 7:00 PM -> shows 40% fewer unlocks & 4 sessions!
    const sundayEve = new Date(2026, 10, 29, 19, 0, 0);
    const digest = getWeeklyCalmDigest(store, sundayEve, { eligible: true });
    expect(digest).not.toBeNull();
    expect(digest.headline).toBe("This week: 40% fewer unlocks · 4 Dumb Mode sessions.");

    // Dismissing on Sunday evening also suppresses Monday morning of the same cycle
    dismissWeeklyCalmDigest(store, digest.windowKey, sundayEve);
    expect(getWeeklyCalmDigest(store, new Date(2026, 10, 30, 9, 0, 0), { eligible: true })).toBeNull();
  });

  test("formats US 12-hour schedule times cleanly", () => {
    expect(formatUsTimeMinutes(9 * 60)).toBe("9 AM");
    expect(formatUsTimeMinutes(17 * 60)).toBe("5 PM");
    expect(formatUsTimeMinutes(22 * 60)).toBe("10 PM");
    expect(formatUsTimeMinutes(0)).toBe("12 AM");
    expect(formatUsTimeMinutes(12 * 60 + 30)).toBe("12:30 PM");
  });
});
