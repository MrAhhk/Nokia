# Task 1 verification

The frontend catalog contains 30 official Nokia N9 wallpapers, two distinct Series 60 ROM samples, and 61 nature photographs. It uses packaged WebPs and thumbnail WebPs. The separate attribution manifest records provenance, rights, exact original hashes, and derivative hashes and dimensions.

| Check | Result |
| --- | --- |
| Unique catalog IDs and source SHA-256 values | 93 |
| Local image paths resolved and WebP decode completed | 186 |
| Catalog display hashes | 93 unique |
| Nokia thumbnails and display files | 1,291,276 bytes |
| Nature thumbnails and display files | 4,412,516 bytes |
| Total including offline attribution manifest | 5,817,237 bytes (5.55 MiB of 12 MiB) |
| Largest display WebP | 210,048 bytes |
| Largest thumbnail WebP | 30,862 bytes |
| Automatic foreground hints | 46 black and 47 white |
| Output images with embedded EXIF | 0 |

The source inventory was built from the original N9 package, the two downloaded `euro.mbm` containers and exact NPS original JPEG bytes. Each NPS asset record gives a named photo credit and marks the photo public domain with full rights. The candidate thumbnails were inspected before selection. The kept Nokia 3650 and 3660 frames were visually checked and alternate treatments of the same two scenes were omitted.

`python scripts/collect-theme-assets.py` verified the local files offline. The repeat rebuild verified cached original hashes and dimensions, decoded and hashed every variant and reproduced byte-identical catalog and attribution manifests.

Nokia license status is unresolved for public redistribution. The N9 package explicitly reserves rights. The 3650 and 3660 archive provides no reuse terms, and factory use of those images as wallpapers remains unconfirmed. The design's Anna/Belle and S40 leads produced no verified factory assets for this catalog. The [inventory](asset-inventory.md) records the source outcomes. The asset checks do not cover launcher rendering or physical-device latency.
