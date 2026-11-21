import { useEffect, useMemo, useRef, useState } from 'react';
import { buildAlphabetIndex, getAlphabetLabel } from '../domain/alphabetIndex';
import './AlphabetRail.css';

const rowAt = (scrollRef, index) => {
  const container = scrollRef?.current;
  if (!container) return null;
  const marked = container.querySelectorAll('[data-alphabet-row]');
  return (marked.length ? marked : container.children)[index] || null;
};

// Explicit ownership survives pointer, keyboard and accessibility-triggered jumps.
// The selected-row follower consumes this intent instead of issuing a competing scroll.
const pendingJumps = new WeakMap();
export function consumeAlphabetJump(container, items, index) {
  const pending = pendingJumps.get(container);
  pendingJumps.delete(container);
  return pending?.items === items && pending.index === index;
}

// The only mutation is navigation. This owner deliberately knows no row action.
export default function AlphabetRail({ items = [], getLabel = getAlphabetLabel, scrollRef, onJump }) {
  const sections = useMemo(() => buildAlphabetIndex(items, getLabel), [items, getLabel]);
  const [currentKey, setCurrentKey] = useState(null);
  const [showLetter, setShowLetter] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [touched, setTouched] = useState(false); // focus came from a finger: no keyboard outline
  const [markerCount, setMarkerCount] = useState(7);
  const trackRef = useRef(null);
  const scrub = useRef(null);
  const hideTimer = useRef(null);
  const lastJump = useRef(null);
  const lastRow = useRef(0);
  const current = Math.max(0, sections.findIndex(section => section.key === currentKey));

  useEffect(() => {
    // A query can replace the complete index while a finger is still down.
    scrub.current = null; setScrubbing(false);
    lastJump.current = null;
    lastRow.current = 0;
    setCurrentKey(null);
    setShowLetter(false);
    clearTimeout(hideTimer.current);
  }, [items, getLabel]);
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setMarkerCount(Math.max(2, Math.floor(entry.contentRect.height / 18)));
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [sections.length]);

  const reveal = section => {
    setCurrentKey(section.key);
    setShowLetter(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShowLetter(false), 700);
  };
  const jump = position => {
    const section = sections[position];
    if (!section) return;
    lastRow.current = section.index;
    reveal(section);
    const container = scrollRef?.current;
    const row = rowAt(scrollRef, section.index);
    if (container && row) {
      const top = row.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
      const nextTop = Math.max(0, top);
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (container.scrollTo) container.scrollTo({ top: nextTop, behavior: scrub.current !== null || reduced ? 'instant' : 'smooth' });
      else container.scrollTop = nextTop;
    }
    if (container) pendingJumps.set(container, { items, index: section.index });
    onJump?.(section.index);
  };
  const scrubAt = clientY => {
    const bounds = trackRef.current?.getBoundingClientRect();
    if (!bounds || bounds.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    const position = Math.min(sections.length - 1, Math.floor(ratio * sections.length));
    if (lastJump.current !== position) { lastJump.current = position; jump(position); }
  };
  const returnToRow = () => {
    // Leaving a preview must return to the existing list selection, rather
    // than silently moving its DOM focus to an uncommitted section.
    const selected = scrollRef?.current?.querySelector('[data-selected-app-row="true"]');
    const row = selected || rowAt(scrollRef, lastRow.current);
    row?.focus({ preventScroll: true });
    setShowLetter(false);
  };
  const keyDown = event => {
    const key = event.key;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'Home', 'End', 'Enter', ' ', 'Escape', 'Backspace'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    setTouched(false);
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End') {
      const position = key === 'Home' ? 0 : key === 'End' ? sections.length - 1 :
        Math.max(0, Math.min(sections.length - 1, current + (key === 'ArrowUp' ? -1 : 1)));
      if (sections[position]) reveal(sections[position]);
    } else if (key === 'Enter' || key === ' ') jump(current);
    else returnToRow();
  };

  if (!sections.length) return null;
  const active = sections[current];
  const progress = sections.length > 1 ? current / (sections.length - 1) : 0;
  const visibleMarkers = sections.filter((_, index) => sections.length <= markerCount ||
    index === 0 || index === sections.length - 1 ||
    Array.from({ length: Math.max(0, markerCount - 2) }, (__, i) =>
      Math.round((i + 1) * (sections.length - 1) / (markerCount - 1))).includes(index));

  return <nav className={`alphabet-rail ${scrubbing ? 'is-scrubbing' : ''} ${touched ? 'is-touched' : ''}`} style={{'--rail-progress':progress}} data-alphabet-rail aria-label="Alphabet navigation" onKeyDown={keyDown}>
    <button className="alphabet-rail__step" type="button" aria-label="Previous alphabet section"
      disabled={current === 0} onClick={() => jump(current - 1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 10 4-4 4 4"/></svg></button>
    <div className="alphabet-rail__track" ref={trackRef} role="slider" tabIndex={0}
      aria-label="Alphabet section" aria-orientation="vertical" aria-valuemin={1}
      aria-valuemax={sections.length} aria-valuenow={current + 1} aria-valuetext={active.label}
      onPointerDown={event => {
        if (event.button != null && event.button !== 0) return;
        event.preventDefault(); event.stopPropagation();
        setTouched(true);
        event.currentTarget.focus({ preventScroll: true });
        scrub.current = event.pointerId; setScrubbing(true); lastJump.current = null;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        scrubAt(event.clientY);
      }}
      onPointerMove={event => { if (scrub.current !== null && scrub.current === event.pointerId) { event.preventDefault(); scrubAt(event.clientY); } }}
      onPointerUp={event => {
        if (scrub.current !== event.pointerId) return;
        scrubAt(event.clientY); scrub.current = null; setScrubbing(false);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { scrub.current = null; setScrubbing(false); }}
      onLostPointerCapture={() => { scrub.current = null; setScrubbing(false); }}>
      <span className="alphabet-rail__cursor" aria-hidden="true">{active.label}</span>
      {visibleMarkers.map(section => <span key={section.key} aria-hidden="true"
        className={`alphabet-rail__marker ${section.key === active.key ? 'is-current' : ''}`}>{section.label}</span>)}
    </div>
    <button className="alphabet-rail__step" type="button" aria-label="Next alphabet section"
      disabled={current === sections.length - 1} onClick={() => jump(current + 1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>
    {showLetter && <output className="alphabet-rail__letter" aria-live="polite">{active.label}</output>}
  </nav>;
}
