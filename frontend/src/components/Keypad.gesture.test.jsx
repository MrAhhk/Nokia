import { act } from 'react';
import { createRoot } from 'react-dom/client';
import Keypad from './Keypad';

// User report (2026-11-19): going to Recent apps or Home with the swipe gesture switched the torch on,
// because the swipe starts on the 0 key and hold-0 is the torch.
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, host, press;
const zero = () => host.querySelector('[data-testid=keypad-btn-0]');
const pointer = (type, x, y, target = zero()) => act(() => {
  (type === 'pointermove' ? document : target).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
});
const click = () => act(() => zero().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
beforeEach(() => {
  jest.useFakeTimers(); host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host); press = jest.fn();
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={press} />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); jest.useRealTimers(); });

test('holding 0 still turns the torch on, and a tap still types 0', () => {
  pointer('pointerdown', 100, 500); act(() => jest.advanceTimersByTime(400)); pointer('pointerup', 100, 500); click();
  expect(press.mock.calls).toEqual([['FLASHLIGHT']]);
  act(() => jest.advanceTimersByTime(500)); press.mockClear();
  pointer('pointerdown', 100, 500); act(() => jest.advanceTimersByTime(80)); pointer('pointerup', 100, 500); click();
  expect(press.mock.calls).toEqual([['0']]);
});

test('a swipe that starts on 0 and moves away (Home / Recent apps) never turns the torch on or types 0', () => {
  pointer('pointerdown', 100, 500);
  act(() => jest.advanceTimersByTime(100));
  pointer('pointermove', 100, 440); // finger slides up
  act(() => jest.advanceTimersByTime(800)); // swipe-and-hold for Recent apps
  pointer('pointerup', 100, 300); click();
  expect(press).not.toHaveBeenCalled();
});

test('a small finger wobble during a hold is still a hold', () => {
  pointer('pointerdown', 100, 500); pointer('pointermove', 104, 497);
  act(() => jest.advanceTimersByTime(400)); pointer('pointerup', 104, 497); click();
  expect(press.mock.calls).toEqual([['FLASHLIGHT']]);
});

test('a touch on the bottom gesture strip is ignored entirely', () => {
  pointer('pointerdown', 100, window.innerHeight - 10);
  act(() => jest.advanceTimersByTime(800)); pointer('pointerup', 100, window.innerHeight - 10); click();
  expect(press).not.toHaveBeenCalled();
});
