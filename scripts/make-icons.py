"""Draws the app icons (house + location pin). Run: python3 scripts/make-icons.py"""
from PIL import Image, ImageDraw

BLUE = (31, 95, 139, 255)
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)


def glyph(size, color, bg):
    s = 4  # draw big, scale down for smooth edges
    W = size * s
    im = Image.new('RGBA', (W, W), bg)
    d = ImageDraw.Draw(im)
    u = W / 100
    # house: roof triangle + body, with a pin-shaped door cut out
    d.polygon([(20 * u, 50 * u), (50 * u, 22 * u), (80 * u, 50 * u)], fill=color)
    d.rectangle([28 * u, 48 * u, 72 * u, 80 * u], fill=color)
    hole = bg if bg != CLEAR else CLEAR
    d.ellipse([41 * u, 52 * u, 59 * u, 70 * u], fill=hole)
    d.polygon([(42.5 * u, 65 * u), (50 * u, 79 * u), (57.5 * u, 65 * u)], fill=hole)
    d.ellipse([46.5 * u, 57.5 * u, 53.5 * u, 64.5 * u], fill=color)
    return im.resize((size, size), Image.LANCZOS)


def padded(size, scale, color, bg):
    inner = glyph(int(size * scale), color, CLEAR)
    im = Image.new('RGBA', (size, size), bg)
    o = (size - inner.width) // 2
    im.alpha_composite(inner, (o, o))
    return im


padded(1024, 1.0, WHITE, BLUE).save('assets/icon.png')
padded(1024, 0.62, WHITE, CLEAR).save('assets/adaptive-foreground.png')
padded(512, 1.0, WHITE, CLEAR).save('assets/splash-icon.png')
print('icons written')
