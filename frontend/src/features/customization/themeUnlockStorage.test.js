import {
  isWallpaperLocked,
  loadUnlockedPhotos,
  loadUnlockedThemes,
  photoFingerprint,
  unlockPhotoForever,
  unlockThemeForever,
} from './themeUnlockStorage';

beforeEach(() => {
  localStorage.clear();
});

test('paid users (adGated=false) NEVER see locked themes or locked custom photos', () => {
  expect(isWallpaperLocked('nokia-3310-green', null, { adGated: false, unlockedThemes: [], unlockedPhotos: [] })).toBe(false);
  expect(isWallpaperLocked('custom', 'data:image/jpeg;base64,abc123', { adGated: false, unlockedThemes: [], unlockedPhotos: [] })).toBe(false);
});

test('free users get default Original LCD free and permanently unlock each theme after 1 rewarded ad', () => {
  expect(isWallpaperLocked('default', null, { adGated: true, unlockedThemes: [], unlockedPhotos: [] })).toBe(false);
  expect(isWallpaperLocked('nokia-3310-green', null, { adGated: true, unlockedThemes: [], unlockedPhotos: [] })).toBe(true);

  const after = unlockThemeForever('nokia-3310-green');
  expect(after).toContain('nokia-3310-green');
  expect(loadUnlockedThemes()).toContain('nokia-3310-green');
  expect(isWallpaperLocked('nokia-3310-green', null, { adGated: true, unlockedThemes: after, unlockedPhotos: [] })).toBe(false);
  expect(isWallpaperLocked('another-theme', null, { adGated: true, unlockedThemes: after, unlockedPhotos: [] })).toBe(true);
});

test('each new custom photo upload unlocks permanently by fingerprint while newer uploads require 1 ad', () => {
  const photoA = 'data:image/jpeg;base64,' + 'A'.repeat(2000);
  const photoB = 'data:image/jpeg;base64,' + 'B'.repeat(2000);
  expect(photoFingerprint(photoA)).not.toBe(photoFingerprint(photoB));

  expect(isWallpaperLocked('custom', photoA, { adGated: true, unlockedThemes: [], unlockedPhotos: [] })).toBe(true);
  const unlocked = unlockPhotoForever(photoA);
  expect(loadUnlockedPhotos()).toEqual(unlocked);
  expect(isWallpaperLocked('custom', photoA, { adGated: true, unlockedThemes: [], unlockedPhotos: unlocked })).toBe(false);
  expect(isWallpaperLocked('custom', photoB, { adGated: true, unlockedThemes: [], unlockedPhotos: unlocked })).toBe(true);
});
