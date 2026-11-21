import { act } from "react";
import { createRoot } from "react-dom/client";
import Keypad from "./Keypad";
global.IS_REACT_ACT_ENVIRONMENT = true;

const down = (el) => act(() => el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
const up = (el) => act(() => { el.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); el.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, detail: 1 })); });
let c, root, keys;
const render = (speedDialEnabled) => act(() => root.render(<Keypad variant="launcher" onKeypadPress={(k) => keys.push(k)} speedDialEnabled={speedDialEnabled} />));
const key = (n) => c.querySelector(`[data-testid="keypad-btn-${n}"]`);
beforeEach(() => { jest.useFakeTimers(); c = document.createElement("div"); root = createRoot(c); keys = []; });
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

test("on Home, holding 1-9 emits a speed dial intent; a short press still types the digit once", () => {
  render(true);
  for (const n of ["1", "5", "9"]) {
    keys.length = 0;
    down(key(n)); act(() => jest.advanceTimersByTime(400)); up(key(n));
    expect(keys).toEqual([`SPEED_DIAL_${n}`]);
    keys.length = 0;
    down(key(n)); act(() => jest.advanceTimersByTime(80)); up(key(n));
    expect(keys).toEqual([n]);
  }
});

test("outside resting Home the digits stay instant and holding them never speed dials", () => {
  render(false);
  down(key("5"));
  expect(keys).toEqual(["5"]);
  act(() => jest.advanceTimersByTime(800)); up(key("5"));
  expect(keys).toEqual(["5"]);
});

test("a pointer cancel (the system took the gesture) fires neither the hold nor the digit", () => {
  render(true);
  down(key("5"));
  act(() => key("5").dispatchEvent(new MouseEvent("pointercancel", { bubbles: true })));
  act(() => jest.advanceTimersByTime(800));
  expect(keys).toEqual([]);
});

test("Home leaves mid-hold: the pending hold is dropped and its trailing click types nothing", () => {
  render(true);
  down(key("5"));
  render(false);
  act(() => jest.advanceTimersByTime(800)); up(key("5"));
  expect(keys).toEqual([]);
});

test("a hold that already fired and then disables speed dial leaves no trailing digit", () => {
  render(true);
  down(key("7")); act(() => jest.advanceTimersByTime(400));
  expect(keys).toEqual(["SPEED_DIAL_7"]);
  render(false);
  up(key("7"));
  expect(keys).toEqual(["SPEED_DIAL_7"]);
});
