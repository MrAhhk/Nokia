import { useEffect } from 'react';
import { setFullScreenAdsAllowed } from '@/lib/launcherApps';

/**
 * Tells native whether full-screen ads may show now: a free session on Home that is not in
 * onboarding or Dumb Mode. Native also checks billing itself; this adds the page-level states
 * native cannot see. Allowing preloads exactly one interstitial for the four-return cadence.
 */
export default function useFullScreenAdsAllowed(allowed) {
  useEffect(() => {
    setFullScreenAdsAllowed(Boolean(allowed)).catch(() => {});
  }, [allowed]);
}
