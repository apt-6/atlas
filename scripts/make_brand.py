#!/usr/bin/env python3
"""Draw the ATLAS brand: a compass-rose mark, favicons and a social card.

All geometry is authored here in code (polygons, circles, arcs). No generative
model, stock artwork or traced bitmap is involved. The SVG and the PNGs are
produced from the same coordinates so they always match.

Run: python3 scripts/make_brand.py
"""

from __future__ import annotations

import json
import math
import os
from typing import List, Sequence, Tuple

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "docs", "assets")
DATA = os.path.join(ROOT, "docs", "data", "links.json")

INK = (8, 9, 11)
INK_2 = (20, 22, 26)
LINE = (43, 47, 54)
TEXT = (233, 229, 220)
MUTED = (154, 150, 141)
AMBER = (217, 164, 65)
AMBER_DIM = (122, 90, 34)
AMBER_SOFT = (240, 204, 134)

Point = Tuple[float, float]


def compass() -> Tuple[List[List[Tuple[float, float]]], List[List[Tuple[float, float]]], List[Tuple[Point, Point]]]:
    """Return (long points, short points, tick lines) in a 512x512 frame."""
    cx = cy = 256.0
    long_points: List[List[Tuple[float, float]]] = []
    short_points: List[List[Tuple[float, float]]] = []

    def kite(angle_deg: float, reach: float, base: float, width: float):
        theta = math.radians(angle_deg)
        dx, dy = math.sin(theta), -math.cos(theta)
        px, py = math.cos(theta), math.sin(theta)
        tip = (cx + dx * reach, cy + dy * reach)
        bx, by = cx + dx * base, cy + dy * base
        return [tip, (bx + px * width, by + py * width), (bx - px * width, by - py * width)]

    for index in range(8):
        angle = index * 45.0
        if index % 2 == 1:
            short_points.append(kite(angle, 124, 40, 14))
        else:
            long_points.append(kite(angle, 178, 44, 21))

    ticks: List[Tuple[Point, Point]] = []
    for index in range(24):
        theta = math.radians(index * 15.0)
        inner, outer = 186.0, (196.0 if index % 6 == 0 else 192.0)
        ticks.append(
            (
                (cx + math.sin(theta) * inner, cy - math.cos(theta) * inner),
                (cx + math.sin(theta) * outer, cy - math.cos(theta) * outer),
            )
        )
    return long_points, short_points, ticks


def svg_mark(size: int, simple: bool = False) -> str:
    long_points, short_points, ticks = compass()
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="{size}" height="{size}" role="img" aria-label="ATLAS compass rose">',
        "  <defs>",
        '    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
        '      <stop offset="0" stop-color="#0a0b0d"/>',
        '      <stop offset="1" stop-color="#15171b"/>',
        "    </linearGradient>",
        "  </defs>",
        "  <rect width=\"512\" height=\"512\" rx=\"112\" fill=\"url(#bg)\"/>",
        "  <circle cx=\"256\" cy=\"256\" r=\"204\" fill=\"none\" stroke=\"#2b2f36\" stroke-width=\"3\"/>",
    ]
    if not simple:
        for (x1, y1), (x2, y2) in ticks:
            parts.append(
                f'  <line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#2b2f36" stroke-width="2"/>'
            )
    for points in short_points:
        coordinates = " ".join(f"{x:.1f},{y:.1f}" for x, y in points)
        parts.append(f'  <polygon points="{coordinates}" fill="#7a5a22"/>')
    for points in long_points:
        coordinates = " ".join(f"{x:.1f},{y:.1f}" for x, y in points)
        parts.append(f'  <polygon points="{coordinates}" fill="#d9a441"/>')
    parts.append('  <circle cx="256" cy="256" r="30" fill="#0a0b0d" stroke="#d9a441" stroke-width="3"/>')
    parts.append('  <circle cx="256" cy="256" r="9" fill="#f0cc86"/>')
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def gradient(size: int, top: Sequence[int], bottom: Sequence[int]) -> Image.Image:
    """Smooth corner-to-corner gradient computed on a small grid."""
    grid = 96
    small = Image.new("RGB", (grid, grid))
    pixel = small.load()
    for y in range(grid):
        for x in range(grid):
            t = (x + y) / (2 * (grid - 1))
            pixel[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(top, bottom))
    return small.resize((size, size), Image.BICUBIC)


def render_icon(px: int) -> Image.Image:
    scale = px / 512.0
    k = 2  # supersample
    size = px * k
    s = size / 512.0

    background = gradient(size, (10, 11, 13), (21, 23, 27))
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=round(112 * s), fill=255)
    image.paste(background, (0, 0), mask)

    draw = ImageDraw.Draw(image)
    draw.ellipse(
        (round(52 * s), round(52 * s), round(460 * s), round(460 * s)),
        outline=LINE,
        width=max(1, round(3 * s)),
    )

    long_points, short_points, ticks = compass()
    for (x1, y1), (x2, y2) in ticks:
        draw.line((x1 * s, y1 * s, x2 * s, y2 * s), fill=LINE, width=max(1, round(2 * s)))

    for points in short_points:
        draw.polygon([(x * s, y * s) for x, y in points], fill=AMBER_DIM)
    for points in long_points:
        draw.polygon([(x * s, y * s) for x, y in points], fill=AMBER)

    draw.ellipse(
        (round(226 * s), round(226 * s), round(286 * s), round(286 * s)),
        fill=INK,
        outline=AMBER,
        width=max(1, round(3 * s)),
    )
    draw.ellipse(
        (round(247 * s), round(247 * s), round(265 * s), round(265 * s)),
        fill=AMBER_SOFT,
    )

    return image.resize((px, px), Image.LANCZOS)


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    path = os.path.join("/usr/share/fonts/truetype/dejavu", name)
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def tracked(draw: ImageDraw.ImageDraw, xy: Point, text: str, typeface, fill, spacing: int) -> None:
    x, y = xy
    for character in text:
        draw.text((x, y), character, font=typeface, fill=fill)
        x += draw.textlength(character, font=typeface) + spacing


def entry_count() -> int:
    try:
        with open(DATA, encoding="utf-8") as handle:
            return len(json.load(handle)["rows"])
    except (OSError, ValueError, KeyError):
        return 0


def render_og(width: int = 1200, height: int = 630) -> Image.Image:
    card = Image.new("RGB", (width, height), INK)

    gw, gh = width // 4, height // 4
    glow = Image.new("L", (gw, gh), 0)
    gpix = glow.load()
    gcx, gcy, gr = gw * 0.84, -gh * 0.08, gw * 0.62
    for y in range(gh):
        for x in range(gw):
            distance = (((x - gcx) ** 2 + (y - gcy) ** 2) ** 0.5) / gr
            if distance < 1.0:
                gpix[x, y] = round(58 * (1.0 - distance) ** 2)
    glow = glow.resize((width, height), Image.BICUBIC)
    card.paste(Image.new("RGB", (width, height), (52, 40, 16)), (0, 0), glow)

    draw = ImageDraw.Draw(card)
    draw.rounded_rectangle((56, 48, width - 56, height - 48), radius=24, outline=LINE, width=2)

    icon = render_icon(148).convert("RGBA")
    card.paste(icon, (92, 92), icon)

    draw.text((270, 92), "ATLAS", font=font("DejaVuSerif-Bold.ttf", 66), fill=TEXT)
    tracked(draw, (274, 168), "APT-6 / DIRECTORY", font("DejaVuSansMono.ttf", 20), AMBER, 3)

    draw.text(
        (92, 286),
        "Security research, indexed.",
        font=font("DejaVuSerif-Bold.ttf", 52),
        fill=TEXT,
    )
    draw.text(
        (94, 352),
        f"{entry_count():,} curated OSINT, threat-intelligence and privacy resources.",
        font=font("DejaVuSans.ttf", 25),
        fill=MUTED,
    )

    chips = ["search", "filter by category", "submit a link"]
    x = 94
    for label in chips:
        face = font("DejaVuSansMono.ttf", 20)
        width_text = draw.textlength(label, font=face)
        draw.rounded_rectangle((x, 424, x + width_text + 36, 478), radius=27, fill=(16, 18, 21), outline=LINE)
        draw.text((x + 18, 438), label, font=face, fill=(198, 191, 178))
        x += width_text + 36 + 18

    draw.line((92, 528, width - 92, 528), fill=LINE, width=2)
    draw.text((92, 552), "apt-6.github.io/atlas", font=font("DejaVuSansMono.ttf", 22), fill=AMBER)
    draw.text((width - 330, 552), "verified · no duplicates", font=font("DejaVuSans.ttf", 19), fill=MUTED)
    return card


def main() -> None:
    os.makedirs(OUT, exist_ok=True)

    with open(os.path.join(OUT, "logo.svg"), "w", encoding="utf-8") as handle:
        handle.write(svg_mark(512))
    with open(os.path.join(OUT, "favicon.svg"), "w", encoding="utf-8") as handle:
        handle.write(svg_mark(64, simple=True))

    master = render_icon(1024)
    for name, size in (
        ("icon-512.png", 512),
        ("icon-192.png", 192),
        ("apple-touch-icon.png", 180),
        ("favicon-32.png", 32),
    ):
        master.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)
        print("wrote", os.path.join(OUT, name))

    render_og().save(os.path.join(OUT, "og.png"), optimize=True)
    print("wrote", os.path.join(OUT, "og.png"))


if __name__ == "__main__":
    main()
