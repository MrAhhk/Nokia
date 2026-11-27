import { useCallback, useEffect, useState } from 'react';
import { getAdFreePass, isNativeLauncher, subscribeToBillingUpdates } from '@/lib/launcherApps';

/**
 * The rewarded 1-day ad-free pass, shared by Home (to stop reserving ad slots) and the Remove Ads screen.
 * Native owns the pass; this mirrors its last answer and re-checks when the pass ends. Never an entitlement.
 */
const EMPTY = Object.freeze({ active: false, expiresAtMs: 0, offered: false, ready: false });
let current = EMPTY;
const listeners = new Set();

export function publishAdFreePass(value) {
  if (!value || typeof value !== 'object') return;
  const expiresAtMs = Number.isFinite(value.expiresAtMs) ? value.expiresAtMs : 0;
  current = Object.freeze({ active: value.active === true && expiresAtMs > Date.now(), expiresAtMs,
    offered: value.offered === true, ready: value.ready === true });
  listeners.forEach(listener => listener(current));
}

export function resetAdFreePassForTests() { current = EMPTY; listeners.clear(); }

export default function useAdFreePass() {
  const [pass, setPass] = useState(current);
  const refresh = useCallback(() => getAdFreePass().then(publishAdFreePass).catch(() => {}), []);
  useEffect(() => {
    listeners.add(setPass);
    setPass(current);
    refresh();
    // Timers pause while the WebView is hidden; re-check when the launcher is shown again or when Play verification settles.
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    const billingSub = isNativeLauncher() ? subscribeToBillingUpdates(() => refresh()) : null;
    billingSub?.ready?.catch?.(() => {});
    return () => {
      listeners.delete(setPass);
      document.removeEventListener('visibilitychange', onVisible);
      billingSub?.remove?.();
    };
  }, [refresh]);
  useEffect(() => {
    if (!pass.active) return undefined;
    // Re-ask native when the pass ends so ads resume without a restart. Timers cap at ~24.8 days.
    const timer = setTimeout(refresh, Math.min(Math.max(pass.expiresAtMs - Date.now(), 0) + 500, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [pass.active, pass.expiresAtMs, refresh]);
  return { ...pass, refresh };
}
