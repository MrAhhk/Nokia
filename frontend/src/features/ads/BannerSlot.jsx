import { useEffect, useRef } from 'react';
import { isNativeLauncher, showLauncherBanner, hideLauncherBanner, subscribeToBillingUpdates } from '@/lib/launcherApps';
import './bannerSlot.css';

let nextSlotId = 0;

/** Slot bounds in WebView device pixels, or null when the slot is not laid out. */
export function slotBounds(element, scale = window.devicePixelRatio || 1) {
  const rect = element?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: Math.round(rect.left * scale),
    y: Math.round(rect.top * scale),
    width: Math.round(rect.width * scale),
    height: Math.round(rect.height * scale),
  };
}

/**
 * A fixed, reserved LCD region where native lays one banner over the web page. The children
 * (the clock) stay underneath as the fallback until a creative has loaded. Native owns every
 * eligibility decision; this component only reports where the slot is and when it is gone.
 * `suspended` hides the native banner while a web dialog sits on the same screen, because a
 * native view always paints above web content.
 */
export default function BannerSlot({ children, placement, suspended = false }) {
  const element = useRef(null);
  const slotId = useRef(null);
  if (slotId.current === null) slotId.current = `banner-${++nextSlotId}`;

  useEffect(() => {
    if (!isNativeLauncher() || suspended) return undefined;
    const id = slotId.current;
    let frame = 0;
    let lastKey = '';
    const publish = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = slotBounds(element.current);
        if (!bounds) return;
        const key = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
        if (key === lastKey) return;
        lastKey = key;
        showLauncherBanner({ slotId: id, placement, ...bounds })
          .then(res => { if (res?.shown === false) lastKey = ''; })
          .catch(() => { lastKey = ''; });
      });
    };
    // Observe the LCD too: rows above the slot can move it without resizing it.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(element.current);
    const lcd = element.current?.closest('.lcd-screen');
    if (lcd) observer?.observe(lcd);
    window.addEventListener('resize', publish);
    const billingSub = subscribeToBillingUpdates(publish);
    billingSub?.ready?.catch?.(() => {});
    publish();
    return () => {
      billingSub?.remove?.();
      observer?.disconnect();
      window.removeEventListener('resize', publish);
      cancelAnimationFrame(frame);
      hideLauncherBanner({ slotId: id }).catch(() => {});
    };
  }, [placement, suspended]);

  return <div ref={element} className="lcd-banner-slot" data-testid={`banner-slot-${placement}`} aria-label="Advertisement area">{children}</div>;
}
