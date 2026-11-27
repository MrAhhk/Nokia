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

test("streamlined 2-step flow: asks how it feels, then shows Rate in 5 seconds first for positive responses", () => {
  render();
  expect(step()).toBe("feel");
  expect(container.textContent).toContain("How's Nokia Launcher feeling so far?");
  expect(choices()).toEqual(["Calmer & focused", "About the same", "Needs work"]);
  pick("Calmer & focused");
  expect(step()).toBe("result");
  expect(container.querySelector("[data-check-in-tone]").dataset.checkInTone).toBe("positive");
  expect(container.textContent).toContain("Glad it feels calmer.");
  expect(container.textContent).toContain("A quick 5-second rating right here helps more people find a calmer phone.");
  expect(choices()).toEqual(["★ Rate in 5 seconds", "Share with a friend", "Suggest a feature"]);
  expect(container.textContent).toContain("One reminder at most. Then never again.");
});

test("an honest 'Needs work' leads with Suggest, while keeping Rate and Share available", () => {
  render(); pick("Needs work");
  expect(container.querySelector("[data-check-in-tone]").dataset.checkInTone).toBe("other");
  expect(container.textContent).toContain("Thanks for being honest.");
  expect(container.textContent).toContain("Tell us what's getting in the way — we read every idea and fix fast.");
  expect(choices()).toEqual(["Suggest a fix or feature", "Rate on Google Play", "Share with a friend"]);
});

test("tapping Rate invokes openAppReview and auto-closes on success; a failure shows inline note and keeps open", async () => {
  const review = jest.spyOn(api, "openAppReview").mockResolvedValue({ mode: "in_app" });
  const share = jest.spyOn(api, "shareLauncherApp").mockResolvedValue(undefined);
  const web = jest.spyOn(api, "openWebUrl").mockRejectedValue(new Error("no browser"));
  render(); pick("Calmer & focused");
  await act(async () => pick("Share with a friend")); expect(share).toHaveBeenLastCalledWith("friend");
  await act(async () => pick("Suggest a feature")); expect(web).toHaveBeenCalledWith("https://insigh.to/b/nokia-launcher");
  expect(container.textContent).toContain("Couldn't open that right now.");
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => pick("★ Rate in 5 seconds"));
  expect(review).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("keypad: Down moves focus, Centre selects, Back closes", () => {
  render();
  act(() => ref.current.handleKey("DOWN"));
  act(() => ref.current.handleKey("SELECT"));
  expect(step()).toBe("result");
  act(() => ref.current.handleKey("BACK"));
  expect(onClose).toHaveBeenCalled();
});

test("footer is honest about the single reminder; the final showing says it is the last time", () => {
  render();
  expect(container.textContent).toContain("One reminder at most. Then never again.");
  act(() => root.render(<WeekCheckIn ref={ref} onClose={onClose} final />));
  expect(container.textContent).toContain("Last time — we won't ask again.");
});

test("answering step 1 alone is not engagement; tapping an action is", async () => {
  const onEngaged = jest.fn();
  jest.spyOn(api, "shareLauncherApp").mockResolvedValue(undefined);
  act(() => root.render(<WeekCheckIn ref={ref} onClose={onClose} onEngaged={onEngaged} />));
  pick("Calmer & focused");
  expect(onEngaged).not.toHaveBeenCalled();
  await act(async () => pick("Share with a friend"));
  expect(onEngaged).toHaveBeenCalledTimes(1);
});
