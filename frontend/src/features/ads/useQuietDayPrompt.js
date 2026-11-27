import { useCallback, useEffect, useState } from 'react';
import { subscribeToInterstitialDismissed } from '@/lib/launcherApps';

export const QUIET_DAY_COUNT_KEY = 'nokia_interstitial_day_count_v1';
export const QUIET_DAY_SHOWN_KEY = 'nokia_quiet_day_prompt_date_v1';
export const QUIET_DAY_TRIGGER_COUNT = 2;

export function localDateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function recordDailyInterstitialDismissal(dateKey = localDateKey()) {
  try {
    const raw = JSON.parse(localStorage.getItem(QUIET_DAY_COUNT_KEY) || '{}');
    const count = raw?.date === dateKey ? Number(raw.count || 0) + 1 : 1;
    localStorage.setItem(QUIET_DAY_COUNT_KEY, JSON.stringify({ date: dateKey, count }));
    return count;
  } catch (_) {
    return 0;
  }
}

export function wasQuietDayPromptShownToday(dateKey = localDateKey()) {
  try {
    return localStorage.getItem(QUIET_DAY_SHOWN_KEY) === dateKey;
  } catch (_) {
    return false;
  }
}

export function markQuietDayPromptShownToday(dateKey = localDateKey()) {
  try {
    localStorage.setItem(QUIET_DAY_SHOWN_KEY, dateKey);
  } catch (_) {
    // Ignore unavailable storage.
  }
}

/**
 * Triggers a gentle, once-per-day Quiet-Day prompt for confirmed free users after dismissing the
 * 2nd interstitial of the day on Home. Never triggers for paid users or while a 24h pass is active.
 */
export default function useQuietDayPrompt(canShow) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!canShow) setVisible(false);
  }, [canShow]);

  useEffect(() => {
    if (!canShow) return undefined;
    return subscribeToInterstitialDismissed(() => {
      const today = localDateKey();
      const count = recordDailyInterstitialDismissal(today);
      if (count >= QUIET_DAY_TRIGGER_COUNT && !wasQuietDayPromptShownToday(today)) {
        markQuietDayPromptShownToday(today);
        setVisible(true);
      }
    });
  }, [canShow]);

  const dismiss = useCallback(() => setVisible(false), []);
  return { visible, dismiss };
}
