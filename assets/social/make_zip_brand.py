#!/usr/bin/env python3
"""Zip social assets: X avatar (logo) and X banner, rendered with Pillow."""
from PIL import Image, ImageDraw, ImageFont
import os

OUT_DIR = "/Users/sam/Dev/zip-brooo/assets/social"
os.makedirs(OUT_DIR, exist_ok=True)

NAVY = (11, 18, 32)        # deep navy background
NAVY2 = (17, 27, 45)       # slightly lighter panel
WHITE = (245, 247, 250)
ORANGE = (255, 107, 26)    # rust-flavoured accent
MUTED = (110, 130, 160)    # muted blue-grey for secondary graphics
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"


def draw_z(draw, box, bar_h_frac=0.13):
    """Block Z in box=(x0,y0,x1,y1): white bars, orange diagonal."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    bar = h * bar_h_frac
    top_y1 = y0 + bar
    bot_y0 = y1 - bar
    # top and bottom bars (white)
    draw.rectangle([x0, y0, x1, top_y1], fill=WHITE)
    draw.rectangle([x0, bot_y0, x1, y1], fill=WHITE)
    # diagonal band (orange), from top-right down to bottom-left
    # horizontal overlap with the bars so the Z reads as one glyph
    inset = w * 0.16
    draw.polygon(
        [(x1 - inset, top_y1), (x1, top_y1), (x0 + inset, bot_y0), (x0, bot_y0)],
        fill=ORANGE,
    )


def rounded_square(size, radius_frac=0.16):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1],
                        radius=int(size * radius_frac), fill=NAVY + (255,))
    return img


def make_logo():
    size = 1024
    img = rounded_square(size)
    d = ImageDraw.Draw(img)
    m = int(size * 0.22)
    draw_z(d, (m, int(size * 0.24), size - m, int(size * 0.76)), bar_h_frac=0.17)
    path = os.path.join(OUT_DIR, "zip-logo.png")
    img.convert("RGB").save(path)
    print("logo:", path, img.size)


def panel_pipeline(draw, x, y, w, h):
    """Abstract engine pipeline: layered panels shrinking into pixels."""
    layers = 4
    gap = 14
    pw, ph = w, h
    for i in range(layers):
        color = ORANGE if i == layers - 1 else MUTED
        width = 6 if i == layers - 1 else 5
        draw.rounded_rectangle([x, y, x + pw, y + ph], radius=18,
                               outline=color, width=width)
        # inner hint of content lines on the first panels
        if i < 2:
            for j in range(3):
                ly = y + 34 + j * 26
                lw = int(pw * (0.55 - 0.12 * j))
                draw.line([(x + 26, ly), (x + 26 + lw, ly)], fill=color, width=5)
        x += int(pw * 0.18) + gap
        y += int(ph * 0.16)
        pw = int(pw * 0.78)
        ph = int(ph * 0.80)
    # pixel dust at the end of the pipeline
    px, py = x + 10, y + 6
    for i, s in enumerate([16, 11, 8, 5]):
        draw.rectangle([px, py, px + s, py + s], fill=ORANGE if i % 2 else MUTED)
        px += s + 8
        py += 3


def make_banner():
    W, H = 1500, 500
    img = Image.new("RGB", (W, H), NAVY)
    d = ImageDraw.Draw(img)

    # left: emblem + wordmark, kept clear of the bottom-left corner
    # where X overlaps the profile photo on the banner
    d.rounded_rectangle([70, 56, 196, 182], radius=24, fill=NAVY2)
    draw_z(d, (94, 82, 172, 156), bar_h_frac=0.18)

    font_word = ImageFont.truetype(FONT_BOLD, 84)
    font_sub = ImageFont.truetype(FONT_BOLD, 32)
    d.text((70, 196), "zip", font=font_word, fill=WHITE)
    d.text((74, 288), "browser engine in Rust", font=font_sub, fill=ORANGE)
    d.text((74, 328), "judged by the Web Platform Tests",
           font=ImageFont.truetype(FONT_BOLD, 24), fill=MUTED)

    # right: pipeline artwork
    panel_pipeline(d, 560, 78, 700, 330)

    path = os.path.join(OUT_DIR, "zip-banner.png")
    img.save(path)
    print("banner:", path, img.size)


if __name__ == "__main__":
    make_logo()
    make_banner()
