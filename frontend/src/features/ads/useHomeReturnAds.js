import { useEffect, useRef } from 'react';
import { reportHomeReturn } from '@/lib/launcherApps';

// Short settle window (80ms) only so an external app launch that immediately hides the WebView
// does not count on exit; fast keypad navigation after landing on Home is never dropped.
export const HOME_RETURN_SETTLE_MS = 80;

/**
 * Reports each return to Home to native, which counts them and shows a preloaded full-screen ad
 * on every 4th return with zero latency.
 */
export default function useHomeReturnAds(currentView, enabled) {
  const previous = useRef(currentView);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const timersRef = useRef(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const left = previous.current;
    previous.current = currentView;
    if (!enabled || currentView !== 'home' || left === 'home') return;
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      if (!enabledRef.current || document.visibilityState !== 'visible') return;
      reportHomeReturn({ systemHomeOnHome: false }).catch(() => {});
    }, HOME_RETURN_SETTLE_MS);
    timersRef.current.add(id);
  }, [currentView, enabled]);
}
