const packagesBySemantic = {
  phone: ["com.android.dialer", "com.google.android.dialer", "com.samsung.android.dialer", "com.oppo.dialer", "com.miui.dialer"],
  messages: ["com.android.mms", "com.google.android.apps.messaging", "com.samsung.android.messaging"],
  contacts: ["com.android.contacts", "com.google.android.contacts", "com.samsung.android.app.contacts", "com.coloros.contacts"],
  camera: ["com.android.camera", "com.android.camera2", "com.google.android.GoogleCamera", "com.sec.android.app.camera", "com.oplus.camera", "com.oppo.camera"],
  gallery: ["com.android.gallery3d", "com.google.android.apps.photos", "com.sec.android.gallery3d", "com.miui.gallery", "com.coloros.gallery3d"],
  browser: ["com.android.browser", "com.android.chrome", "com.chrome.beta", "org.mozilla.firefox", "com.microsoft.emmx", "com.opera.browser", "com.sec.android.app.sbrowser", "com.brave.browser"],
  music: ["com.android.music", "com.google.android.apps.youtube.music", "com.spotify.music", "com.soundcloud.android", "com.sec.android.app.music"],
  settings: ["com.android.settings"],
  clock: ["com.android.deskclock", "com.google.android.deskclock", "com.sec.android.app.clockpackage", "com.coloros.alarmclock"],
  calendar: ["com.android.calendar", "com.google.android.calendar", "com.samsung.android.calendar"],
  calculator: ["com.android.calculator2", "com.google.android.calculator", "com.sec.android.app.popupcalculator", "com.coloros.calculator", "com.miui.calculator"],
  files: ["com.android.documentsui", "com.google.android.documentsui", "com.google.android.apps.nbu.files", "com.sec.android.app.myfiles", "com.coloros.filemanager", "com.mi.android.globalFileexplorer"],
  games: ["com.google.android.play.games", "com.samsung.android.game.gamehome"],
  email: ["com.android.email", "com.google.android.gm", "com.microsoft.office.outlook", "com.samsung.android.email.provider"],
  maps: ["com.google.android.apps.maps", "com.waze", "com.here.app.maps"],
  assistant: ["com.openai.chatgpt", "com.anthropic.claude", "com.google.android.apps.bard", "com.microsoft.copilot"],
  whatsapp: ["com.whatsapp", "com.whatsapp.w4b"],
  facebook: ["com.facebook.katana", "com.facebook.lite"],
  instagram: ["com.instagram.android", "com.instagram.lite"],
  telegram: ["org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram"],
  social: ["com.facebook.orca", "com.facebook.mlite", "com.viber.voip", "com.zing.zalo", "org.thoughtcrime.securesms", "com.discord", "com.twitter.android"],
  video: ["com.google.android.youtube", "com.netflix.mediaclient", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill"],
};

const packageIcons = new Map(Object.entries(packagesBySemantic).flatMap(
  ([semantic, packages]) => packages.map(packageName => [packageName, semantic])
));

export function resolveIconSemantic(semantic, packageName) {
  return semantic ?? packageIcons.get(packageName);
}

const launcherIcons = new Map(Object.entries({
  "default-phone": "phone",
  "default-messages": "messages",
  "built-in-camera": "camera",
  "default-maps": "maps",
  contacts: "contacts",
  customization: "settings",
  "phone-name": "phone",
  font: "font",
  snake: "games",
  "dumb-mode": "lock",
  "default-launcher": "home",
  "launcher-settings": "settings",
  "settings-phone-app": "phone",
  "settings-messages-app": "messages",
  "speed-dial": "phone",
  display: "display",
  sound: "music",
  "suggest-report": "messages",
  keyboard: "keyboard",
  "digital-wellbeing": "clock",
  "review-app": "star",
  "share-app": "share",
  billing: "card",
  "ad-privacy": "lock",
  privacy: "lock",
  about: "info",
  "pin-remove": "remove",
}));

export function getListIconSemantic(item, isSettings) {
  if (item.pinEntry?.kind === "builtin") return item.pinEntry.id;
  if (item.action) return launcherIcons.get(item.action);
  if (isSettings || item.id === "pin-remove") return launcherIcons.get(item.id);
}
