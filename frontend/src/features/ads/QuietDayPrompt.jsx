import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { showRewardedAdFree } from '@/lib/launcherApps';
import { publishAdFreePass } from './useAdFreePass';
import './quietDayPrompt.css';

/**
 * Gentle, once-a-day Nokia LCD prompt shown after a free user's 2nd interstitial of the day.
 * Points them to Settings → Remove Ads & Payments, offers 1-video 24h ad-free directly, and
 * reminds them that a one-time Lifetime payment removes ads forever with unlimited themes & photos.
 */
const QuietDayPrompt = forwardRef(function QuietDayPrompt({ onClose, onOpenBilling }, ref) {
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const alive = useRef(true);
  const lock = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const watchVideo = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setStatus('');
    try {
      const result = await showRewardedAdFree();
      if (!alive.current) return;
      if (result?.granted) {
        publishAdFreePass(result);
        onClose?.();
        return;
      }
      setStatus(result?.reason === 'closed_early'
        ? 'Watch to the end to turn ads off for 24h.'
        : 'No video available right now. You can also try in Settings.');
    } catch (_) {
      if (alive.current) setStatus('Could not open video. Try again in Settings.');
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const openPlans = () => {
    if (busy) return;
    onClose?.();
    onOpenBilling?.();
  };

  const close = () => {
    if (busy) return;
    onClose?.();
  };

  const activate = index => {
    if (index === 0) watchVideo();
    else if (index === 1) openPlans();
    else close();
  };

  useImperativeHandle(ref, () => ({
    handleKey(key) {
      if (busy) return true;
      if (['UP', 'LEFT', '2', '4'].includes(key)) { setSelected(i => (i + 2) % 3); return true; }
      if (['DOWN', 'RIGHT', '8', '6'].includes(key)) { setSelected(i => (i + 1) % 3); return true; }
      if (['SELECT', 'SOFT_CENTER', 'GREEN', 'SEND', '5'].includes(key)) { activate(selected); return true; }
      if (['BACK', 'SOFT_RIGHT', 'END', 'HOME', 'HASH'].includes(key)) { close(); return true; }
      return true;
    },
  }));

  return (
    <div className="quiet-day-overlay" role="dialog" aria-modal="true" aria-label="Ad-free options" data-testid="quiet-day-prompt">
      <div className="quiet-day-card">
        <header className="quiet-day-header">
          <h3>Want a quiet day?</h3>
        </header>
        <p className="quiet-day-copy">
          Watch <strong>1 short video</strong> to turn ads off for 24h — find it anytime in <strong>Settings → Remove Ads &amp; Payments</strong>.
        </p>
        <p className="quiet-day-copy quiet-day-copy--lifetime">
          Or pay once for <strong>Lifetime</strong>: no ads forever + unlimited themes &amp; custom photos with zero ads.
        </p>
        {status && <p className="quiet-day-status" role="status">{status}</p>}
        <div className="quiet-day-actions">
          <button type="button" disabled={busy} className={`quiet-day-btn quiet-day-btn--primary ${selected === 0 ? 'is-focused' : ''}`}
            data-testid="quiet-day-watch" onClick={() => { setSelected(0); watchVideo(); }}>
            {busy ? 'Opening video…' : 'Watch 1 video (24h ad-free)'}
          </button>
          <button type="button" disabled={busy} className={`quiet-day-btn ${selected === 1 ? 'is-focused' : ''}`}
            data-testid="quiet-day-billing" onClick={() => { setSelected(1); openPlans(); }}>
            Remove ads forever
          </button>
          <button type="button" disabled={busy} className={`quiet-day-btn quiet-day-btn--muted ${selected === 2 ? 'is-focused' : ''}`}
            data-testid="quiet-day-later" onClick={() => { setSelected(2); close(); }}>
            Later
          </button>
        </div>
      </div>
    </div>
  );
});

export default QuietDayPrompt;
