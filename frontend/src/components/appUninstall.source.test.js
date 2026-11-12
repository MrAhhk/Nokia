import fs from "fs";
import path from "path";
const read = (p) => fs.readFileSync(path.join(__dirname, "../../android/app/src/main", p), "utf8");

test("Delete starts Android's uninstall for the package, with the settings page only as a fallback", () => {
  const java = read("java/com/nokialauncher/LauncherAppsPlugin.java");
  const method = java.slice(java.indexOf("public void openAppRemovalSettings("), java.indexOf("private void paidLaunchApp("));
  expect(method).toContain("Intent.ACTION_DELETE");
  expect(method).toContain('Uri.fromParts("package", packageName, null)');
  expect(method.indexOf("Intent.ACTION_DELETE")).toBeLessThan(method.indexOf("ACTION_APPLICATION_DETAILS_SETTINGS"));
  expect(method).toContain('withPaidCommand(call, "openAppRemovalSettings"');
  expect(method).not.toMatch(/PackageInstaller|DevicePolicyManager/);
});
test("installed apps report whether Android lets the user remove them", () => {
  const java = read("java/com/nokialauncher/LauncherAppsPlugin.java");
  expect(java).toMatch(/app\.put\("removable", /);
});
test("the manifest declares REQUEST_DELETE_PACKAGES and still no device admin", () => {
  const manifest = read("AndroidManifest.xml");
  expect(manifest).toContain('android.permission.REQUEST_DELETE_PACKAGES');
  expect(manifest).not.toContain("BIND_DEVICE_ADMIN");
});
test("the manifest lets the launcher see Android's package uninstaller (Android 11+ package visibility)", () => {
  const manifest = read("AndroidManifest.xml");
  const queries = manifest.slice(manifest.indexOf("<queries>"), manifest.indexOf("</queries>"));
  expect(queries).toMatch(/<intent>\s*<action android:name="android\.intent\.action\.DELETE"\s*\/>\s*<data android:scheme="package"\s*\/>\s*<\/intent>/);
});
test("uninstall start is not gated on resolveActivity and falls back to settings when it cannot start", () => {
  const java = read("java/com/nokialauncher/LauncherAppsPlugin.java");
  const method = java.slice(java.indexOf("public void openAppRemovalSettings("), java.indexOf("private void paidLaunchApp("));
  const construct = method.indexOf("new Intent(Intent.ACTION_DELETE");
  const start = method.indexOf("startActivity(uninstall)");
  expect(construct).toBeGreaterThan(-1);
  expect(start).toBeGreaterThan(construct);
  expect(method.slice(construct, start)).not.toContain("resolveActivity");
  const caught = method.indexOf("ActivityNotFoundException");
  expect(caught).toBeGreaterThan(start);
  expect(caught).toBeLessThan(method.indexOf("startActivity(details)"));
  expect(method).toContain("SecurityException");
});
