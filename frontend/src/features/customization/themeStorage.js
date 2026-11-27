import { DEFAULT_THEME, normalizeTheme, MAX_CUSTOM_URL } from './themeState';
export const THEME_KEY = 'nokia-launcher.miniscreen-theme.v1';
export function loadTheme() {
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return raw && raw.length <= MAX_CUSTOM_URL + 2000 ? normalizeTheme(JSON.parse(raw)) : { ...DEFAULT_THEME };
  } catch { return { ...DEFAULT_THEME }; }
}
export function saveTheme(theme) {
  try { window.localStorage.setItem(THEME_KEY, JSON.stringify(normalizeTheme(theme))); return true; }
  catch { return false; }
}
