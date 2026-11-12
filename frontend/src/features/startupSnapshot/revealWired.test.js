// Regression: the launcher entry must ask native to remove the cold-start Home picture once Home is painted.
// Without this call native waits its 5 s backstop, and the user sees a frozen picture over a live app (taps look dead).
import fs from "fs";
import path from "path";

test("src/index.js wires revealWhenPainted for the launcher document (not the IME keyboard)", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../index.js"), "utf8");
  expect(source).toMatch(/import revealWhenPainted from "@\/features\/startupSnapshot\/revealWhenPainted";/);
  expect(source).toMatch(/get\("view"\) !== "keyboard"\) revealWhenPainted\(\);/);
});
