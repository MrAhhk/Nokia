import { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AlphabetRail from './AlphabetRail';

global.IS_REACT_ACT_ENVIRONMENT = true;
const apps = [{ id: 'a', name: 'Ánh' }, { id: 'd', name: 'Đạt' }, { id: 'n', name: '123' }];
function Picker({ items, onJump, onToggle }) {
  const scrollRef = useRef(null);
  const [selected, setSelected] = useState(['d']);
  return <section>
    <header>Fixed search</header>
    <div className="alphabet-list-region">
      <div ref={scrollRef} data-testid="rows">{items.map(item => <button key={item.id} data-alphabet-row
        aria-pressed={selected.includes(item.id)} onClick={() => {
          onToggle(item.id);
          setSelected(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id]);
        }}>{item.name}</button>)}</div>
      <AlphabetRail items={items} scrollRef={scrollRef} onJump={onJump} />
    </div>
    <footer>Fixed actions</footer>
  </section>;
}

describe('alphabet rail navigation', () => {
  let container, root, jump, toggle;
  const slider = () => container.querySelector('[role=slider]');
  const key = value => act(() => slider().dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true })));
  const pointer = (type, y) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: y, button: 0 });
    Object.defineProperty(event, 'pointerId', { value: 7 });
    act(() => slider().dispatchEvent(event));
  };
  const render = items => act(() => root.render(<Picker items={items} onJump={jump} onToggle={toggle} />));
  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container); jump = jest.fn(); toggle = jest.fn(); render(apps);
    slider().getBoundingClientRect = () => ({ top: 100, height: 300 });
    const rows = container.querySelector('[data-testid=rows]');
    rows.getBoundingClientRect = () => ({ top: 10 });
    [...rows.children].forEach((row, index) => { row.getBoundingClientRect = () => ({ top: 10 + index * 50 - rows.scrollTop }); });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); jest.useRealTimers(); });

  test('a continuous captured scrub jumps through present letters only, once per crossed section', () => {
    pointer('pointerdown', 120); pointer('pointermove', 130); pointer('pointermove', 240); pointer('pointermove', 399); pointer('pointerup', 399);
    expect(jump.mock.calls).toEqual([[0], [1], [2]]);
    expect(container.querySelector('[data-testid=rows]').scrollTop).toBe(100);
    expect(container.querySelector('output').textContent).toBe('#');
    expect(toggle).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[aria-pressed=true]').length).toBe(1);
    expect(container.querySelector('[aria-pressed=true]').textContent).toBe('Đạt');
    act(() => jest.advanceTimersByTime(701));
    expect(container.querySelector('output')).toBeNull();
    expect(container.querySelector('header').parentElement).toBe(container.querySelector('footer').parentElement);
    expect(container.querySelector('[data-testid=rows]').contains(container.querySelector('footer'))).toBe(false);
  });

  test('Up/Down previews skip absent letters; Select jumps and Left returns row focus without toggling', () => {
    act(() => slider().focus());
    key('ArrowDown');
    expect(slider().getAttribute('aria-valuetext')).toBe('D');
    expect(jump).not.toHaveBeenCalled();
    key('Enter'); expect(jump).toHaveBeenLastCalledWith(1);
    key('ArrowLeft');
    expect(document.activeElement.textContent).toBe('Đạt');
    expect(toggle).not.toHaveBeenCalled();
  });

  test('accessible previous/next buttons navigate without selecting a checkbox', () => {
    const next = container.querySelector('[aria-label="Next alphabet section"]');
    act(() => next.click());
    expect(jump).toHaveBeenLastCalledWith(1);
    act(() => container.querySelector('[aria-label="Previous alphabet section"]').click());
    expect(jump).toHaveBeenLastCalledWith(0);
    expect(toggle).not.toHaveBeenCalled();
    act(() => container.querySelector('[data-alphabet-row]').click());
    expect(toggle).toHaveBeenCalledWith('a');
  });

  test('Back cancels an uncommitted letter preview and restores the original row focus', () => {
    act(() => slider().focus());
    key('ArrowDown'); key('Escape');
    expect(document.activeElement.textContent).toBe('Ánh');
    expect(jump).not.toHaveBeenCalled();
    expect(toggle).not.toHaveBeenCalled();
  });

  test('query replacement resets the index to current matches while preserving selected IDs', () => {
    key('End'); key('Enter');
    render([apps[1]]);
    expect(slider().getAttribute('aria-valuetext')).toBe('D');
    key('Enter'); expect(jump).toHaveBeenLastCalledWith(0);
    expect(container.querySelector('[aria-pressed=true]').textContent).toBe('Đạt');
    render([]);
    expect(container.querySelector('[data-alphabet-rail]')).toBeNull();
    expect(toggle).not.toHaveBeenCalled();
  });

  test('cancelled gesture and unrelated pointer cannot continue scrubbing', () => {
    pointer('pointerdown', 120); pointer('pointercancel', 120); pointer('pointermove', 390);
    expect(jump.mock.calls).toEqual([[0]]);
    expect(toggle).not.toHaveBeenCalled();
  });
  test('discrete jumps glide, scrubbing stays direct and reduced motion never glides', () => {
    const rows=container.querySelector('[data-testid=rows]');rows.scrollTo=jest.fn();
    const previous=window.matchMedia;
    window.matchMedia=jest.fn(()=>({matches:false}));
    try {
      act(()=>container.querySelector('[aria-label="Next alphabet section"]').click());
      expect(rows.scrollTo).toHaveBeenLastCalledWith({top:50,behavior:'smooth'});
      pointer('pointerdown',399);
      expect(rows.scrollTo).toHaveBeenLastCalledWith({top:100,behavior:'instant'});
      pointer('pointerup',399);window.matchMedia=jest.fn(()=>({matches:true}));
      act(()=>container.querySelector('[aria-label="Previous alphabet section"]').click());
      expect(rows.scrollTo).toHaveBeenLastCalledWith({top:50,behavior:'instant'});
    } finally {if(previous)window.matchMedia=previous;else delete window.matchMedia;}
  });

});
