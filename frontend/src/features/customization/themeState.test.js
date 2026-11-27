import { DEFAULT_THEME, normalizeTheme, chooseForeground, themePalette, cropRect } from './themeState';
import { loadTheme, saveTheme, THEME_KEY } from './themeStorage';

afterEach(() => { localStorage.clear(); jest.restoreAllMocks(); });
test('corrupt and remote image settings fall back safely without changing default styling', () => {
  expect(normalizeTheme(null)).toEqual(DEFAULT_THEME);
  expect(normalizeTheme({ wallpaperId: 'custom', customImage: 'https://example.com/photo.jpg' }).wallpaperId).toBe('default');
  expect(normalizeTheme({ iconSet: 'not-a-pack', colorMode: 'script' }).iconSet).toBe('default');
  localStorage.setItem(THEME_KEY, '{broken');
  expect(loadTheme()).toEqual(DEFAULT_THEME);
});
test('black/white contrast and guaranteed scrims remain readable on worst-case backgrounds', () => {
  expect(chooseForeground([255, 255, 255])).toBe('#000000');
  expect(chooseForeground([0, 0, 0])).toBe('#ffffff');
  expect(themePalette('#ffffff')).toMatchObject({ ink: '#ffffff', inverse: '#000000' });
  expect(themePalette('#000000')).toMatchObject({ ink: '#000000', inverse: '#ffffff' });
});
test('wallpaper and icon choices persist independently; failure leaves the previous record intact', () => {
  const chosen = normalizeTheme({ wallpaperId: 'nature-lake', iconSet: 's60', colorMode: 'original', revision: 'r1' });
  expect(saveTheme(chosen)).toBe(true);
  expect(loadTheme()).toEqual(chosen);
  const resetWallpaper = normalizeTheme({ ...chosen, wallpaperId: 'default' });
  expect(resetWallpaper.iconSet).toBe('s60');
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota'); });
  expect(saveTheme(resetWallpaper)).toBe(false);
  expect(loadTheme()).toEqual(chosen);
});
test('crop respects source bounds and matches miniscreen ratio at every position and zoom', () => {
  for (const ratio of [1, 1.2, 0.8]) for (const zoom of [1, 2, 3]) {
    const r = cropRect(1000, 750, ratio, zoom, 100, 0);
    expect(r.width / r.height).toBeCloseTo(ratio);
    expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(1000.0001);
    expect(r.y + r.height).toBeLessThanOrEqual(750.0001);
  }
});
