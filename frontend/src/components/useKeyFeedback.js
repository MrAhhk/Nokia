import { useCallback, useEffect, useRef } from 'react';

// Per-pointer visual ownership. No React render, native call, layout read or timer per key.

// One stroke per tap, matching the key that was pressed: a number key sinks, the D-pad ring tilts toward the pressed
// direction (same angles as the held CSS state), and Centre sinks only the centre key. Each spec lists press / small
// overshoot / rest with identical transform functions so the browser interpolates them cleanly.
const PRESS_MS = 90;
const RETURN_MS = 230;
const DPAD_TILT = Object.freeze({
  up: ['rotateX(8deg) translateY(1px)', 'rotateX(-1.2deg) translateY(0px)', 'rotateX(0deg) translateY(0px)'],
  down: ['rotateX(-8deg) translateY(1px)', 'rotateX(1.2deg) translateY(0px)', 'rotateX(0deg) translateY(0px)'],
  left: ['rotateY(-8deg) translateY(1px)', 'rotateY(1.2deg) translateY(0px)', 'rotateY(0deg) translateY(0px)'],
  right: ['rotateY(8deg) translateY(1px)', 'rotateY(-1.2deg) translateY(0px)', 'rotateY(0deg) translateY(0px)'],
});
function strokeFor(key) {
  const sidephone = key.closest('[data-appearance]')?.dataset.appearance === 'sidephone';
  const pad = key.closest('.physical-dpad');
  if (!pad) {
    const press = sidephone ? 'translateY(2px) scaleY(.98)' : 'translateY(3px) scaleY(.95)';
    return { target: key.querySelector('.physical-key__face'), frames: [press, 'translateY(-.45px) scaleY(1.005)', 'translateY(0) scaleY(1)'] };
  }
  const direction = ['up', 'down', 'left', 'right', 'select'].find(name => key.classList.contains(`physical-dpad__hit--${name}`));
  if (direction === 'select') {
    // Sidephone centres its cap with a translate; keep that offset in every frame.
    const base = sidephone ? 'translate(-50%,-50%) ' : '';
    return { target: pad.querySelector('.physical-dpad__cap'),
      frames: [`${base}translateY(2px) scale(.97)`, `${base}translateY(-.4px) scale(1.004)`, `${base}translateY(0px) scale(1)`] };
  }
  const tilt = DPAD_TILT[direction];
  if (!tilt) return { target: null, frames: [] };
  const depth = sidephone ? 'perspective(220px) ' : '';
  return { target: pad.querySelector('.physical-dpad__rocker'), frames: tilt.map(value => depth + value) };
}
export default function useKeyFeedback() {
  const pointers = useRef(new Map());
  const pulses = useRef(new Map());
  // One motion per press, driven only here (CSS no longer moves keys, so nothing can fight it): down smoothly on
  // press and hold there; on release, finish the way down if a quick tap has not reached the bottom yet, then spring
  // back once with a small overshoot. A new press cancels whatever is running; there is never an animation queue.
  const paint = useCallback((key, held) => {
    if (key.hasAttribute('data-pressed') === held) return;
    const stroke = strokeFor(key);
    const target = stroke.target;
    const still = !target?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (held) {
      key.setAttribute('data-pressed', 'true');
      if (still) return;
      pulses.current.get(target)?.cancel();
      try {
        const down = target.animate([{ transform: stroke.frames[2] }, { transform: stroke.frames[0] }],
          { duration: PRESS_MS, easing: 'cubic-bezier(.3,0,.25,1)', fill: 'forwards' });
        pulses.current.set(target, down);
      } catch (_) { /* Older providers simply show no travel. */ }
      return;
    }
    key.removeAttribute('data-pressed');
    const down = pulses.current.get(target);
    if (still || !down) return;
    const springBack = () => {
      if (pulses.current.get(target) !== down) return; // a newer press owns this target
      const [press, overshoot, rest] = stroke.frames;
      try {
        const up = target.animate([
          { transform: press },
          { transform: overshoot, offset: .62, easing: 'ease-out' },
          { transform: rest },
        ], { duration: RETURN_MS, easing: 'cubic-bezier(.2,.7,.3,1)' });
        down.cancel();
        pulses.current.set(target, up);
        const finish = () => { if (pulses.current.get(target) === up) pulses.current.delete(target); };
        up.onfinish = finish; up.oncancel = finish;
      } catch (_) { down.cancel(); pulses.current.delete(target); }
    };
    if (down.playState === 'finished') springBack(); else down.onfinish = springBack;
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
