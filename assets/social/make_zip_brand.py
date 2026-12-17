#!/usr/bin/env python3
"""Zip social assets: X avatar (logo) and X banner, rendered with Pillow.

Retro-futurist palette matching the Zip Observatory: cream paper, warm ink,
burnt orange, mustard and olive, hard offset shadows, halftone dots.
Output lands next to this script (zip-logo.png, zip-banner.png).
"""
from PIL import Image, ImageDraw, ImageFont
import os

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
os.makedirs(OUT_DIR, exist_ok=True)

PAPER = (242, 231, 205)    # page cream
CREAM = (251, 244, 223)    # panel cream
SAND = (230, 213, 174)     # muted fill
INK = (34, 29, 19)         # warm black
BURNT = (200, 80, 27)      # burnt orange accent
MUSTARD = (217, 160, 63)
OLIVE = (102, 104, 63)
BROWN_MUTED = (107, 91, 62)
RULE = (222, 205, 168)     # faint ruling on paper
DOT = (226, 209, 170)      # halftone dots on paper

_FONT_BLACK = "/System/Library/Fonts/Supplemental/Arial Black.ttf"
_FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_BLACK = _FONT_BLACK if os.path.exists(_FONT_BLACK) else _FONT_BOLD


def draw_z(draw, box, bar_color, diag_color, bar_h_frac=0.13):
    """Block Z in box=(x0,y0,x1,y1): solid bars, accent diagonal."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    bar = h * bar_h_frac
    top_y1 = y0 + bar
    bot_y0 = y1 - bar
    draw.rectangle([x0, y0, x1, top_y1], fill=bar_color)
    draw.rectangle([x0, bot_y0, x1, y1], fill=bar_color)
    inset = w * 0.16
    draw.polygon(
        [(x1 - inset, top_y1), (x1, top_y1), (x0 + inset, bot_y0), (x0, bot_y0)],
        fill=diag_color,
    )


def halftone(draw, x0, y0, x1, y1, color, spacing=44, r=9):
    y = y0
    while y <= y1:
        x = x0
        while x <= x1:
            draw.ellipse([x - r, y - r, x + r, y + r], fill=color)
            x += spacing
        y += spacing


def rounded_square(size, radius_frac=0.17):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1],
                        radius=int(size * radius_frac), fill=INK + (255,))
    return img


def make_logo():
    size = 1024
    img = rounded_square(size)
    d = ImageDraw.Draw(img)

    # halftone corners peeking out from behind the panel
    halftone(d, size - 250, 64, size - 64, 200, MUSTARD, spacing=46, r=10)
    halftone(d, 64, size - 200, 250, size - 64, OLIVE, spacing=46, r=10)

    m = 150  # panel inset
    rad = 36
    # hard offset shadow
    off = 28
    d.rounded_rectangle([m + off, m + off, size - m + off, size - m + off],
                        radius=rad, fill=BURNT)
    # cream panel with ink frame
    d.rounded_rectangle([m, m, size - m, size - m], radius=rad,
                        fill=CREAM, outline=INK, width=12)

    draw_z(d, (m + 150, int(size * 0.27), size - m - 150, int(size * 0.68)),
           bar_color=INK, diag_color=BURNT, bar_h_frac=0.17)

    # three retro squares under the Z
    sq = 26
    gap = 18
    total_w = sq * 3 + gap * 2
    x = (size - total_w) // 2
    y = int(size * 0.76)
    for color in (MUSTARD, OLIVE, BURNT):
        d.rectangle([x, y, x + sq, y + sq], fill=color, outline=INK, width=4)
        x += sq + gap

    path = os.path.join(OUT_DIR, "zip-logo.png")
    img.convert("RGB").save(path)
    print("logo:", path, img.size)


def panel_pipeline(draw, x, y, w, h):
    """Abstract engine pipeline: layered panels shrinking into pixels."""
    colors = [OLIVE, INK, MUSTARD, BURNT]
    layers = 4
    gap = 14
    pw, ph = w, h
    for i in range(layers):
        color = colors[i]
        width = 6 if i == layers - 1 else 5
        draw.rounded_rectangle([x, y, x + pw, y + ph], radius=18,
                               outline=color, width=width)
        if i < 2:
            # content lines only in the strip not covered by the next panel
            strip = int(pw * 0.18) + gap - 40
            for j in range(3):
                ly = y + 34 + j * 26
                lw = max(24, strip - j * 14)
                draw.line([(x + 26, ly), (x + 26 + lw, ly)], fill=color, width=5)
        x += int(pw * 0.18) + gap
        y += int(ph * 0.16)
        pw = int(pw * 0.78)
        ph = int(ph * 0.80)
    # pixel dust at the end of the pipeline
    dust = [BURNT, MUSTARD, OLIVE, INK]
    px, py = x + 10, y + 6
    for i, s in enumerate([16, 11, 8, 5]):
        draw.rectangle([px, py, px + s, py + s], fill=dust[i % len(dust)],
                       outline=INK, width=2)
        px += s + 8
        py += 3


def make_banner():
    W, H = 1500, 500
    img = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(img)

    # faint ruled lines + halftone dots, like the observatory paper background
    for ly in range(17, H, 34):
        d.line([(0, ly), (W, ly)], fill=RULE, width=2)
    halftone(d, 24, 24, W - 24, H - 24, DOT, spacing=26, r=2)

    # left: emblem tile (ink tile, burnt offset shadow) with the Z inside.
    # Kept in the top-left, clear of the profile-photo overlap at bottom-left.
    ex, ey, es = 56, 40, 140
    d.rounded_rectangle([ex + 12, ey + 12, ex + es + 12, ey + es + 12],
                        radius=26, fill=BURNT)
    d.rounded_rectangle([ex, ey, ex + es, ey + es], radius=26, fill=INK)
    m = 24
    draw_z(d, (ex + m, ey + m, ex + es - m, ey + es - m),
           bar_color=CREAM, diag_color=BURNT, bar_h_frac=0.19)

    # wordmark + taglines, right of the emblem and above the safe zone
    font_word = ImageFont.truetype(FONT_BLACK, 96)
    font_sub = ImageFont.truetype(_FONT_BOLD, 31)
    font_fine = ImageFont.truetype(_FONT_BOLD, 22)
    tx = ex + es + 28
    d.text((tx, 52), "zip", font=font_word, fill=INK)
    d.text((tx + 4, 164), "browser engine in Rust", font=font_sub, fill=BURNT)
    d.text((tx + 4, 202), "judged by the Web Platform Tests",
           font=font_fine, fill=BROWN_MUTED)

    # halftone cluster, bottom middle-left (decorative, right of the avatar circle)
    halftone(d, 330, 330, 540, 430, MUSTARD, spacing=38, r=7)

    # right: pipeline artwork on a cream panel with hard burnt shadow
    px, py, pw, ph = 620, 64, 816, 332
    d.rounded_rectangle([px + 18, py + 18, px + pw + 18, py + ph + 18],
                        radius=24, fill=BURNT)
    d.rounded_rectangle([px, py, px + pw, py + ph], radius=24,
                        fill=CREAM, outline=INK, width=6)
    panel_pipeline(d, px + 48, py + 40, pw - 140, ph - 120)

    # segmented progress bar under the artwork (observatory motif)
    seg_y, seg_h = 428, 20
    cells = 80
    cell_w = (pw - (cells - 1) * 3) / cells
    filled = int(cells * 0.30)
    for i in range(cells):
        cx = px + i * (cell_w + 3)
        d.rectangle([cx, seg_y, cx + cell_w, seg_y + seg_h],
                    fill=BURNT if i < filled else SAND, outline=INK, width=2)

    path = os.path.join(OUT_DIR, "zip-banner.png")
    img.save(path)
    print("banner:", path, img.size)


if __name__ == "__main__":
    make_logo()
    make_banner()
