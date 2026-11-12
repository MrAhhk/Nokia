import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import WeekCheckIn from "./WeekCheckIn";
import * as api from "@/lib/launcherApps";
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, container, onClose, ref;
beforeEach(() => { container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); onClose = jest.fn(); ref = createRef(); });
afterEach(() => { act(() => root.unmount()); container.remove(); jest.restoreAllMocks(); });
const render = () => act(() => root.render(<WeekCheckIn ref={ref} onClose={onClose} />));
const step = () => container.querySelector("[data-check-in-step]").dataset.checkInStep;
const choices = () => [...container.querySelectorAll("[data-check-in-choice]")].map((b) => b.textContent);
const pick = (label) => act(() => [...container.querySelectorAll("[data-check-in-choice]")].find((b) => b.textContent === label).click());

test("asks how the week went, then screen time, then shows the positive actions with Rate first", () => {
  render();
  expect(step()).toBe("feel");
  expect(container.textContent).toContain("How's your first week with Nokia?");
  expect(choices()).toEqual(["Calmer", "About the same", "Not great"]);
  pick("Calmer");
  expect(step()).toBe("screen");
  expect(container.textContent).toContain("Has your screen time gone down?");
  expect(choices()).toEqual(["Yes", "A little", "Not yet"]);
  pick("Yes");
  expect(step()).toBe("result");
  expect(container.querySelector("[data-check-in-tone]").dataset.checkInTone).toBe("positive");
  expect(container.textContent).toContain("A calmer week. Well done.");
  expect(container.textContent).toContain("A 5-second rating helps more people get their time back.");
  expect(choices()).toEqual(["★ Rate on Google Play", "Share with a friend", "Post on social", "Suggest a feature"]);
  expect(container.textContent).toContain("One reminder at most. Then never again.");
});

test("an honest 'not yet' leads with Suggest, but Rate and Share stay available", () => {
  render(); pick("About the same"); pick("Not yet");
  expect(container.querySelector("[data-check-in-tone]").dataset.checkInTone).toBe("other");
  expect(container.textContent).toContain("Thanks for being honest.");
  expect(container.textContent).toContain("Tell us what would help — we read every idea.");
  expect(choices()).toEqual(["Suggest a feature", "Rate on Google Play", "Share with a friend"]);
});

test("actions call the right bridges; a failure shows an inline line and keeps the popup open", async () => {
  const review = jest.spyOn(api, "openAppReview").mockResolvedValue(undefined);
  const share = jest.spyOn(api, "shareLauncherApp").mockResolvedValue(undefined);
  const web = jest.spyOn(api, "openWebUrl").mockRejectedValue(new Error("no browser"));
  render(); pick("Calmer"); pick("A little");
  await act(async () => pick("★ Rate on Google Play")); expect(review).toHaveBeenCalled();
  await act(async () => pick("Share with a friend")); expect(share).toHaveBeenLastCalledWith("friend");
  await act(async () => pick("Post on social")); expect(share).toHaveBeenLastCalledWith("social");
  await act(async () => pick("Suggest a feature")); expect(web).toHaveBeenCalledWith("https://insigh.to/b/nokia-launcher");
  expect(container.textContent).toContain("Couldn't open that right now.");
  expect(onClose).not.toHaveBeenCalled();
});

test("keypad: Down moves focus, Centre selects, Back closes", () => {
  render();
  act(() => ref.current.handleKey("DOWN"));
  act(() => ref.current.handleKey("SELECT"));
  expect(step()).toBe("screen");
  act(() => ref.current.handleKey("BACK"));
  expect(onClose).toHaveBeenCalled();
});

test("footer is honest about the single reminder; the final showing says it is the last time", () => {
  render();
  expect(container.textContent).toContain("One reminder at most. Then never again.");
  act(() => root.render(<WeekCheckIn ref={ref} onClose={onClose} final />));
  expect(container.textContent).toContain("Last time — we won't ask again.");
});

test("answering the questions alone is not engagement; tapping an action is", async () => {
  const onEngaged = jest.fn();
  jest.spyOn(api, "shareLauncherApp").mockResolvedValue(undefined);
  act(() => root.render(<WeekCheckIn ref={ref} onClose={onClose} onEngaged={onEngaged} />));
  pick("Calmer"); pick("Yes");
  expect(onEngaged).not.toHaveBeenCalled();
  await act(async () => pick("Share with a friend"));
  expect(onEngaged).toHaveBeenCalledTimes(1);
});
