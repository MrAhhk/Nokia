import { useCallback, useEffect, useRef } from 'react';

// Per-pointer visual ownership. No React render, native call, layout read or timer per key.
export default function useKeyFeedback() {
  const pointers = useRef(new Map());
  const pressTimes = useRef(new WeakMap());
  const pulses = useRef(new Map());
  const paint = useCallback((key, held) => {
    if (key.hasAttribute('data-pressed') === held) return;
    const pad = key.closest('.physical-dpad');
    const target = key.querySelector('.physical-key__face') || pad?.querySelector('.physical-dpad__rocker');
    pulses.current.get(target)?.cancel();pulses.current.delete(target);
    if (held) {
      key.setAttribute('data-pressed', 'true');
      pressTimes.current.set(key, performance.now());
      return;
    }
    key.removeAttribute('data-pressed');
    const started = pressTimes.current.get(key);
    pressTimes.current.delete(key);
    // A short tap can cross a frame boundary without reaching visible travel.
    // Complete one full stroke rather than reversing a barely-started press.
    // A new press cancels this pulse; there is never an animation queue.
    if (!Number.isFinite(started) || performance.now() - started >= 100 || !target?.animate ||
        pad?.querySelector('[data-pressed=true]') || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    try {
      const press = key.closest('[data-appearance]')?.dataset.appearance === 'sidephone'
        ? 'translateY(2px) scaleY(.98)' : 'translateY(3px) scaleY(.95)';
      // Segment easing preserves ~91ms of downward travel. Applying the old
      // fast easing to the whole timeline compressed that stroke to ~30ms.
      const animation = target.animate([
        { offset: 0, easing: 'cubic-bezier(.25,.1,.25,1)' },
        { transform: press, offset: .35, easing: 'cubic-bezier(.3,0,.25,1)' },
        { transform: 'translateY(-.45px) scaleY(1.005)', offset: .8, easing: 'ease-out' },
        { transform: 'translateY(0) scaleY(1)' },
      ], { duration: 260, easing: 'linear' });
      pulses.current.set(target, animation);
      const finish = () => { if (pulses.current.get(target) === animation) pulses.current.delete(target); };
      animation.onfinish = finish;animation.oncancel = finish;
    } catch (_) { /* Older providers retain ordinary transform feedback. */ }
  }, []);
  const release = useCallback(event => {
    const id = `${event.pointerType === 'touch' ? 'touch-pointer' : 'pointer'}:${event.pointerId}`;
    const key = pointers.current.get(id);
    pointers.current.delete(id);
    if (key && !Array.from(pointers.current.values()).includes(key)) paint(key, false);
  }, [paint]);
  const syncTouches = useCallback(event => {
    // TouchList is authoritative on phones. Pointer capture/primary-pointer
    // transitions must not discard other fingers that are still on the glass.
    const active = new Map();
    for (const touch of Array.from(event.touches || [])) {
      const key = touch.target?.closest?.('button');
      if (key && event.currentTarget.contains(key)) active.set(`touch:${touch.identifier}`, key);
    }
    const affected = new Set();
    pointers.current.forEach((key, id) => {
      // TouchList, when delivered, replaces the provisional PointerEvent owner.
      // Providers that deliver only PointerEvents still get immediate feedback.
      if (id.startsWith('touch-pointer:') || (id.startsWith('touch:') && !active.has(id))) {
        pointers.current.delete(id); affected.add(key);
      }
    });
    active.forEach((key, id) => {
      const previous = pointers.current.get(id);
      if (previous !== key) {
        if (previous) affected.add(previous);
        pointers.current.set(id, key);affected.add(key);
      }
    });
    const held = new Set(pointers.current.values());
    affected.forEach(key => paint(key, held.has(key)));
  }, [paint]);
  const clear = useCallback(() => {
    pointers.current.forEach(key => key.removeAttribute('data-pressed'));
    pointers.current.clear();
    pulses.current.forEach(animation => animation.cancel());pulses.current.clear();
  }, []);
  useEffect(() => {
    const hidden = () => { if (document.hidden) clear(); };
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('blur', clear); document.removeEventListener('visibilitychange', hidden); clear(); };
  }, [clear]);
  return {
    onPointerDownCapture: event => {
      const key = event.target.closest('button');
      if (!key || !event.currentTarget.contains(key)) return;
      release(event);
      pointers.current.set(`${event.pointerType === 'touch' ? 'touch-pointer' : 'pointer'}:${event.pointerId}`, key);
      paint(key, true);
      if (event.pointerType !== 'touch') {
        try { key.setPointerCapture?.(event.pointerId); } catch (_) { /* Cancel still clears ownership. */ }
      }
    },
    onPointerUpCapture: release,
    onPointerCancelCapture: release,
    onLostPointerCaptureCapture: event => { if (event.pointerType !== 'touch') release(event); },
    onTouchStartCapture: syncTouches,
    onTouchMoveCapture: syncTouches,
    onTouchEndCapture: syncTouches,
    onTouchCancelCapture: syncTouches,
    onKeyDownCapture: event => {
      if ([' ', 'Enter'].includes(event.key) && event.target.matches('button')) paint(event.target, true);
    },
    onKeyUpCapture: event => { if ([' ', 'Enter'].includes(event.key)) paint(event.target, false); },
    onBlurCapture: event => {
      if (!Array.from(pointers.current.values()).includes(event.target)) event.target.removeAttribute('data-pressed');
    },
  };
}
