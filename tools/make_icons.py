#!/usr/bin/env python3
"""
Regenerates the Class Gate extension icons (icons/icon16/48/128.png).

Design: a blue rounded square with a white play button and a red slash —
"no video allowed". Uses only the Python standard library, so it runs on
any Mac with stock python3.

Usage:
    python3 tools/make_icons.py
"""
import os
import struct
import zlib

SIZES = (16, 48, 128)
SS = 4  # supersampling factor for smooth edges

BG = (26, 115, 232)     # blue   #1A73E8
FG = (255, 255, 255)    # white play triangle
SLASH = (234, 67, 53)   # red    #EA4335

OUT_DIR = os.path.realpath(os.path.join(os.path.dirname(__file__), "..", "icons"))


def in_rounded_square(x, y):
    r = 0.22
    half = 0.5 - r
    dx = abs(x - 0.5) - half
    dy = abs(y - 0.5) - half
    if dx <= 0 and dy <= 0:
        return True
    return max(dx, 0) ** 2 + max(dy, 0) ** 2 <= r * r


def in_triangle(x, y):
    # Play triangle pointing right, roughly centered.
    ax, ay = 0.40, 0.30
    bx, by = 0.40, 0.70
    cx, cy = 0.70, 0.50

    def side(x1, y1, x2, y2):
        return (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1)

    return side(ax, ay, bx, by) >= 0 and side(bx, by, cx, cy) >= 0 and side(cx, cy, ax, ay) >= 0


def in_slash(x, y):
    x1, y1, x2, y2 = 0.22, 0.78, 0.78, 0.22
    w = 0.07
    vx, vy = x2 - x1, y2 - y1
    t = max(0.0, min(1.0, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy)))
    cx, cy = x1 + t * vx, y1 + t * vy
    return (x - cx) ** 2 + (y - cy) ** 2 <= w * w


def sample_color(x, y):
    if not in_rounded_square(x, y):
        return None
    if in_slash(x, y):
        return SLASH
    if in_triangle(x, y):
        return FG
    return BG


def render(size):
    buf = bytearray(size * size * 4)
    n = SS * SS
    idx = 0
    for py in range(size):
        for px in range(size):
            rs = gs = bs = cov = 0.0
            for sy in range(SS):
                for sx in range(SS):
                    c = sample_color((px + (sx + 0.5) / SS) / size,
                                     (py + (sy + 0.5) / SS) / size)
                    if c is None:
                        continue
                    rs += c[0]
                    gs += c[1]
                    bs += c[2]
                    cov += 1
            if cov:
                buf[idx] = int(round(rs / cov))
                buf[idx + 1] = int(round(gs / cov))
                buf[idx + 2] = int(round(bs / cov))
                buf[idx + 3] = int(round(255 * cov / n))
            idx += 4
    return buf


def write_png(path, size, buf):
    raw = b"".join(b"\x00" + bytes(buf[row * size * 4:(row + 1) * size * 4])
                   for row in range(size))

    def chunk(tag, data):
        body = tag + data
        return (struct.pack(">I", len(data)) + body +
                struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", zlib.compress(raw, 9)))
        f.write(chunk(b"IEND", b""))


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in SIZES:
        path = os.path.join(OUT_DIR, "icon%d.png" % size)
        write_png(path, size, render(size))
        print("wrote %s" % os.path.relpath(path, os.path.join(OUT_DIR, "..")))


if __name__ == "__main__":
    main()
