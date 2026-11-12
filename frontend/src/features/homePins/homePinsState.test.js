import {
  PIN_SLOT_COUNT, normalizeEntry, parsePins, entryForApp, defaultPins,
  pinApp, clearSlot, isGameApp, resolvePins, pinPickerApps,
} from "./homePinsState";

const app = (packageName, extra = {}) => ({ id: `${packageName}/.Main`, name: extra.name || packageName, packageName, activityName: `${packageName}.Main`, categoryGroup: "other", ...extra });
const PHONE = { kind: "builtin", id: "phone" };
const MSG = { kind: "builtin", id: "messages" };
const CAM = { kind: "builtin", id: "camera" };
const appEntry = (packageName) => ({ kind: "app", packageName, activityName: `${packageName}.Main` });

describe("home pins: storage shape", () => {
  test("only builtin phone/messages/camera and valid app entries survive", () => {
    expect(normalizeEntry(PHONE)).toEqual(PHONE);
    expect(normalizeEntry({ kind: "builtin", id: "maps" })).toBeNull();
    expect(normalizeEntry(appEntry("com.whatsapp"))).toEqual(appEntry("com.whatsapp"));
    expect(normalizeEntry({ kind: "app", packageName: "not a package" })).toBeNull();
    expect(normalizeEntry({ kind: "app", packageName: "a".repeat(300) + ".b" })).toBeNull();
    expect(normalizeEntry(null)).toBeNull();
  });
  test("parse needs version 1 and exactly 5 entries; bad entries become empty; duplicates keep the first", () => {
    expect(parsePins(null)).toBeNull();
    expect(parsePins({ version: 2, pins: [null, null, null, null, null] })).toBeNull();
    expect(parsePins({ version: 1, pins: [null] })).toBeNull();
    expect(parsePins({ version: 1, pins: [PHONE, { kind: "x" }, appEntry("com.a"), appEntry("com.a"), null] }))
      .toEqual([PHONE, null, appEntry("com.a"), null, null]);
  });
});

describe("home pins: defaults keep today's Home", () => {
  test("phone, messages, ai, maps, camera in today's order", () => {
    const ai = app("com.openai.chatgpt"), maps = app("com.google.android.apps.maps");
    expect(defaultPins({ phone: { id: "default-phone", action: "default-phone" }, messages: null, ai, maps, camera: { id: "built-in-camera", action: "built-in-camera" } }))
      .toEqual([PHONE, MSG, appEntry("com.openai.chatgpt"), appEntry("com.google.android.apps.maps"), CAM]);
  });
  test("slots 0, 1 and 4 stay builtin even when an external phone/messages/camera app is saved; missing ai/maps leave the slot empty", () => {
    const pins = defaultPins({ phone: app("com.dialer"), messages: app("com.whatsapp"), ai: null, maps: null, camera: app("com.cam") });
    expect(pins).toEqual([PHONE, MSG, null, null, CAM]);
  });
  test("defaults never contain the same package twice", () => {
    const same = app("com.same");
    expect(defaultPins({ phone: null, messages: null, ai: same, maps: same, camera: null })[3]).toBeNull();
  });
});

describe("home pins: editing", () => {
  const base = [PHONE, MSG, null, null, CAM];
  test("pin into an empty slot, replace, clear", () => {
    const a = pinApp(base, 2, appEntry("com.spotify.music"));
    expect(a[2]).toEqual(appEntry("com.spotify.music"));
    expect(pinApp(a, 2, appEntry("com.zing.zalo"))[2]).toEqual(appEntry("com.zing.zalo"));
    expect(clearSlot(a, 0)[0]).toBeNull();
    expect(base[2]).toBeNull(); // inputs are not mutated
  });
  test("pinning an app that is already pinned moves it", () => {
    const a = pinApp(base, 2, appEntry("com.x"));
    expect(pinApp(a, 4, appEntry("com.x"))).toEqual([PHONE, MSG, null, null, appEntry("com.x")]);
  });
  test("all five slots may be empty; out-of-range slots and bad entries change nothing", () => {
    let pins = base; for (let i = 0; i < PIN_SLOT_COUNT; i++) pins = clearSlot(pins, i);
    expect(pins).toEqual([null, null, null, null, null]);
    expect(pinApp(base, 5, appEntry("com.x"))).toEqual(base);
    expect(pinApp(base, 1, { kind: "nope" })).toEqual(base);
  });
});

describe("home pins: games and resolution", () => {
  const apps = [app("com.whatsapp", { name: "WhatsApp" }), app("com.game", { categoryGroup: "games" }), app("com.hidden.game"), app("com.blocked")];
  test("a game is a declared game or a Dumb Mode mandatory id", () => {
    expect(isGameApp(apps[1], [])).toBe(true);
    expect(isGameApp(apps[2], ["com.hidden.game"])).toBe(true);
    expect(isGameApp(apps[0], ["com.hidden.game"])).toBe(false);
  });
  test("uninstalled, game and blocked apps resolve to empty; builtins stay builtin", () => {
    const slots = resolvePins([PHONE, appEntry("com.whatsapp"), appEntry("com.game"), appEntry("com.gone"), appEntry("com.blocked")], apps,
      { mandatoryIds: [], isBlocked: (a) => a.packageName === "com.blocked" });
    expect(slots.map((s) => s.state)).toEqual(["builtin", "app", "empty", "empty", "empty"]);
    expect(slots[1].app.name).toBe("WhatsApp");
    expect(slots.map((s) => s.slot)).toEqual([0, 1, 2, 3, 4]);
  });
  test("an app entry matches by package when the activity changed", () => {
    const slots = resolvePins([{ kind: "app", packageName: "com.whatsapp", activityName: "old.Activity" }, null, null, null, null], apps, {});
    expect(slots[0].state).toBe("app");
  });
  test("the picker lists installed non-game apps once, A to Z, never this launcher", () => {
    const list = pinPickerApps([app("com.b", { name: "Bravo" }), app("com.a", { name: "alpha" }), app("com.a", { name: "alpha" }), apps[1], { id: "snake", name: "Snake" }, app("com.nokialauncher")],
      { mandatoryIds: [], ownPackage: "com.nokialauncher" });
    expect(list.map((a) => a.packageName)).toEqual(["com.a", "com.b"]);
  });
});
