import { act } from 'react';
import { createRoot } from 'react-dom/client';
import Keypad from './Keypad';
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, host, press;
const render = enabled => act(() => root.render(<Keypad variant="launcher" dumbModeShortcutEnabled={enabled} onKeypadPress={press} />));
const send = type => act(() => host.querySelector('[data-testid=keypad-btn-star]').dispatchEvent(type === 'click'
  ? new MouseEvent(type, { bubbles: true, detail: 1 }) : new Event(type, { bubbles: true, cancelable: true })));
beforeEach(() => { jest.useFakeTimers(); host = document.createElement('div'); root = createRoot(host); press = jest.fn(); });
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

test('idle Home star retains the short action, while hold emits one intent and consumes the release click', () => {
  render(true);
  send('pointerdown'); act(() => jest.advanceTimersByTime(100)); send('pointerup'); send('click');
  expect(press.mock.calls).toEqual([['*']]);
  act(() => jest.advanceTimersByTime(500)); press.mockClear();
  send('pointerdown'); act(() => jest.advanceTimersByTime(600)); send('pointerup'); send('click');
  expect(press.mock.calls).toEqual([['DUMB_MODE']]);
});

test('outside the idle Home context, star keeps its existing immediate meaning', () => {
  render(false); send('pointerdown'); act(() => jest.advanceTimersByTime(600)); send('pointerup'); send('click');
  expect(press.mock.calls).toEqual([['*']]);
});

test('cancellation cannot turn into a late hold', () => {
  render(true); send('pointerdown'); send('pointercancel'); act(() => jest.advanceTimersByTime(600));
  expect(press).not.toHaveBeenCalled();
});

test('leaving idle Home cancels a pending star hold', () => {
  render(true); send('pointerdown'); act(() => jest.advanceTimersByTime(100)); render(false);
  act(() => jest.advanceTimersByTime(600)); send('pointerup'); send('click');
  expect(press).not.toHaveBeenCalled();
});
