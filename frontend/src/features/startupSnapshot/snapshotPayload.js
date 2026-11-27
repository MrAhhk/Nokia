// Pure rules for the cold-start skin picture. No DOM, React or bridge access here.

const SKIN = /^[A-Za-z0-9:._|-]{1,120}$/;
const FONT_ASSET = /^\/static\/media\/[A-Za-z0-9._-]{1,120}\.(ttf|otf)$/;

const hash = text => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/** Everything visible on the resting skin that the user can change. Same inputs give the same signature. */
export function skinSignature({ appearance, font, keyboardColor, nativeDisplay, cornerStyle, wordmark, lcdContent, width, height, dpr, corners, themeRevision, wallpaper, iconSet, iconColor }) {
  const parts = [appearance, font, keyboardColor, nativeDisplay, cornerStyle, wordmark, lcdContent, width, height, dpr, corners, themeRevision, wallpaper, iconSet, iconColor]
    .map(value => String(value ?? ''));
  const readable = `${parts[0]}.${parts[2]}`.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40) || 'skin';
  return `${readable}|${hash(parts.join('\u0001'))}`;
}

/** Short stable key of the resting LCD content with live values removed by the caller. */
export const lcdContentKey = text => hash(String(text ?? ''));

/** Parses a CSS colour like rgb(124, 126, 18) or rgba(...) with alpha 1 into 0xRRGGBB, otherwise null. */
export function opaqueColor(css) {
  const m = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\s*\)$/.exec(String(css || '').trim());
  if (!m || (m[4] !== undefined && Number(m[4]) < 1)) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number);
  if ([r, g, b].some(v => v > 255)) return null;
  return (r << 16) | (g << 8) | b;
}

const families = list => String(list || '').split(',').map(f => f.trim().replace(/^['"]|['"]$/g, '').toLowerCase()).filter(Boolean);

/** Which font native must use for a computed font-family list, given the page's @font-face rules
 * ({ family, path, sizeAdjust }). A bundled TTF/OTF face is drawn from the APK; a list with no web font that falls back to
 * the generic monospace uses the system monospace. Anything else (woff-only web fonts) cannot be matched: null. */
export function resolveFont(familyList, faces) {
  for (const family of families(familyList)) {
    const matching = (faces || []).filter(face => String(face.family).toLowerCase() === family);
    if (matching.length) {
      const face = matching.find(f => FONT_ASSET.test(f.path || ''));
      if (!face) return null;
      const adjust = /^(\d+(?:\.\d+)?)%$/.exec(String(face.sizeAdjust || '').trim());
      return { font: face.path, sizeAdjust: adjust ? Number(adjust[1]) / 100 : 1 };
    }
    if (family === 'monospace') return { font: 'monospace', sizeAdjust: 1 };
  }
  return null;
}

/** One measured live text, converted to the native request; null when it cannot be reproduced exactly. */
export function liveText({ kind, familyList, faces, fontSize, fontWeight, letterSpacing, color, align, box }, dpr) {
  const font = resolveFont(familyList, faces);
  const rgb = opaqueColor(color);
  const size = parseFloat(fontSize);
  if (!font || rgb === null || !(size > 0) || !box || !(box.width > 0 && box.height > 0)) return null;
  if (letterSpacing && !['normal', '0px'].includes(String(letterSpacing))) return null;
  const side = ['left', 'start'].includes(align) ? 'left' : ['right', 'end'].includes(align) ? 'right' : 'center';
  const anchor = side === 'left' ? box.left : side === 'right' ? box.left + box.width : box.left + box.width / 2;
  return {
    kind, font: font.font, bold: Number(fontWeight) >= 600, size: size * font.sizeAdjust * dpr, color: rgb, align: side,
    anchorX: anchor * dpr, top: box.top * dpr, height: box.height * dpr,
  };
}

/** Builds the native request, or null when any live value could not be reproduced exactly (then nothing is captured,
 * so a cold start can never show a stale time or date). */
export function buildCapturePayload({ skin, texts, battery, dpr }) {
  if (!SKIN.test(String(skin || '')) || !(dpr > 0)) return null;
  const live = [];
  for (const text of texts || []) {
    const item = liveText(text, dpr);
    if (!item || ![item.size, item.anchorX, item.top, item.height].every(Number.isFinite)) return null;
    live.push(item);
  }
  if (!live.some(item => item.kind === 'time')) return null;
  let fill = null;
  if (battery) {
    const rgb = opaqueColor(battery.color);
    const t = battery.track;
    if (rgb === null || !t || !(t.width > 0 && t.height > 0)) return null;
    fill = { x: t.left * dpr, y: t.top * dpr, width: t.width * dpr, height: t.height * dpr, color: rgb, minPercent: battery.minPercent ?? 4 };
  }
  return { mode: 'capture', skin, texts: live, battery: fill };
}
