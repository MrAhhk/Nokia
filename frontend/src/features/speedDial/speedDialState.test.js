import { SPEED_DIAL_KEYS, assignContact, assignableContacts, parseAssignments, removeAssignment, resolveSpeedDial } from "./speedDialState";
import { SPEED_DIAL_KEY, loadSpeedDial, saveSpeedDial } from "./speedDialStorage";
import { parseSpeedDialIntent, speedDialIntent } from "@/domain/keyGrammar";

const jane = { id: "7", name: "Jane Doe", number: "+1 555 0100" };

test("keys 2-9 are assignable; 1 is voicemail and never stores a contact", () => {
  expect(SPEED_DIAL_KEYS).toEqual(["2", "3", "4", "5", "6", "7", "8", "9"]);
  expect(assignContact({}, "1", jane)).toEqual({});
  expect(assignContact({}, "0", jane)).toEqual({});
  expect(resolveSpeedDial({ 1: jane }, "1")).toEqual({ type: "voicemail" });
});

test("assign, change and remove a key; contacts without a number are refused", () => {
  const one = assignContact({}, "5", jane);
  expect(one).toEqual({ 5: { name: "Jane Doe", number: "+1 555 0100" } });
  expect(resolveSpeedDial(one, "5")).toEqual({ type: "call", contact: { name: "Jane Doe", number: "+1 555 0100" } });
  const changed = assignContact(one, "5", { name: "Sam", number: "555 0199" });
  expect(changed[5].name).toBe("Sam");
  expect(assignContact(changed, "6", { name: "No Number", number: " " })).toBe(changed);
  expect(removeAssignment(changed, "5")).toEqual({});
  expect(resolveSpeedDial({}, "5")).toEqual({ type: "unassigned", key: "5" });
  expect(resolveSpeedDial({}, "*")).toBeNull();
});

test("parsing drops unknown keys and broken entries; only contacts with a number can be picked", () => {
  expect(parseAssignments({ 1: jane, 2: jane, 10: jane, 3: { name: "x" }, 4: "junk" })).toEqual({ 2: { name: "Jane Doe", number: "+1 555 0100" } });
  expect(parseAssignments(null)).toEqual({});
  expect(parseAssignments([jane])).toEqual({});
  expect(assignableContacts([jane, { name: "Empty" }, null])).toHaveLength(1);
  expect(assignContact({}, "2", { number: "555 0123" })[2].name).toBe("555 0123");
});

test("storage round-trips locally and fails closed on corrupt or unavailable storage", () => {
  localStorage.clear();
  expect(loadSpeedDial(localStorage)).toEqual({});
  expect(saveSpeedDial(localStorage, { 9: jane })).toBe(true);
  expect(loadSpeedDial(localStorage)).toEqual({ 9: { name: "Jane Doe", number: "+1 555 0100" } });
  localStorage.setItem(SPEED_DIAL_KEY, "{corrupt");
  expect(loadSpeedDial(localStorage)).toEqual({});
  expect(saveSpeedDial(null, {})).toBe(false);
  expect(saveSpeedDial({ setItem: () => { throw new Error("quota"); } }, {})).toBe(false);
});

test("hold intents carry the digit and nothing else", () => {
  expect(speedDialIntent("5")).toBe("SPEED_DIAL_5");
  expect(parseSpeedDialIntent("SPEED_DIAL_5")).toBe("5");
  expect(parseSpeedDialIntent("SPEED_DIAL_0")).toBeNull();
  expect(parseSpeedDialIntent("5")).toBeNull();
});

test("searchContacts ranks name start, word start, contains, then number; folds accents", () => {
  const { searchContacts } = require("./speedDialState");
  const list = [{ name: "Mẹ", number: "0979" }, { name: "Anh Minh", number: "1" }, { name: "Emma", number: "2" }, { name: "Zed", number: "555 0101" }];
  expect(searchContacts(list, "m").map((c) => c.name)).toEqual(["Mẹ", "Anh Minh", "Emma"]);
  expect(searchContacts(list, "0101").map((c) => c.name)).toEqual(["Zed"]);
  expect(searchContacts(list, "")).toBe(list);
});
