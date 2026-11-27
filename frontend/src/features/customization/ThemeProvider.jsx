import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import catalog from './themeRuntimeCatalog.json';
import { DEFAULT_THEME, normalizeTheme, themePalette } from './themeState';
import { loadTheme, saveTheme } from './themeStorage';
import { IconThemeContext } from './icons/ThemeIcon';
import { invalidateMiniscreenSnapshot, syncMiniscreenNativeTheme } from '@/lib/launcherApps';
import { loadPhoto } from './photoImport';
import { invalidateThemeCapture } from '@/features/startupSnapshot/useStartupSnapshot';
import { nativeThemePalette } from './nativeThemePalette';

// CSS custom-property URLs resolve at the consuming stylesheet, not the inline
// declaration. Use an absolute local URL so ./ assets work in the Android host.
export const assetUrl = src => new URL(`${(process.env.PUBLIC_URL || '.').replace(/\/$/, '')}${src}`, document.baseURI).href;
let wallpapers;
const wallpaperMap = () => wallpapers || (wallpapers = new Map(catalog.map(item => [item.id, item])));
export const wallpaperFor = theme => theme.wallpaperId === 'custom' ? theme.customImage : wallpaperMap().get(theme.wallpaperId)?.src;
export const paletteFor = theme => {
  const palette = themePalette(theme.foreground);
  const lcdColor = wallpaperMap().get(theme.wallpaperId)?.lcdColor;
  return lcdColor ? { ...palette, scrim: 'rgba(0,0,0,0)', inverse: lcdColor, panel: lcdColor } : palette;
};
const empty = { theme: DEFAULT_THEME, displayTheme: DEFAULT_THEME, committed: DEFAULT_THEME, previewing: false, ready: true, image: null, palette: themePalette('#000000'), preview: () => {}, cancelPreview: () => {}, apply: async () => false };
export const ThemeContext = createContext(empty);
export const useMiniscreenTheme = () => useContext(ThemeContext);
export default function ThemeProvider({ children }) {
  const [committed, setCommitted] = useState(() => {
    const stored = loadTheme();
    return stored.wallpaperId !== 'default' && !wallpaperFor(stored) ? normalizeTheme({ ...stored, wallpaperId: 'default' }) : stored;
  });
  const [draft, setDraft] = useState(null), [checkedSource, setCheckedSource] = useState(null);
  const [display, setDisplay] = useState({ image: null, theme: DEFAULT_THEME });
  const applying = useRef(false), alive = useRef(true);
  const savedTheme = useRef(committed); savedTheme.current = committed;
  const operationGeneration = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const theme = draft || committed;
  const requestedTheme = useRef(theme); requestedTheme.current = theme;
  const source = wallpaperFor(theme), image = source?.startsWith('/') ? assetUrl(source) : source;
  const ready = !image || checkedSource === image;
  // Keep one complete visual transaction while the next image decodes. Mixing a
  // new palette with the old picture, or clearing to the olive LCD, causes a flash.
  const visibleImage = image ? display.image : null;
  const displayTheme = !image || display.image === image ? theme : display.theme;
  useEffect(() => {
    let current = true;
    if (!image) { setDisplay(previous => previous.image ? {image:null,theme:DEFAULT_THEME} : previous); setCheckedSource(null); }
    else loadPhoto(image).then(() => { if (current) { setDisplay({ image, theme:requestedTheme.current }); setCheckedSource(image); } }).catch(() => {
      if (current) setCheckedSource(image);
    });
    return () => { current = false; };
  }, [image]);
  const preview = useCallback(next => setDraft(normalizeTheme(next)), []);
  const cancelPreview = useCallback(() => { operationGeneration.current++; setDraft(null); }, []);
  const apply = useCallback(async next => {
    if (applying.current) return false;
    applying.current = true;
    const generation = operationGeneration.current;
    try {
      const normalized = normalizeTheme({ ...next, revision: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}` });
      const src = wallpaperFor(normalized);
      if (normalized.wallpaperId !== 'default' && !src) throw Error('This wallpaper is unavailable.');
      if (src) await loadPhoto(src.startsWith('/') ? assetUrl(src) : src);
      if (!alive.current || generation !== operationGeneration.current) return false;
      // Do not persist a new theme while an old native Home plate can still be restored.
      invalidateThemeCapture();
      await invalidateMiniscreenSnapshot();
      if (!alive.current || generation !== operationGeneration.current) return false;
      await syncMiniscreenNativeTheme(nativeThemePalette(normalized));
      if (!alive.current || generation !== operationGeneration.current || !saveTheme(normalized)) {
        await syncMiniscreenNativeTheme(nativeThemePalette(savedTheme.current));
        return false;
      }
      setCommitted(normalized); setDraft(null); return true;
    } finally { applying.current = false; }
  }, []);
  const value = useMemo(() => ({ theme, displayTheme, committed, previewing: draft !== null, ready, image: visibleImage, palette: paletteFor(displayTheme), preview, cancelPreview, apply }),
    [theme, displayTheme, committed, draft, ready, visibleImage, preview, cancelPreview, apply]);
  const iconValue = useMemo(() => ({ iconSet: theme.iconSet, colorMode: theme.colorMode }), [theme.iconSet, theme.colorMode]);
  return <ThemeContext.Provider value={value}><IconThemeContext.Provider value={iconValue}>{children}</IconThemeContext.Provider></ThemeContext.Provider>;
}
