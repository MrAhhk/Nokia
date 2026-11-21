import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import SpeedDialFeature from "./SpeedDialFeature";
global.IS_REACT_ACT_ENVIRONMENT = true;

const CONTACTS = [{ id: "1", name: "Alex Moore", number: "555 0101" }, { id: "2", name: "No Number" }, { id: "3", name: "Jane Doe", number: "+1 555 0100" }];
let root, container, ref, props;
const render = (extra = {}) => act(async () => root.render(<SpeedDialFeature ref={ref} {...props} {...extra} />));
const key = (k) => act(async () => { ref.current.handleKey(k); });
const mode = () => container.querySelector('[data-testid="screen-speed-dial"]').dataset.mode;
beforeEach(() => {
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); ref = createRef();
  props = { assignments: {}, loadContacts: jest.fn().mockResolvedValue(CONTACTS), onAssign: jest.fn(() => true), onRemove: jest.fn(() => true), onExit: jest.fn() };
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

test("Settings lists keys 2-9 with their contact or (empty)", async () => {
  await render({ assignments: { 3: { name: "Jane Doe", number: "1" } } });
  const rows = [...container.querySelectorAll('[data-testid^="speed-dial-row-"]')].map((r) => r.textContent);
  expect(rows).toEqual(["2(empty)", "3Jane Doe", "4(empty)", "5(empty)", "6(empty)", "7(empty)", "8(empty)", "9(empty)"]);
});

test("an empty key opens the contact picker; only contacts with numbers appear; Select assigns", async () => {
  await render();
  await key("DOWN"); await key("SELECT");
  expect(mode()).toBe("picker");
  expect(container.textContent).toContain("Assign to 3");
  expect([...container.querySelectorAll('[data-testid="speed-dial-contact"]')].map((r) => r.textContent)).toEqual(["Alex Moore", "Jane Doe"]);
  await key("DOWN"); await key("SELECT");
  expect(props.onAssign).toHaveBeenCalledWith("3", expect.objectContaining({ name: "Jane Doe", number: "+1 555 0100" }));
  expect(mode()).toBe("list");
});

test("an assigned key offers Change and Remove; a digit jumps straight to its key", async () => {
  await render({ assignments: { 5: { name: "Jane Doe", number: "1" } } });
  await key("5");
  expect(mode()).toBe("actions");
  await key("SELECT");
  expect(mode()).toBe("picker");
  await key("BACK");
  await key("5"); await key("DOWN"); await key("SELECT");
  expect(props.onRemove).toHaveBeenCalledWith("5");
  expect(container.querySelector("[role=status]").textContent).toBe("Key 5 cleared.");
});

test("storage failure is said plainly instead of claiming the key is saved", async () => {
  props.onAssign = jest.fn(() => false);
  await render();
  await key("SELECT"); await key("SELECT");
  expect(container.querySelector("[role=status]").textContent).toContain("Storage is unavailable");
});

test("Home prompt for an empty key: Back leaves without assigning; Assign picks and returns Home", async () => {
  await render({ promptKey: "6" });
  expect(mode()).toBe("prompt");
  expect(container.textContent).toContain("No contact on key 6.");
  await key("BACK");
  expect(props.onExit).toHaveBeenCalledTimes(1);
  expect(props.onAssign).not.toHaveBeenCalled();
  await key("SELECT"); await key("SELECT");
  expect(props.onAssign).toHaveBeenCalledWith("6", expect.objectContaining({ name: "Alex Moore" }));
  expect(props.onExit).toHaveBeenCalledTimes(2);
});

test("no contacts with a number: the picker says so and Select does nothing", async () => {
  props.loadContacts = jest.fn().mockResolvedValue([{ name: "No Number" }]);
  await render();
  await key("SELECT");
  expect(container.textContent).toContain("No contacts with a phone number.");
  await key("SELECT");
  expect(props.onAssign).not.toHaveBeenCalled();
});

test("the picker is A-Z, keypad multi-tap searches it, and Delete erases the search before leaving", async () => {
  jest.useFakeTimers();
  props.loadContacts.mockResolvedValue([...CONTACTS, { id: "4", name: "Bob Stone", number: "555 0102" }]);
  await render();
  await key("SELECT");
  const names = () => [...container.querySelectorAll('[data-testid="speed-dial-contact"]')].map((r) => r.textContent);
  expect(names()).toEqual(["Alex Moore", "Bob Stone", "Jane Doe"]);
  await key("5"); // j
  expect(container.querySelector('[data-testid="speed-dial-search"]').textContent).toContain("j");
  expect(names()).toEqual(["Jane Doe"]);
  await act(async () => { jest.advanceTimersByTime(700); });
  await key("SELECT");
  expect(props.onAssign).toHaveBeenCalledWith("2", expect.objectContaining({ name: "Jane Doe" }));
  await key("SELECT"); // reopen key 2 picker (now Change/Remove? no: key 2 still empty in props)
  await key("2"); await key("2"); // b
  expect(names()).toEqual(["Bob Stone"]);
  await key("DELETE");
  expect(mode()).toBe("picker");
  expect(names()).toHaveLength(3);
  await key("DELETE");
  expect(mode()).toBe("list");
  jest.useRealTimers();
});
