"""Genera las texturas de la pista en assets/texturas (todas propias, sin descargas).

Uso: python tools/texturas/generar_texturas.py   (necesita numpy y Pillow)
Todas son repetibles (tileables) y pequeñas para que la web cargue rápido.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'texturas'
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)


def tile_noise(size, cells, octaves=4):
    """Ruido suave repetible: suma de octavas de rejillas aleatorias interpoladas (con wrap)."""
    out = np.zeros((size, size), np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        n = cells * 2 ** o
        grid = rng.random((n, n)).astype(np.float32)
        img = Image.fromarray((grid * 255).astype(np.uint8))
        # Repetir 3x3 y recortar el centro garantiza que los bordes casan.
        big = Image.new('L', (n * 3, n * 3))
        for i in range(3):
            for j in range(3):
                big.paste(img, (i * n, j * n))
        big = big.resize((size * 3, size * 3), Image.BICUBIC).crop((size, size, size * 2, size * 2))
        out += amp * np.asarray(big, np.float32) / 255
        total += amp
        amp *= 0.5
    return out / total


def normal_map(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(height)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return ((n * 0.5 + 0.5) * 255).astype(np.uint8)


def save_jpg(arr, name, q=82):
    Image.fromarray(arr).save(OUT / name, quality=q, optimize=True)


# ---------- Césped artificial azul con arena ----------
S = 512
base = tile_noise(S, 4, 5)
# Fibras: ruido de alta frecuencia estirado en una dirección (las hebras del césped peinadas).
fib = rng.random((S, S)).astype(np.float32)
fib_img = Image.fromarray((fib * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(0))
fib = np.asarray(fib_img, np.float32) / 255
fib = (fib + np.roll(fib, 1, 0) + np.roll(fib, 2, 0) + np.roll(fib, 3, 0)) / 4
sand = (rng.random((S, S)) > 0.985).astype(np.float32)
sand = np.maximum(sand, np.roll(sand, 1, 1) * 0.6)
blue = np.array([22, 78, 160], np.float32) / 255
light = 0.82 + 0.22 * (base - 0.5) * 2 * 0.6 + 0.16 * (fib - 0.5)
col = blue[None, None, :] * light[..., None]
sand_col = np.array([0.72, 0.66, 0.55], np.float32)
col = col * (1 - sand[..., None] * 0.55) + sand_col * sand[..., None] * 0.55
save_jpg((np.clip(col, 0, 1) * 255).astype(np.uint8), 'cesped.jpg')
save_jpg(normal_map(fib * 0.7 + base * 0.3, 2.2), 'cesped_normal.jpg', 78)

# ---------- Suelo exterior (hormigón oscuro) ----------
c = tile_noise(256, 3, 5)
g = 0.16 + 0.07 * (c - 0.5) * 2 + 0.03 * (rng.random((256, 256)) - 0.5)
concrete = np.stack([g * 0.95, g, g * 0.97], -1)
save_jpg((np.clip(concrete, 0, 1) * 255).astype(np.uint8), 'hormigon.jpg', 80)

# ---------- Reja: malla electrosoldada (alambre con alfa) ----------
# Una celda de 5 cm por cada 32 px: la textura de 128 px cubre 20 cm y se repite.
R = 128
y, x = np.mgrid[0:R, 0:R].astype(np.float32)
cell = R / 4
wire = 2.2
dx = np.abs(((x + cell / 2) % cell) - cell / 2)
dy = np.abs(((y + cell / 2) % cell) - cell / 2)
a = np.clip(wire + 0.8 - np.minimum(dx, dy), 0, 1)
shade = 0.55 + 0.45 * np.clip(1 - np.minimum(dx, dy) / (wire + 0.8), 0, 1)
rgba = np.zeros((R, R, 4), np.uint8)
rgba[..., 0] = (160 * shade).astype(np.uint8)
rgba[..., 1] = (168 * shade).astype(np.uint8)
rgba[..., 2] = (176 * shade).astype(np.uint8)
rgba[..., 3] = (a * 255).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').save(OUT / 'reja.png', optimize=True)

# ---------- Cristal: marcas suaves y huellas de bola (para la opacidad) ----------
G = 256
smudge = tile_noise(G, 2, 4)
spots = np.zeros((G, G), np.float32)
for _ in range(26):
    cx, cy, r = rng.integers(0, G), rng.integers(0, G), rng.integers(4, 10)
    yy, xx = np.ogrid[0:G, 0:G]
    d = np.sqrt(((xx - cx + G / 2) % G - G / 2) ** 2 + ((yy - cy + G / 2) % G - G / 2) ** 2)
    spots = np.maximum(spots, np.clip(1 - d / r, 0, 1) ** 1.5 * rng.uniform(0.4, 1))
alpha = 0.55 + 0.45 * np.clip((smudge - 0.35) * 1.6, 0, 1) + spots * 0.6
gray = np.clip(alpha / 1.6, 0, 1)
save_jpg((np.stack([gray] * 3, -1) * 255).astype(np.uint8), 'cristal.jpg', 80)

for f in sorted(OUT.iterdir()):
    print(f.name, f.stat().st_size // 1024, 'KB')
