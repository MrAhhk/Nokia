# Task 2 · Miniscreen icons

The selected style applies to Home pins and mapped rows in the drawer, Settings, app categories, and pin picker. Launch actions and package identifiers still come from the existing app objects. Current retains the existing Home icon renderer and text-only list rows. Unmapped packages keep that same behavior under every style. Home slots that are empty or hidden by Dumb Mode retain the existing empty-slot glyph.

## Artwork provenance

The glyphs are hand-authored SVG paths created for this project. Classic uses hard-edged, monochrome glyphs. S40-inspired uses square tiles with rounded corners. S60-inspired uses circular tiles and lighter glyphs. Both era-inspired styles share the glyph vocabulary so modern apps remain recognizable across settings. No archived Nokia theme assets or external icon-pack artwork were imported. Modern app artwork consists of project-authored pictograms.

Auto uses the current surface's foreground color via SVG strokes. Original colors for S40 and S60 pair white linework with an opaque tinted backing. The palette's lowest white-linework contrast is 5.22:1. Classic remains monochrome in both modes.

## Verification

- Established a failing baseline with the icon style tests before adding the resolver.
- Passed 80 tests across nine suites covering exact matches, fallback rendering, style and color changes, package and built-in pins, Settings and picker rows, and unchanged app opening. Existing Home and drawer tests also passed.
- Architecture check passed for the active 22 entries. The root implementation owns registration of the new customization module files.
- Jest printed a fake-timer warning in the existing launcher pin suite. Android runtime, device rendering and performance remain unverified by this task.
