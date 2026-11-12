import { HOME_PINS_KEY, loadPins, savePins } from "./homePinsStorage";

const memory = () => { const map = new Map(); return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) }; };
const PINS = [{ kind: "builtin", id: "phone" }, null, null, null, null];

test("absent key means no saved pins (use defaults)", () => { expect(loadPins(memory())).toBeNull(); });
test("round trip under the versioned key", () => {
  const s = memory();
  expect(savePins(s, PINS)).toBe(true);
  expect(JSON.parse(s.getItem(HOME_PINS_KEY))).toEqual({ version: 1, pins: PINS });
  expect(loadPins(s)).toEqual(PINS);
});
test("corrupt JSON, a throwing storage or no storage never throw", () => {
  const s = memory(); s.setItem(HOME_PINS_KEY, "{oops");
  expect(loadPins(s)).toBeNull();
  const broken = { getItem: () => { throw Error("x"); }, setItem: () => { throw Error("x"); } };
  expect(loadPins(broken)).toBeNull();
  expect(savePins(broken, PINS)).toBe(false);
  expect(loadPins(null)).toBeNull();
  expect(savePins(null, PINS)).toBe(false);
});
