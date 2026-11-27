# Miniscreen theme refresh — 2026-11-23

The later [2026-11-24 expansion](expansion-verification.md) supersedes the library totals and debug artifact below and adds the owner's clarified 3310/1280 models as labeled LCD interpretations.

Current working-tree implementation and local debug evidence. This supersedes the initial [verification](verification.md) for library counts and current test outcomes. No commit, release upload or publication was performed. Existing unrelated ads/Gradle/manifest changes were preserved.

## Library and appearance

- Replaced the rejected N9/unconfirmed ROM selection with 125 firmware-derived Nokia choices: 113 Series 40 wallpapers/menu backgrounds and 12 Symbian stock theme bitmaps. Models include 6300, 5130/5610 XpressMusic, 6233, 3220, N95, N73 and E71. The tab reads **Nokia originals**.
- Expanded Nature to 122 NPS photographs, with per-image credit and source rights fields. Default remains available, alongside phone-photo import/crop and independent icon styles.
- 247 selectable images, 494 WebPs, 5,956,238 bytes including attribution manifest. Validator passed dimensions, hashes, unique IDs and attribution parity.
- This is the recovered, verified selection, not every Nokia theme ever shipped. N70/N8/5310/6230 provenance was not recovered; some 5800/N73/N95 vector artwork remains unrendered and excluded. Symbian entries are original bitmap resources, not a reconstruction of all live skin layers. See [source recovery and exclusions](factory-refresh-report.md) and [inventory](asset-inventory.md). Public redistribution permission for Nokia artwork remains unresolved.
- Removed the yellow LCD border for photo themes without changing frame geometry or Default styling.

## Bugs repaired

- Wallpaper and palette now switch together after decoding. The previous fully loaded visual stays visible while a replacement loads; canceled decodes cannot overwrite a newer choice. Resetting Default clears the retained image.
- Physical Delete/soft-left cancels crop. Late picker results after teardown do not reopen it. Small-grid navigation wraps correctly, and color changes clear stale Applied feedback.
- Browser startup retires pending work when backgrounded; the native controller requires a resumed Activity before attaching a surface. Browser and camera explicitly synchronize the Default palette as well as custom palettes and recompute bounds after asynchronous work.
- Android Activity recreation could retain a focused window without issuing another focus event, leaving deferred bridge startup pending indefinitely. A recreated-only, top-resumed recovery crosses two frame boundaries then consumes the same one-shot pending startup, with lifecycle and destruction guards. The original failing recreation scenario now passes.
- Updated stale test selectors for Home shortcuts/onboarding. Startup source checks now allow only the bounded recreation recovery; snapshot reveal still cannot add frame waits. Notification privacy checks permit only the opaque key passed to local dismissal.

## Validation

| Check | Observed result |
| --- | --- |
| Frontend | 120 suites, 902 tests passed; [log](refresh-frontend-tests.log) |
| Android local unit tests | 506 passed, zero failures/errors/skips |
| Emulator integrated run | 6 passed, zero failed/skipped; [log](refresh-emulator-tests-final.log) |
| Browser acceptance against final 247-image build | Default, preview/apply/reload, independent icons, Nature/settings, imported photo/crop, reset and compact viewport passed; no page errors; border computed transparent |
| Deferred image regression | Previous computed background and palette remained stable across five held animation frames, then switched after replacement loaded |
| Architecture | 22 modules passed path, pure-rule and native-access checks |
| Production web build | Passed with existing DumbModeFeature.jsx:117 cleanup-ref lint warning |
| Debug packaging | 75 declared component targets present; 631 web files hash-match build output; [artifact verification](refresh-apk-verification.json) |

The six emulator scenarios cover real theme Apply/persistence, Android picker cancellation, icon independence, FeatureAudit routes (clock/stopwatch, Snake, appearance, sound, Dumb Mode entry, repeated browser teardown and camera denial), twenty ordered native touch inputs, Activity recreation, display insets and background browser rejection. Browser tests cover successful file import/crop. No real calls, messages, purchases or Home-role changes were performed.

### Emulator input timing

Android 16/API 36, emulator-5554, Nokia_S25_Audit_20261102. The owner explicitly requested emulator instead of OPPO. Each profile used twenty native touch inputs; all were retained in order. Timing is pointerdown to observed DOM update and the following RAF callback, sampled with performance.now(), with no screenshots inside the timing window. It does not measure compositor presentation or touch-to-photon latency.

| Profile | Inputs | p50 ms | p90 ms | Max ms |
| --- | ---: | ---: | ---: | ---: |
| Default | 20 | 25.95 | 30.10 | 66.00 |
| Nokia | 20 | 24.60 | 28.00 | 75.00 |
| Nature | 20 | 23.55 | 44.50 | 75.20 |

p90 uses nearest-rank (18th of 20). [Summary](emulator-input-summary.json); profile instrumentation logs are adjacent. Earlier probe samples that subtracted a frame-start timestamp from a later input timestamp produced impossible negatives and were discarded. The harness now uses the monotonic clock inside the callback and rejects negative samples. Historical OPPO timing uses different hardware and is not a comparable regression baseline. These emulator results do not establish physical-device performance or absence of all flicker/lag.

Existing Android lint still reports Picasso 2.8 NotificationPermission through the pre-existing InMobi mediation dependency chain. No new permission or suppression was added. Broader live billing/provider behavior, every installed third-party app and every native screen's visual appearance were not certified by this pass.

## Debug artifact

[app-debug.apk](../../android/app/build/outputs/apk/debug/app-debug.apk), version 1.3.1 (31).

SHA256: `766a0fa16eae541c49a2c56351c17636dbd78ebedbb5dc47757fa6679c6596b8`.

The isolated uiSmoke application was installed and exercised on the emulator. The regular debug APK was built and verified, not installed over the user's main app. See [packaging summary](refresh-packaging-summary.json). Browser screenshots: [Nokia Home](screenshots/nokia-home.png), [Nature settings](screenshots/nature-settings.png), [photo crop](screenshots/photo-crop.png).
