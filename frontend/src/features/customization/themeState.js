// Pure wallpaper/contrast rules. No browser, storage or bridge dependencies.
export const DEFAULT_THEME = Object.freeze({ wallpaperId: 'default', customImage: null, customForeground: '#000000', foreground: '#000000', iconSet: 'default', colorMode: 'auto', revision: 'default' });
export const ICON_SETS = Object.freeze(['default', 'classic', 's40', 's60']);
export const MAX_CUSTOM_URL = 560000;
const localImage = value => typeof value === 'string' && value.length <= MAX_CUSTOM_URL && /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value);
export function normalizeTheme(input) {
  if (!input || typeof input !== 'object') return { ...DEFAULT_THEME };
  const customImage = localImage(input.customImage) ? input.customImage : null;
  let wallpaperId = /^[a-zA-Z0-9_-]{1,100}$/.test(input.wallpaperId || '') ? input.wallpaperId : 'default';
  if (wallpaperId === 'custom' && !customImage) wallpaperId = 'default';
  return { wallpaperId, customImage, customForeground: input.customForeground === '#ffffff' || (!input.customForeground && wallpaperId === 'custom' && input.foreground === '#ffffff') ? '#ffffff' : '#000000', foreground: input.foreground === '#ffffff' ? '#ffffff' : '#000000',
    iconSet: ICON_SETS.includes(input.iconSet) ? input.iconSet : 'default', colorMode: input.colorMode === 'original' ? 'original' : 'auto',
    revision: /^[a-zA-Z0-9_-]{1,80}$/.test(input.revision || '') ? input.revision : 'default' };
}
const linear = value => { const s = Math.max(0, Math.min(255, value)) / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; };
export function chooseForeground(rgb) {
  const lum = .2126 * linear(rgb[0]) + .7152 * linear(rgb[1]) + .0722 * linear(rgb[2]);
  return (lum + .05) / .05 >= 1.05 / (lum + .05) ? '#000000' : '#ffffff';
}
export function themePalette(foreground) {
  const white = foreground === '#ffffff';
  return { ink: white ? '#ffffff' : '#000000', inverse: white ? '#000000' : '#ffffff',
    // At 60% even the worst opposite-colored pixel has >4.5:1 text contrast.
    scrim: white ? 'rgba(0,0,0,.60)' : 'rgba(255,255,255,.60)', panel: white ? '#111111' : '#f7f7f7' };
}
export function cropRect(width, height, ratio, zoom = 1, x = 50, y = 50) {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  const z = Math.max(1, Math.min(3, Number(zoom) || 1));
  const w = Math.min(width, height * safeRatio) / z, h = w / safeRatio;
  return { x: (width - w) * Math.max(0, Math.min(100, Number(x) || 0)) / 100,
    y: (height - h) * Math.max(0, Math.min(100, Number(y) || 0)) / 100, width: w, height: h };
}
