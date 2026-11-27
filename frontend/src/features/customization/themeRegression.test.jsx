import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import ThemeFeature from './ThemeFeature';
import ThemeProvider, { ThemeContext, useMiniscreenTheme } from './ThemeProvider';
import { loadPhoto } from './photoImport';
import { DEFAULT_THEME } from './themeState';
import { isNativeLauncher, pickMiniscreenPhoto } from '@/lib/launcherApps';

jest.mock('./themeCatalog.json', () => [
  { id: 'dark', src: '/themes/dark.webp' },
  { id: 'light', src: '/themes/light.webp' },
  { id: 'other', src: '/themes/other.webp' },
], { virtual: true });
jest.mock('./themeRuntimeCatalog.json', () => [
  { id: 'dark', src: '/themes/dark.webp' },
  { id: 'light', src: '/themes/light.webp' },
  { id: 'other', src: '/themes/other.webp' },
], { virtual: true });
jest.mock('./photoImport', () => ({ loadPhoto: jest.fn() }));
jest.mock('@/lib/launcherApps', () => ({
  invalidateMiniscreenSnapshot: jest.fn(),
  syncMiniscreenNativeTheme: jest.fn(),
  isNativeLauncher: jest.fn(),
  pickMiniscreenPhoto: jest.fn(),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
let themeApi;
let requests;

function Probe() {
  themeApi = useMiniscreenTheme();
  return null;
}

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  root = createRoot(host);
  requests = new Map();
  loadPhoto.mockReset();
  loadPhoto.mockImplementation(src => new Promise(resolve => requests.set(new URL(src).pathname, resolve)));
  isNativeLauncher.mockReturnValue(false);
  pickMiniscreenPhoto.mockReset();
  act(() => root.render(<ThemeProvider><Probe /></ThemeProvider>));
});

afterEach(() => {
  act(() => root.unmount());
  jest.restoreAllMocks();
});

function preview(wallpaperId, foreground) {
  act(() => themeApi.preview({ ...themeApi.theme, wallpaperId, foreground }));
}

async function finishImage(wallpaperId) {
  await act(async () => requests.get(`/themes/${wallpaperId}.webp`)({}));
}

test('the previous wallpaper and its palette remain visible until the new image is ready', async () => {
  preview('dark', '#ffffff');
  await finishImage('dark');
  const darkImage = themeApi.image;
  expect(darkImage).toMatch(/\/themes\/dark\.webp$/);

  preview('light', '#000000');
  expect(themeApi.theme.wallpaperId).toBe('light');
  expect(themeApi.ready).toBe(false);
  expect(themeApi.image).toBe(darkImage);
  expect(themeApi.palette.ink).toBe('#ffffff');

  await finishImage('light');
  expect(themeApi.ready).toBe(true);
  expect(themeApi.image).toMatch(/\/themes\/light\.webp$/);
  expect(themeApi.palette.ink).toBe('#000000');
});

test('rapid selection and cancellation ignore stale image completions', async () => {
  preview('dark', '#ffffff');
  await finishImage('dark');
  preview('light', '#000000');
  preview('other', '#ffffff');

  await finishImage('light');
  expect(themeApi.image).toMatch(/\/themes\/dark\.webp$/);
  expect(themeApi.ready).toBe(false);

  act(() => themeApi.cancelPreview());
  expect(themeApi.image).toBeNull();
  expect(themeApi.ready).toBe(true);

  await finishImage('other');
  expect(themeApi.theme.wallpaperId).toBe('default');
  expect(themeApi.image).toBeNull();
});

test('selecting a new image after the default LCD does not resurrect a discarded wallpaper', async () => {
  preview('dark', '#ffffff');
  await finishImage('dark');
  preview('default', '#000000');
  expect(themeApi.image).toBeNull();

  preview('light', '#000000');
  expect(themeApi.ready).toBe(false);
  expect(themeApi.image).toBeNull();
  await finishImage('light');
  expect(themeApi.image).toMatch(/\/themes\/light\.webp$/);
});

function renderPicker() {
  const ref = createRef();
  isNativeLauncher.mockReturnValue(true);
  act(() => root.render(<ThemeProvider><ThemeFeature ref={ref} onExit={jest.fn()} /></ThemeProvider>));
  return ref;
}

test('the physical left softkey cancels photo crop like the visible left softkey', async () => {
  const ref = renderPicker();
  const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext');
  getContext.mockReturnValue({ drawImage: jest.fn() });
  pickMiniscreenPhoto.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AA==' });
  loadPhoto.mockResolvedValue({ naturalWidth: 640, naturalHeight: 480 });

  await act(async () => ref.current.handleKey('STAR'));
  expect(host.querySelector('h2').textContent).toBe('Position photo');
  act(() => ref.current.handleKey('DELETE'));
  expect(host.querySelector('h2').textContent).toBe('Miniscreen theme');
});

test('a native photo picker result arriving after screen teardown is never decoded', async () => {
  const ref = renderPicker();
  let finishPick;
  pickMiniscreenPhoto.mockImplementation(() => new Promise(resolve => { finishPick = resolve; }));
  act(() => ref.current.handleKey('STAR'));
  act(() => root.render(<ThemeProvider><Probe /></ThemeProvider>));

  await act(async () => finishPick({ dataUrl: 'data:image/jpeg;base64,AA==' }));
  expect(loadPhoto).not.toHaveBeenCalled();
});

test('editing icon color after Apply marks the latest choice as an unsaved preview', async () => {
  const ref = createRef();
  const value = {
    committed: DEFAULT_THEME,
    preview: jest.fn(),
    cancelPreview: jest.fn(),
    apply: jest.fn().mockResolvedValue(true),
  };
  act(() => root.render(<ThemeContext.Provider value={value}>
    <ThemeFeature mode="icons" ref={ref} onExit={jest.fn()} />
  </ThemeContext.Provider>));

  await act(async () => ref.current.handleKey('SELECT'));
  expect(host.querySelector('[role="status"]').textContent).toBe('Applied');
  act(() => ref.current.handleKey('DELETE'));

  expect(value.preview).toHaveBeenCalledWith(expect.objectContaining({ colorMode: 'original' }));
  expect(host.querySelector('[role="status"]').textContent).toMatch(/preview/i);
});

test('miniscreen and customization stylesheets enforce overflow and repaint guardrails', () => {
  const fs = require('fs');
  const path = require('path');
  const read = rel => fs.readFileSync(path.join(__dirname, rel), 'utf8');
  const keyboardCss = read('keyboardColors.css');
  const themeCss = read('miniscreenTheme.css');
  const calmCss = read('../../components/CalmMiniscreen.css');
  const launcherCss = read('../../components/NokiaLauncher.css');

  expect(keyboardCss).toMatch(/\.keyboard-color-screen[^}]*padding-bottom:\s*calc\(/);
  expect(calmCss).toMatch(/text-overflow:\s*ellipsis/);
  expect(calmCss).toMatch(/minmax\(48px,\s*auto\)/);
  expect(themeCss).toMatch(/\.theme-grid\s*>\s*\.theme-tile\s*\{[^}]*content-visibility:\s*auto/);
  expect(launcherCss).toMatch(/\.lcd-list\s*\{[^}]*contain:\s*layout paint/);
});

test('runtime catalog stays slim and matches full catalog, and VT323 avoids swap FOUT', () => {
  const fs = require('fs');
  const path = require('path');
  const fullPath = path.join(__dirname, 'themeCatalog.json');
  const runtimePath = path.join(__dirname, 'themeRuntimeCatalog.json');
  const fontCss = fs.readFileSync(path.join(__dirname, 'font.css'), 'utf8');
  const full = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const runtimeRaw = fs.readFileSync(runtimePath, 'utf8');
  const runtime = JSON.parse(runtimeRaw);

  expect(Buffer.byteLength(runtimeRaw, 'utf8')).toBeLessThan(30 * 1024);
  expect(runtime.length).toBe(full.length);
  const byId = new Map(runtime.map(item => [item.id, item]));
  for (const item of full) {
    const entry = byId.get(item.id);
    expect(entry).toBeDefined();
    expect(entry.src).toBe(item.src);
    if (item.lcdColor) expect(entry.lcdColor).toBe(item.lcdColor);
  }
  expect(fontCss).toContain('font-display: block');
  expect(fontCss).not.toContain('font-display: swap');
});
