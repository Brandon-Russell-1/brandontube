"""Draws the app icons into site/icons/. Needs Pillow: pip install pillow

The mark is a play triangle over a ten-step level meter, the same meter the
site draws under every video.
"""

from pathlib import Path

from PIL import Image, ImageDraw

INK, AMBER, LINE = (16, 26, 36), (233, 162, 59), (43, 59, 73)
OUT = Path(__file__).resolve().parent.parent / "site" / "icons"


def draw(size: int, inset: float, rounded: bool) -> Image.Image:
    """inset is the share of the canvas kept clear on each side (more for maskable icons)."""
    scale = 4   # draw large, then shrink, for smooth edges
    s = size * scale
    image = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    pen = ImageDraw.Draw(image)
    if rounded:
        pen.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.18), fill=INK)
    else:
        pen.rectangle([0, 0, s, s], fill=INK)
    left, right = s * inset, s * (1 - inset)
    width = right - left
    # Play triangle
    top, bottom = s * inset + width * 0.06, s * inset + width * 0.66
    tri_left = left + width * 0.26
    pen.polygon([(tri_left, top), (tri_left, bottom), (left + width * 0.80, (top + bottom) / 2)],
                fill=AMBER)
    # Level meter: ten steps, seven lit
    gap = width * 0.02
    step = (width - gap * 9) / 10
    y0, y1 = s * inset + width * 0.80, s * inset + width * 0.92
    for i in range(10):
        x = left + i * (step + gap)
        pen.rectangle([x, y0, x + step, y1], fill=AMBER if i < 7 else LINE)
    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    draw(192, 0.20, True).save(OUT / "icon-192.png")
    draw(512, 0.20, True).save(OUT / "icon-512.png")
    draw(512, 0.28, False).save(OUT / "icon-maskable-512.png")
    draw(180, 0.20, False).convert("RGB").save(OUT / "apple-touch-icon.png")


if __name__ == "__main__":
    main()
