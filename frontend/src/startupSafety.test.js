import fs from "fs";
import path from "path";

const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

test('launch themes do not restore a branded splash or a black fallback on API 28+', () => {
  const base = read('android/app/src/main/res/values/styles.xml');
  const cutout = read('android/app/src/main/res/values-v28/styles.xml');
  const modern = read('android/app/src/main/res/values-v31/styles.xml');
  expect(base).not.toContain('parent="Theme.SplashScreen"');
  expect(base).not.toContain('@drawable/splash');
  expect(cutout).toContain('name="android:windowBackground">@drawable/launcher_window_background');
  expect(modern).toContain('@drawable/launcher_start_icon_empty');
  expect(modern).not.toContain('windowSplashScreenBrandingImage');
});

test("startup policy returns prepared rights without revealing an intermediate loading screen", () => {
  const source = read("android/app/src/main/java/com/nokialauncher/MainActivity.java");
  const plugin = read("android/app/src/main/java/com/nokialauncher/LauncherAppsPlugin.java");
  const policy = plugin.match(/public void getBillingBootstrapPolicy\(PluginCall call\) \{([\s\S]*?)\n    \}/)?.[1];
  expect(policy).not.toContain('markPackagedShellVisible');
  expect(policy).toContain('runtime.snapshot()');
  expect(policy).toContain('BuildConfig.BILLING_ROLLOUT_ENABLED');
  expect(policy).not.toMatch(/\.start\(|\.configure\(/);
  expect(source).not.toContain('brand.setText');
  expect(source).toContain('.prepareLocal()');
  expect(source).not.toContain('startupCover');
  // Owner decision 2026-11-09: a native picture of the user's own resting skin (LCD blanked) may cover the window until
  // the page reports its first contentful paint. The visual-state wait is allowed only inside that handover; the old
  // branded cover and any other reveal wait stay forbidden.
  const reveal = source.match(/public void revealStartupSnapshot\(WebView webView\) \{([\s\S]*?)\r?\n    \}/)?.[1] || '';
  expect(reveal.match(/postVisualStateCallback/g) || []).toHaveLength(1);
  expect(reveal).toContain('postVisualStateCallback');
  expect(source).toContain('SNAPSHOT_MAX_MS');
  expect(reveal).not.toContain('postOnAnimation');
  // Recreated windows can retain focus without another focus callback. The bounded
  // top-resumed recovery may cross two frame boundaries; cold entry cannot wait here.
  const recovery = source.match(/public void onTopResumedActivityChanged\(boolean isTopResumedActivity\) \{([\s\S]*?)\r?\n    \}/)?.[1] || '';
  expect(recovery).toContain('recreated');
  expect(recovery).toContain('bridgeLoadPending');
  expect(recovery.match(/postOnAnimation/g)).toHaveLength(2);
  expect(source.match(/postOnAnimation/g)).toHaveLength(2);
  const consume = source.match(/private void startPendingBridge\(\) \{([\s\S]*?)\r?\n    \}/)?.[1] || '';
  expect(consume).toContain('!bridgeLoadPending || bridge != null || isFinishing() || isDestroyed()');
  expect(consume.indexOf('bridgeLoadPending = false')).toBeLessThan(consume.indexOf('startWebView()'));
});

test("native recovery exposes only user-triggered system escapes without a new Home host", () => {
  const source = read("android/app/src/main/java/com/nokialauncher/billing/BillingRecoveryView.java");
  for (const action of ["Intent.ACTION_DIAL", "Settings.ACTION_HOME_SETTINGS", "Settings.ACTION_SETTINGS", "Settings.ACTION_INPUT_METHOD_SETTINGS"]) {
    expect(source).toContain(`new Intent(${action}`);
  }
  expect(source.match(/new Intent\(/g)).toHaveLength(4);
  expect(source).toContain("button.setOnClickListener");
  expect(source).toContain("activity.startActivity(intent)");
  expect(source).toContain("ActivityNotFoundException | SecurityException");
  expect(source).not.toMatch(/WebView|BillingRuntime|Purchases|FLAG_ACTIVITY_NEW_TASK|ACTION_CALL|clearApplicationUserData|recreate\(/);
});

test("MainActivity owns one boot deadline and a terminal renderer fallback", () => {
  const source = read("android/app/src/main/java/com/nokialauncher/MainActivity.java");
  expect(source.match(/postDelayed\(bootDeadline/g)).toHaveLength(1);
  expect(source).toContain("BuildConfig.BILLING_ROLLOUT_ENABLED");
  expect(source).toContain("bridge.getWebView() == source");
  expect(source).toContain("source.getUrl()");
  expect(source).toContain("shellHandler.removeCallbacks(bootDeadline)");
  expect(source).toContain("setContentView(recoveryView)");
  expect(source).toContain("view.destroy()");
  expect(source).toContain('bridge.getPlugin("LauncherApps")');
  expect(source).toContain("plugin.getInstance() instanceof LauncherAppsPlugin");
  expect(source).toContain(".enterNativeRecovery()");
  expect(source.indexOf(".enterNativeRecovery()")).toBeLessThan(source.indexOf("setContentView(recoveryView)"));
  expect(source).toContain("public boolean permitsPackagedShell(WebView source)");
  expect(source).toContain("shellReadiness.permits(");
  expect(source).not.toMatch(/recreate\(|new WebView\s*\(|startActivity\(|finishAndRemoveTask/);
  const resume = source.match(/public void onResume\(\) \{([\s\S]*?)\n    \}/)?.[1];
  expect(resume).not.toMatch(/start\(|postDelayed/);
  expect(source).toContain("BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE");
});

// Source gates complement the Android cold-launch/fallback runtime checks.
test("launcher entry finishes itself without removing the newly opened Home task", () => {
  const source = read("android/app/src/main/java/com/nokialauncher/LauncherEntryActivity.java");
  expect(source).toContain("startActivity(homeIntent)");
  expect(source).not.toContain("finishAndRemoveTask(");
  expect(source).toContain("finish();");
  expect(source).toContain("Intent.CATEGORY_HOME");
  expect(source).toContain("homeIntent.setPackage(getPackageName())");
  expect(source).not.toContain("homeIntent.setClass(");
  expect(source).not.toContain("homeIntent.setComponent(");
  expect(source).toContain("Intent.FLAG_ACTIVITY_SINGLE_TOP");
});

test.each(["onSaveInstanceState", "onRestart", "onDetachedFromWindow"])(
  "Capacitor %s preserves Android lifecycle without dereferencing a failed WebView bridge", (method) => {
    const source = read("node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/BridgeActivity.java");
    const body = source.match(new RegExp(`public void ${method}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}`))?.[1];
    expect(body).toBeDefined();
    expect(body).toContain(`super.${method}(`);
    expect(body).toMatch(/if \((?:this\.)?bridge != null\)\s*\{/);
    expect(body.indexOf(`super.${method}(`)).toBeLessThan(body.indexOf("!= null"));
  },
);
