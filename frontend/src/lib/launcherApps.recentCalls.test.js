import { getDeviceRecentCalls, deleteDeviceRecentCall, clearRecentCallsCache,
  subscribeToRecentCallsUpdates, STATIC_FALLBACK_RECENT_CALLS } from "./launcherApps";

afterEach(() => { delete window.Capacitor; });

test("retired call history never queries, mutates or subscribes through a legacy plugin", async () => {
  const plugin = { getRecentCalls: jest.fn().mockResolvedValue({ calls: [{ number: "123" }] }),
    deleteRecentCall: jest.fn().mockResolvedValue({ success: true }), addListener: jest.fn() };
  window.Capacitor = { Plugins: { LauncherApps: plugin } };
  expect(await getDeviceRecentCalls(true, 100)).toEqual([]);
  clearRecentCallsCache();
  expect(await getDeviceRecentCalls(false, 1)).toEqual([]);
  expect(await deleteDeviceRecentCall("1")).toEqual({ success: false, sent: false,
    unsupported: true, error: "communications_feature_retired" });
  subscribeToRecentCallsUpdates(jest.fn())();
  Object.values(plugin).forEach(fn => expect(fn).not.toHaveBeenCalled());
});

test("retired browser previews never fabricate callable history", async () => {
  expect(STATIC_FALLBACK_RECENT_CALLS).toEqual([]);
  expect(await getDeviceRecentCalls()).toEqual([]);
  expect((await deleteDeviceRecentCall("1")).success).toBe(false);
});
