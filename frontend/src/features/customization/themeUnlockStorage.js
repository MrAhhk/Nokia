import { markCheckInDelight } from '@/features/checkIn/checkInState';

export const UNLOCKED_THEMES_KEY = 'nokia_unlocked_themes_v1';
export const UNLOCKED_PHOTOS_KEY = 'nokia_unlocked_custom_photos_v1';

const readList = key => {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string' && item.length > 0) : [];
  } catch (_) {
    return [];
  }
};

const writeList = (key, list) => {
  try {
    localStorage.setItem(key, JSON.stringify([...new Set(list)]));
    return true;
  } catch (_) {
    return false;
  }
};

/** Fast, deterministic fingerprint for a cropped custom photo data URL. */
export function photoFingerprint(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.length) return '';
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(dataUrl.length / 1024));
  for (let i = 0; i < dataUrl.length; i += step) {
    hash ^= dataUrl.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `p_${dataUrl.length}_${(hash >>> 0).toString(36)}`;
}

export const loadUnlockedThemes = () => readList(UNLOCKED_THEMES_KEY);
export const loadUnlockedPhotos = () => readList(UNLOCKED_PHOTOS_KEY);

export function unlockThemeForever(wallpaperId) {
  if (!wallpaperId || wallpaperId === 'default' || wallpaperId === 'custom') return loadUnlockedThemes();
  const next = [...new Set([...loadUnlockedThemes(), wallpaperId])];
  writeList(UNLOCKED_THEMES_KEY, next);
  try { markCheckInDelight(window.localStorage); } catch (_) {}
  return next;
}

export function unlockPhotoForever(dataUrl) {
  const fp = photoFingerprint(dataUrl);
  if (!fp) return loadUnlockedPhotos();
  const next = [...new Set([...loadUnlockedPhotos(), fp])];
  writeList(UNLOCKED_PHOTOS_KEY, next);
  try { markCheckInDelight(window.localStorage); } catch (_) {}
  return next;
}

/**
 * Paid / non-ad-gated users NEVER see locks or ads.
 * Free users get the Original LCD ('default') free; each catalog theme and each new custom photo
 * upload unlocks permanently after 1 rewarded ad.
 */
export function isWallpaperLocked(wallpaperId, customImage, { adGated = false, unlockedThemes = [], unlockedPhotos = [] } = {}) {
  if (!adGated) return false;
  if (!wallpaperId || wallpaperId === 'default') return false;
  if (wallpaperId === 'custom') {
    if (!customImage) return false;
    return !unlockedPhotos.includes(photoFingerprint(customImage));
  }
  return !unlockedThemes.includes(wallpaperId);
}
