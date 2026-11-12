import fs from "fs";
import path from "path";
const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

test("cold Home attaches a focusable native window before asynchronous WebView startup", () => {
  const source = read("android/app/src/main/java/com/nokialauncher/MainActivity.java");
  expect(source.includes("WebViewCompat.startUpWebView(")).toBe(true);
  expect(source.includes("protected void load()")).toBe(true);
  expect(source.includes("public void setContentView(int layoutResID)")).toBe(true);
  expect(source.includes("placeholder.setFocusableInTouchMode(true)")).toBe(true);
  expect(source.includes("WebViewOutcomeReceiver<WebViewStartUpResult, WebViewStartupException>")).toBe(true);
  expect(source.includes("if (isFinishing() || isDestroyed() || shellReadiness.isRecovery()) return;")).toBe(true);
});
