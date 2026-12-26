#!/usr/bin/env python3
import argparse
import hashlib
import html
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_FONTS = ROOT / "public" / "fonts"
MANIFEST = PUBLIC_FONTS / "fonts-manifest.json"

SCAN_PATTERNS = [
    "src/content/**/*.md",
    "src/content/**/*.mdx",
    "src/pages/**/*.astro",
    "src/components/**/*.astro",
    "src/layouts/**/*.astro",
    "src/**/*.ts",
]

EXTRA_TEXT = (
    "©®™×÷±µ§°·•…–—‘’“”"
    "←→↑↓↔∈−≈≤≥⊙"
    "　、。《》「」『』（）！？：；，"
)

FONTS = [
    {
        "key": "cnr-regular",
        "family": "CodeNewRoman",
        "style": "normal",
        "weight": 400,
        "source": "Code New Roman.otf",
        "output": "cnr/cnr-regular.woff2",
        "locals": ["CodeNewRoman", "Code New Roman"],
        "unicode_range": "U+0-4FF,U+1D00-1DFF,U+2000-2FFF",
    },
    {
        "key": "cnr-bold",
        "family": "CodeNewRoman",
        "style": "normal",
        "weight": 700,
        "source": "Code New Roman b.otf",
        "output": "cnr/cnr-bold.woff2",
        "locals": ["CodeNewRoman", "Code New Roman"],
        "unicode_range": "U+0-4FF,U+1D00-1DFF,U+2000-2FFF",
    },
    {
        "key": "cnr-italic",
        "family": "CodeNewRoman",
        "style": "italic",
        "weight": 400,
        "source": "Code New Roman i.otf",
        "output": "cnr/cnr-italic.woff2",
        "locals": ["CodeNewRoman", "Code New Roman"],
        "unicode_range": "U+0-4FF,U+1D00-1DFF,U+2000-2FFF",
    },
    {
        "key": "rhr-regular",
        "family": "Resource Han Rounded CN",
        "style": "normal",
        "weight": 400,
        "source": "ResourceHanRoundedCN-Regular.ttf",
        "output": "rhr/rhr-regular.woff2",
        "locals": ["Resource Han Rounded CN", "Resource Han Rounded CN Regular"],
        "unicode_range": "U+0-4FF,U+1D00-1DFF,U+2000-FFFF",
    },
    {
        "key": "rhr-bold",
        "family": "Resource Han Rounded CN",
        "style": "normal",
        "weight": 700,
        "source": "ResourceHanRoundedCN-Bold.ttf",
        "output": "rhr/rhr-bold.woff2",
        "locals": ["Resource Han Rounded CN", "Resource Han Rounded CN Bold"],
        "unicode_range": "U+0-4FF,U+1D00-1DFF,U+2000-FFFF",
    },
]


def extract_markdown_bold_text(raw: str) -> str:
    """Collect text likely rendered in weight 600/700 from Markdown/MDX sources."""
    chunks = []
    body = raw
    fm_match = re.match(r"^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)", raw)
    if fm_match:
        fm = fm_match.group(1)
        body = raw[fm_match.end():]
        # Frontmatter fields rendered in headings/bold UI (titles, series, work company).
        for line in fm.splitlines():
            if re.match(r"^(?:title|series|company)\s*:", line):
                chunks.append(line.split(":", 1)[1])

    lines = body.splitlines()
    in_fence = False
    for idx, line in enumerate(lines):
        if re.match(r"^\s*```", line):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        # Markdown headings (# .. ######)
        if re.match(r"^\s*#{1,6}\s+", line):
            chunks.append(line)
        # GFM table header row (line directly preceding |---|---| separator)
        if idx + 1 < len(lines) and re.match(r"^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$", lines[idx + 1]):
            chunks.append(line)

    # Inline emphasis/bold and HTML bold/heading/header tags
    for pattern in (
        r"\*\*([\s\S]+?)\*\*",
        r"__([\s\S]+?)__",
        r"<(?:h[1-6]|strong|b|th|dt)\b[^>]*>([\s\S]*?)</(?:h[1-6]|strong|b|th|dt)>",
    ):
        for match in re.finditer(pattern, body, flags=re.IGNORECASE):
            chunks.append(match.group(1))

    return "\n".join(chunks)


def add_chars(target: set[int], text: str) -> None:
    for ch in text:
        cp = ord(ch)
        if cp >= 0x20 and cp != 0x7F:
            target.add(cp)


def scan_codepoints():
    all_chars = set(range(0x20, 0x7F))
    bold_chars = set(range(0x20, 0x7F))
    add_chars(all_chars, EXTRA_TEXT)
    add_chars(bold_chars, EXTRA_TEXT)

    files = []
    for pattern in SCAN_PATTERNS:
        files.extend(ROOT.glob(pattern))
    unique_files = sorted(set(files))
    for file_path in unique_files:
        raw = file_path.read_text(encoding="utf-8", errors="ignore")
        text = html.unescape(raw)
        add_chars(all_chars, text)
        if file_path.suffix in {".md", ".mdx"}:
            add_chars(bold_chars, html.unescape(extract_markdown_bold_text(raw)))
        else:
            # UI templates & scripts are small; include all their glyphs in bold subset.
            add_chars(bold_chars, text)
    return sorted(all_chars), sorted(bold_chars), len(unique_files)


def font_source_dirs():
    dirs = []
    if os.environ.get("FONT_SOURCE_DIR"):
        dirs.extend(Path(p).expanduser() for p in os.environ["FONT_SOURCE_DIR"].split(os.pathsep) if p)
    dirs.append(ROOT / "scripts" / "font-sources")
    dirs.append(Path.home() / ".local" / "share" / "fonts")
    return dirs


def find_source(filename):
    for directory in font_source_dirs():
        candidate = directory / filename
        if candidate.exists():
            return candidate
    searched = ", ".join(str(p) for p in font_source_dirs())
    raise SystemExit(f"missing source font {filename!r}; searched: {searched}")


def sha256_file(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def hex_cp(cp):
    return f"{cp:04X}"


def is_cjk(cp):
    return (
        0x3400 <= cp <= 0x4DBF
        or 0x4E00 <= cp <= 0x9FFF
        or 0xF900 <= cp <= 0xFAFF
        or 0x20000 <= cp <= 0x2A6DF
    )


def write_css(font_infos):
    blocks = [
        "/* Generated by `pnpm fonts`. Do not edit by hand.",
        "   Font URLs use content-hash query strings; /fonts/fonts.css itself must remain revalidatable. */"
    ]
    for spec, info in font_infos:
        local_src = "".join(f'local("{name}"), ' for name in spec["locals"])
        url = f'/fonts/{spec["output"]}?v={info["sha256"][:12]}'
        blocks.append(
            "@font-face {\n"
            f'  font-family: "{spec["family"]}";\n'
            f"  src: {local_src}url(\"{url}\") format(\"woff2\");\n"
            f'  font-style: {spec["style"]};\n'
            "  font-display: swap;\n"
            f'  font-weight: {spec["weight"]};\n'
            f'  unicode-range: {spec["unicode_range"]};\n'
            "}"
        )
    (PUBLIC_FONTS / "fonts.css").write_text("\n\n".join(blocks) + "\n", encoding="utf-8")


def build():
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
    except ImportError:
        raise SystemExit("fontTools and brotli are required: python3 -m pip install --user fonttools brotli")

    codepoints, bold_codepoints, scanned_files = scan_codepoints()
    union_available = set()
    source_data = {}
    for spec in FONTS:
        source = find_source(spec["source"])
        font = TTFont(source, lazy=True)
        available = set()
        for table in font["cmap"].tables:
            available.update(table.cmap)
        union_available.update(available & set(codepoints))
        source_data[spec["key"]] = (source, available)
        font.close()

    uncovered = sorted(set(codepoints) - union_available)
    uncovered_cjk = [cp for cp in uncovered if is_cjk(cp)]
    if uncovered_cjk:
        sample = "".join(chr(cp) for cp in uncovered_cjk[:40])
        raise SystemExit(f"source fonts do not cover {len(uncovered_cjk)} CJK codepoints: {sample}")

    font_infos = {}
    for spec in FONTS:
        source, available = source_data[spec["key"]]
        target_pool = bold_codepoints if spec["key"] == "rhr-bold" else codepoints
        wanted = sorted(set(target_pool) & available)
        options = subset.Options()
        options.flavor = "woff2"
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        font = subset.load_font(str(source), options)
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=wanted)
        subsetter.subset(font)
        output = PUBLIC_FONTS / spec["output"]
        output.parent.mkdir(parents=True, exist_ok=True)
        subset.save_font(font, str(output), options)
        font.close()

        digest = sha256_file(output)
        meta_font = TTFont(output, lazy=True)
        version = ""
        for record in meta_font["name"].names:
            if record.nameID == 5:
                version = record.toUnicode()
                break
        glyph_count = meta_font["maxp"].numGlyphs
        meta_font.close()
        font_infos[spec["key"]] = {
            "sourceFile": spec["source"],
            "sourceVersion": version,
            "output": spec["output"],
            "sha256": digest,
            "bytes": output.stat().st_size,
            "glyphCount": glyph_count,
        }

    ordered_infos = [(spec, font_infos[spec["key"]]) for spec in FONTS]
    write_css(ordered_infos)

    manifest = {
        "version": 2,
        "generatedBy": "scripts/build-fonts.py",
        "scannedFiles": scanned_files,
        "codepoints": [hex_cp(cp) for cp in codepoints],
        "boldCodepoints": [hex_cp(cp) for cp in bold_codepoints],
        "uncoveredCodepoints": [hex_cp(cp) for cp in uncovered],
        "fonts": font_infos,
    }
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    total = sum(info["bytes"] for info in font_infos.values())
    print(f"scanned {scanned_files} files; {len(codepoints)} regular / {len(bold_codepoints)} bold codepoints")
    print(f"wrote {len(font_infos)} font files, {total / 1024:.1f} KiB total")
    if uncovered:
        sample = "".join(chr(cp) for cp in uncovered[:20])
        print(f"uncovered non-CJK codepoints left to system fallback: {len(uncovered)} {sample}")


def check():
    if not MANIFEST.exists():
        raise SystemExit("missing public/fonts/fonts-manifest.json; run pnpm fonts")
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    codepoints, bold_codepoints, _ = scan_codepoints()
    known = {int(cp, 16) for cp in manifest.get("codepoints", [])}
    missing_from_manifest = [cp for cp in codepoints if cp not in known]
    if missing_from_manifest:
        sample = "".join(chr(cp) for cp in missing_from_manifest[:40])
        raise SystemExit(f"font manifest is stale for {len(missing_from_manifest)} codepoints: {sample}; run pnpm fonts")

    known_bold = {int(cp, 16) for cp in manifest.get("boldCodepoints", manifest.get("codepoints", []))}
    missing_bold = [cp for cp in bold_codepoints if cp not in known_bold]
    if missing_bold:
        sample = "".join(chr(cp) for cp in missing_bold[:40])
        raise SystemExit(f"font manifest is stale for {len(missing_bold)} bold codepoints: {sample}; run pnpm fonts")

    bad = []
    css_path = PUBLIC_FONTS / "fonts.css"
    css = css_path.read_text(encoding="utf-8") if css_path.exists() else ""
    if not css:
        bad.append("fonts.css: missing")
    for key, info in manifest.get("fonts", {}).items():
        output = PUBLIC_FONTS / info.get("output", "")
        if not output.exists():
            bad.append(f"{key}: missing {info.get('output')}")
        elif sha256_file(output) != info.get("sha256"):
            bad.append(f"{key}: hash mismatch for {info.get('output')}")
        expected_url = f"/fonts/{info.get('output')}?v={info.get('sha256', '')[:12]}"
        if css and expected_url not in css:
            bad.append(f"fonts.css: missing current URL {expected_url}")
    if bad:
        raise SystemExit("font outputs are stale or corrupt: " + "; ".join(bad) + "; run pnpm fonts")
    print("font manifest and outputs are up to date")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if args.check:
        check()
    else:
        build()


if __name__ == "__main__":
    main()
