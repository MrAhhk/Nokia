/**
 * Speed dial rules. Pure: callers pass the assignments they hold; nothing here
 * reads storage, React or native bridges.
 *
 * Assignments map a key ("2"–"9") to the contact chosen for it:
 *   { "5": { name: "Jane Doe", number: "+1 555 0100" } }
 * Key "1" is reserved for voicemail and never stores a contact.
 */

export const VOICEMAIL_KEY = "1";
export const SPEED_DIAL_KEYS = Object.freeze(["2", "3", "4", "5", "6", "7", "8", "9"]);

const isAssignableKey = (key) => SPEED_DIAL_KEYS.includes(String(key));

const cleanContact = (contact) => {
  const number = typeof contact?.number === "string" ? contact.number.trim() : "";
  if (!number) return null;
  const name = typeof contact?.name === "string" && contact.name.trim() ? contact.name.trim() : number;
  return { name, number };
};

/** Drops unknown keys and unusable entries. Never throws; unusable input yields {}. */
export function parseAssignments(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const result = {};
  for (const key of SPEED_DIAL_KEYS) {
    const contact = cleanContact(source[key]);
    if (contact) result[key] = contact;
  }
  return result;
}

/** Returns new assignments with `contact` on `key`, or the same object when the request is unusable. */
export function assignContact(assignments, key, contact) {
  const cleaned = cleanContact(contact);
  if (!isAssignableKey(key) || !cleaned) return assignments;
  return { ...parseAssignments(assignments), [String(key)]: cleaned };
}

export function removeAssignment(assignments, key) {
  if (!assignments?.[key]) return assignments;
  const next = { ...assignments };
  delete next[key];
  return next;
}

/**
 * What holding `key` on Home should do.
 *   { type: "voicemail" } | { type: "call", contact } | { type: "unassigned", key } | null
 */
export function resolveSpeedDial(assignments, key) {
  const digit = String(key);
  if (digit === VOICEMAIL_KEY) return { type: "voicemail" };
  if (!isAssignableKey(digit)) return null;
  const contact = cleanContact(assignments?.[digit]);
  return contact ? { type: "call", contact } : { type: "unassigned", key: digit };
}

/** Contacts that can be assigned (they carry a number), in their given order. */
export const assignableContacts = (contacts) =>
  (Array.isArray(contacts) ? contacts : [])
    .map((contact) => (cleanContact(contact) ? { ...contact, ...cleanContact(contact) } : null))
    .filter(Boolean);
