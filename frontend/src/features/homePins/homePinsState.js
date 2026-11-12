// Pure rules for the 5 Home pin slots. No React, DOM, storage or bridge access.
export const PIN_SLOT_COUNT = 5;
export const BUILTIN_PIN_IDS = Object.freeze(["phone", "messages", "camera"]);

const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
const ACTIVITY = /^[A-Za-z0-9_.$]{1,300}$/;
const EMPTY = Object.freeze([null, null, null, null, null]);

export function normalizeEntry(value) {
  if (!value || typeof value !== "object") return null;
  if (value.kind === "builtin" && BUILTIN_PIN_IDS.includes(value.id)) return { kind: "builtin", id: value.id };
  if (value.kind === "app" && typeof value.packageName === "string" && value.packageName.length <= 255 && PACKAGE.test(value.packageName)) {
    const activity = typeof value.activityName === "string" && ACTIVITY.test(value.activityName) ? value.activityName : null;
    return { kind: "app", packageName: value.packageName, activityName: activity };
  }
  return null;
}

const keyOf = (entry) => (!entry ? null : entry.kind === "app" ? `app:${entry.packageName}` : `builtin:${entry.id}`);

function dedupe(pins) {
  const seen = new Set();
  return pins.map((entry) => {
    const key = keyOf(entry);
    if (!key || seen.has(key)) return null;
    seen.add(key); return entry;
  });
}

export function parsePins(raw) {
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !Array.isArray(raw.pins) || raw.pins.length !== PIN_SLOT_COUNT) return null;
  return dedupe(raw.pins.map(normalizeEntry));
}

export function entryForApp(app) {
  if (!app) return null;
  if (app.action === "default-phone" || app.id === "default-phone" || app.id === "phone") return { kind: "builtin", id: "phone" };
  if (app.action === "default-messages" || app.id === "messages") return { kind: "builtin", id: "messages" };
  if (app.action === "built-in-camera" || app.id === "built-in-camera" || app.id === "camera") return { kind: "builtin", id: "camera" };
  return normalizeEntry({ kind: "app", packageName: app.packageName, activityName: app.activityName });
}

// Slots 0, 1 and 4 are always the builtins: they open whichever Phone/Messages/Camera app is saved in Settings,
// so a later change of that preference keeps working. Only AI and Maps are concrete app pins.
export function defaultPins({ ai, maps } = {}) {
  return dedupe([
    { kind: "builtin", id: "phone" },
    { kind: "builtin", id: "messages" },
    ai ? entryForApp(ai) : null,
    maps ? entryForApp(maps) : null,
    { kind: "builtin", id: "camera" },
  ]);
}

const validSlot = (slot) => Number.isInteger(slot) && slot >= 0 && slot < PIN_SLOT_COUNT;

export function pinApp(pins, slot, entry) {
  const current = Array.isArray(pins) && pins.length === PIN_SLOT_COUNT ? pins : EMPTY;
  if (!validSlot(slot)) return current;
  const next = entry === null ? null : normalizeEntry(entry);
  if (entry !== null && !next) return current;
  const key = keyOf(next);
  return current.map((existing, index) => (index === slot ? next : key && keyOf(existing) === key ? null : existing));
}

export const clearSlot = (pins, slot) => pinApp(pins, slot, null);

export const isGameApp = (app, mandatoryIds = []) =>
  Boolean(app) && ((app.categoryGroup === "games" || app.categoryGroup === "game") || (Boolean(app.packageName) && mandatoryIds.includes(app.packageName)));

export function resolvePins(pins, apps, { mandatoryIds = [], isBlocked = () => false } = {}) {
  const list = Array.isArray(apps) ? apps : [];
  const source = Array.isArray(pins) && pins.length === PIN_SLOT_COUNT ? pins : EMPTY;
  return source.map((entry, slot) => {
    if (!entry) return { slot, state: "empty", entry: null, app: null };
    if (entry.kind === "builtin") return { slot, state: "builtin", entry, app: null };
    const found = list.find((a) => a.packageName === entry.packageName && (!entry.activityName || a.activityName === entry.activityName))
      || list.find((a) => a.packageName === entry.packageName);
    if (!found || isGameApp(found, mandatoryIds) || isBlocked(found)) return { slot, state: "empty", entry, app: null };
    return { slot, state: "app", entry, app: found };
  });
}

export function pinPickerApps(apps, { mandatoryIds = [], ownPackage = "" } = {}) {
  const seen = new Set();
  return (Array.isArray(apps) ? apps : [])
    .filter((a) => a?.packageName && a.packageName !== ownPackage && !isGameApp(a, mandatoryIds))
    .filter((a) => (seen.has(a.packageName) ? false : (seen.add(a.packageName), true)))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }));
}
