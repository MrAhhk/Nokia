import fs from "fs";
import path from "path";

const native = (file) => fs.readFileSync(path.resolve(__dirname, "../android/app/src/main/java/com/nokialauncher", file), "utf8");

test("audio-service construction cannot hold the plugin monitor needed by Activity destroy", () => {
  const plugin = native("LauncherAppsPlugin.java");
  expect(plugin).not.toContain("synchronized ToneGenerator getToneGenerator");
  expect(plugin).not.toContain("synchronized void releaseToneGenerator");
  expect(plugin).toContain("keypadAudio.close()");
});

test("IME input and lifecycle never construct or release audio tracks on main", () => {
  const ime = native("NokiaIME.java");
  expect(ime).not.toContain("new ToneGenerator(");
  expect(ime).toContain("keypadAudio.play(");
  expect(ime).toContain("keypadAudio.close()");
});
