import { useEffect, useRef } from 'react';
import './dumbMode.css';

export default function HomeDumbModeLock({ snapshot, onOpen, selected, transition, onTransitionDone, busy = false, error }) {
  const finish = useRef(onTransitionDone); finish.current = onTransitionDone;
  const active = Boolean(snapshot?.active || snapshot?.storageUnavailableBlock);
  const interrupted = active && (!snapshot.enforcementAvailable || snapshot.state === 'ERROR');
  const loading = snapshot?.state === 'LOADING';
  useEffect(() => {
    if (!transition) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) finish.current?.();
    return () => { finish.current?.(); };
  }, [transition]);
  const label = loading ? 'Dumb Mode loading' : interrupted ? 'Dumb Mode blocking interrupted' : `Dumb Mode ${active?'on':'off'}`;
  return <div className="home-dumb-lock-region">
    <button type="button" data-testid="home-dumb-lock" data-state={interrupted?'interrupted':active?'on':'off'}
      className={`home-dumb-lock ${selected?'is-selected':''} ${transition?`is-${transition.direction}`:''}`}
      disabled={loading || busy} aria-label={label} aria-describedby={error?'dumb-home-error':undefined} onClick={onOpen}
      onAnimationEnd={event=>{if(event.target.classList?.contains('home-dumb-lock__shackle'))finish.current?.();}}>
      <svg viewBox="0 0 64 64" aria-hidden="true"><path className="home-dumb-lock__shackle" d="M18 29V19a14 14 0 0 1 28 0v10" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round"/>
        <rect x="10" y="27" width="44" height="32" rx="5" fill="currentColor"/><circle cx="32" cy="40" r="4" className="home-dumb-lock__keyhole"/><path d="M30 42h4v8h-4z" className="home-dumb-lock__keyhole"/>
      </svg>{interrupted&&<b className="home-dumb-lock__warning" aria-hidden="true">!</b>}
    </button>{interrupted&&<span className="home-dumb-lock__status" role="status">Blocking interrupted</span>}{error&&<span id="dumb-home-error" className="home-dumb-lock__status" role="alert">{error}</span>}
  </div>;
}
