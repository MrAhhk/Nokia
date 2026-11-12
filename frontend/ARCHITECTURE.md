# Nokia Launcher architecture


Developer entry point, verified against the working tree on 2026-09-11. The active product is this frontend plus its Android host. The sibling `backend/` is a separate optional API, not the installed launcher runtime. Historical copies and generated `build/`/Android assets are not source owners.

Start with `npm run trace -- keyboard`, `npm run trace -- camera`, or `npm run trace -- sms`. `npm run check:architecture` checks map paths and the limited dependency rules implemented by the checker. It is not a general correctness or security proof.

## Implemented structure

```text
src/
  App.js                     entry: eager IME and Home shell; preserve first-paint contract
  LauncherApp.jsx            launcher routes and shell
  components/
    NokiaLauncher.jsx        navigation and feature orchestration (still large)
    Screen.jsx               miniscreen and direct dial rendering; external Messages picker
    Keypad.jsx               one physical input surface shared by both hosts
    NokiaSystemKeyboard.jsx  IME UI and existing IME adapter
  domain/
    keyGrammar.js            contextual intent and shared key vocabulary
    multiTapComposer.js      multi-tap timing and composition
    launcherMenus.js         menu/default-app rules; storage defaults are legacy
  features/
    checkIn/                 once-only week check-in, Play review and app sharing
    onboarding/              four-screen first-use guide, static preview, stable-ID progress
    browser/                 screen, URL rules, commands, keypad controller
    camera/                  screen, state reducer, commands
    clock/                   clock/timer/stopwatch and persistence
    snake/                   engine, board, input and persistence
    sound/                   settings, audio engine and host-specific feedback
  lib/
    launcherApps.js          public launcher-to-native facade; still large
    playIntegrity.js         separate integrity adapter
android/app/src/main/java/com/nokialauncher/
  LauncherEntryActivity.java app-icon -> Home routing
  MainActivity.java          single Home host, window and renderer lifecycle
  LauncherAppsPlugin.java    bridge/permissions; contacts and direct calls; retired SMS/log exports
  NokiaIME.java              InputMethodService, trusted WebView, InputConnection
  InputSessionPolicy.java    keyboard visibility policy
  KeyboardResourcePolicy.java  packaged-resource trust rule
  NokiaNotificationListener.java notification ingestion, cache, reply handles
  SessionGeneration.java    stale native session callback guard
  BoundedInputReader.java    bounded provider stream consumption
  browser/BuiltInBrowserController.java  isolated remote browsing and tabs
  camera/BuiltInCameraController.java    CameraX, media, native surfaces
  camera/BitmapDecodePolicy.java         bounded photo decode dimensions
docs/architecture/
  modules.json              searchable ownership/test map
  FEATURE_TEMPLATE.md       contract for extending a feature
  MAINTENANCE.md            trace workflow, evidence and incremental roadmap
```

## Trace the full behavior

```mermaid
flowchart TD
  K[Shared Keypad] --> G[Contextual key grammar]
  G --> L[NokiaLauncher navigation]
  G --> I[NokiaSystemKeyboard]
  L --> F[Feature screen / state / commands]
  F --> A[launcherApps facade]
  A --> P[LauncherAppsPlugin permissions]
  P --> N[Android controller / provider]
  N --> E[Bridge event / result]
  E --> F
  I --> B[NokiaIMEBridge]
  B --> C[Android InputConnection]
```

For each bug, identify the first point where actual behavior differs from the contract. A facade mock proves routing, not native resource release, Android delivery, audible output, or device latency.

## Ownership and compatibility decisions

Startup repair (2026-09-18): `LauncherEntryActivity` finishes only itself after
opening Home; removing the task can remove the newly opened Home on a cold icon
launch. The Home intent is package-scoped, without an explicit component: Android
classifies an explicit Home component launched by an ordinary app as STANDARD,
which can coexist with a second HOME task. The package scope keeps resolution
inside this app while allowing Android to classify it as HOME.
Capacitor 6.2.1's missing-WebView lifecycle guards are applied by
`scripts/patch-capacitor-lifecycle.cjs` on npm install and before production builds.
The patch preserves framework callbacks and rejects unreviewed upstream changes.
`src/startupSafety.test.js` and `scripts/tests/capacitor-lifecycle.test.cjs` protect
these contracts; Android cold-entry and missing-WebView behavior need runtime
verification in addition to these source/build gates.

| Decision | Reason and constraint |
| --- | --- |
| Keep the shared keypad and existing facade | Both launcher and IME already depend on their behavior. Extend these seams instead of duplicating input dispatch. |
| Feature-local rules and tests | Keep maintenance local. Add a helper only when it hides actual complexity or is reused. |
| Eager IME entry | Keyboard first paint must not wait for a lazy chunk. Keep local assets readable while preventing remote content from reaching its bridge. |
| Separate browser trust domain | Browser pages use their own WebViews without the IME bridge; SSL failures are cancelled. |
| One native resource owner | A controller owns its renderer/camera/executor. Teardown and late callbacks are part of its interface. |
| Local caches are bounded and non-authoritative | A read marker is not message delivery; cached app lists may be stale; notification history is not a mailbox. |
| Small measured changes | Preserve the Nokia-era calm and approved visuals. Measure p50 and tail latency on the exact APK; do not infer speed from code size. |

Established project constraints: [product mission](../../docs/PRODUCT_NORTH_STAR.md), [performance guardrails](../../docs/PERFORMANCE_GUARDRAILS.md), [original seam audit](../../docs/reports/2026-08-20%20%E2%80%94%20Nokia%20Launcher%20UI%20Architecture%20Audit.md).

## Target extension shape — a template, not completed migration

```text
src/features/<feature>/
  <Feature>Feature.jsx     rendering, subscription and command orchestration
  <feature>State.js        pure transitions where state complexity warrants them
  <feature>Commands.js     contextual actions using the shared key grammar
  <feature>Storage.js      validation, versioning, quota/failure handling if needed
  *.test.js[x]            observable rules and feature behavior
```

Create only the files the feature needs. Native operations continue through the current facade. For a substantial native feature, use an existing or new package under `com/nokialauncher/<feature>/`; expose a small controller interface, keep resource internals private, and add policy tests under the matching test package.

Outgoing message transport and acknowledgement rules now have their own owners. Thread identity/state and rendering remain in the large launcher/Screen and are the next planned extractions, preserving behavior at each step. Native SMS/contact queries can later move behind a focused repository/controller while keeping bridge method names stable. These remaining extractions have **not** been performed in this audit.


## Dumb Mode

Dumb Mode v2 follows the owner-approved [implementation contract](../../docs/superpowers/plans/2026-11-05-dumb-mode-v2-implementation.md). `DumbModeFeature` owns the two-page picker/confirmation and three-page deliberate exit. `HomeDumbModeLock` renders native-confirmed state and one-shot shackle motion. `NokiaLauncher` owns idle-Home hold-star routing; shared keypad/IME short presses remain unchanged.

`launcherApps` reaches the process-scoped `DumbModeController`. Its serial worker owns a verified atomic v3 store, saved selection, revisions, game reconciliation and SecureRandom eight-of-sixteen challenges. Challenges bind to bridge owner, active session and revision. Verification enables only the final explicit unlock. Cancellation/reentry replaces both sequence and eight blank positions. No timer, friend pairing, QR, shared code or cooldown remains. Legacy encrypted state is read only for verified migration, then retired; corrupt state has a local unpaid exit.

Accessibility reads an immutable blocked set without scanning on window events. Recognized games are mandatory; Snake and essential recovery remain available. Missing Accessibility/default Home is shown as interrupted enforcement. App blocking remains reactive, not Device Owner protection. Payment authorization still gates new restrictions, while exit/recovery is available without payment.

`AlphabetRail` and `alphabetIndex` own indexed navigation for picker, drawer, Settings and contacts. Navigation never launches/toggles rows; list selection and focus remain separate. Settings and contacts sort A–Z; drawer retains essential Top entries. Existing LCD material and physical geometry are preserved. See `docs/architecture/modules.json` for actual owners/tests.

2026-10-02 onboarding: `OnboardingPreview` owns static illustrations; `OnboardingGuide` retains custom Dumb Mode guides and owns explicitly armed Home settings-return verification. `useOnboarding` migrates legacy progress under the existing key and tracks session completion. NokiaLauncher owns lazy handoff routing; Screen renders the optional Home notice slot without authentication/navigation rules. Optional setup prompts defer for the just-finished session.

2026-10-02 sound: SoundFeature owns four explicit switches and a separate tone customization surface. Phone switches apply default ringtone/notification/alarm URIs only after WRITE_SETTINGS access; app-specific channels remain Android-owned. Keyboard preferences persist through LauncherAppsPlugin to shared native preferences; NokiaSystemKeyboard reads them through its existing IME adapter. NokiaLauncher observes the sound change event immediately. No additional polling or Activities.

2026-10-09 visual language: `components/CalmMiniscreen.css` applies the approved Dumb Mode typography, cards, selected rows and persistent softkeys to existing LCD owners. NokiaLauncher/NokiaFrame import it; feature state, keypad grammar and hardware geometry remain in their mapped modules. Native camera Canvas chrome and browser toolbar remain owned by their existing Android controllers. Static About/Privacy/Terms routes receive scoped, scrollable document styling in App.css.

2026-10-27 Option A supersedes historical Messages/Recent Calls ownership: Home Down opens the existing built-in dial keypad and CALL_PHONE remains explicit user-initiated calling. Messages uses the existing installed-app category picker on first use and remembers only an external app. Built-in SMS/thread/compose/history UI and native provider/receiver/send owners are retired. SMS/Call Log compatibility exports return unsupported without invoking providers. Notification listener retains count/package status only, with no content or reply extraction. Shared Home/IME keypad, contacts and unrelated features remain in their existing owners.

2026-10-27 Phone entry refinement: Home Down opens built-in Contacts. The default Phone shortcut also opens Contacts through the existing built-in Phone selection; explicitly chosen external Phone apps remain user preferences. Home numeric entry still opens the dial keypad. No SMS/Call Log permissions or providers return.

Phone entry: Green outside Contacts/numeric dialing and the Phone icon share the saved Phone preference; the initial fallback is built-in Contacts. Long-press Phone changes that preference. Home Down always opens built-in Contacts. Green in Contacts calls the highlighted contact; Green in numeric dialing remains explicit SEND. The system IME retains its separate Recent Apps context.

2026-11-02 performance audit: `MainActivity` uses BridgeActivity's existing `setContentView`/`load` seams to attach one focusable native window before stable WebKit async startup. It creates the existing bridge only after engine readiness and catches up the live lifecycle phases. The version-pinned Capacitor lifecycle patch adds a default result-registration hook; Main supplies a CREATED registry owner during deferred plugin registration, then mirrors the real lifecycle, including destruction. No second Activity/task/WebView is introduced. Engine failure/deadline uses the existing terminal native recovery.

`KeypadAudio` owns tone creation, playback, idle release and teardown on one serial worker for each launcher/IME host. Its pending feedback is latest-only, expires after 150 ms, and cannot make the UI or bridge wait for AudioFlinger. Background/hide invalidates old requests; destroy never joins the audio worker. `nokiaAudioEngine` skips redundant native-host preload, suspends idle Web Audio after 3 seconds and releases completed melody nodes/timeouts.

2026-11-02 camera permission return: `BuiltInCameraController` retains a bounded permission generation through Activity pause, rebinds video preview before recording after microphone permission, and invalidates pending permission continuations on explicit stop/destroy. Every deferred bind still rechecks paid access. Android ActivityResult can deliver at STARTED before RESUMED. Real photo/video, forced pause/Home return and late cancellation passed on OPPO; see the performance audit report.

`NokiaNotificationListener` coalesces system notification bursts into one current and one latest worker query. Main only publishes current-generation package/count snapshots; disconnect/destroy invalidates late results. It retains no message content or reply transport. See `../../docs/reports/2026-11-01-performance/plan.md` for Play cluster provenance and the acceptance matrix.

Home return reuses the existing `MainActivity` and packaged WebView. `onNewIntent` dispatches the existing Home event without reloading or adding a second Home. There is no custom branded startup overlay or visual-state reveal wait. One lightweight focusable native window precedes Chromium. Background-only engine preparation starts at the beginning of onCreate; full UI engine startup still begins once that window receives first focus. Both phases share the existing worker; no WebView pool or keepalive service.

Native browser Home exit: before posting the renderer Home event, MainActivity asks only the existing LauncherAppsPlugin/browser owner to detach its surface and pause tabs. This route exit clears the controller's active state so Activity resume cannot reattach the old browser over Home. Normal BrowserFeature cleanup still destroys the tabs; Chromium destruction is not added to the immediate Home input path. Non-Home intents preserve browser state. NativeHomeSurfaceTest checks this ordering within one main-thread turn, before renderer cleanup can execute.

Cold-start refinement (2026-11-02): MainActivity starts BillingRuntime.prepareLocal on its bootstrap worker concurrently with WebView startup. BillingLocalBootstrap reads only persisted authenticated legacy/access evidence and an encrypted SDK identity binding, reusing BillingPolicy and BillingCacheStorage. No SDK, network or new grant is created by preparation. getBillingBootstrapPolicy can return the prepared normalized snapshot; React opens real Home before listener/SDK initialization completes. The controller projection exposes cacheLoaded so construction cannot transiently revoke cached rights. A one-shot cached-subscription expiry signal preserves UI revocation even during a hung SDK; it is canceled on canonical cache handoff. Initial bootstrap and lazy paywall loading render no Checking access screen. Native readiness is signaled after actual Home/recovery/paywall DOM commits; genuine failure recovery remains.

Samsung install compatibility: the legacy `NokiaDeviceAdminReceiver` and its XML/manifest metadata are removed. Modern screen lock uses the existing accessibility global action and disclosure flow; Android before API28 reports screen lock unsupported. The release component verifier rejects embedded Device Admin declarations with `--forbid-device-admin`. The installer screenshot reported a security policy blocking device administrators; changing billing or disabling the phone's security is not part of this fix.

Native full-screen frames carry `data-native-display="true"`; their outer material paints to the display edge rather than clipping a second 10cqw rounded rectangle. The physical display supplies its own corner clipping. Decorative inner rim/key geometry and browser preview rounding remain unchanged.

Hardware raster budget: `ReferenceHardware.css` selects 512px D-pad artwork on phone viewports, 1024px from 600 CSS px and 1536px from 1000 CSS px. `keyboardColors.css` tiles a 768px source at the existing 240 CSS px size. Original artwork remains the source; geometry/hit targets/material gradients are unchanged. PNG derivatives reduce repeated image decoding and decoded-cache pressure; the phone D-pad allocation drops from 16MB to 1MB. `hardwareDecodeBudget.test.js` protects the default allocation budget. No renderer software mode, preraster flag or replacement mask is enabled.


2026-11-03 automatic display edges: React/Capacitor remains the renderer; native Home migration is reverted. Native launcher/IME frames fill the rectangular Android window. The original stationary metal rim is restored and follows per-corner native WindowInsets. When the standard API returns all zero, a bounded background read of uniform ColorOS panel geometry supplies the fallback; no model lookup or manual setting. useScreenEdgeFit projects lower caps using measured independent X/Y insets. Unknown geometry stays square/full-window. Browser preview rounding remains independent. See src/windowEdgeFit.test.js.

Shared useKeyFeedback accepts touch PointerEvents immediately and hands visual ownership to the complete TouchList when delivered, independently of capture changes. There is no application finger-count cap. Press takes85ms (Dpad95ms), release240ms with a small spring overshoot. Every tap shorter than100ms completes one cancellable260ms pulse, even when it spans rendering frames; new input replaces rather than queues motion. Reduced-motion and background cleanup remain. PhysicalKeyFeedbackTest now measures every held cap's matrix, rather than merely checking attributes and transition durations. ImeAuditTest also provides a five-contact probe through the real system keyboard window.

OPPO natural-input follow-up: actual third-finger samples delivered three starts, then pointercancel/touchcancel for all contacts within milliseconds. Injected Android/DOM multi-contact success does not establish delivery through ColorOS's natural system-gesture path. Keep cancellation cleanup; never retain fake held keys after cancellation. System-gesture A/B was not completed, and original settings remain unchanged. Short-tap pulse timing now uses linear overall progress and per-segment easing with numeric transforms: the old global easing compressed downward travel to about30ms on OPPO; the new segment reserves91ms of the260ms pulse. See ../../docs/reports/2026-11-03-oppo-feedback-cancellation.md.
Production packaging inlines the exact pre-writer billing evidence capture at its original synchronous document position, eliminating one blocking local WebView request without changing authority/evidence semantics. Full UI engine startup still waits for native focus; failure deadline begins with that phase. Measured cold content paint remains non-instant; see ../../docs/reports/2026-11-03-automatic-edges-smooth-multitouch.md for measurement limits.
2026-11-04 settings links: launcherMenus places Suggest & Report between Sound and Keyboard, using the existing paid openWebUrl route and system browser. Digital Wellbeing now targets the Google package HOME dashboard action (works with the launcher icon hidden), with Google entry-point fallbacks and its exact Play listing if unavailable. A package-scoped queries entry supports Android visibility. Existing bridge exports and billing authority are preserved; emulator end-to-end evidence is in output/2026-11-04-settings-links/device.json.

2026-11-12 Home pins: `features/homePins` owns the five free Home slots (pure rules, storage, icon matching, `PinIcon`).
`NokiaLauncher` resolves pins into Home items and owns the `pin-picker` view; `Screen` renders slots and the drawer popup.
Hold Centre emits `LONG_SELECT` only on the launcher Home (`holdSelectEnabled`). Drawer Delete keeps the
`openAppRemovalSettings` bridge name and now starts `ACTION_DELETE`. Spec: ../../docs/superpowers/specs/2026-11-12-home-pins-design.md.
