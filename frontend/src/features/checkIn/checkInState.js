// Pure rules for the calm in-app check-in & Google Play In-App Review prompt.
// Open to BOTH free and paid users (after 3 days of real use, or 24h after a peak-delight moment).
// Storage is passed in; no React, DOM or globals.
export const CHECK_IN_KEY = "nokia-launcher.paid-check-in.v1";
export const LEGACY_CHECK_IN_KEY = "nokia-launcher.week-check-in.v1";
export const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
export const DELIGHT_MIN_AGE_MS = 24 * 60 * 60 * 1000;
// Kept exported for backwards compatibility with existing references.
export const ONE_WEEK_MS = THREE_DAYS_MS;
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

function validAnchor(value, now) {
  return Number.isFinite(value) && value >= 0 && value <= now ? value : null;
}

/** Record a peak-delight event (e.g. theme unlock, photo upload, or upgrade) to unlock the 24h fast-track. */
export function markCheckInDelight(storage, now = Date.now()) {
  if (!storage || !Number.isFinite(now)) return;
  try {
    const raw = storage.getItem(CHECK_IN_KEY);
    const state = raw === null
      ? { version: 1, shown: false, firstSeenAt: legacyStart(storage, now) ?? now, delighted: true }
      : JSON.parse(raw);
    if (!state || state.version !== 1 || typeof state.shown !== "boolean") return;
    if (!state.delighted) {
      storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, delighted: true }));
    }
  } catch { /* Optional signal; never throw. */ }
}

// Persist before showing. Unreadable/unwritable storage suppresses the prompt: a missed optional
// invitation is preferable to repeatedly interrupting Home.
// Returns "first" for the first showing, "final" for the single reminder, false otherwise.
export function claimPaidCheckIn(storage, now, { paid = false, eligible }) {
  if (!storage || !Number.isFinite(now) || !eligible) return false;
  try {
    const raw = storage.getItem(CHECK_IN_KEY);
    let state;
    if (raw === null) {
      const anchor = legacyStart(storage, now) ?? now;
      state = { version: 1, shown: false, firstSeenAt: anchor, delighted: Boolean(paid) };
      storage.setItem(CHECK_IN_KEY, JSON.stringify(state));
    } else {
      state = JSON.parse(raw);
      if (!state || state.version !== 1 || typeof state.shown !== "boolean") return false;
      // Migrate older v1 records that stored paidSeenAt: null (unpaid) or paidSeenAt: timestamp.
      const existingAnchor = validAnchor(state.firstSeenAt, now) ?? validAnchor(state.paidSeenAt, now);
      if (existingAnchor === null) {
        const anchor = legacyStart(storage, now) ?? now;
        state = { ...state, firstSeenAt: anchor };
        storage.setItem(CHECK_IN_KEY, JSON.stringify(state));
      } else if (state.firstSeenAt === undefined) {
        state = { ...state, firstSeenAt: existingAnchor };
        storage.setItem(CHECK_IN_KEY, JSON.stringify(state));
      }
      if (!state.shown && paid && !state.delighted) {
        state = { ...state, delighted: true };
        storage.setItem(CHECK_IN_KEY, JSON.stringify(state));
      }
    }
    if (state.shown) {
      if (state.engaged !== false || state.final !== false || !Number.isFinite(state.shownAt)) return false;
      if (now - state.shownAt < REMINDER_MS) return false;
      storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, final: true }));
      return "final";
    }
    const anchor = validAnchor(state.firstSeenAt, now) ?? validAnchor(state.paidSeenAt, now);
    if (anchor === null) return false;
    const minWait = state.delighted || paid ? DELIGHT_MIN_AGE_MS : THREE_DAYS_MS;
    if (now - anchor < minWait) return false;
    storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, shown: true, shownAt: now, engaged: false, final: false }));
    return "first";
  } catch { return false; }
}

/** True when the user has already completed or engaged with a rating/feedback prompt. */
export function isCheckInEngaged(storage) {
  if (!storage) return false;
  try {
    const state = JSON.parse(storage.getItem(CHECK_IN_KEY));
    return Boolean(state && state.version === 1 && state.engaged === true);
  } catch { return false; }
}

/** Any action (rate, share, suggest) ends the check-in for good. Never throws. */
export function markCheckInEngaged(storage, now = Date.now()) {
  if (!storage) return;
  try {
    const raw = storage.getItem(CHECK_IN_KEY);
    const state = raw === null
      ? { version: 1, shown: true, firstSeenAt: legacyStart(storage, now) ?? now, shownAt: now, delighted: true, engaged: true, final: false }
      : JSON.parse(raw);
    if (state && state.version === 1) {
      storage.setItem(CHECK_IN_KEY, JSON.stringify({ ...state, shown: true, shownAt: state.shownAt ?? now, engaged: true }));
    }
  } catch { /* Optional prompt: a lost write only risks one final reminder. */ }
}

export function resultTone(feel, screenTime) {
  return feel === "calmer" || screenTime === "yes" || screenTime === "little" ? "positive" : "other";
}
