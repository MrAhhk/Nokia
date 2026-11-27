// Pure rules for Day 1-3 retention (Muscle Memory Tip, Endowment Nudge) and D7-D30 Weekly Calm Digest.
// Storage is injected; no React, DOM, network, or globals.

export const MUSCLE_TIP_KEY = "nokia-launcher.muscle-tip.v1";
export const ENDOWMENT_KEY = "nokia-launcher.endowment.v1";
export const CALM_DIGEST_KEY = "nokia-launcher.calm-digest.v1";

export const MAX_MUSCLE_TIP_USES = 3;
export const ENDOWMENT_WAIT_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MIN_DIGEST_HISTORY_MS = 48 * 60 * 60 * 1000; // 2 days of real history
export const HOME_WAKE_DEBOUNCE_MS = 30 * 1000;

export function shouldShowMuscleTip(storage) {
  if (!storage) return false;
  try {
    const raw = storage.getItem(MUSCLE_TIP_KEY);
    if (raw === null) return true;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return false;
    if (parsed.dismissed === true) return false;
    const uses = Number.isFinite(parsed.uses) ? parsed.uses : 0;
    return uses < MAX_MUSCLE_TIP_USES;
  } catch {
    return false;
  }
}

export function recordMuscleTipUse(storage) {
  if (!storage) return false;
  try {
    const raw = storage.getItem(MUSCLE_TIP_KEY);
    const parsed = raw ? JSON.parse(raw) : { uses: 0 };
    const prevUses = Number.isFinite(parsed?.uses) ? parsed.uses : 0;
    if (prevUses >= MAX_MUSCLE_TIP_USES || parsed?.dismissed === true) return false;
    const uses = prevUses + 1;
    storage.setItem(MUSCLE_TIP_KEY, JSON.stringify({ uses, dismissed: uses >= MAX_MUSCLE_TIP_USES }));
    return uses < MAX_MUSCLE_TIP_USES;
  } catch {
    return false;
  }
}

export function shouldShowEndowmentNudge(storage, now = Date.now(), { customizedTheme = false, customizedPins = false, eligible = false } = {}) {
  if (!storage || !Number.isFinite(now)) return false;
  try {
    const raw = storage.getItem(ENDOWMENT_KEY);
    let state = raw ? JSON.parse(raw) : null;
    if (!state || typeof state !== "object" || !Number.isFinite(state.firstSeenAt)) {
      state = { version: 1, firstSeenAt: now, dismissed: false, completed: Boolean(customizedTheme || customizedPins) };
      storage.setItem(ENDOWMENT_KEY, JSON.stringify(state));
    } else if (!state.completed && (customizedTheme || customizedPins)) {
      state = { ...state, completed: true };
      storage.setItem(ENDOWMENT_KEY, JSON.stringify(state));
    }
    if (!eligible || state.dismissed || state.completed) return false;
    return now - state.firstSeenAt >= ENDOWMENT_WAIT_MS;
  } catch {
    return false;
  }
}

export function dismissEndowmentNudge(storage) {
  if (!storage) return;
  try {
    const raw = storage.getItem(ENDOWMENT_KEY);
    const state = raw ? JSON.parse(raw) : { version: 1, firstSeenAt: Date.now() };
    storage.setItem(ENDOWMENT_KEY, JSON.stringify({ ...state, dismissed: true }));
  } catch { /* optional prompt */ }
}

/** ISO week key in local calendar time, e.g. "2026-W48". */
export function isoWeekKey(dateInput) {
  const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "invalid";
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayNum = (target.getDay() + 6) % 7; // Monday = 0 .. Sunday = 6
  target.setDate(target.getDate() - dayNum + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDayNum = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNum + 3);
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${target.getFullYear()}-W${String(week).padStart(2, "0")}`;
}

function loadDigestLedger(storage, nowMs, weekKey) {
  const raw = storage.getItem(CALM_DIGEST_KEY);
  let state = raw ? JSON.parse(raw) : null;
  if (!state || state.version !== 1 || !state.current || typeof state.current.week !== "string") {
    return {
      version: 1,
      firstTrackedAt: nowMs,
      lastWakeAt: 0,
      dismissedWindow: "",
      previous: null,
      current: { week: weekKey, unlocks: 0, sessions: 0 },
    };
  }
  if (state.current.week !== weekKey) {
    return {
      ...state,
      previous: state.current,
      current: { week: weekKey, unlocks: 0, sessions: 0 },
    };
  }
  return state;
}

export function recordCalmHomeWake(storage, nowInput = Date.now()) {
  if (!storage) return;
  try {
    const nowMs = nowInput instanceof Date ? nowInput.getTime() : Number(nowInput);
    if (!Number.isFinite(nowMs)) return;
    const week = isoWeekKey(nowMs);
    const state = loadDigestLedger(storage, nowMs, week);
    if (state.lastWakeAt > 0 && nowMs - state.lastWakeAt < HOME_WAKE_DEBOUNCE_MS) return;
    const next = {
      ...state,
      lastWakeAt: nowMs,
      current: { ...state.current, unlocks: (state.current.unlocks || 0) + 1 },
    };
    storage.setItem(CALM_DIGEST_KEY, JSON.stringify(next));
  } catch { /* non-critical local stat */ }
}

export function recordCalmDumbSession(storage, nowInput = Date.now()) {
  if (!storage) return;
  try {
    const nowMs = nowInput instanceof Date ? nowInput.getTime() : Number(nowInput);
    if (!Number.isFinite(nowMs)) return;
    const week = isoWeekKey(nowMs);
    const state = loadDigestLedger(storage, nowMs, week);
    const next = {
      ...state,
      current: { ...state.current, sessions: (state.current.sessions || 0) + 1 },
    };
    storage.setItem(CALM_DIGEST_KEY, JSON.stringify(next));
  } catch { /* non-critical local stat */ }
}

/**
 * Calm digest window: Sunday evening (>= 18:00) or all day Monday.
 * Returns { windowKey, headline, sessions, unlocks, pctDrop } or null.
 */
export function getWeeklyCalmDigest(storage, nowInput = new Date(), { eligible = true } = {}) {
  if (!storage || !eligible) return null;
  try {
    const date = nowInput instanceof Date ? nowInput : new Date(nowInput);
    const nowMs = date.getTime();
    if (!Number.isFinite(nowMs)) return null;
    const day = date.getDay(); // 0 = Sun, 1 = Mon
    const hour = date.getHours();
    const isSundayEvening = day === 0 && hour >= 18;
    const isMonday = day === 1;
    if (!isSundayEvening && !isMonday) return null;

    const week = isoWeekKey(date);
    const state = loadDigestLedger(storage, nowMs, week);
    // Anchor both Sunday evening and the following Monday to the same Monday-week digest Cycle so user sees it once per weekend/Monday.
    const cycleAnchor = isSundayEvening
      ? isoWeekKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1))
      : week;
    if (state.dismissedWindow === cycleAnchor) return null;

    const primary = isMonday && state.previous && (state.previous.unlocks > 0 || state.previous.sessions > 0)
      ? state.previous
      : state.current;
    const baseline = primary === state.current ? state.previous : null;

    const hasEnoughHistory = (nowMs - (state.firstTrackedAt || nowMs) >= MIN_DIGEST_HISTORY_MS)
      || (primary.sessions || 0) > 0
      || Boolean(state.previous);
    if (!hasEnoughHistory) return null;

    const unlocks = primary.unlocks || 0;
    const sessions = primary.sessions || 0;
    if (unlocks === 0 && sessions === 0) return null;

    let pctDrop = null;
    if (baseline && baseline.unlocks >= 5 && unlocks < baseline.unlocks) {
      const pct = Math.round(((baseline.unlocks - unlocks) / baseline.unlocks) * 100);
      if (pct >= 5) pctDrop = Math.min(pct, 95);
    }

    const sessionLabel = `${sessions} Dumb Mode ${sessions === 1 ? "session" : "sessions"}`;
    const headline = pctDrop !== null
      ? `This week: ${pctDrop}% fewer unlocks · ${sessionLabel}.`
      : `This week: ${unlocks} ${unlocks === 1 ? "unlock" : "unlocks"} · ${sessionLabel}.`;

    return { windowKey: cycleAnchor, headline, unlocks, sessions, pctDrop };
  } catch {
    return null;
  }
}

export function dismissWeeklyCalmDigest(storage, windowKey, nowInput = Date.now()) {
  if (!storage || !windowKey) return;
  try {
    const nowMs = nowInput instanceof Date ? nowInput.getTime() : Number(nowInput);
    const week = isoWeekKey(nowMs);
    const state = loadDigestLedger(storage, nowMs, week);
    storage.setItem(CALM_DIGEST_KEY, JSON.stringify({ ...state, dismissedWindow: String(windowKey) }));
  } catch { /* optional card */ }
}

/** Formats minute-of-day (0..1439) in clean US 12-hour format, e.g. 540 -> "9 AM", 1020 -> "5 PM". */
export function formatUsTimeMinutes(minutes) {
  const clamped = Math.max(0, Math.min(1439, Math.floor(Number(minutes) || 0)));
  const h24 = Math.floor(clamped / 60);
  const min = clamped % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return min === 0 ? `${h12} ${suffix}` : `${h12}:${String(min).padStart(2, "0")} ${suffix}`;
}
