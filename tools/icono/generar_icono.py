from PIL import Image, ImageDraw, ImageFilter, ImageFont
import math, os
# Icono del juego (pantalla de inicio de iPhone/Android): pala, bola y pista. Uso: python3 tools/icono/generar_icono.py
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets')
N = 1024
def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
# Fondo: degradado radial azul noche -> azul pista.
bg = Image.new('RGB', (N, N))
px = bg.load()
small = Image.new('RGB', (256, 256)); sp = small.load()
for y in range(256):
    for x in range(256):
        d = math.hypot(x - 128, y - 90) / 200
        sp[x, y] = lerp((40, 110, 220), (8, 14, 40), min(1, d))
bg = small.resize((N, N), Image.BICUBIC)
img = bg.convert('RGBA')

def layer(): return Image.new('RGBA', (N, N), (0, 0, 0, 0))

# Pista en perspectiva abajo.
court = layer(); d = ImageDraw.Draw(court)
top, bot = 640, 1010
tl, tr, bl, br = (300, top), (724, top), (60, bot), (964, bot)
d.polygon([tl, tr, br, bl], fill=(30, 120, 215, 255))
def pt(u, v):  # u 0..1 izq-der, v 0..1 fondo-delante
    xl = tl[0] + (bl[0] - tl[0]) * v; xr = tr[0] + (br[0] - tr[0]) * v
    return (xl + (xr - xl) * u, top + (bot - top) * v)
W = 10
d.line([pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1), pt(0, 0)], fill=(255, 255, 255, 255), width=W, joint='curve')
for v in (0.22, 0.78):
    d.line([pt(0, v), pt(1, v)], fill=(255, 255, 255, 255), width=W)
d.line([pt(0.5, 0.22), pt(0.5, 0.78)], fill=(255, 255, 255, 255), width=W)
# Red
d.line([pt(-0.03, 0.5), pt(1.03, 0.5)], fill=(235, 240, 245, 255), width=14)
img = Image.alpha_composite(img, court)

# Sombra de la pala sobre la pista.
sh = layer(); ImageDraw.Draw(sh).ellipse([330, 820, 700, 900], fill=(0, 0, 0, 110))
img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(24)))

# Pala (dibujada recta y luego girada).
pal = layer(); d = ImageDraw.Draw(pal)
cx, cy = 512, 400
hw, hh = 210, 250
d.rounded_rectangle([cx - 46, cy + hh - 40, cx + 46, cy + hh + 260], 30, fill=(30, 30, 38, 255))   # mango
for i in range(6):
    y = cy + hh + 30 + i * 38
    d.line([cx - 44, y, cx + 44, y + 18], fill=(70, 70, 82, 255), width=8)                          # grip
d.polygon([(cx - 70, cy + hh - 30), (cx + 70, cy + hh - 30), (cx + 40, cy + hh + 40), (cx - 40, cy + hh + 40)], fill=(255, 107, 117, 255))  # corazón
d.ellipse([cx - hw, cy - hh, cx + hw, cy + hh], fill=(245, 245, 250, 255))                          # marco
d.ellipse([cx - hw + 18, cy - hh + 18, cx + hw - 18, cy + hh - 18], fill=(255, 107, 117, 255))        # cara
d.ellipse([cx - hw + 60, cy - hh + 60, cx + hw - 60, cy + hh - 60], fill=(232, 72, 90, 255))
# agujeros
for gy in range(-4, 5):
    for gx in range(-3, 4):
        x, y = cx + gx * 44 + (22 if gy % 2 else 0), cy + gy * 44 - 30
        if ((x - cx) / (hw - 70)) ** 2 + ((y - cy) / (hh - 70)) ** 2 < 1:
            d.ellipse([x - 11, y - 11, x + 11, y + 11], fill=(150, 30, 50, 255))
# brillo
gl = layer(); ImageDraw.Draw(gl).ellipse([cx - hw + 40, cy - hh + 30, cx - 20, cy - 40], fill=(255, 255, 255, 70))
pal = Image.alpha_composite(pal, gl.filter(ImageFilter.GaussianBlur(14)))
pal = pal.rotate(28, resample=Image.BICUBIC, center=(512, 560))
pshadow = layer(); pshadow.putalpha(pal.split()[3].point(lambda a: a * 0.5))
img = Image.alpha_composite(img, pshadow.transform((N, N), Image.AFFINE, (1, 0, -14, 0, 1, -18)).filter(ImageFilter.GaussianBlur(16)))
img = Image.alpha_composite(img, pal)

# Bola con brillo y costura.
bx, by, r = 760, 250, 108
glow = layer(); ImageDraw.Draw(glow).ellipse([bx - r - 40, by - r - 40, bx + r + 40, by + r + 40], fill=(220, 255, 90, 90))
img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(30)))
ball = layer(); d = ImageDraw.Draw(ball)
d.ellipse([bx - r, by - r, bx + r, by + r], fill=(205, 235, 40, 255))
sh2 = layer(); ImageDraw.Draw(sh2).ellipse([bx - r + 30, by - r + 40, bx + r + 40, by + r + 50], fill=(120, 150, 0, 160))
mask = layer(); ImageDraw.Draw(mask).ellipse([bx - r, by - r, bx + r, by + r], fill=(255, 255, 255, 255))
ball = Image.alpha_composite(ball, Image.composite(sh2.filter(ImageFilter.GaussianBlur(20)), layer(), mask.split()[3]))
d = ImageDraw.Draw(ball)
d.arc([bx - 2 * r - 45, by - r, bx - 45, by + r], -65, 65, fill=(255, 255, 255, 235), width=13)
d.arc([bx + 45, by - r, bx + 2 * r + 45, by + r], 115, 245, fill=(255, 255, 255, 235), width=13)
hl = layer(); ImageDraw.Draw(hl).ellipse([bx - 70, by - 80, bx - 10, by - 30], fill=(255, 255, 255, 150))
ball = Image.alpha_composite(ball, hl.filter(ImageFilter.GaussianBlur(10)))
ball.putalpha(Image.composite(ball.split()[3], Image.new('L', (N, N), 0), mask.split()[3]))
img = Image.alpha_composite(img, ball)
out = img.convert('RGB')
for n in (180, 192, 512):
    out.resize((n, n), Image.LANCZOS).save(f'{OUT}/icono-{n}.png')

