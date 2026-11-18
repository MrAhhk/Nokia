import { useEffect, useRef } from 'react';
import { reportHomeReturn } from '@/lib/launcherApps';

// Long enough for an app launch from a list (which also resets the LCD to Home) to hide the page
// first, and for a return from another app to make the launcher visible again.
export const HOME_RETURN_SETTLE_MS = 600;

/**
 * Reports each return to Home to native, which counts them and shows a full-screen ad on the due
 * one. A return is either:
 * - an in-launcher one (leaving Drawer, Settings, Contacts, Dial... for Home), or
 * - the system Home key bringing the launcher back from another app (`nokia-home-request`).
 * Owner decision 2026-11-18: both count. Google Play's disruptive-ads policy makes the second kind
 * a review risk; it is reported only once the launcher is actually visible again.
 * Never reported: a reset while an app is being opened (the page is hidden by then), or while
 * `enabled` is false (paid/ad-free, onboarding, Dumb Mode).
 */
export default function useHomeReturnAds(currentView, enabled) {
  const previous = useRef(currentView);
  const external = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const timer = useRef(0);
  const scheduleRef = useRef(null);

  useEffect(() => {
    const schedule = (systemHomeOnHome = false) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (!enabledRef.current || document.visibilityState !== 'visible' || previous.current !== 'home') return;
        reportHomeReturn({ systemHomeOnHome }).catch(() => {});
      }, HOME_RETURN_SETTLE_MS);
    };
    // Native tells a return from another app from a re-press on an already visible Home screen.
    const onSystemHome = () => { external.current = true; schedule(previous.current === 'home'); };
    window.addEventListener('nokia-home-request', onSystemHome);
    scheduleRef.current = schedule;
    return () => { window.removeEventListener('nokia-home-request', onSystemHome); clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    const left = previous.current;
    previous.current = currentView;
    const fromSystemHome = external.current;
    external.current = false;
    // A system Home press already scheduled its own report; its view reset must not count twice.
    if (!enabled || fromSystemHome || currentView !== 'home' || left === 'home') return;
    scheduleRef.current?.();
  }, [currentView, enabled]);
}
