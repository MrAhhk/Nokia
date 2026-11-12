import { parsePins } from "./homePinsState";

export const HOME_PINS_KEY = "nokia-launcher.home-pins.v1";

/** Saved pins, or null when nothing usable is stored (callers then use the defaults). Never throws. */
export function loadPins(storage) {
  try {
    const raw = storage?.getItem(HOME_PINS_KEY);
    return raw ? parsePins(JSON.parse(raw)) : null;
  } catch { return null; }
}

/** Writes all five entries. Returns false when storage is unavailable; Home keeps the in-memory value. */
export function savePins(storage, pins) {
  if (!storage) return false;
  try { storage.setItem(HOME_PINS_KEY, JSON.stringify({ version: 1, pins })); return true; }
  catch { return false; }
}
