import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ThemeProvider, { useMiniscreenTheme } from './ThemeProvider';
import { THEME_KEY } from './themeStorage';
import { invalidateMiniscreenSnapshot, syncMiniscreenNativeTheme } from '@/lib/launcherApps';
import { loadPhoto } from './photoImport';
jest.mock('./themeRuntimeCatalog.json', () => [{ id:'nokia-test',src:'/themes/test.webp' }, { id:'lcd-test',src:'/themes/lcd.webp',lcdColor:'#a7b878' }], {virtual:true});
jest.mock('@/lib/launcherApps', () => ({ invalidateMiniscreenSnapshot: jest.fn(), syncMiniscreenNativeTheme:jest.fn(), updateStartupSnapshot:jest.fn(), isNativeLauncher:()=>false }));
jest.mock('./photoImport', () => ({ loadPhoto: jest.fn(async()=>({})) }));
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, host, api;
function Probe(){api=useMiniscreenTheme();return <span>{api.theme.wallpaperId}</span>;}
beforeEach(()=>{host=document.createElement('div');root=createRoot(host);localStorage.clear();loadPhoto.mockResolvedValue({});syncMiniscreenNativeTheme.mockResolvedValue({applied:true});invalidateMiniscreenSnapshot.mockReset().mockResolvedValue({cleared:true});act(()=>root.render(<ThemeProvider><Probe/></ThemeProvider>));});
afterEach(()=>{act(()=>root.unmount());jest.restoreAllMocks();});
test('LCD Apply preserves its unwashed color and resets to photo contrast scrims',async()=>{
  await act(async()=>api.preview({...api.theme,wallpaperId:'lcd-test'}));
  expect(api.palette).toEqual(expect.objectContaining({scrim:'rgba(0,0,0,0)',panel:'#a7b878',inverse:'#a7b878',ink:'#000000'}));
  await act(async()=>expect(await api.apply(api.theme)).toBe(true));
  expect(JSON.parse(localStorage.getItem(THEME_KEY)).wallpaperId).toBe('lcd-test');
  await act(async()=>api.preview({...api.theme,wallpaperId:'nokia-test'}));
  expect(api.palette.scrim).toBe('rgba(255,255,255,.60)');
});
test('preview is temporary and cancellation restores committed theme',async()=>{
  await act(async()=>api.preview({...api.theme,wallpaperId:'nokia-test'}));
  expect(host.textContent).toBe('nokia-test');expect(localStorage.getItem(THEME_KEY)).toBeNull();
  act(()=>api.cancelPreview());expect(host.textContent).toBe('default');
});
test('native plate invalidation must finish before the theme is persisted',async()=>{
  let clear;invalidateMiniscreenSnapshot.mockImplementation(()=>new Promise(resolve=>{clear=resolve;}));
  let saving;act(()=>{saving=api.apply({...api.theme,iconSet:'s60'});});
  expect(localStorage.getItem(THEME_KEY)).toBeNull();expect(api.committed.iconSet).toBe('default');
  await act(async()=>{clear({cleared:true});expect(await saving).toBe(true);});
  expect(JSON.parse(localStorage.getItem(THEME_KEY)).iconSet).toBe('s60');
});
test('native clear or storage failure leaves the saved and committed theme intact',async()=>{
  invalidateMiniscreenSnapshot.mockRejectedValueOnce(Error('clear failed'));
  await act(async()=>{await expect(api.apply({...api.theme,iconSet:'s40'})).rejects.toThrow('clear failed');});
  expect(api.committed.iconSet).toBe('default');expect(localStorage.getItem(THEME_KEY)).toBeNull();
  jest.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});
  await act(async()=>{expect(await api.apply({...api.theme,iconSet:'classic'})).toBe(false);});
  expect(api.committed.iconSet).toBe('default');
});
test('leaving a preview while Apply waits prevents a late persistence commit',async()=>{
  let clear;invalidateMiniscreenSnapshot.mockImplementation(()=>new Promise(resolve=>{clear=resolve;}));
  let pending;act(()=>{pending=api.apply({...api.theme,iconSet:'s60'});api.cancelPreview();});
  await act(async()=>{clear({cleared:true});expect(await pending).toBe(false);});
  expect(localStorage.getItem(THEME_KEY)).toBeNull();expect(api.committed.iconSet).toBe('default');
});
