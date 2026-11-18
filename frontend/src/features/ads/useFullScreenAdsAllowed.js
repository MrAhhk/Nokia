import { useEffect } from 'react';
import { setFullScreenAdsAllowed } from '@/lib/launcherApps';

/**
 * Tells native whether full-screen ads may show now: a free session on Home that is not in
 * onboarding or Dumb Mode. Native also checks billing itself; this only adds the page-level states
 * native cannot see. Allowing starts the interstitial and app open buffers; the app open ad then
 * shows on every 5th unlock that lands in the launcher.
 */
export default function useFullScreenAdsAllowed(allowed) {
  useEffect(() => {
    setFullScreenAdsAllowed(Boolean(allowed)).catch(() => {});
  }, [allowed]);
}
