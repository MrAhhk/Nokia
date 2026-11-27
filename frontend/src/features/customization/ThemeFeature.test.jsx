import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import ThemeFeature from './ThemeFeature';
import { ThemeContext } from './ThemeProvider';
import { DEFAULT_THEME } from './themeState';
jest.mock('./themeCatalog.json', () => [{ id: 'nokia-test', label: 'Classic blue', group: 'nokia', src: '/themes/test.webp', thumbnail: '/themes/test.webp', foreground: '#ffffff' }, {id:'lcd-test',label:'Classic LCD',group:'lcd',src:'/themes/lcd.webp',foreground:'#000000'}], { virtual: true });
jest.mock('./icons/ThemeIcon', () => ({ IconThemeContext: require('react').createContext({}), ThemeIcon: () => null }), { virtual: true });
jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => false, pickMiniscreenPhoto: jest.fn(), invalidateMiniscreenSnapshot: jest.fn() }));
let root, container;
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });
function mount(props = {}, overrides = {}) {
  const value = { theme: DEFAULT_THEME, committed: DEFAULT_THEME, preview: jest.fn(), cancelPreview: jest.fn(), apply: jest.fn(async () => true), ...overrides };
  const onExit = jest.fn(), ref = createRef();
  act(() => root.render(<ThemeContext.Provider value={value}><ThemeFeature ref={ref} onExit={onExit} {...props} /></ThemeContext.Provider>));
  return { value, onExit, ref };
}
test('wallpaper preview is discarded by Back; Apply commits the selected wallpaper', async () => {
  const { value, ref, onExit } = mount();
  act(() => container.querySelector('[data-theme-group="nokia"]').click());
  act(() => container.querySelector('[data-wallpaper-id="nokia-test"]').click());
  expect(value.preview).toHaveBeenCalledWith(expect.objectContaining({ wallpaperId: 'nokia-test' }));
  await act(async () => { container.querySelector('[data-testid="theme-apply"]').click(); });
  expect(value.apply).toHaveBeenCalledWith(expect.objectContaining({ wallpaperId: 'nokia-test' }));
  act(() => ref.current.handleKey('BACK'));
  expect(value.cancelPreview).toHaveBeenCalled(); expect(onExit).toHaveBeenCalled();
});
test('icon reset leaves the wallpaper choice intact and keyboard Apply works', async () => {
  const { value, ref } = mount({ mode: 'icons' }, { committed: { ...DEFAULT_THEME, wallpaperId: 'nokia-test', iconSet: 's60' } });
  act(() => container.querySelector('[data-icon-set="default"]').click());
  await act(async () => { ref.current.handleKey('SELECT'); });
  expect(value.apply).toHaveBeenCalledWith(expect.objectContaining({ wallpaperId: 'nokia-test', iconSet: 'default' }));
});
test('failed persistence reports an error without exiting or claiming it was applied', async () => {
  const { onExit } = mount({}, { apply: jest.fn(async () => false) });
  await act(async () => { container.querySelector('[data-testid="theme-apply"]').click(); });
  expect(container.querySelector('[role="alert"]').textContent).toMatch(/save/i);
  expect(onExit).not.toHaveBeenCalled();
});
test('physical Soft Left DELETE reaches collections and icon color mode', () => {
  const {ref} = mount();
  act(()=>ref.current.handleKey('DELETE'));
  expect(container.querySelector('[data-theme-group="lcd"]').getAttribute('aria-pressed')).toBe('true');
  const icons = mount({mode:'icons'});
  act(()=>icons.ref.current.handleKey('DELETE'));
  expect(icons.value.preview).toHaveBeenCalledWith(expect.objectContaining({colorMode:'original'}));
});
test('choices cannot change during an in-flight Apply', async () => {
  let done;const applying=jest.fn(()=>new Promise(resolve=>{done=resolve;}));
  const {value}=mount({mode:'icons'},{apply:applying});
  act(()=>container.querySelector('[data-testid="theme-apply"]').click());
  expect(container.querySelector('[data-icon-set="s60"]').disabled).toBe(true);
  act(()=>container.querySelector('[data-icon-set="s60"]').click());
  expect(value.preview).not.toHaveBeenCalled();
  await act(async()=>done(true));
});
test('changing collection synchronizes the highlighted wallpaper before physical Apply', async()=>{
  const {ref,value}=mount();
  act(()=>ref.current.handleKey('DELETE'));
  await act(async()=>ref.current.handleKey('SELECT'));
  expect(value.apply).toHaveBeenLastCalledWith(expect.objectContaining({wallpaperId:'lcd-test'}));
});
test('opening the system photo picker leaves the current collection unchanged until a photo is accepted',()=>{
  const {ref,value}=mount();
  act(()=>ref.current.handleKey('DELETE'));
  value.preview.mockClear();
  act(()=>ref.current.handleKey('STAR'));
  expect(container.querySelector('[data-theme-group="lcd"]').getAttribute('aria-pressed')).toBe('true');
  expect(value.preview).not.toHaveBeenCalled();
});
