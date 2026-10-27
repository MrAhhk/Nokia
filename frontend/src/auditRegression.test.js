import fs from "fs";
import path from "path";

const native = (file) => fs.readFileSync(path.resolve(__dirname,
  "../android/app/src/main/java/com/nokialauncher", file), "utf8");

// These facade operations must remain exported even when another feature edits the bridge.
test.each(["getRecentCalls", "deleteRecentCall", "markConversationRead", "getNotificationConversations",
  "replyNotificationMessage", "deleteConversation", "deleteMessage", "sendSms"])(
  "the native bridge still exports %s", (method) => {
    expect(native("LauncherAppsPlugin.java")).toMatch(new RegExp(
      `@PluginMethod\\s+public void ${method}\\(PluginCall call\\)`));
  });

test('Option A removes restricted SMS/Call Log permissions but retains direct calling', () => {
  const manifest=fs.readFileSync(path.resolve(__dirname,'../android/app/src/main/AndroidManifest.xml'),'utf8');
  for(const permission of ['READ_CALL_LOG','WRITE_CALL_LOG','READ_SMS','SEND_SMS','RECEIVE_SMS','RECEIVE_MMS','RECEIVE_WAP_PUSH']) {
    expect(manifest).not.toContain('android.permission.'+permission);
  }
  expect(manifest).toContain('android.permission.CALL_PHONE');
  expect(manifest).not.toContain('.SmsBroadcastReceiver');
});

test('retired communications cannot read providers or extract notification conversations', () => {
  const bridge=native('LauncherAppsPlugin.java'), listener=native('NokiaNotificationListener.java');
  expect(bridge).not.toMatch(/content:\/\/(?:sms|mms|call_log)/);
  expect(listener).not.toMatch(/getNotification\(\)|Notification\.EXTRA_|RemoteInput/);
});

test("the keyboard bridge host blocks network and content-provider resources", () => {
  const source = native("NokiaIME.java");
  expect(source).toContain("setBlockNetworkLoads(true)");
  expect(source).toContain("setAllowContentAccess(false)");
  expect(source).toContain("setAllowUniversalAccessFromFileURLs(false)");
  expect(source).toContain("shouldInterceptRequest");
  expect(source).toContain("shouldOverrideUrlLoading");
});

test("every browser tab handles renderer loss instead of crashing the launcher", () => {
  const source = native("browser/BuiltInBrowserController.java");
  expect(source).toContain("public boolean onRenderProcessGone");
  expect(source).toContain("tabs.remove(view)");
});

test("gallery decodes sampled photos and does not decode full images on the UI thread", () => {
  const source = native("camera/BuiltInCameraController.java");
  expect(source).toContain("inJustDecodeBounds = true");
  expect(source).toContain("inSampleSize =");
  expect(source).not.toContain("image.setImageURI(uri)");
  expect(source).not.toContain("BitmapFactory.decodeStream(stream);");
});
