import { act } from 'react';
import { createRoot } from 'react-dom/client';
import useStartupSnapshot, { captureCovered, currentSkin, resetStartupSnapshotSession, SNAPSHOT_SETTLE_MS, SNAPSHOT_SKIN_KEY, invalidateThemeCapture } from './useStartupSnapshot';
import { buildCapturePayload } from './snapshotPayload';
import { updateStartupSnapshot } from '@/lib/launcherApps';

jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => true, updateStartupSnapshot: jest.fn() }));
jest.mock('./snapshotPayload', () => ({ ...jest.requireActual('./snapshotPayload'), buildCapturePayload: jest.fn() }));
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, container, frame, plateSeenDuringCall;
function Probe({ onHome, skinKey, settled }) { useStartupSnapshot(onHome, skinKey, settled); return null; }
const render = async (onHome, skinKey = 'a', settled = true) => act(async () => root.render(<Probe onHome={onHome} skinKey={skinKey} settled={settled} />));
const makeFrame = (keyboardColor = 'black') => {
  frame?.remove();
  frame = document.createElement('div');
  frame.className = 'nokia-launcher';
  Object.assign(frame.dataset, { appearance: 'nokia', font: 'vt323', keyboardColor });
  const lcd = document.createElement('div'); lcd.className = 'lcd-screen lcd-home';
  const time = document.createElement('button'); time.className = 'lcd-time';
  const span = document.createElement('span'); span.textContent = '16:06'; time.append(span);
  lcd.append(time); frame.append(lcd);
  document.body.append(frame);
};

beforeEach(() => {
  jest.useFakeTimers(); localStorage.clear(); resetStartupSnapshotSession(); updateStartupSnapshot.mockReset();
  plateSeenDuringCall = null;
  updateStartupSnapshot.mockImplementation(async request => {
    if (request.mode === 'capture') plateSeenDuringCall = frame.hasAttribute('data-startup-plate');
    return request.mode === 'capture' ? 'copied' : request.mode === 'cover' ? 'capture-covered' : request.mode === 'uncover' ? 'capture-uncovered' : 'cleared';
  });
  global.requestAnimationFrame = cb => setTimeout(cb, 16);
  buildCapturePayload.mockReset();
  buildCapturePayload.mockImplementation(({ skin }) => ({ mode: 'capture', skin, texts: [], battery: null }));
  makeFrame(); container = document.createElement('div'); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); frame.remove(); frame = null; jest.useRealTimers(); });

const settle = async () => {
  await act(async () => { jest.advanceTimersByTime(SNAPSHOT_SETTLE_MS); });
  for (let i = 0; i < 5; i += 1) await act(async () => { jest.advanceTimersByTime(20); });
};

test('does not hide live Home values until native confirms a protective cover', async () => {
  let cover;
  updateStartupSnapshot.mockImplementation(request => {
    if(request.mode==='cover') return new Promise(resolve=>{cover=resolve;});
    if(request.mode==='capture') return new Promise(()=>{});
    return Promise.resolve('capture-uncovered');
  });
  await render(true);
  await act(async()=>{jest.advanceTimersByTime(SNAPSHOT_SETTLE_MS);});
  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
  expect(updateStartupSnapshot).toHaveBeenCalledWith({mode:'cover'});
  await act(async()=>cover('not_ready'));
  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
  expect(updateStartupSnapshot.mock.calls.some(([request])=>request.mode==='capture')).toBe(false);
});

test('captures once after Home is idle, with the live values hidden only during the capture', async () => {
  await render(true);
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
  await settle();
  expect(updateStartupSnapshot.mock.calls.map(([request])=>request.mode)).toEqual(['cover','capture','uncover']);
  expect(plateSeenDuringCall).toBe(true);
  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
  expect(localStorage.getItem(SNAPSHOT_SKIN_KEY)).toBe(updateStartupSnapshot.mock.calls[1][0].skin);
  await render(false); await render(true); await settle();
  expect(updateStartupSnapshot).toHaveBeenCalledTimes(3);
});

test('leaving Home before it settles captures nothing', async () => {
  await render(true);
  await act(async () => { jest.advanceTimersByTime(SNAPSHOT_SETTLE_MS - 1); });
  await render(false);
  await settle();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
});
test('a theme change cancels a plate waiting for animation frames before native submission', async () => {
  await render(true);
  await act(async () => { jest.advanceTimersByTime(SNAPSHOT_SETTLE_MS); });
  invalidateThemeCapture();
  for(let i=0;i<5;i++) await act(async()=>{jest.advanceTimersByTime(20);});
  expect(updateStartupSnapshot.mock.calls.some(([request])=>request.mode==='capture')).toBe(false);
  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
  expect(localStorage.getItem(SNAPSHOT_SKIN_KEY)).toBeNull();
});

test('never captures during the guide, while a key is pressed, or off the resting Home screen', async () => {
  frame.dataset.guide = 'welcome';
  await render(true); await settle();
  delete frame.dataset.guide;
  const pressed = document.createElement('button'); pressed.setAttribute('data-pressed', 'true'); frame.append(pressed);
  await render(true, 'b'); await settle();
  pressed.remove();
  frame.querySelector('.lcd-screen').className = 'lcd-screen lcd-dial-screen';
  await render(true, 'c'); await settle();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
});

test('an unreproducible screen is never captured and the plate is never left hidden', async () => {
  buildCapturePayload.mockReturnValue(null);
  await render(true); await settle();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
});

test('a failing native call still restores the live values', async () => {
  updateStartupSnapshot.mockImplementation(async () => { throw new Error('bridge'); });
  await render(true); await settle();
  expect(frame.hasAttribute('data-startup-plate')).toBe(false);
  expect(localStorage.getItem(SNAPSHOT_SKIN_KEY)).toBeNull();
});

test('a skin change clears the stored picture at once, then recaptures on Home', async () => {
  await render(true); await settle();
  makeFrame('red');
  await render(false, 'b');
  expect(updateStartupSnapshot).toHaveBeenLastCalledWith({ mode: 'clear' });
  expect(localStorage.getItem(SNAPSHOT_SKIN_KEY)).toBeNull();
  await render(true, 'b'); await settle();
  expect(updateStartupSnapshot.mock.calls.at(-2)[0].mode).toBe('capture');
});

describe('settled Home content', () => {
  test('while Home is not settled nothing clears or captures, even when the stored skin differs', async () => {
    localStorage.setItem(SNAPSHOT_SKIN_KEY, 'other|skin');
    await render(true, 'a', false); await settle();
    await render(true, 'b', false); await settle();
    expect(updateStartupSnapshot).not.toHaveBeenCalled();
    expect(localStorage.getItem(SNAPSHOT_SKIN_KEY)).toBe('other|skin');
  });

  test('once Home settles the normal flow runs: stale picture cleared, then captured when idle', async () => {
    localStorage.setItem(SNAPSHOT_SKIN_KEY, 'other|skin');
    await render(true, 'a', false); await settle();
    expect(updateStartupSnapshot).not.toHaveBeenCalled();
    await render(true, 'a', true);
    expect(updateStartupSnapshot).toHaveBeenCalledWith({ mode: 'clear' });
    await settle();
    expect(updateStartupSnapshot.mock.calls.at(-2)[0].mode).toBe('capture');
  });

  test('a cold start whose stored skin equals the settled skin captures nothing', async () => {
    await render(true, 'a', false);
    localStorage.setItem(SNAPSHOT_SKIN_KEY, currentSkin(frame));
    await render(true, 'a', true);
    updateStartupSnapshot.mockImplementation(async request => (request.mode === 'status' ? 'covered-current' : 'cleared'));
    await act(async () => { captureCovered(); });
    await settle();
    expect(updateStartupSnapshot.mock.calls.map(call => call[0].mode)).toEqual(['status']);
  });

  test('the device corner radii are part of the skin', () => {
    const before = currentSkin(frame);
    window.__nokiaDisplayCorners = { radiiPx: [40, 40, 40, 40] };
    const after = currentSkin(frame);
    delete window.__nokiaDisplayCorners;
    expect(after).not.toBe(before);
  });
});

describe('currentSkin on a real Home fixture', () => {
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
  let fx;
  const build = () => {
    fx?.remove();
    fx = el('div', 'nokia-launcher');
    const lcd = el('div', 'lcd-screen lcd-home');
    const time = el('button', 'lcd-time'); time.append(el('span', '', '16:06'));
    const notifications = el('div', 'lcd-notifications'); notifications.append(el('b', '', '3'));
    const shortcuts = el('div', 'lcd-shortcuts'); shortcuts.append(el('span', 'shortcut', 'Messages'), el('span', 'shortcut', 'Phone'));
    lcd.append(time, el('div', 'lcd-date', 'Mon 9 Nov'), el('div', 'lcd-battery', '80%'), notifications, el('div', 'lcd-carrier', 'Carrier'), shortcuts);
    fx.append(lcd); document.body.append(fx);
    return lcd;
  };
  afterEach(() => { fx?.remove(); fx = null; });

  test('live values never change the skin', () => {
    const lcd = build(); const before = currentSkin(fx);
    lcd.querySelector('.lcd-time span').textContent = '16:07';
    lcd.querySelector('.lcd-date').textContent = 'Tue 10 Nov';
    const battery = lcd.querySelector('.lcd-battery'); battery.textContent = ''; battery.append(el('i', 'level', '55%'));
    lcd.querySelector('.lcd-notifications b').textContent = '12';
    expect(currentSkin(fx)).toBe(before);
  });

  test('a shortcut label, the carrier or a notice changes the skin', () => {
    const lcd = build(); const before = currentSkin(fx);
    lcd.querySelector('.shortcut').textContent = 'Camera';
    const afterShortcut = currentSkin(fx);
    expect(afterShortcut).not.toBe(before);
    lcd.querySelector('.lcd-carrier').textContent = 'Other carrier';
    const afterCarrier = currentSkin(fx);
    expect(afterCarrier).not.toBe(afterShortcut);
    lcd.append(el('div', 'home-notice', 'Set up Home'));
    expect(currentSkin(fx)).not.toBe(afterCarrier);
  });
});

describe('captureCovered', () => {
  beforeEach(async () => { frame.querySelector('.lcd-screen').classList.add('lcd-home'); await render(false, 'a', true); });
  const answer = status => updateStartupSnapshot.mockImplementation(async request => {
    if (request.mode === 'status') return status;
    if (request.mode === 'capture') { plateSeenDuringCall = frame.hasAttribute('data-startup-plate'); return 'copied'; }
    return 'cleared';
  });
  const run = async () => { let p; await act(async () => { p = captureCovered(); }); for (let i = 0; i < 6; i += 1) await act(async () => { jest.advanceTimersByTime(20); }); return p; };

  test('recaptures from the webview only when the covered picture is stale', async () => {
    answer('covered-stale');
    expect(await run()).toBe(true);
    const sent = updateStartupSnapshot.mock.calls.map(call => call[0]);
    expect(sent[0].mode).toBe('status');
    expect(sent[1]).toMatchObject({ mode: 'capture', source: 'webview' });
    expect(plateSeenDuringCall).toBe(true);
    expect(frame.hasAttribute('data-startup-plate')).toBe(false);
  });

  test.each(['covered-current', 'uncovered', null])('%s captures nothing', async status => {
    answer(status);
    expect(await run()).toBe(false);
    expect(updateStartupSnapshot).toHaveBeenCalledTimes(1);
  });
});

describe('captureCovered before Home settles', () => {
  test('returns false without asking native when Home is not settled within 800 ms, and proceeds once settled', async () => {
    await render(false, 'a', false);
    updateStartupSnapshot.mockImplementation(async request => (request.mode === 'status' ? 'covered-stale' : 'copied'));
    let result; let done = false;
    await act(async () => { captureCovered().then(value => { result = value; done = true; }); });
    await act(async () => { jest.advanceTimersByTime(799); });
    expect(done).toBe(false);
    await act(async () => { jest.advanceTimersByTime(2); });
    expect(done).toBe(true);
    expect(result).toBe(false);
    expect(updateStartupSnapshot).not.toHaveBeenCalled();

    let pending;
    await act(async () => { pending = captureCovered(); });
    await render(false, 'a', true);
    for (let i = 0; i < 6; i += 1) await act(async () => { jest.advanceTimersByTime(20); });
    expect(await pending).toBe(true);
    expect(updateStartupSnapshot.mock.calls[0][0].mode).toBe('status');
  });
});
