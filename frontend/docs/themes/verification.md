# Miniscreen themes — implementation and verification

Historical initial implementation report. The replacement factory library and current validation are recorded in [refresh-verification.md](refresh-verification.md).

Date: 2026-11-23, Asia/Saigon.
Source baseline: app HEAD `434b4e2`, with the owner's pre-existing dirty ads/Gradle/manifest changes preserved. Theme changes are in the current working tree; no commit, upload or publication was performed.

## Delivered locally

- Settings > Customization > Miniscreen theme: Default, Nokia classics, Nature and My photo; preview, Apply, Back, crop/position/zoom and independent wallpaper reset.
- Shared wallpaper and high-contrast palette for launcher-owned LCD screens. Native browser/camera controls use matching solid contrast colors; actual web pages, media, live preview and recording-state red retain their own rendering.
- Icon style independent of wallpaper: current, Classic monochrome, Series 40 inspired and Symbian S60 inspired. The three new styles use project-authored vector artwork, not extracted factory icon packs.
- Exact package mappings for supported current Android apps; unknown apps retain their existing rendering and launch targets remain unchanged.
- Auto contrast and original-color icon modes. A static scrim protects text/controls against mixed-background images. Default wallpaper retains the existing LCD appearance.
- Android system document picker, bounded off-main decode, orientation normalization and local crop persistence. No photo upload and no broad gallery permission added.
- Atomic local settings, cancellation guards and JS/native startup snapshot generation invalidation. Native camera startup also rejects a pending theme synchronization after backgrounding.

## Asset inventory

93 choices: 30 official Nokia N9 wallpapers, two explicitly labeled Nokia 3650/3660 ROM samples, and 61 nature photographs. There are 186 offline WebPs, totaling 5,817,237 bytes including the attribution manifest (5.55 MiB, below 12 MiB).

Every asset path, original/display hash, decode, source credit and dimensions was checked by `python scripts/collect-theme-assets.py`. Rebuilding the collection reproduced the catalog and attribution manifests byte-for-byte. See [asset-inventory.md](asset-inventory.md) and [attributions.json](../../public/themes/attributions.json).

This is not a complete collection of every historical Nokia model. Additional 6300, N95, 5800 and Anna/Belle leads did not yield verified downloadable factory images in this pass. The original Nokia images' commercial redistribution rights are unresolved; the N9 package explicitly reserves rights. These assets are present for local development/review, not evidence of public-release clearance. The two ROM samples have medium provenance confidence and unconfirmed factory wallpaper use.

## Verification results

| Check | Result |
| --- | --- |
| Architecture ownership/dependency checks | Passed: 22 modules |
| Full frontend suite | 894 passed, 1 existing failure; 117 suites passed, 1 failed |
| Existing frontend failure | `src/lib/launcherApps.messages.test.js`: old source assertion rejects notification `getKey()` used for blocked-app dismissal; the listener was not modified by this feature |
| Native unit tests | 506 tests, 56 suites, zero failures/errors |
| Production web build | Passed with existing `DumbModeFeature.jsx:117` ref-cleanup warning; warning becomes an error if CI=true |
| Debug APK assembly | Passed after copying the final web build |
| APK component verification | 75 component targets across 16 DEX files, missing=0 |
| Packaged web resources | All 323 final build files matched the APK's embedded web assets byte-for-byte |
| Android lint | Blocked by existing Picasso `NotificationPermission` error in current ads dependency graph; 55 warnings. No permission expansion or lint suppression added for this feature |
| Browser acceptance | Passed: default, wallpaper preview/Apply, restart persistence, independent icon selection, themed Settings, imported mixed-color photo/crop, independent reset and 390×640 compact picker |
| Independent review | All reported feature findings closed; see [final-review.md](final-review.md) |
| Physical Android device | No device connected in `adb devices`; not verified |

Final browser screenshots were opened and inspected. During implementation they exposed an incorrect relative CSS wallpaper URL and an unreadable selected Home icon; both were corrected and re-rendered. Footer reservation, focus inversion, collection selection, cancellation and delayed camera start received focused corrections/regressions.

## Debug artifact

Path: `S:/Money Printer/app/frontend/android/app/build/outputs/apk/debug/app-debug.apk`

SHA-256: `89be53b1072acecbd8308c543c9cbe8446e3b3f17d395dcf06aa3ed5827196e3`

This debug build includes the current checkout's pre-existing Android/ads edits, version 1.3.1/code 31. It was not installed. The old release APK/AAB was not rebuilt or uploaded. Debug assembly and component checks do not prove real-device acceptance or production readiness.

## Reproduction

```powershell
npm run check:architecture
$env:CI='true'; npm test -- --watch=false --runInBand
python scripts/collect-theme-assets.py
$env:CI='false'; npm run build
python 'S:/Money Printer/.agents/skills/webapp-testing/scripts/with_server.py' --server 'python scripts/serve-theme-preview.py' --port 4210 -- node scripts/verify-miniscreen-themes.cjs
```

Native commands use Android Studio's JBR as JAVA_HOME. `:app:testDebugUnitTest` passes; `:app:lintDebug` currently stops at the existing error above. The browser script uses the installed Node Playwright runtime because the system Python environment does not have Playwright.

## Remaining acceptance

On a physical phone: system-picker cancellation and provider behavior, restart/update persistence, all native control colors, one Home Activity, blank-frame checks, 20 ordered keypad inputs and screenshot-free p50/p90 latency against the accepted baseline. No claim of physical performance improvement or visual owner acceptance is made.
