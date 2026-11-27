import fs from "fs";
import path from "path";
import * as api from "./launcherApps";

const nativeRoot = path.resolve(__dirname, "../../android/app/src/main");
const readNative = name => fs.readFileSync(path.join(nativeRoot, "java/com/nokialauncher", name), "utf8");
const retiredMethods = ["getConversations", "getThreadMessages", "sendSms", "markConversationRead",
  "getNotificationConversations", "replyNotificationMessage", "deleteConversation", "deleteMessage"];

afterEach(() => { delete window.Capacitor; });

test("retired inbox and notification reads never query even a legacy native plugin", async () => {
  const plugin = Object.fromEntries(retiredMethods.map(name => [name, jest.fn().mockResolvedValue({
    conversations: [{ body: "private" }], messages: [{ body: "private" }], success: true, sent: true,
  })]));
  window.Capacitor = { Plugins: { LauncherApps: plugin } };
  expect(await api.getDeviceConversations(true)).toEqual([]);
  expect(await api.getDeviceThread({ threadId: "1", address: "123" }, undefined, true)).toEqual([]);
  expect(await api.getDeviceNotificationConversations()).toEqual([]);
  for (const fn of [api.sendDeviceSms, api.markDeviceConversationRead, api.replyDeviceNotification,
    api.deleteDeviceConversation, api.deleteDeviceMessage]) {
    expect(await fn("123", "body")).toEqual({ success: false, sent: false, unsupported: true,
      error: "communications_feature_retired" });
  }
  Object.values(plugin).forEach(fn => expect(fn).not.toHaveBeenCalled());
});

test("retired messaging subscriptions never attach content listeners", () => {
  const addListener = jest.fn();
  window.Capacitor = { Plugins: { LauncherApps: { addListener } } };
  api.subscribeToSmsUpdates(jest.fn())();
  api.subscribeToNotificationMessages(jest.fn())();
  expect(addListener).not.toHaveBeenCalled();
  expect(api.STATIC_FALLBACK_CONVERSATIONS).toEqual([]);
  expect(api.STATIC_FALLBACK_THREADS).toEqual({});
});

test("generic notification counts retain generation-safe subscription cleanup", async () => {
  let completeRegistration;
  let nativeCallback;
  const remove = jest.fn();
  window.Capacitor = { Plugins: { LauncherApps: { addListener: jest.fn((name, callback) => {
    expect(name).toBe("notificationCountsChanged");
    nativeCallback = callback;
    return new Promise(resolve => { completeRegistration = resolve; });
  }) } } };
  const callback = jest.fn();
  const stop = api.subscribeToNotificationCounts(callback);
  nativeCallback({ totalCount: 2 });
  expect(callback).toHaveBeenCalledWith({ totalCount: 2 });
  stop();
  completeRegistration({ remove });
  await Promise.resolve();
  nativeCallback({ totalCount: 3 });
  expect(remove).toHaveBeenCalledTimes(1);
  expect(callback).toHaveBeenCalledTimes(1);
});

test("native bridge retires communications exports without provider or permission work", () => {
  const source = readNative("LauncherAppsPlugin.java");
  [...retiredMethods, "getRecentCalls", "deleteRecentCall", "simulateIncomingSms", "simulateIncomingNotification"]
    .forEach(name => expect(source).toMatch(new RegExp(
      `public void ${name}\\(PluginCall call\\) \\{\\s*call.reject\\("communications_feature_retired"\\);\\s*\\}`)));
  expect(source).not.toMatch(/content:\/\/(?:sms|mms|call_log)|SmsManager|CallLog\.Calls|ContentObserver|alias = "(?:sms|callLog)"/);
  expect(source).toContain("Manifest.permission.CALL_PHONE");
  expect(source).toContain("Intent.ACTION_CALL");
  expect(source).toContain("ContactsContract.CommonDataKinds.Phone.CONTENT_URI");
});

test("manifest and native components have no restricted communications capability", () => {
  const manifest = fs.readFileSync(path.join(nativeRoot, "AndroidManifest.xml"), "utf8");
  expect(manifest).not.toMatch(/android.permission.(?:READ_SMS|WRITE_SMS|SEND_SMS|RECEIVE_SMS|RECEIVE_MMS|RECEIVE_WAP_PUSH|READ_CALL_LOG|WRITE_CALL_LOG|PROCESS_OUTGOING_CALLS)|SMS_RECEIVED/);
  for (const file of ["SmsBroadcastReceiver.java", "SmsSender.java", "SmsSendState.java", "NotificationImageLoader.java"]) {
    expect(fs.existsSync(path.join(nativeRoot, "java/com/nokialauncher", file))).toBe(false);
  }
});

test("notification status reads only package identity and counts", () => {
  const source = readNative("NokiaNotificationListener.java");
  expect(source).toContain("getActiveNotifications()");
  expect(source).toContain("sbn.getPackageName()");
  expect(source).toContain("onNotificationCountsChanged");
  // A notification's opaque key is needed only to dismiss a blocked app's
  // notification. It is not message content and is never published to JS.
  const withoutLocalDismissal = source.replace('cancelNotification(item.getKey())', 'cancelNotification(blockedNotificationKey)');
  expect(withoutLocalDismissal).not.toMatch(/getNotification\(|getKey\(|\.extras|RemoteInput|PendingIntent|Conversation|ImageLoader|snippet|EXTRA_TEXT/);
});
