import { useEffect } from 'react';
import { isNativeLauncher, updateStartupSnapshot } from '@/lib/launcherApps';
import { buildCapturePayload, lcdContentKey, skinSignature } from './snapshotPayload';
import './startupSnapshot.css';

// Cold-start Home picture. Once resting Home has been idle for a moment, measure the live LCD values (time, date, battery),
// protect the visible screen with a native copy, hide the live values underneath for a few frames, and store a clean plate.
// At the next cold start native
// draws the CURRENT values at the same place, size, font and colour, so the picture matches the real screen. One capture per
// skin per session; native skips it when its stored picture already matches.
export const SNAPSHOT_SKIN_KEY = 'nokia-launcher.snapshot-skin';
export const SNAPSHOT_SETTLE_MS = 2500;
const PLATE_ATTRIBUTE = 'data-startup-plate';
const PLATE_MAX_MS = 1000;

const storage = () => { try { return window.localStorage; } catch { return null; } };
const readStored = () => { try { return storage()?.getItem(SNAPSHOT_SKIN_KEY) || null; } catch { return null; } };
const writeStored = value => {
  try { if (value) storage()?.setItem(SNAPSHOT_SKIN_KEY, value); else storage()?.removeItem(SNAPSHOT_SKIN_KEY); } catch { /* best effort */ }
};

let inFlight = false;
let themeGeneration = 0;
let sessionSkin = null;
// Invalidate JS work before clearing the native owner. A capture waiting for frames
// must never submit an old-theme plate after the clear request completes.
export function invalidateThemeCapture() { themeGeneration++; sessionSkin = null; writeStored(null); }

// The stored picture is only compared, cleared or captured against SETTLED Home content (device status and Home notice loaded).
export const SETTLE_WAIT_MS = 800;
let homeSettledNow = false;
let resolveSettled = () => {};
let settledPromise = null;
const resetSettled = () => { homeSettledNow = false; settledPromise = new Promise(resolve => { resolveSettled = resolve; }); };
resetSettled();

const LIVE_SELECTOR = '.lcd-time, .lcd-date, .lcd-battery, .lcd-notifications b';
function restingLcdText(root) {
  const lcd = root.querySelector('.lcd-screen.lcd-home');
  if (!lcd) return '';
  const clone = lcd.cloneNode(true);
  clone.querySelectorAll(LIVE_SELECTOR).forEach(node => node.remove());
  return clone.textContent.replace(/\s+/g, ' ').trim();
}

const cornerRadii = () => {
  const radii = window.__nokiaDisplayCorners?.radiiPx;
  return Array.isArray(radii) ? radii.join(',') : '';
};

export function currentSkin(root) {
  if (!root) return null;
  const d = root.dataset;
  return skinSignature({
    appearance: d.appearance, font: d.font, keyboardColor: d.keyboardColor, nativeDisplay: d.nativeDisplay,
    cornerStyle: root.getAttribute('style') || '',
    wordmark: root.querySelector('.nokia-wordmark')?.getAttribute('aria-label') || '',
    lcdContent: lcdContentKey(restingLcdText(root)),
    width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio,
    corners: cornerRadii(),
    themeRevision: d.themeRevision, wallpaper: d.miniscreenTheme, iconSet: d.iconSet, iconColor: d.iconColor,
  });
}

/** @font-face rules of same-origin sheets, with their source resolved to an app path. */
export function fontFaces() {
  const faces = [];
  for (const sheet of Array.from(document.styleSheets || [])) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of Array.from(rules || [])) {
      if (rule.type !== 5 /* CSSRule.FONT_FACE_RULE */) continue;
      const family = rule.style.getPropertyValue('font-family').trim().replace(/^['"]|['"]$/g, '');
      const urls = [...rule.style.getPropertyValue('src').matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(m => m[1]);
      for (const url of urls) {
        let path = '';
        try { path = new URL(url, sheet.href || window.location.href).pathname; } catch { /* unresolved */ }
        faces.push({ family, path, sizeAdjust: rule.style.getPropertyValue('size-adjust') });
      }
    }
  }
  return faces;
}

// The glyph run's own box (exact text extents); the element box only where Range geometry is unavailable.
const textBox = el => {
  let r = null;
  try { const range = document.createRange(); range.selectNodeContents(el); r = range.getBoundingClientRect?.() || null; }
  catch { r = null; }
  if (!r || !(r.width > 0)) r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

function measure(lcd) {
  const faces = fontFaces();
  const texts = [];
  for (const [kind, el] of [['time', lcd.querySelector('.lcd-time > span')], ['date', lcd.querySelector('.lcd-date')]]) {
    if (!el) continue;
    const c = getComputedStyle(el);
    texts.push({ kind, familyList: c.fontFamily, faces, fontSize: c.fontSize, fontWeight: c.fontWeight,
      letterSpacing: c.letterSpacing, color: c.color, align: c.textAlign, box: textBox(el) });
  }
  let battery = null;
  const fill = lcd.querySelector('.lcd-battery > i');
  if (fill) {
    const parent = fill.parentElement; const pc = getComputedStyle(parent);
    const f = fill.getBoundingClientRect();
    const width = parent.clientWidth - parseFloat(pc.paddingLeft) - parseFloat(pc.paddingRight);
    battery = { track: { left: f.left, top: f.top, width, height: f.height }, color: getComputedStyle(fill).backgroundColor, minPercent: 4 };
  }
  return { texts, battery };
}

const frames = count => new Promise(resolve => {
  const step = left => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
  step(count);
});

/** A stored picture of another skin is cleared at once, so the next cold start can never show a stale skin. */
function clearIfStale(skin) {
  const stored = readStored();
  if (stored && skin && stored !== skin) {
    writeStored(null);
    sessionSkin = null;
    updateStartupSnapshot({ mode: 'clear' });
  }
}

async function capture(root, lcd, skin) {
  const generation = themeGeneration;
  const { texts, battery } = measure(lcd);
  const payload = buildCapturePayload({ skin, texts, battery, dpr: window.devicePixelRatio });
  if (!payload) return;
  inFlight = true;
  let covered = false, restore, interrupted = false;
  const onVisibility = () => {
    if (document.visibilityState === 'visible') return;
    interrupted = true;
    root.removeAttribute(PLATE_ATTRIBUTE);
  };
  document.addEventListener('visibilitychange', onVisibility);
  try {
    // Never blank visible glyphs while preparing a startup plate. Only native
    // pixels which have already drawn may protect this live capture.
    covered = await updateStartupSnapshot({ mode: 'cover' }) === 'capture-covered';
    if (!covered || interrupted || generation !== themeGeneration || currentSkin(root) !== skin
        || root.querySelector('.lcd-screen.lcd-home') !== lcd || document.visibilityState !== 'visible') return;
    root.setAttribute(PLATE_ATTRIBUTE, '');
    restore = setTimeout(() => root.removeAttribute(PLATE_ATTRIBUTE), PLATE_MAX_MS);
    await frames(3);
    if (interrupted || generation !== themeGeneration || currentSkin(root) !== skin || root.querySelector('.lcd-screen.lcd-home') !== lcd) return;
    const outcome = await updateStartupSnapshot({ ...payload, source: 'webview' });
    if (generation === themeGeneration && (outcome === 'copied' || outcome === 'current')) { sessionSkin = skin; writeStored(skin); }
  } finally {
    clearTimeout(restore);
    document.removeEventListener('visibilitychange', onVisibility);
    root.removeAttribute(PLATE_ATTRIBUTE);
    // Native waits for this restored document to draw before removing its copy.
    if (covered) await updateStartupSnapshot({ mode: 'uncover' });
    inFlight = false;
  }
}

/** Under the startup picture the user cannot see the page, so the plate can be taken without any visible change. */
export async function captureCovered({ waitForSettle = true } = {}) {
  const generation = themeGeneration;
  if (inFlight) return false;
  const root = document.querySelector('.nokia-launcher');
  const lcd = root?.querySelector('.lcd-screen.lcd-home');
  if (!root || !lcd || root.dataset.guide || root.dataset.themeReady === 'false' || root.dataset.themePreview === 'true') return false;
  if (!homeSettledNow) {
    if (!waitForSettle) return false;
    let timer;
    await Promise.race([settledPromise, new Promise(resolve => { timer = setTimeout(resolve, SETTLE_WAIT_MS); })]);
    clearTimeout(timer);
    if (!homeSettledNow || inFlight) return false;
  }
  const skin = currentSkin(root);
  inFlight = true;
  try {
    const status = await updateStartupSnapshot({ mode: 'status', skin });
    if (generation !== themeGeneration) return false;
    if (status === 'covered-current') { sessionSkin = skin; writeStored(skin); return false; }
    if (status !== 'covered-stale') return false;
    const { texts, battery } = measure(lcd);
    const payload = buildCapturePayload({ skin, texts, battery, dpr: window.devicePixelRatio });
    if (!payload) return false;
    root.setAttribute(PLATE_ATTRIBUTE, '');
    try {
      await frames(3);
      if (generation !== themeGeneration || currentSkin(root) !== skin || root.querySelector('.lcd-screen.lcd-home') !== lcd) return false;
      const outcome = await updateStartupSnapshot({ ...payload, source: 'webview' });
      if (generation === themeGeneration && outcome === 'copied') { sessionSkin = skin; writeStored(skin); return true; }
      return false;
    } finally { root.removeAttribute(PLATE_ATTRIBUTE); }
  } finally { inFlight = false; }
}

export default function useStartupSnapshot(onHome, skinKey, homeSettled, themePreview = false) {
  useEffect(() => {
    if (homeSettled === true && !homeSettledNow) { homeSettledNow = true; resolveSettled(); }
  }, [homeSettled]);

  useEffect(() => {
    if (themePreview || !isNativeLauncher() || homeSettled !== true) return;
    clearIfStale(currentSkin(document.querySelector('.nokia-launcher')));
  }, [skinKey, homeSettled, themePreview]);

  useEffect(() => {
    if (themePreview || !onHome || !isNativeLauncher() || homeSettled !== true) return undefined;
    clearIfStale(currentSkin(document.querySelector('.nokia-launcher')));
    const timer = setTimeout(() => {
      if (inFlight || document.visibilityState !== 'visible') return;
      const root = document.querySelector('.nokia-launcher');
      const lcd = root?.querySelector('.lcd-screen.lcd-home');
      if (!root || !lcd || root.dataset.guide || root.dataset.themeReady === 'false' || root.dataset.themePreview === 'true' || root.querySelector('[data-pressed="true"]')) return;
      const skin = currentSkin(root);
      if (!skin || skin === sessionSkin) return;
      capture(root, lcd, skin).catch(() => {});
    }, SNAPSHOT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [onHome, skinKey, homeSettled, themePreview]);
}

/** Test-only reset of the per-session memo. */
export function resetStartupSnapshotSession() { inFlight = false; sessionSkin = null; resetSettled(); }
