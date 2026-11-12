import { act } from 'react';
import { createRoot } from 'react-dom/client';
import NokiaLauncher from './NokiaLauncher';
import * as api from '@/lib/launcherApps';

global.IS_REACT_ACT_ENVIRONMENT = true;
let root, container, emit;
const game = { id: 'example.game/Main', packageName: 'example.game', name: 'Game' };
const tool = { id: 'example.tool/Main', packageName: 'example.tool', name: 'Tool' };
const active = { state: 'ACTIVE', active: true, revision: 1, blockedIds: ['example.game'], mandatoryIds: ['example.game'], enforcementAvailable: true };
const off = { ...active, state: 'OFF', active: false, revision: 3, blockedIds: [], savedIds: ['example.game'], hasSavedSelection: true, defaultLauncherAvailable: true, accessibilityAvailable: true };
beforeEach(() => {
  localStorage.clear();
  window.Capacitor = { isNativePlatform: () => true };
  localStorage.setItem('nokia-launcher.onboarding', JSON.stringify({ completed: true }));
  localStorage.setItem('nokia-launcher-system-tone-setup.v1', 'skipped');
  jest.spyOn(api, 'getDeviceStatus').mockResolvedValue({});
  jest.spyOn(api, 'getDumbModeState').mockResolvedValue(active);
  jest.spyOn(api, 'getDumbModeApps').mockResolvedValue({ apps: [{ ...game, mandatory: true }, tool], snapshot: active });
  jest.spyOn(api, 'activateDumbMode').mockResolvedValue({ ...active, revision: 4 });
  jest.spyOn(api, 'subscribeToDumbModeUpdates').mockImplementation(callback => { emit = callback; return jest.fn(); });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); delete window.Capacitor; jest.restoreAllMocks(); });
const mount = () => act(async () => root.render(<NokiaLauncher apps={[game, tool]} />));
const click = selector => act(async () => container.querySelector(selector).click());
const holdStar = async () => {
  await act(async () => container.querySelector('[data-testid=keypad-btn-star]').dispatchEvent(new Event('pointerdown', { bubbles: true })));
  await act(async () => jest.advanceTimersByTime(400));
  await act(async () => {
    const star = container.querySelector('[data-testid=keypad-btn-star]');
    star.dispatchEvent(new Event('pointerup', { bubbles: true })); star.click();
  });
};
const useOff = snapshot => {
  api.getDumbModeState.mockResolvedValue(snapshot);
  api.getDumbModeApps.mockResolvedValue({ apps: [{ ...game, mandatory: true }, tool], snapshot });
};

test('inventory-only revisions invalidate saved catalog and older events cannot resurrect it',async()=>{
  const first={...off,inventoryRevision:1};useOff(first);
  await mount();await click('[data-testid=home-dumb-lock]');
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(1);
  await click('[aria-label="Home"]');
  const next={...off,inventoryRevision:2};
  api.getDumbModeApps.mockResolvedValue({snapshot:next,apps:[{...game,mandatory:true},{id:'new',name:'Installed social',newlySuggested:true,selected:true}]});
  await act(async()=>emit(next));await click('[data-testid=home-dumb-lock]');
  expect(container.querySelector('input[aria-label="Installed social"]').checked).toBe(true);
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(2);
  await click('[aria-label="Home"]');await act(async()=>emit(first));
  await click('[data-testid=home-dumb-lock]');
  expect(container.querySelector('input[aria-label="Installed social"]').checked).toBe(true);
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(2);
});
test('native policy hides blocked drawer packages, keeps Snake, and restores packages after unlock', async () => {
  await mount();
  await click('[aria-label="Settings or Back"]');
  expect(container.querySelector('[data-testid="settings-item-snake"]')).not.toBeNull();
  expect(container.textContent).toContain('Dumb Mode');
  await click('[aria-label="Home"]');
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Menu').click());
  expect(container.querySelector(`[data-testid="app-list-item-${game.id}"]`)).toBeNull();
  expect(container.querySelector(`[data-testid="app-list-item-${tool.id}"]`)).not.toBeNull();
  await act(async () => emit({ ...active, state: 'OFF', active: false, revision: 2, blockedIds: [] }));
  expect(container.querySelector(`[data-testid="app-list-item-${game.id}"]`)).not.toBeNull();
});
test('active Dumb Mode keeps its outside Settings switch marked active', async () => {
  await mount();
  await click('[aria-label="Settings or Back"]');
  const row = container.querySelector('[role="switch"]');
  expect(row).not.toBeNull();
  expect(row.getAttribute('aria-label')).toBe('Dumb Mode · On');
  expect(row.className).toContain('is-dumb-mode-active');
  expect(row.querySelector('.lcd-setting-switch').className).toContain('is-on');
});
test('opening Dumb Mode does not replace Settings with a temporary loading screen', async () => {
  await mount();
  await click('[aria-label="Settings or Back"]');
  await click('[data-testid="settings-item-dumb-mode"]');
  expect(container.querySelector('[aria-label="Loading Dumb Mode"]')).toBeNull();
  expect(container.querySelector('[aria-label="Dumb Mode"]')).not.toBeNull();
});
test('slow bootstrap result cannot undo a newer native policy event', async () => {
  let resolve;
  api.getDumbModeState.mockReturnValue(new Promise(done => { resolve = done; }));
  await mount();
  await act(async () => emit(active));
  await act(async () => resolve({ ...active, state: 'OFF', active: false, revision: 0, blockedIds: [] }));
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Menu').click());
  expect(container.querySelector(`[data-testid="app-list-item-${game.id}"]`)).toBeNull();
});

test('confirmed saved hold activates once, changes the icon only after native acknowledgement, and never replays on Home return', async () => {
  jest.useFakeTimers(); useOff(off);
  let complete;
  api.activateDumbMode.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  try {
    await mount();
    const lock = () => container.querySelector('[data-testid=home-dumb-lock]');
    expect(lock().className).not.toMatch(/is-(closing|opening)/);
    await holdStar();
    expect(api.activateDumbMode).toHaveBeenCalledTimes(1);
    expect(api.activateDumbMode).toHaveBeenCalledWith({ reuseSaved: true, expectedRevision: 3 });
    expect(lock().dataset.state).toBe('off'); expect(lock().disabled).toBe(true);
    await holdStar(); expect(api.activateDumbMode).toHaveBeenCalledTimes(1);
    await act(async () => complete({ ...active, revision: 4 }));
    expect(lock().dataset.state).toBe('on'); expect(lock().className).toContain('is-closing');
    await act(async () => container.querySelector('.home-dumb-lock__shackle').dispatchEvent(new Event('animationend', { bubbles: true })));
    expect(lock().className).not.toContain('is-closing');
    await act(async () => emit({ ...active, revision: 5 }));
    expect(lock().className).not.toContain('is-closing');
    await click('[aria-label="Settings or Back"]'); await click('[aria-label="Home"]');
    expect(lock().className).not.toMatch(/is-(closing|opening)/);
  } finally { jest.useRealTimers(); }
});

test('first hold without confirmed settings opens the picker without activating', async () => {
  jest.useFakeTimers(); useOff({ ...off, savedIds: [], hasSavedSelection: false });
  try {
    await mount(); await holdStar();
    expect(container.querySelector('.dm-header h2').textContent).toBe('Block distractions');
    expect(api.activateDumbMode).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

test('active startup has no animation and a held star opens details without unlocking', async () => {
  jest.useFakeTimers();
  try {
    await mount();
    expect(container.querySelector('[data-testid=home-dumb-lock]').className).not.toMatch(/is-(closing|opening)/);
    await holdStar();
    expect(container.querySelector('.dm-header h2').textContent).toBe('Dumb Mode');
    expect(container.textContent).toContain('You’re in Dumb Mode');
    expect(api.activateDumbMode).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

test('failed saved activation stays off and exposes recovery without a success animation', async () => {
  jest.useFakeTimers(); useOff(off); api.activateDumbMode.mockRejectedValue(Error('unavailable'));
  try {
    await mount(); await holdStar();
    const lock = container.querySelector('[data-testid=home-dumb-lock]');
    expect(lock.dataset.state).toBe('off'); expect(lock.disabled).toBe(false);
    expect(lock.className).not.toMatch(/is-(closing|opening)/);
    expect(container.querySelector('#dumb-home-error').textContent).toContain('Could not turn on');
  } finally { jest.useRealTimers(); }
});

test('physical Right/Down/Select previews and jumps within the Settings rail, then Back restores the row', async () => {
  await mount(); await click('[aria-label="Settings or Back"]');
  await click('[aria-label="Right"]');
  const slider = container.querySelector('[role=slider]');
  expect(document.activeElement).toBe(slider);
  await click('[aria-label="Down"]');
  expect(slider.getAttribute('aria-valuetext')).toBe('C');
  await click('[aria-label="Select"]');
  expect(container.querySelector('[data-testid=screen-settings]')).not.toBeNull();
  expect(document.activeElement).toBe(slider);
  await click('[aria-label="Settings or Back"]');
  expect(document.activeElement).toBe(container.querySelector('[data-testid=settings-item-customization]'));
});

test('pointer-operated D-pad preserves LCD rail focus across browser focus defaults', async () => {
  await mount(); await click('[aria-label="Settings or Back"]');
  const pointerPress = async label => {
    const button = container.querySelector(`[aria-label="${label}"]`);
    await act(async () => {
      const event = new Event('pointerdown', { bubbles: true, cancelable: true });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' } });
      // jsdom omits browser pointer defaults; emulate the focus default only
      // when the control has not intentionally suppressed it.
      if (button.dispatchEvent(event)) button.focus();
      button.dispatchEvent(new Event('pointerup', { bubbles: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
  };
  await pointerPress('Right');
  const slider = container.querySelector('[role=slider]');
  expect(document.activeElement).toBe(slider);
  await pointerPress('Down'); expect(slider.getAttribute('aria-valuetext')).toBe('C');
  await pointerPress('Select');
  expect(document.activeElement).toBe(slider);
  expect(container.querySelector('[data-testid=screen-settings]')).not.toBeNull();
  await pointerPress('Left');
  expect(document.activeElement).toBe(container.querySelector('[data-testid=settings-item-customization]'));
});

test('picker physical rail previews and jumps without toggling, and Back returns to a focusable row', async () => {
  jest.useFakeTimers(); useOff({ ...off, savedIds: [], hasSavedSelection: false });
  try {
    await mount(); await holdStar();
    const checkedBefore = [...container.querySelectorAll('.dm-app-row input')].map(input => input.checked);
    await click('[aria-label="Right"]');
    const slider = container.querySelector('[role=slider]');
    expect(document.activeElement).toBe(slider);
    await click('[aria-label="Down"]'); await click('[aria-label="Select"]');
    expect(document.activeElement).toBe(slider);
    expect([...container.querySelectorAll('.dm-app-row input')].map(input => input.checked)).toEqual(checkedBefore);
    await click('[aria-label="Settings or Back"]');
    expect(container.querySelector('.dm-header h2').textContent).toBe('Block distractions');
    expect(document.activeElement.matches('[data-alphabet-row]')).toBe(true);
    expect([...container.querySelectorAll('.dm-app-row input')].map(input => input.checked)).toEqual(checkedBefore);
  } finally { jest.useRealTimers(); }
});



test('slow app inventory keeps Settings visible, then opens a populated picker directly', async () => {
  useOff({...off,hasSavedSelection:false});
  let finish;api.getDumbModeApps.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
  await mount();await click('[aria-label="Settings or Back"]');
  await click('[data-testid="settings-item-dumb-mode"]');
  expect(container.querySelector('[data-testid=screen-settings]')).not.toBeNull();
  expect(container.querySelector('.dumb-mode')).toBeNull();
  await act(async()=>finish({apps:[{...game,mandatory:true},tool],snapshot:off}));
  expect(container.querySelector('.dm-app-row')).not.toBeNull();
  expect(container.textContent).not.toMatch(/loading apps|please wait/i);
});


test('leaving and returning to Settings cancels an unfinished Dumb Mode entry', async () => {
  useOff(off);let finish;
  api.getDumbModeApps.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
  await mount();await click('[aria-label="Settings or Back"]');
  await click('[data-testid="settings-item-dumb-mode"]');
  await click('[aria-label="Home"]');await click('[aria-label="Settings or Back"]');
  await act(async()=>finish({apps:[{...game,mandatory:true},tool],snapshot:off}));
  expect(container.querySelector('[data-testid=screen-settings]')).not.toBeNull();
  expect(container.querySelector('.dumb-mode')).toBeNull();
});


test('saved shortcut with missing access opens prepared confirmation directly', async () => {
  jest.useFakeTimers();const missing={...off,enforcementAvailable:false,accessibilityAvailable:false};useOff(missing);
  let finish;const prepare=jest.spyOn(api,'prepareDumbMode').mockReturnValue(new Promise(resolve=>{finish=resolve;}));
  jest.spyOn(api,'cancelDumbModeSetup').mockResolvedValue({});
  try {
    await mount();await holdStar();
    expect(container.querySelector('[data-testid=home-dumb-lock]')).not.toBeNull();
    expect(container.querySelector('.dumb-mode')).toBeNull();
    await act(async()=>finish({setupId:'saved-setup',snapshot:missing}));
    expect(container.querySelector('.dm-header h2').textContent).toBe('Confirm Dumb Mode');
    expect(container.querySelector('.dm-app-row')).toBeNull();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith({selectedIds:[game.id],expectedRevision:3});
  } finally { jest.useRealTimers(); }
});


test('blocked browser/app event returns Home with a short transient notice',async()=>{
  jest.useFakeTimers();
  let blocked;const remove=jest.fn();
  const subscribe=jest.spyOn(api,'subscribeToDumbModeBlocked').mockImplementation(fn=>{blocked=fn;return remove;});
  try {
    await mount();await click('[aria-label="Settings or Back"]');
    await act(async()=>blocked({}));
    expect(container.querySelector('[data-testid=home-dumb-lock]')).not.toBeNull();
    expect(container.querySelector('#dumb-home-error').textContent).toBe('Blocked');
    expect(subscribe).toHaveBeenCalledTimes(1);
    act(()=>jest.advanceTimersByTime(1700));
    expect(container.querySelector('#dumb-home-error').textContent).toBe('Blocked');
    await act(async()=>blocked({}));
    act(()=>jest.advanceTimersByTime(1799));
    expect(container.querySelector('#dumb-home-error').textContent).toBe('Blocked');
    act(()=>jest.advanceTimersByTime(1));
    expect(container.querySelector('#dumb-home-error')).toBeNull();
    await act(async()=>blocked({}));
    act(()=>root.unmount());root=createRoot(container);
    expect(remove).toHaveBeenCalledTimes(1);
  } finally { jest.useRealTimers(); }
});


test('confirmed native revision refreshes catalog suggestions so old suggestions cannot undo an opt-out',async()=>{
  useOff(off);
  api.getDumbModeApps.mockResolvedValue({snapshot:off,apps:[{...game,mandatory:true},{...tool,selected:true,newlySuggested:true}]});
  await mount();await click('[data-testid=home-dumb-lock]');
  expect(container.querySelector('input[aria-label=Tool]').checked).toBe(true);
  await click('.dm-back');
  const confirmed={...off,revision:5,savedIds:[game.id]};
  api.getDumbModeApps.mockResolvedValue({snapshot:confirmed,apps:[{...game,mandatory:true},{...tool,selected:false,newlySuggested:false}]});
  await act(async()=>emit(confirmed));
  await click('[data-testid=home-dumb-lock]');
  expect(container.querySelector('input[aria-label=Tool]').checked).toBe(false);
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(2);
});
