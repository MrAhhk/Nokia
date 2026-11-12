import { act } from 'react';
import { createRoot } from 'react-dom/client';
import HomeDumbModeLock from './HomeDumbModeLock';

global.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const off = { active: false, state: 'OFF', enforcementAvailable: true };
beforeEach(() => { host = document.createElement('div'); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); jest.restoreAllMocks(); });
const render = props => act(() => root.render(<HomeDumbModeLock snapshot={off} {...props} />));
const button = () => host.querySelector('button');

test('startup renders the authoritative on/off icon without inventing a transition', () => {
  render({}); expect(button().dataset.state).toBe('off');
  render({ snapshot: { ...off, active: true, state: 'ACTIVE' } });
  expect(button().dataset.state).toBe('on');
  expect(button().className).not.toMatch(/is-(opening|closing)/);
});

test('missing enforcement stays visibly interrupted while retaining recovery access', () => {
  const open = jest.fn();
  render({ snapshot: { ...off, active: true, enforcementAvailable: false }, onOpen: open });
  expect(button().dataset.state).toBe('interrupted');
  expect(button().getAttribute('aria-label')).toContain('blocking interrupted');
  expect(host.querySelector('[role=status]').textContent).toBe('Blocking interrupted');
  act(() => button().click()); expect(open).toHaveBeenCalledTimes(1);
});

test('loading and in-flight activation disable duplicate actions and surface failure accessibly', () => {
  render({ snapshot: { ...off, state: 'LOADING' } }); expect(button().disabled).toBe(true);
  render({ busy: true }); expect(button().disabled).toBe(true);
  render({ error: 'Could not turn on' });
  expect(button().disabled).toBe(false);
  expect(button().getAttribute('aria-describedby')).toBe(host.querySelector('[role=alert]').id);
});

test('only the shackle animation completes a confirmed transition', () => {
  const done = jest.fn();
  render({ transition: { id: 8, direction: 'closing' }, onTransitionDone: done });
  expect(button().className).toContain('is-closing');
  act(() => button().dispatchEvent(new Event('animationend', { bubbles: true })));
  expect(done).not.toHaveBeenCalled();
  act(() => host.querySelector('.home-dumb-lock__shackle').dispatchEvent(new Event('animationend', { bubbles: true })));
  expect(done).toHaveBeenCalledTimes(1);
});

test('reduced motion acknowledges the transition immediately', () => {
  const original = window.matchMedia;
  window.matchMedia = () => ({ matches: true });
  const done = jest.fn();
  try {
    render({ transition: { id: 9, direction: 'opening' }, onTransitionDone: done });
    expect(done).toHaveBeenCalledTimes(1);
  } finally { window.matchMedia = original; }
});
