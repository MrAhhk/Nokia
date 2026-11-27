# Miniscreen photo import

The Android bridge opens the system document picker from the authorized Home shell. The native owner limits the source to 12 MiB and 24 megapixels, decodes off the UI thread with subsampling, applies supported EXIF rotation and mirroring, and transfers a JPEG preview with an edge limit of 1,024 pixels and a 400 KiB data URL limit. The source and normalized preview use temporary app-private files that are deleted on completion or handled failure. The committed crop is saved by the renderer's local theme storage.

The picker accepts one pending request per bridge. Cancel returns `{ cancelled: true }`. Destroy interrupts work, cancels provider I/O off the main thread, and ignores late worker results. The callback checks Home authorization before starting I/O and again before delivering a preview.

Theme invalidation retires stale native snapshot loads and captures, removes any visible snapshot, and resolves after the serialized disk clear. The renderer can keep the current theme when the clear fails.

Native browser toolbar and camera controls receive the committed theme's black-on-light or white-on-dark palette through the authorized launcher bridge. A later-created controller receives the current palette before its first draw. The default restores the browser's page-derived toolbar colors and the camera's original control colors. The native controls use solid colors. Web content, camera preview and gallery media, focus and grid marks, and the recording red indicator keep their original rendering.

## Verification

- Standalone JUnit run passed the four checks for source size, dimensions, subsampling and encoded transfer size.
- `npm run check:architecture` passed with 22 mapped modules at the time of the check.
- The consolidated Debug unit tests passed 502 checks across 55 suites, including 4 photo limit, 12 command policy, and 12 snapshot checks. This run preceded the provider-stream teardown hardening.
- Debug lint failed on the existing Picasso `NotificationPermission` error.
- Three standalone native palette tests and 22 existing browser/camera frontend tests passed after adding native theme palette support.
- Physical Android picker, EXIF orientation, cancellation, process recreation and frame timing remain unverified.
