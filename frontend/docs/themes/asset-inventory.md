# Miniscreen wallpaper inventory

The offline catalog includes 314 choices: 125 Nokia originals, 3 project-authored classic LCD interpretations and 186 nature photos. Its 628 WebP files and attribution manifest occupy 8,810,797 bytes (8.40 MiB) of the 12 MiB asset budget. Updated 2026-11-24; see [expansion verification](expansion-verification.md).

| Collection | Choices | Image bytes | Source |
| --- | ---: | ---: | --- |
| Nokia originals | 125 | 639,882 | Firmware-extracted Nokia Series 40 themes and model-specific Symbian theme bitmaps. |
| Classic LCD | 3 | 470 | Project-authored 3310 green, 1110 inverted and 1280 light color interpretations; manufacturer documents identify display type, not exact RGB. |
| Nature | 186 | 7,732,020 | National Park Service photographs with public-domain and full-rights markings on the source records. |
| Attribution manifest | | 438,425 | Per-asset provenance, rights, dimensions and hashes. |

The [attribution manifest](../../public/themes/attributions.json) identifies the original byte stream and its display and thumbnail derivatives for each image. NTH entries record the exact archive path, theme descriptor, role and member, package SHA-256 and original image SHA-256. NPS entries record the exact gallery item, original download, photo credit, rights, dimensions and SHA-256. [National Park Service Digital Asset Management System](https://npgallery.nps.gov/)

## Nokia Series 40

The catalog includes 104 primary home-screen wallpaper images and 9 static main grid-menu backgrounds. The wallpapers are the main-display image designated by the source theme descriptor. The grid-menu backgrounds are designated in the descriptor as main menu imagery and are identified separately in the provenance label. An animated GIF contributes its opening still. All derivatives retain the source aspect ratio. The predefrepo project recovered the themes from Series 40 firmware packages. The source descriptors list no artwork authors. [Extraction project](https://github.com/gtrxAC/predeftool) · [Public archive](https://mega.nz/folder/2aoVnJJJ#ovZJG4cbvIOqLVEJBHrQSQ/folder/WSAhSJ6I)

| Model | Choices |
| --- | ---: |
| Nokia 6300 | 10 |
| Nokia 5130 XpressMusic | 6 |
| Nokia 5610 XpressMusic | 14 |
| Nokia 6233 | 3 |
| Nokia 3220 | 17 |
| Nokia 6030 | 4 |
| Nokia 3110 classic | 1 |
| Nokia 2700 classic | 2 |
| Nokia 7360 | 9 |
| Nokia 6270 | 8 |
| Nokia 3120 classic | 6 |
| Nokia 2630 | 9 |
| Nokia 7260 | 5 |
| Nokia 3500 classic | 2 |
| Nokia 6267 | 1 |
| Nokia 6125 | 5 |
| Nokia 7210 Supernova | 5 |
| Nokia 5070, 6070 and 6080 shared firmware theme listings | 5 |
| Nokia 6101 and 6102 shared firmware theme listings | 1 |

## Nokia Symbian S60

Twelve original full-screen raster backgrounds came from theme MBM containers in a community archive of firmware-extracted themes. Each record identifies the SIS member, SKN UID and original bitmap frame, with hashes of the ZIP, SIS, both skin files and frame. The archived active skin configuration also references layered MIF assets. The selected images are the original full-screen theme bitmaps. Exact live composition and scaling depend on the ROM's renderer. [Firmware-pack extraction notes](https://www.reddit.com/r/symbian/comments/13npcws/themes_for_s60v3/) · [Symbian skin item definitions](https://github.com/SymbianSource/oss.FCL.sf.mw.uiresources/blob/master/uiresources_pub/skins_api/inc/AknsConstants.hrh)

| Model | Choices |
| --- | ---: |
| Nokia N95 | 2 |
| Nokia N73 | 5 |
| Nokia E71 | 5 |

Nokia artwork has no located redistribution license. Availability in the firmware archive establishes a source for local development and review. Public distribution permission remains unresolved.

## Nature

The photographs cover forests, mountains, rivers, lakes, ocean shores, waterfalls, desert dunes, snow, flowers, clouds and sunsets. The catalog retains source credit per photo and the original bytes remain outside the bundled web assets. The converter removes embedded image metadata from the WebP derivatives.

The 2026-11-24 expansion adds 64 visually reviewed photos, including aurora, lightning, geysers, coral, wildlife, cactus flowers, alpine scenery and coastlines. A garden-statuary candidate was removed after checking its description. Existing selections and IDs are retained.

## Classic LCD

Nokia 3310 (2000), 1110 and 1280 are represented as static monochrome LCD color interpretations, in a separate **Classic LCD** collection. These are project-authored color swatches, not downloaded firmware wallpapers or exact device emulation. Each entry links preserved Nokia documentation. Existing modern launcher text and icons remain interactive. LCD swatches skip the photo scrim; contrast still chooses white or black. Native camera/browser controls retain the corresponding supported black/white palette.

The collector regenerates LCD swatches deterministically from the recorded color and dimensions without network access. Photo and firmware asset rebuilds follow the existing pinned-source procedure below.

## Verify or rebuild

Use Python with Pillow 12.2.0 from the frontend directory. Verification reads the bundled catalog and files without network access.

```powershell
python scripts/collect-theme-assets.py
python scripts/collect-theme-assets.py --cache C:\path\to\original-asset-cache
```

For a rebuild, download the Nokia packages using the individual public archive links in the manifest and store them under their recorded `packageFileName` in the cache directory. Store the Symbian firmware-theme ZIP as `symbian-firmware-themes.zip` in the same cache. The collector retrieves missing NPS originals by their recorded download URLs. The collector checks the source hashes, verifies each NTH XML image reference and Symbian package and frame identity, and validates all staged output before updating the working catalog. Display variants have up to 576 pixels on the longest edge and thumbnails have up to 144. Both are generated before bundling and served locally.

