# Nokia classics and Nature expansion — 2026-11-24

## Task and scope

Owner clarification: **3310 and 1280**, alongside the requested 1110; add more nature photos and verify Apply, bugs and smoothness on an emulator instead of OPPO. Feature route F06, workflow 0.1.0. Owners are the existing customization catalog, ThemeFeature and ThemeProvider; no new storage, native controller or bridge. Preserve Default, independent icon packs, crop/import, hardware geometry and existing unrelated working-tree changes. Public distribution remains outside this local task.

The prior [factory refresh](refresh-verification.md) records the original 125 Nokia assets and earlier native fixes. This report supersedes its library totals, debug artifact and current focused validation. No commit, upload or publication was performed.

## Delivered

- New **Classic LCD** collection: Nokia 3310 green, Nokia 1110 inverted and Nokia 1280 light. These are explicitly labeled **LCD inspired · color interpretation**. The project-authored static color swatches are not downloaded firmware wallpapers or exact device emulation. Manufacturer documents establish display behavior; exact RGB values are approximations. The 3310 reference is the **2000** device, not its 2017 namesake.
- LCD styles use the shared miniscreen provider across React screens and retain readable black/white text/icons. They skip the photo scrim so the color is not washed out. Native camera/browser controls retain their supported corresponding black/white palette rather than reproducing the green LCD tint. Independent icon selection remains available.
- Added **64** nature photographs, bringing Nature from 122 to **186**. Subjects include aurora, lightning, geysers, forests, alpine scenery, rivers, coastlines, cactus flowers, coral and wildlife. Each keeps its NPS source, credit, rights record and original/derived hashes. Candidates were inspected in three contact sheets; a garden-statuary candidate was removed after its description confirmed it was not nature scenery.
- Final catalog: **314 choices**, comprising 125 Nokia originals, 3 LCD interpretations and 186 Nature photos. **628 WebPs**, **8,810,797 bytes** including attributions (8.40 MiB, below 12 MiB).
- Added deterministic LCD regeneration and validation to the existing collector. Existing selected IDs remain unchanged. Five collection tabs fit the compact 390×640 viewport without horizontal overflow.

References: [original Nokia 3310 guide](https://www.manuallib.com/download/NOKIA-3310-USER-GUIDE.PDF), [Nokia 1600/1110 service manual](https://altehandys.de/downloads/ser-man-no-1600.pdf), [Nokia 1280 data sheet](https://device.report/m/54e38c88afc545c29a105c578ff1b182c6ab24d549dbedecdf1f590a1c61106e.pdf). Exact sources for all photos and originals are pinned in [attributions](../../public/themes/attributions.json). Existing Nokia artwork redistribution permission remains unresolved.

## Verification

| Check | Result |
| --- | --- |
| Full frontend suite | **903 tests / 120 suites passed**; [log](expansion-frontend-tests.log) |
| Final browser catalog acceptance | **All 314 choices loaded and Applied**, and each persisted the correct ID; [results](expansion-browser-results.json) |
| LCD persistence | All three Apply, survive reload and expose the expected foreground, background and transparent scrim |
| Rapid preview/Back | Ten quick Nature previews cancel to the committed wallpaper |
| Delayed image replacement | Old computed wallpaper/palette remains stable during five held frames, then changes together; [log](expansion-browser.log) |
| Compact picker / JS errors | Five tabs fit; zero page errors |
| Emulator integration | **3 passed**, zero failures/skips: expanded MiniscreenThemeUiTest, twenty ordered native touches and deferred-bridge Activity recreation; [log](expansion-emulator-tests.log) |
| Separate emulator input profiles | Default, Classic LCD and Nature each passed twenty ordered native-touch inputs |
| Architecture | 22 modules passed |
| Asset validator | Unique IDs/hashes, attribution parity, dimensions, all accounted files and 12 MiB budget passed |
| Production web/debug builds | Passed; existing DumbModeFeature.jsx:117 cleanup-ref warning remains |
| Final APK | All 75 declared component targets present; **765 packaged web files hash-match** final build; [verification](expansion-apk-verification.json) |

The integration scenario uses the actual packaged UI: Nokia Apply, Android photo picker cancellation, reload persistence, each LCD model Apply/reload and independent S60 icon selection. No real calls, messages, purchases, Home-role changes or OPPO interactions were performed. Existing native production code did not change in this expansion; the preceding pass's 506 native unit tests and broader six-scenario audit remain dated evidence in the factory refresh report.

The first integration attempt failed when a JavaScript polling callback was dropped across WebView reload after returning from the Android picker. Failure stack and lifecycle logs locate this at the test's reload helper; the other input and Activity-recreation cases passed. The helper now retries a lost navigation read within the same fixed 15-second deadline, without weakening Apply/persistence assertions or changing production code. The corrected scenario passed. [Initial run](expansion-emulator-tests-initial.log).

## Input timing and limits

Emulator-5554, Android 16/API 36, Nokia_S25_Audit_20261102. Twenty native injected touches per profile. Measurement: pointerdown to observed DOM update plus the next RAF callback, using performance.now() at both endpoints; no screenshots inside the timing window. This is not compositor presentation or touch-to-photon latency. p90 is the nearest-rank 18th of 20 samples.

| Profile | Inputs retained in order | p50 ms | p90 ms | Maximum ms |
| --- | ---: | ---: | ---: | ---: |
| Default | 20/20 | 23.65 | 40.60 | 106.10 |
| Classic LCD | 20/20 | 21.25 | 29.10 | 79.70 |
| Nature | 20/20 | 19.35 | 28.50 | 82.50 |

[Raw samples](expansion-input-raw.log), [summary](expansion-input-summary.json). In this small emulator sample, themed p90 did not exceed Default. There were slower tail samples, so this does not establish universally smooth performance or absence of all lag. Previous physical-device figures use different hardware and are not a compatible regression baseline. The owner's emulator instruction was followed; physical-device performance remains unverified. Broad third-party app compatibility, live services and every native screen were not recertified by this pass.

## Artifact and previews

[Debug APK](../../android/app/build/outputs/apk/debug/app-debug.apk), **1.3.1 (31)**, SHA256 `cd643ed6df379fb6a1a1bc88c1a42c14aa6a065df2008a6ab504451b33e0b7b7`.

The isolated uiSmoke app was installed on the emulator. The regular debug APK was built and verified, not installed over the main app. [Packaging summary](expansion-packaging-summary.json).

After the timing runs, the isolated app was opened for inspection. Android activity history showed exactly one MainActivity for the uiSmoke package, top-resumed; [state](expansion-activity-state.txt). A pre-existing main-package task was left untouched.

Screenshots from the actual compiled browser UI: [3310](screenshots/nokia-3310-lcd-home.png), [1110](screenshots/nokia-1110-lcd-home.png), [1280](screenshots/nokia-1280-lcd-home.png), [compact picker](screenshots/expanded-compact-picker.png). These are visual checks, separate from the screenshot-free emulator timing.
