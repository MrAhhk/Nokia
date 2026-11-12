// Pure rules for the one-week check-in after payment. Storage is passed in; no React, DOM or globals.
export const CHECK_IN_KEY = "nokia-launcher.paid-check-in.v1";
export const LEGACY_CHECK_IN_KEY = "nokia-launcher.week-check-in.v1";
export const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Closed or ignored without any action: one final showing this long after the first, then never again.
export const REMINDER_MS = 3 * 24 * 60 * 60 * 1000;
const PAID_SOURCES = Object.freeze(["storeLifetime", "subscription", "legacyDevice"]);

/** `billing` is the useBilling() value. null = billing feature disabled = everything unlocked. */
export function hasPaidAccess(billing) {
  if (billing === null) return true;
  const access = billing?.billingView?.access;
  return Boolean(access?.full) && Array.isArray(access.sources) && access.sources.some((s) => PAID_SOURCES.includes(s));
}

function legacyStart(storage, now) {
  try {
    const raw = storage.getItem(LEGACY_CHECK_IN_KEY);
    const startedAt = raw === null ? null : JSON.parse(raw)?.startedAt;
    return Number.isFinite(startedAt) && startedAt >= 0 && startedAt <= now ? startedAt : null;
  } catch { return null; }
}

// Persist before showing. Unreadable/unwritable storage suppresses the prompt: a missed optional
// invitation is preferable to repeatedly interrupting Home.
// paidSeenAt: null records "seen unpaid after this update", so a later purchase is anchored at the purchase
// sighting rather than the old install date (a trial-then-buy user must not be asked right after paying).
// Returns "first" for the first showing, "final" for the single reminder, false otherwise. Persists before showing.
export function claimPaidCheckIn(storage, now, { paid, eligible }) {
  if (!storage || !Number.isFinite(now)) return false;
  try {
    const raw = storage.getItem(CHECK_IN_KEY);
    let state;
    if (raw === null) {
      state = { version: 1, shown: false, paidSeenAt: paid ? legacyStart(storage, now) ?? now : null };
      storage.setItem(CHECK_IN_KEY, JSON.stringify(state));
    } else {
      state = JSON.parse(raw);
      if (!state || state.version !== 1 || typeof state.shown !== "boolean") return false;
      if (!state.shown && state.paidSeenAt === null && paid) {
        state = { ...state, paidSeenAt: now };
        storage.setItem(CHECK_IN_KEY, JSON.stringify(state));
      }
    }
    if (!paid || !eligible) return false;
    if (state.shown) {
      if (state.engaged !== false || state.final !== false || !Number.isFinite(state.shownAt)) return false;
      if (now - state.shownAt < REMINDER_MS) return false;
      storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, final: true }));
      return "final";
    }
    if (!Number.isFinite(state.paidSeenAt) || state.paidSeenAt < 0 || now - state.paidSeenAt < ONE_WEEK_MS) return false;
    storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, shown: true, shownAt: now, engaged: false, final: false }));
    return "first";
  } catch { return false; }
}

/** Any action (rate, share, post, suggest) ends the check-in for good. Never throws. */
export function markCheckInEngaged(storage) {
  try {
    const state = JSON.parse(storage.getItem(CHECK_IN_KEY));
    if (state && state.version === 1 && state.shown === true) storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, engaged: true }));
  } catch { /* Optional prompt: a lost write only risks one final reminder. */ }
}

export function resultTone(feel, screenTime) {
  return feel === "calmer" || screenTime === "yes" || screenTime === "little" ? "positive" : "other";
}
