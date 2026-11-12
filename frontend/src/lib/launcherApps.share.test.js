import { shareLauncherApp, CHECK_IN_SHARE_TEXT, APP_STORE_URL } from "./launcherApps";

afterEach(() => { delete window.Capacitor; });
const withPlugin = (shareApp) => { window.Capacitor = { isNativePlatform: () => true, Plugins: { LauncherApps: { shareApp } } }; };

test("friend and social shares pass the human copy plus the store link to native", async () => {
  const shareApp = jest.fn().mockResolvedValue(undefined); withPlugin(shareApp);
  await shareLauncherApp("social");
  expect(shareApp).toHaveBeenCalledWith({ text: `${CHECK_IN_SHARE_TEXT.social}\n\n${APP_STORE_URL}` });
  await shareLauncherApp();
  expect(shareApp).toHaveBeenLastCalledWith({ text: `${CHECK_IN_SHARE_TEXT.friend}\n\n${APP_STORE_URL}` });
});

test("the copy is the owner-approved, human wording", () => {
  expect(CHECK_IN_SHARE_TEXT.friend).toBe("hey — I turned my phone into basically an old Nokia with this launcher. sounds silly but I've barely been scrolling this week. if you want to try it:");
  expect(CHECK_IN_SHARE_TEXT.social).toBe("a week ago I made my phone boring on purpose (it looks like an old Nokia now). didn't think it'd stick, but I pick it up way less. this is the one I use:");
});

test("native shares only the exact check-in copy (allowlist mirrors CHECK_IN_SHARE_TEXT)", () => {
  const fs = require("fs"); const path = require("path");
  const java = fs.readFileSync(path.join(__dirname, "../../android/app/src/main/java/com/nokialauncher/LauncherAppsPlugin.java"), "utf8");
  // Java source spells the blank line as the two-character escape \n\n before the shared store link.
  for (const copy of Object.values(CHECK_IN_SHARE_TEXT)) expect(java).toContain(`"${copy}\\n\\n" + STORE_LINK`);
  expect(java).toContain(`STORE_LINK = "${APP_STORE_URL}"`);
  expect(java).toMatch(/SHARE_FRIEND_TEXT\.equals\(requested\) \|\| SHARE_SOCIAL_TEXT\.equals\(requested\)/);
});
