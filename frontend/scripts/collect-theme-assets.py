"""Verify the offline wallpaper catalog or rebuild it from pinned source files."""

import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from struct import iter_unpack, unpack_from
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import ZipFile
from zlib import decompress

import PIL
from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[1]
THEMES = ROOT / "public/themes"
CATALOG = ROOT / "src/features/customization/themeCatalog.json"
ATTRIBUTIONS = THEMES / "attributions.json"
LIMIT = 12 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 30_000_000


def digest(data):
    return sha256(data).hexdigest()


def json_text(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def download(cache, url, key):
    path = cache / key
    if path.exists():
        return path.read_bytes()
    request = Request(url, headers={"User-Agent": "MoneyPrinterThemeCatalog/1.0"})
    with urlopen(request, timeout=30) as response:
        data = response.read(2 * LIMIT + 1)
    if len(data) > 2 * LIMIT:
        raise ValueError(f"Source too large: {url}")
    path.write_bytes(data)
    return data


def color_for(image):
    # Inspect the dim and bright tails of the center crop where LCD content sits.
    sample = ImageOps.fit(image, (36, 30))
    linear = [
        (n / 255 / 12.92) if n / 255 <= 0.04045 else ((n / 255 + 0.055) / 1.055) ** 2.4
        for n in range(256)
    ]
    values = sorted(
        0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b]
        for r, g, b in sample.get_flattened_data()
    )
    black_contrast = (values[len(values) // 10] + 0.05) / 0.05
    white_contrast = 1.05 / (values[len(values) * 9 // 10] + 0.05)
    return "#000000" if black_contrast >= white_contrast else "#ffffff"


def webp(image, size, quality):
    fitted = image.copy()
    fitted.thumbnail((size, size), Image.Resampling.LANCZOS)
    output = BytesIO()
    fitted.save(output, format="WEBP", quality=quality, method=6)
    return output.getvalue(), list(fitted.size)


def stock_theme_image(archive, source):
    descriptor = ElementTree.fromstring(archive.read(source["themeDescriptor"]))
    member = source["packageMember"]
    if source["assetRole"] == "main grid-menu background":
        backgrounds = descriptor.findall(".//grid-menu/background")
        references = [background.get("source") for background in backgrounds]
    else:
        references = []
        for wallpaper in descriptor.findall(".//wallpaper"):
            references.extend((wallpaper.get("main_display_graphics"), wallpaper.get("src")))
            references.extend(
                image.get("source") for image in wallpaper.findall("image[@display='main']")
            )
    if member.casefold() not in {reference.casefold() for reference in references if reference}:
        raise ValueError(f"Theme descriptor does not reference {member}")
    return archive.read(member)


def sis_fields(data, element_type=None):
    offset = 0
    while offset < len(data):
        if element_type is None:
            field, size = unpack_from("<II", data, offset)
            offset += 8
        else:
            field = element_type
            size, = unpack_from("<I", data, offset)
            offset += 4
        if size > len(data) - offset:
            raise ValueError("Invalid SIS field length")
        yield field, data[offset:offset + size]
        offset += (size + 3) & ~3


def sis_payloads(field, data):
    # SISData, SISDataUnit and SISFileData contain normal fields.
    if field in (30, 31, 32):
        for kind, entry in sis_fields(data):
            yield from sis_payloads(kind, entry)
    elif field == 2:
        kind, = unpack_from("<I", data)
        for _, entry in sis_fields(data[4:], kind):
            yield from sis_payloads(kind, entry)
    elif field == 3:
        compression, length = unpack_from("<IQ", data)
        if compression not in (0, 1) or length > LIMIT:
            raise ValueError("Unsupported SIS payload")
        payload = decompress(data[12:]) if compression else data[12:]
        if len(payload) != length:
            raise ValueError("Invalid SIS payload length")
        yield payload


def symbian_background(archive, source):
    package = archive.read(source["packageMember"])
    if digest(package) != source["sisSha256"] or package[:4] != bytes.fromhex("7a1a2010"):
        raise ValueError("Changed SIS theme package")
    contents = dict(sis_fields(package[16:]))[12]
    payloads = list(sis_payloads(30, dict(sis_fields(contents))[30]))
    mbm = payloads[source["sisBitmapFileIndex"]]
    skin = payloads[source["sisSkinFileIndex"]]
    skin_uid, = unpack_from("<I", skin, 8)
    if (skin_uid != source["skinUid"] or digest(skin) != source["skinSha256"]
            or digest(mbm) != source["mbmSha256"] or mbm[:8] != bytes.fromhex("3700001042000010")):
        raise ValueError("Changed Symbian skin resources")
    trailer, = unpack_from("<I", mbm, 16)
    count, = unpack_from("<I", mbm, trailer)
    index = source["mbmFrame"]
    if not 0 <= index < count:
        raise ValueError("Invalid MBM frame index")
    offset, = unpack_from("<I", mbm, trailer + 4 * (index + 1))
    size, = unpack_from("<I", mbm, offset)
    return mbm[offset:offset + size]


def decode_symbian_background(frame):
    size, header, width, height, _, _, bits, color, _, compression = unpack_from("<10I", frame)
    if (size != len(frame) or header != 40 or bits != 16 or color != 1
            or compression not in (0, 3) or not 0 < width * height <= 200_000):
        raise ValueError("Unsupported Symbian theme bitmap")
    data = frame[header:]
    if compression == 3:
        pixels = bytearray()
        offset = 0
        while offset < len(data):
            run = data[offset]
            offset += 1
            if run < 128:
                pixels.extend(data[offset:offset + 2] * (run + 1))
                offset += 2
            else:
                end = offset + 2 * (256 - run)
                pixels.extend(data[offset:end])
                offset = end
        data = pixels
    stride, remainder = divmod(len(data), height)
    if remainder or stride < width * 2:
        raise ValueError("Invalid Symbian theme bitmap stride")
    pixels = bytearray()
    for row in range(height):
        start = row * stride
        for red_green_blue, in iter_unpack("<H", data[start:start + width * 2]):
            pixels.extend(((red_green_blue >> 11) * 255 // 31,
                           ((red_green_blue >> 5) & 63) * 255 // 63,
                           (red_green_blue & 31) * 255 // 31))
    return Image.frombytes("RGB", (width, height), bytes(pixels))


def build(sources, cache, output):
    archives = {}
    catalog = []
    for source in sources:
        if source.get("lcdColor"):
            if not re.fullmatch(r"#[0-9a-f]{6}", source["lcdColor"]) or source["group"] != "lcd":
                raise ValueError("Invalid LCD color interpretation")
            image = Image.new("RGB", tuple(source["originalDimensions"]), source["lcdColor"])
            encoded = BytesIO()
            image.save(encoded, format="PNG")
            original = encoded.getvalue()
        elif source.get("packageMember"):
            url = source["downloadUrl"]
            if url not in archives:
                package_path = cache / source["packageFileName"]
                if not package_path.is_file():
                    raise FileNotFoundError(f"Download {url} to {package_path}")
                package = package_path.read_bytes()
                if digest(package) != source["packageSha256"]:
                    raise ValueError(f"Changed package: {url}")
                archives[url] = ZipFile(BytesIO(package))
            if "mbmFrame" in source:
                original = symbian_background(archives[url], source)
            else:
                original = stock_theme_image(archives[url], source)
        else:
            original = download(cache, source["downloadUrl"], f'{source["sourceId"]}.source')
        if digest(original) != source["originalSha256"]:
            raise ValueError(f'Changed source: {source["id"]}')
        if "mbmFrame" in source:
            image = decode_symbian_background(original)
            dimensions = image.size
        else:
            with Image.open(BytesIO(original)) as raw:
                dimensions = raw.size
                image = ImageOps.exif_transpose(raw).convert("RGB")
        if list(dimensions) != source["originalDimensions"]:
            raise ValueError(f'Changed source dimensions: {source["id"]}')
        row = {key: source[key] for key in (
            "id", "label", "group", "sourceUrl", "credit", "license", "originalSha256",
            "provenanceLabel", "originConfidence",
        )}
        row["foreground"] = color_for(image)
        if source.get("lcdColor"):
            row["lcdColor"] = source["lcdColor"]
        for field, suffix, size, quality in (
            ("src", "", 576, 78), ("thumbnail", "-thumb", 144, 73)
        ):
            target = f'{source["group"]}/{source["id"]}{suffix}.webp'
            encoded, dimensions = webp(image, size, quality)
            path = output / target
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(encoded)
            row[field] = f"/themes/{target}"
            source[field] = {"dimensions": dimensions, "sha256": digest(encoded)}
        catalog.append(row)
    for archive in archives.values():
        archive.close()
    return catalog


def verify(catalog, sources, themes):
    counts = Counter(row["group"] for row in catalog)
    if counts["nature"] < 120 or counts["nokia"] < 1:
        raise ValueError(f"Catalog minimum not met: {counts}")
    for key in ("id", "originalSha256"):
        if len({row[key] for row in catalog}) != len(catalog):
            raise ValueError(f"Duplicate catalog {key}")
    source_by_id = {source["id"]: source for source in sources}
    if len(sources) != len(catalog) or set(source_by_id) != {row["id"] for row in catalog}:
        raise ValueError("Catalog and attributions contain different images")
    all_paths = set()
    display_digests = set()
    for row in catalog:
        source = source_by_id[row["id"]]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", row["id"]):
            raise ValueError(f'Invalid ID: {row["id"]}')
        if row["group"] not in ("nature", "nokia", "lcd") or row["foreground"] not in ("#000000", "#ffffff"):
            raise ValueError(f'Invalid group or foreground: {row["id"]}')
        if row.get("lcdColor") != source.get("lcdColor"):
            raise ValueError(f'Mismatched LCD color: {row["id"]}')
        if not re.fullmatch(r"[0-9a-f]{64}", row["originalSha256"]):
            raise ValueError(f'Invalid original checksum: {row["id"]}')
        for key in ("label", "group", "sourceUrl", "credit", "license", "originalSha256",
                    "provenanceLabel", "originConfidence"):
            if not row[key] or row[key] != source[key]:
                raise ValueError(f'Missing or mismatched {key}: {row["id"]}')
        for field, suffix, maximum in (("src", "", 576), ("thumbnail", "-thumb", 144)):
            relative = f'{row["group"]}/{row["id"]}{suffix}.webp'
            if row[field] != f"/themes/{relative}":
                raise ValueError(f"Unexpected path: {row[field]}")
            path = themes / relative
            data = path.read_bytes()
            checksum = digest(data)
            with Image.open(BytesIO(data)) as image:
                image.load()
                if image.format != "WEBP" or max(image.size) > maximum:
                    raise ValueError(f"Invalid WebP variant: {relative}")
                if source[field] != {"dimensions": list(image.size), "sha256": checksum}:
                    raise ValueError(f"Changed WebP variant: {relative}")
            if field == "src":
                if checksum in display_digests:
                    raise ValueError(f"Duplicate display image: {relative}")
                display_digests.add(checksum)
            all_paths.add(path)
    if all_paths != set(themes.rglob("*.webp")):
        raise ValueError("Unaccounted WebP files in catalog")
    total = sum(path.stat().st_size for path in themes.rglob("*") if path.is_file())
    if total > LIMIT:
        raise ValueError(f"Catalog exceeds 12 MiB: {total} bytes")
    print(f"{counts['nokia']} Nokia assets, {counts['lcd']} LCD interpretations, {counts['nature']} nature photos, "
          f"{len(all_paths)} WebPs, {total:,} bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="Rebuild using this directory for original downloads")
    parser.add_argument("--sources", type=Path, default=ATTRIBUTIONS, help="Override pinned source inventory for a rebuild")
    args = parser.parse_args()
    sources = json.loads(args.sources.read_text(encoding="utf-8-sig"))
    if args.cache is None:
        verify(json.loads(CATALOG.read_text(encoding="utf-8")), sources, THEMES)
        return
    if PIL.__version__ != "12.2.0":
        parser.error("The catalog was built with Pillow 12.2.0")
    args.cache.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as temporary:
        staged = Path(temporary)
        catalog = build(sources, args.cache, staged)
        attribution_text = json_text(sources)
        (staged / ATTRIBUTIONS.name).write_text(attribution_text, encoding="utf-8", newline="\n")
        verify(catalog, sources, staged)
        staged_images = {path.relative_to(staged) for path in staged.rglob("*.webp")}
        for path in staged.rglob("*.webp"):
            target = THEMES / path.relative_to(staged)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(path.read_bytes())
        ATTRIBUTIONS.write_text(attribution_text, encoding="utf-8", newline="\n")
        CATALOG.write_text(json_text(catalog), encoding="utf-8", newline="\n")
        for group in ("nokia", "nature", "lcd"):
            for path in (THEMES / group).glob("*.webp"):
                if path.relative_to(THEMES) not in staged_images:
                    path.unlink()
    verify(catalog, sources, THEMES)


if __name__ == "__main__":
    main()
