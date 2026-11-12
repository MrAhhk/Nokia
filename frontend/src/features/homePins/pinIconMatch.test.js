import { pinIconFor, GENERIC_PIN_ICONS } from "./pinIconMatch";
import { BRAND_ICONS, PACKAGE_TO_SLUG } from "./brandIcons.generated";
import { GENERIC_ICONS } from "./genericIcons.generated";
import fs from "fs";
import path from "path";

const brands = { BRAND_ICONS, PACKAGE_TO_SLUG };
const slot = (app, state = "app") => ({ state, entry: app ? { kind: "app", packageName: app.packageName } : null, app });

test("builtins and empty slots use Tabler generic icons", () => {
  expect(pinIconFor({ state: "builtin", entry: { kind: "builtin", id: "phone" }, app: null }, brands)).toEqual({ type: "generic", name: "phone" });
  expect(pinIconFor({ state: "builtin", entry: { kind: "builtin", id: "messages" }, app: null }, brands)).toEqual({ type: "generic", name: "message" });
  expect(pinIconFor({ state: "builtin", entry: { kind: "builtin", id: "camera" }, app: null }, brands)).toEqual({ type: "generic", name: "camera" });
  expect(pinIconFor({ state: "empty", entry: null, app: null }, brands)).toEqual({ type: "generic", name: "plus" });
});
test("package table first, then the app label equal to a brand title", () => {
  expect(pinIconFor(slot({ packageName: "com.whatsapp", name: "Anything" }), brands)).toEqual({ type: "brand", slug: "brand-whatsapp" });
  const title = BRAND_ICONS["brand-spotify"].title;
  expect(pinIconFor(slot({ packageName: "com.unknown.player", name: ` ${title.toUpperCase()} ` }), brands)).toEqual({ type: "brand", slug: "brand-spotify" });
});
test("without brands (not loaded yet) or with no match, a generic icon by kind", () => {
  expect(pinIconFor(slot({ packageName: "com.whatsapp", name: "WhatsApp" }), null)).toEqual({ type: "generic", name: "message-circle" });
  expect(pinIconFor(slot({ packageName: "com.oplus.calculator", name: "Calculator" }), brands)).toEqual({ type: "generic", name: "calculator" });
  expect(pinIconFor(slot({ packageName: "com.x.y", name: "Zzz" }), brands)).toEqual({ type: "generic", name: "app-window" });
  for (const name of ["phone", "message", "camera", "plus", "app-window", "calculator", "message-circle", "robot", "world", "photo", "book", "player-play", "map-pin"]) expect(GENERIC_PIN_ICONS).toContain(name);
  for (const name of GENERIC_PIN_ICONS) expect(GENERIC_ICONS[name]).toBeDefined();
});
test("ChatGPT resolves to the OpenAI brand, Zalo falls back to message-circle, plain chat stays message-circle", () => {
  expect(pinIconFor(slot({ packageName: "com.openai.chatgpt", name: "ChatGPT" }), brands)).toEqual({ type: "brand", slug: "brand-openai" });
  expect(pinIconFor(slot({ packageName: "com.zing.zalo", name: "Zalo" }), brands)).toEqual({ type: "generic", name: "message-circle" });
  expect(pinIconFor(slot({ packageName: "com.example.chat", name: "Chat" }), brands)).toEqual({ type: "generic", name: "message-circle" });
});
const validIcon = (icon) => {
  expect(typeof icon.title).toBe("string");
  expect(["fill", "stroke"]).toContain(icon.mode);
  expect(Array.isArray(icon.d)).toBe(true);
  expect(icon.d.length).toBeGreaterThan(0);
  for (const d of icon.d) { expect(typeof d).toBe("string"); expect(d).toMatch(/^[Mm][\d.\s,MmLlHhVvCcSsQqTtAaZz-]+$/); expect(d).not.toBe("M0 0h24v24H0z"); }
};
test("every generated entry is a valid list of path strings and the modules stay small", () => {
  for (const [slug, icon] of Object.entries(BRAND_ICONS)) { validIcon(icon); expect(slug).toMatch(/^brand-[a-z0-9-]+$/); }
  for (const icon of Object.values(GENERIC_ICONS)) validIcon(icon);
  for (const slug of Object.values(PACKAGE_TO_SLUG)) expect(BRAND_ICONS[slug]).toBeDefined();
  expect(fs.statSync(path.join(__dirname, "brandIcons.generated.js")).size).toBeLessThan(120000);
  expect(fs.statSync(path.join(__dirname, "genericIcons.generated.js")).size).toBeLessThan(30000);
});
