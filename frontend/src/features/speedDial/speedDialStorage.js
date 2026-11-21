import { parseAssignments } from "./speedDialState";

export const SPEED_DIAL_KEY = "nokia-launcher.speed-dial.v1";

/** Saved assignments, or {} when nothing usable is stored. Local only; never throws. */
export function loadSpeedDial(storage) {
  try {
    const raw = storage?.getItem(SPEED_DIAL_KEY);
    return raw ? parseAssignments(JSON.parse(raw)?.assignments) : {};
  } catch { return {}; }
}

/** Returns false when storage is unavailable; the caller keeps the in-memory value. */
export function saveSpeedDial(storage, assignments) {
  if (!storage) return false;
  try {
    storage.setItem(SPEED_DIAL_KEY, JSON.stringify({ version: 1, assignments: parseAssignments(assignments) }));
    return true;
  } catch { return false; }
}
