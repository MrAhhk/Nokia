import { act } from "react";
import { createRoot } from "react-dom/client";
import Keypad from "./Keypad";
global.IS_REACT_ACT_ENVIRONMENT = true;

const press = (el, ms) => { act(() => el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }))); act(() => jest.advanceTimersByTime(ms)); act(() => { el.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); el.click(); }); };

test.each([[true, ["LONG_SELECT"], ["SELECT"]], [false, ["SELECT"], ["SELECT"]]])("holdSelectEnabled=%s", (enabled, longResult, shortResult) => {
  jest.useFakeTimers();
  const c = document.createElement("div"); const root = createRoot(c); const keys = [];
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={(k) => keys.push(k)} holdSelectEnabled={enabled} />));
  const select = c.querySelector('[data-testid="keypad-btn-select"]');
  press(select, 400); expect(keys).toEqual(longResult);
  keys.length = 0; press(select, 50); expect(keys).toEqual(shortResult);
  act(() => root.unmount()); jest.useRealTimers();
});

test("LONG_SELECT already emitted, then holdSelectEnabled turns off mid-hold: the trailing click emits no SELECT", () => {
  jest.useFakeTimers();
  const c = document.createElement("div"); const root = createRoot(c); const keys = [];
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={(k) => keys.push(k)} holdSelectEnabled={true} />));
  const select = c.querySelector('[data-testid="keypad-btn-select"]');
  act(() => select.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
  act(() => jest.advanceTimersByTime(360));
  expect(keys).toEqual(["LONG_SELECT"]);
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={(k) => keys.push(k)} holdSelectEnabled={false} />));
  act(() => { select.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })); select.click(); });
  expect(keys).toEqual(["LONG_SELECT"]);
  act(() => root.unmount()); jest.useRealTimers();
});
