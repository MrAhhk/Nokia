import { renderToStaticMarkup } from "react-dom/server";
import React, { act, createRef, useState } from "react";
import { createRoot } from "react-dom/client";
import BrowserFeature from "./BrowserFeature";
import * as browser from "../../lib/launcherApps";

global.IS_REACT_ACT_ENVIRONMENT = true;

test("renders a full mini-screen surface for the built-in browser", () => {
  const markup = renderToStaticMarkup(
    <BrowserFeature initialUrl="https://www.google.com" onExit={() => {}} />
  );

  expect(markup).toContain('data-testid="screen-browser"');
  expect(markup).toContain('aria-label="Built-in browser surface"');
  expect(markup).not.toContain("iframe");
});

test("END shows Home while native browser teardown is still pending", async () => {
  const never = new Promise(() => {});
  const stop = jest.spyOn(browser, "stopBuiltInBrowser").mockReturnValue(never);
  jest.spyOn(browser, "startBuiltInBrowser").mockResolvedValue({ native: true });
  jest.spyOn(browser, "addBrowserStateListener").mockResolvedValue({ remove: jest.fn() });
  jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const ref = createRef();
  function Host() {
    const [home, setHome] = useState(false);
    return home ? <div data-testid="screen-home" /> :
      <BrowserFeature ref={ref} onExit={() => setHome(true)} />;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Host />));
    act(() => ref.current.handleKey("END"));
    expect(container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="screen-browser"]')).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    jest.restoreAllMocks();
  }
});


const browserHarness = () => {
  const frames = [];
  jest.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.push(callback); return frames.length; });
  jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  jest.spyOn(browser, "stopBuiltInBrowser").mockResolvedValue({ stopped: true });
  const control = jest.spyOn(browser, "controlBuiltInBrowser").mockResolvedValue({ handled: true });
  jest.spyOn(browser, "addBrowserStateListener").mockResolvedValue({ remove: jest.fn() });
  const container = document.createElement("div");
  const root = createRoot(container);
  return { root, container, frames, control, cleanup: () => { act(() => root.unmount()); jest.restoreAllMocks(); } };
};

test.each([
  new Error("dumb_mode_blocked"),
  { code: "dumb_mode_blocked", message: "Restriction active" },
])("blocked native start exits Home without an availability fallback: %p", async failure => {
  const h = browserHarness();
  jest.spyOn(browser, "startBuiltInBrowser").mockRejectedValue(failure);
  function Host() {
    const [home, setHome] = useState(false);
    return home ? <div data-testid="screen-home" /> : <BrowserFeature onExit={() => setHome(true)} />;
  }
  try {
    await act(async () => h.root.render(<Host />));
    await act(async () => h.frames[0]());
    expect(h.container.querySelector('[data-testid="screen-home"]')).not.toBeNull();
    expect(h.container.querySelector('.browser-native-slot__fallback')).toBeNull();
  } finally { h.cleanup(); }
});

test("a late blocked rejection from an old mount cannot exit the new browser", async () => {
  let rejectOld;
  const oldStart = new Promise((resolve, reject) => { rejectOld = reject; });
  const h = browserHarness();
  jest.spyOn(browser, "startBuiltInBrowser").mockReturnValueOnce(oldStart).mockResolvedValue({ native: true });
  const oldExit = jest.fn(), newExit = jest.fn();
  try {
    await act(async () => h.root.render(<BrowserFeature key="old" onExit={oldExit} />));
    await act(async () => { h.frames[0](); });
    await act(async () => h.root.render(<BrowserFeature key="new" onExit={newExit} />));
    await act(async () => h.frames[1]());
    await act(async () => rejectOld(new Error("dumb_mode_blocked")));
    expect(oldExit).not.toHaveBeenCalled();
    expect(newExit).not.toHaveBeenCalled();
    expect(h.container.querySelector('[data-testid="screen-browser"]')).not.toBeNull();
    expect(h.container.querySelector('.browser-native-slot__fallback')).toBeNull();
  } finally { h.cleanup(); }
});

test("a late successful start cannot open tabs after its browser mount is disposed", async () => {
  let finishOld;
  const oldStart = new Promise(resolve => { finishOld = resolve; });
  const h = browserHarness();
  jest.spyOn(browser, "startBuiltInBrowser").mockReturnValueOnce(oldStart).mockResolvedValue({ native: true });
  try {
    await act(async () => h.root.render(<BrowserFeature key="old" openTabs onExit={jest.fn()} />));
    await act(async () => { h.frames[0](); });
    await act(async () => h.root.render(<BrowserFeature key="new" onExit={jest.fn()} />));
    await act(async () => h.frames[1]());
    await act(async () => finishOld({ native: true }));
    expect(h.control).not.toHaveBeenCalled();
  } finally { h.cleanup(); }
});
