import fs from "fs";
import path from "path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import NokiaFrame from "./NokiaFrame";

global.IS_REACT_ACT_ENVIRONMENT = true;

describe("Android system Back never restarts the launcher", () => {
  test("a native back request is delivered once as the launcher's BACK key, to the latest handler only", async () => {
    const container = document.createElement("div"); document.body.appendChild(container);
    const root = createRoot(container); const first = jest.fn(), second = jest.fn();
    await act(async () => root.render(<NokiaFrame onKeypadPress={first}><div /></NokiaFrame>));
    await act(async () => root.render(<NokiaFrame onKeypadPress={second}><div /></NokiaFrame>));
    act(() => { window.dispatchEvent(new Event("nokia-back-request")); });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith("BACK");
    act(() => root.unmount());
    window.dispatchEvent(new Event("nokia-back-request"));
    expect(second).toHaveBeenCalledTimes(1);
    container.remove();
  });

  test("MainActivity consumes Back and forwards it instead of finishing the Home Activity", () => {
    const java = fs.readFileSync(path.join(__dirname, "../../android/app/src/main/java/com/nokialauncher/MainActivity.java"), "utf8");
    expect(java).toMatch(/super\.onCreate\(savedInstanceState\);\s*installSystemBackHandler\(\);/);
    expect(java).toMatch(/getOnBackPressedDispatcher\(\)\.addCallback\(this, new androidx\.activity\.OnBackPressedCallback\(true\)/);
    expect(java).toContain("window.dispatchEvent(new Event('nokia-back-request'));");
    const handler = java.slice(java.indexOf("private void dispatchBackRequest()"), java.indexOf("private void dispatchHomeRequest()"));
    expect(handler).not.toMatch(/finish\w*\(|moveTaskToBack|super\.onBackPressed/);
  });
});
