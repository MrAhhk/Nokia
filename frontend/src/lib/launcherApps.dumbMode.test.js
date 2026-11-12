import * as facade from "./launcherApps";
const { getDumbModeState, prepareDumbMode, activateDumbMode, unlockDumbMode,
  beginDumbModeUnlockChallenge, verifyDumbModeUnlockChallenge, cancelDumbModeUnlockChallenge,
  subscribeToDumbModeUpdates } = facade;
afterEach(() => { delete window.Capacitor; });
test("missing native implementation never simulates a successful lock or verification", async () => {
  await expect(getDumbModeState()).rejects.toThrow("dumb_mode_unavailable");
  await expect(activateDumbMode({ reuseSaved: true })).rejects.toThrow("dumb_mode_unavailable");
  await expect(verifyDumbModeUnlockChallenge({ challengeId: "x", digits: "12345678" })).rejects.toThrow("dumb_mode_unavailable");
});
test("facade preserves native challenge authority and distinct final unlock", async () => {
  const plugin = Object.fromEntries(["prepareDumbMode", "activateDumbMode", "beginDumbModeUnlockChallenge", "verifyDumbModeUnlockChallenge", "cancelDumbModeUnlockChallenge", "unlockDumbMode"].map(name => [name, jest.fn().mockResolvedValue({})]));
  window.Capacitor = { Plugins: { LauncherApps: plugin } };
  await prepareDumbMode({ selectedIds: ["p.game"], expectedRevision: 0 });
  await activateDumbMode({ reuseSaved: true, expectedRevision: 0 });
  await beginDumbModeUnlockChallenge({ expectedRevision: 1 });
  await verifyDumbModeUnlockChallenge({ challengeId: "c", digits: "01234567", expectedRevision: 1 });
  expect(plugin.unlockDumbMode).not.toHaveBeenCalled();
  await unlockDumbMode({ challengeId: "c", expectedRevision: 1 });
  await cancelDumbModeUnlockChallenge({ challengeId: "c" });
  expect(plugin.prepareDumbMode).toHaveBeenCalledWith({ selectedIds: ["p.game"], expectedRevision: 0 });
  expect(plugin.activateDumbMode).toHaveBeenCalledWith({ reuseSaved: true, expectedRevision: 0 });
  expect(plugin.beginDumbModeUnlockChallenge).toHaveBeenCalledWith({ expectedRevision: 1 });
  expect(plugin.verifyDumbModeUnlockChallenge).toHaveBeenCalledWith({ challengeId: "c", digits: "01234567", expectedRevision: 1 });
  expect(plugin.unlockDumbMode).toHaveBeenCalledWith({ challengeId: "c", expectedRevision: 1 });
  expect(plugin.cancelDumbModeUnlockChallenge).toHaveBeenCalledWith({ challengeId: "c" });
});
test("late native listener handle is removed after UI disposal", async () => {
  let resolveHandle, callback; const remove = jest.fn(), onState = jest.fn();
  window.Capacitor = { Plugins: { LauncherApps: { addListener: jest.fn((name, cb) => { callback = cb; return new Promise(resolve => { resolveHandle = resolve; }); }) } } };
  const dispose = subscribeToDumbModeUpdates(onState); dispose(); callback({ active: true });
  resolveHandle({ remove }); await Promise.resolve();
  expect(remove).toHaveBeenCalledTimes(1); expect(onState).not.toHaveBeenCalled();
});
test("friend, QR, held-code and clipboard convenience routes are removed", () => {
  for (const name of ["getFriendAuthenticatorState", "beginFriendPairing", "getHeldFriendCode", "startFriendPairingScan", "getFriendPairingQr", "subscribeToFriendAuthenticatorUpdates", "shareDumbModeCode", "pasteDumbModeCode"])
    expect(facade[name]).toBeUndefined();
});
