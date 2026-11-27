import { isNativeLauncher, updateStartupSnapshot } from '@/lib/launcherApps';
import { captureCovered } from './useStartupSnapshot';

// Tells native it may remove the cold-start skin picture: only after the page's first contentful paint, web fonts and
// the skin's texture images are ready, plus two frames. Without this the picture could vanish while the real skin still
// lacks key labels and textures. Native keeps its own timeout as a backstop. Runs once per document.
const MAX_IMAGE_WAIT_MS = 300;

const firstContentfulPaint = () => new Promise(resolve => {
  try {
    if (performance.getEntriesByName('first-contentful-paint').length) { resolve(); return; }
    const observer = new PerformanceObserver(list => {
      if (list.getEntriesByName('first-contentful-paint').length) { observer.disconnect(); resolve(); }
    });
    observer.observe({ type: 'paint', buffered: true });
  } catch { resolve(); }
});

// The Home LCD being in the document means the launcher has rendered; under the cover we need not wait for the
// browser's paint event (which arrives up to ~1.5 s later on device while the picture hides a ready, live Home).
const homeRendered = () => new Promise(resolve => {
  const found = () => document.querySelector('.nokia-launcher .lcd-screen');
  if (found()) { resolve(); return; }
  try {
    const observer = new MutationObserver(() => { if (found()) { observer.disconnect(); resolve(); } });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch { /* the paint event still reveals */ }
});

const themeReady = () => new Promise(resolve => {
  const launcher = document.querySelector('.nokia-launcher[data-theme-ready="false"]');
  if (!launcher) { resolve(); return; }
  try {
    const observer = new MutationObserver(() => {
      if (launcher.getAttribute('data-theme-ready') !== 'false') {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(launcher, { attributes: true, attributeFilter: ['data-theme-ready'] });
  } catch { resolve(); }
});

const skinImages = () => {
  const urls = new Set();
  for (const el of document.querySelectorAll('.nokia-launcher, .nokia-launcher__screen, .lcd-screen, .nokia-launcher__keypad, .physical-keypad, .sidephone-shell, .sidephone-shell *')) {
    for (const m of getComputedStyle(el).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) urls.add(m[1]);
  }
  return Promise.all([...urls].map(src => { const image = new Image(); image.src = src; return image.decode().catch(() => {}); }));
};

const frames = count => new Promise(resolve => {
  const step = left => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
  step(count);
});

let started = false;
export default function revealWhenPainted() {
  if (started || !isNativeLauncher()) return;
  started = true;
  (async () => {
    await Promise.race([firstContentfulPaint(), homeRendered()]);
    await Promise.race([
      Promise.all([document.fonts?.ready ?? Promise.resolve(), themeReady().then(skinImages)]),
      new Promise(resolve => setTimeout(resolve, MAX_IMAGE_WAIT_MS)),
    ]);
    // Recapture under the cover only if Home has already settled; never hold the picture up waiting (the idle
    // capture refreshes a stale picture later), so a ready Home becomes visible and touchable at once.
    try { await captureCovered({ waitForSettle: false }); } catch { /* reveal regardless */ }
    await frames(2);
    await updateStartupSnapshot({ mode: 'reveal' });
  })().catch(() => {});
}
