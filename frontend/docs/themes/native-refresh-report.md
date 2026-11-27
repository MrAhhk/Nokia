# Native miniscreen regression audit

Source review of the current working tree on 2026-11-23. Native test and emulator execution are tracked by the parent verification pass.

## Findings

- Browser startup could cross a background transition while awaiting native palette synchronization. The native controller now requires a resumed Activity on the main thread before changing bounds, attaching the surface or resuming a WebView. A rejected start leaves the existing controller state intact. `NativeBrowserThemeLifecycleTest` exercises a start request after the Activity leaves the resumed state.
- The browser and camera entry paths only synchronize an enabled palette. The normal reset and unsuccessful Apply rollback send the disabled palette. If the rollback call fails while the plugin retains the candidate palette, opening a default-themed native feature can reuse the retained colors. Explicit default synchronization on entry makes the committed theme authoritative again.
- Default browser chrome tracks the latest sampled page color on the surface. Switching back to an already-loaded tab updates the address and progress without resampling that tab's page color. This behavior predates the theme change. Forced theme colors hide it until default browser colors are restored.

## Source checks

- Picker callbacks check their pending call identity. Destroy invalidates the result, interrupts the worker and schedules provider cancellation and input closure away from the UI thread. Reads and image decoding are bounded. A delayed or unresponsive document provider and Android permissions require integrated testing.
- The native palette parser only accepts the two supported foreground and backdrop pairs with a Boolean enable flag. The controllers retain the selected palette before constructing their surfaces and restore fallback colors for disabled themes. Camera retains the recording indicator and the live view's own pixels.
- Snapshot invalidation increments the native generation and queues deletion on the same executor as writes. Late asynchronous loads and writes check the captured generation, and Theme Apply awaits the deletion result before saving. Verify a cold restart after applying and clearing a wallpaper to detect any visible stale plate.
- The existing Android lint result reports `NotificationPermission` in Picasso 2.8. The checked-in dependency declaration and cached dependency metadata trace it through Google mediation InMobi 11.5.1.0 and InMobi SDK 11.5.1. The manifest merger confirms that Picasso 2.8 is present in both the debug and release graphs.

## Emulator verification targets

- `DeferredBridgeLifecycleTest` checks deferred bridge registration across creation, background and recreation. `DisplayInsetsTest` checks frame and IME insets. `NotificationRefreshTest` checks notification bursts and main-thread isolation.
- Use the isolated `com.nokialauncher.uismoke` application for `NativeBrowserThemeLifecycleTest`, `UiStabilityTest` and `FeatureAuditTest`. The stability suite tests twenty ordered injected digit touches and layout stability. The feature audit covers several launcher routes and repeated browser resource teardown, using example.com. Use the class filter on `connectedUiSmokeAndroidTest` so the instrumentation runner only executes selected scenarios.
- Exercise picker cancellation, successful import, rapid Apply/Back, cold restart and default reset. Open browser and camera after each palette change and background Home during a native feature launch. Check visual frames and screenshot-free latency in separate runs. Emulator results cannot replace the physical-device guardrail.
