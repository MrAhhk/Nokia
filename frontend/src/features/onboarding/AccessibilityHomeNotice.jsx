import { useEffect, useRef, useState } from 'react';
import { acceptAccessibilityDisclosure } from '@/lib/launcherApps';
import { ACCESSIBILITY_DISCLOSURE, ACCESSIBILITY_DISCLOSURE_VERSION } from './accessibilityDisclosure';

export default function AccessibilityHomeNotice({ onDismiss }) {
  const alive = useRef(true);
  const opening = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const enable = async () => {
    if (opening.current) return;
    opening.current = true; setBusy(true); setError('');
    try {
      await acceptAccessibilityDisclosure(ACCESSIBILITY_DISCLOSURE_VERSION);
      if (alive.current) onDismiss();
    } catch {
      if (alive.current) setError('Couldn’t open settings. Try again.');
    } finally {
      opening.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return <section className="onboarding-handoff accessibility-home-notice" data-home-notice
    data-testid="accessibility-home-notice" aria-label="Accessibility disclosure">
    <strong>Accessibility access</strong>
    <div className="accessibility-home-notice__copy" tabIndex={0}>
      {ACCESSIBILITY_DISCLOSURE.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      {error && <p role="status">{error}</p>}
    </div>
    <div><button disabled={busy} onClick={enable}>{busy ? 'Opening…' : 'Agree'}</button>
      <button autoFocus data-notice-dismiss disabled={busy} onClick={onDismiss}>Decline</button></div>
  </section>;
}
