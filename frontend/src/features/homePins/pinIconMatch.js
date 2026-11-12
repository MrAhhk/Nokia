// Pure: chooses the downloaded icon for a resolved slot. Brands (Tabler brand icons) first, then Tabler generic icons by kind.
export const GENERIC_PIN_ICONS = Object.freeze([
  "phone", "message", "message-circle", "camera", "plus", "app-window", "map-pin", "music", "player-play", "mail",
  "world", "calendar", "clock", "calculator", "folder", "settings", "shopping-bag", "wallet", "photo", "book", "robot",
]);

const BUILTIN = Object.freeze({ phone: "phone", messages: "message", camera: "camera" });
// Order matters: the first matching rule wins. Matched against "name packageName" in lower case.
const KIND_RULES = Object.freeze([
  ["calculator", ["calculator", "calc"]], ["clock", ["clock", "alarm", "deskclock"]], ["calendar", ["calendar"]],
  ["camera", ["camera"]], ["photo", ["gallery", "photo", "album"]], ["map-pin", ["maps", "map", "navigation", "waze"]],
  ["mail", ["mail", "gmail", "outlook", "email"]], ["robot", ["chatgpt", "openai", "gemini", "claude", "copilot", "perplexity", "assistant"]], ["message-circle", ["whatsapp", "messenger", "telegram", "zalo", "chat", "message", "sms", "viber"]],
  ["phone", ["dialer", "phone", "contacts"]], ["music", ["music", "spotify", "soundcloud", "podcast", "radio"]],
  ["player-play", ["video", "youtube", "netflix", "tv", "player"]], ["world", ["browser", "chrome", "firefox", "opera", "internet"]],
  ["folder", ["files", "file manager", "filemanager", "documents", "drive"]], ["settings", ["settings"]],
  ["shopping-bag", ["shop", "store", "market", "mall", "lazada", "amazon"]], ["wallet", ["bank", "wallet", "pay", "money", "finance"]],
  ["book", ["book", "read", "news", "kindle", "notes", "keep"]],
]);

const normalize = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

function brandFor(app, brands) {
  if (!brands || !app) return null;
  const bySlug = brands.PACKAGE_TO_SLUG?.[app.packageName];
  if (bySlug && brands.BRAND_ICONS?.[bySlug]) return bySlug;
  const label = normalize(app.name || app.label);
  if (!label) return null;
  for (const [slug, icon] of Object.entries(brands.BRAND_ICONS || {})) if (normalize(icon.title) === label) return slug;
  return null;
}

function kindFor(app) {
  const text = `${app?.name || ""} ${app?.packageName || ""}`.toLowerCase();
  for (const [name, words] of KIND_RULES) if (words.some((w) => text.includes(w))) return name;
  return "app-window";
}

export function pinIconFor(item, brands) {
  if (!item || item.state === "empty") return { type: "generic", name: "plus" };
  if (item.state === "builtin") return { type: "generic", name: BUILTIN[item.entry?.id] || "app-window" };
  const slug = brandFor(item.app, brands);
  return slug ? { type: "brand", slug } : { type: "generic", name: kindFor(item.app) };
}
