import { isNativeLauncher, updateStartupSnapshot } from '@/lib/launcherApps';
import { captureCovered } from './useStartupSnapshot';

// Tells native it may remove the cold-start skin picture: only after the page's first contentful paint, web fonts and
// the skin's texture images are ready, plus two frames. Without this the picture could vanish while the real skin still
// lacks key labels and textures. Native keeps its own timeout as a backstop. Runs once per document.
const MAX_IMAGE_WAIT_MS = 1500;

const firstContentfulPaint = () => new Promise(resolve => {
  try {
    if (performance.getEntriesByName('first-contentful-paint').length) { resolve(); return; }
    const observer = new PerformanceObserver(list => {
      if (list.getEntriesByName('first-contentful-paint').length) { observer.disconnect(); resolve(); }
    });
    observer.observe({ type: 'paint', buffered: true });
  } catch { resolve(); }
});

const skinImages = () => {
  const urls = new Set();
  for (const el of document.querySelectorAll('.nokia-launcher, .nokia-launcher *')) {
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
    await firstContentfulPaint();
    await Promise.race([
      Promise.all([document.fonts?.ready ?? Promise.resolve(), skinImages()]),
      new Promise(resolve => setTimeout(resolve, MAX_IMAGE_WAIT_MS)),
    ]);
    try { await captureCovered(); } catch { /* reveal regardless */ }
    await frames(2);
    await updateStartupSnapshot({ mode: 'reveal' });
  })().catch(() => {});
}
