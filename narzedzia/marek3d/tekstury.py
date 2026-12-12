"""Tekstury do modelu 3D Mini-Marka z figurki Gemini (figura_poprawiona.jpg).

glowa.jpg  – tekstura głowy w układzie UV kuli three.js (u = phi/2π, wiersz = theta/π),
             przód rzutowany ortogonalnie z grafiki, tył i boki dociągnięte z krawędzi sylwetki.
tatuaz.png – tusz tatuażu z lewego ramienia (kanał alfa = ciemność względem skóry).
profil.json – półszerokość głowy w kolejnych wierszach (kształt głowy = sylwetka z grafiki).
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
im = cv2.imread(str(ROOT / 'figura_poprawiona.jpg')).astype(np.float32)
H, W = im.shape[:2]

CX, TOP, BOT = 562.0, 250.0, 860.0
# półszerokość głowy (bez uszu – uszy są osobnymi bryłami) w wierszach grafiki
PROF = [(250, 0), (258, 60), (270, 100), (285, 128), (300, 150), (320, 168), (345, 182), (370, 192),
        (400, 197), (450, 200), (520, 198), (580, 196), (640, 193), (670, 190), (700, 184), (720, 179),
        (745, 171), (765, 164), (790, 148), (815, 120), (835, 88), (850, 52), (860, 0)]
py, pw = np.array(PROF, dtype=np.float32).T


def width(y):
    return np.interp(y, py, pw)


# maska głowy: wszystko, co nie jest niebem
b, g, r = im[..., 0], im[..., 1], im[..., 2]
hsvv = cv2.cvtColor(im.astype(np.uint8), cv2.COLOR_BGR2HSV)
fig = ~((b > r + 15) & (b > 170))
# jasne chmury między kosmykami włosów u góry
fig &= ~((hsvv[..., 1] < 70) & (hsvv[..., 2] > 185) & (np.mgrid[0:H, 0:W][0] < 420))
fig = ndimage.binary_opening(fig, iterations=2)
yy, xx = np.mgrid[0:H, 0:W]
inside = (yy >= TOP) & (yy <= BOT) & (np.abs(xx - CX) <= width(yy) + 2)
good = fig & inside
# słuchawki na szyi (czarne) zasłaniają dół brody – do zamalowania
v = im.max(axis=2)
phones = (yy > 745) & (v < 75) & inside
phones = ndimage.binary_dilation(phones, iterations=4)
good &= ~phones
# uszy wystają poza profil, ale wiersze uszu po bokach też zastępujemy kolorem skroni
src = im.copy()
idx = ndimage.distance_transform_edt(~good, return_distances=False, return_indices=True)
src = src[idx[0], idx[1]]
# zamalowane miejsca lekko rozmyte, żeby nie było smug
blur = cv2.GaussianBlur(src, (0, 0), 3)
fillw = ndimage.distance_transform_edt(~good)
a = np.clip(fillw / 4, 0, 1)[..., None]
src = src * (1 - a) + blur * a


def sample(x, y):
    return cv2.remap(src, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR)


T = 1024
c, rr = np.meshgrid(np.arange(T) + 0.5, np.arange(T) + 0.5)
phi = c / T * 2 * np.pi
theta = rr / T * np.pi
y = TOP + theta / np.pi * (BOT - TOP)
w = width(y)
xo = -np.cos(phi) * w
front = np.sin(phi)
col_front = sample(CX + xo, y)
# boki: kolor z pasa 20–40 px w głąb sylwetki, mocno rozmyty w pionie (bez smug z krawędzi)
col_edge = 0
for dx in (20, 28, 36):
    col_edge = col_edge + sample(CX + np.sign(xo) * np.maximum(w - dx, 0), y) / 3
col_edge = cv2.GaussianBlur(col_edge, (0, 0), sigmaX=2, sigmaY=10)
# kolor tyłu głowy: włosy u góry, przejście w brodę/kark na dole
hair_px = im[270:300, 470:650].reshape(-1, 3)
hair = np.median(hair_px, axis=0)
beard = np.median(im[800:840, 520:600].reshape(-1, 3), axis=0)
t = np.clip((y - 640) / 120, 0, 1)[..., None]
back = hair * (1 - t) + beard * t
we = np.clip(np.abs(np.cos(phi)), 0, 1) ** 3
col_back = col_edge * we[..., None] + back * (1 - we[..., None])
k = np.clip((front - 0.12) / 0.3, 0, 1)[..., None]
tex = col_front * k + col_back * (1 - k)
tex = np.clip(tex, 0, 255)
th = cv2.cvtColor(tex.astype(np.uint8), cv2.COLOR_BGR2HSV)
sky_left = (th[..., 1] < 75) & (th[..., 2] > 140) & (rr < T * 0.45) & (np.sin(phi) < 0.75)
sky_left = cv2.GaussianBlur(sky_left.astype(np.float32), (0, 0), 4)[..., None]
tex = tex * (1 - sky_left) + hair * sky_left
cv2.imwrite(str(OUT / 'glowa.jpg'), np.clip(tex, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])

# tatuaż: lewe ramię figurki (prawa strona grafiki)
x0, y0, x1, y1 = 770, 835, 900, 1050
crop = im[y0:y1, x0:x1]
lum = crop.mean(axis=2)
skin = np.percentile(lum, 85)
alpha = np.clip((skin - lum - 14) / 40, 0, 1)
alpha = cv2.GaussianBlur(alpha, (0, 0), 0.8)
# poza obrysem ręki (niebo) nic
cb, cr = crop[..., 0], crop[..., 2]
alpha[(cb > cr + 15) & (cb > 170)] = 0
ey, ex = np.mgrid[0:alpha.shape[0], 0:alpha.shape[1]]
ell = ((ex - 70) / 58) ** 2 + ((ey - 108) / 102) ** 2
alpha *= np.clip((1.15 - ell) / 0.3, 0, 1)
ink = np.clip(crop * 0.35, 0, 255)
rgba = np.dstack([ink, alpha * 255]).astype(np.uint8)
cv2.imwrite(str(OUT / 'tatuaz.png'), rgba)

json.dump({'cx': CX, 'top': TOP, 'bot': BOT, 'profil': PROF,
           'skora': [float(x) for x in np.median(im[600:640, 470:520].reshape(-1, 3), axis=0)[::-1]],
           'wlosy': [float(x) for x in hair[::-1]], 'broda': [float(x) for x in beard[::-1]]},
          open(OUT / 'profil.json', 'w'), indent=1)
print('ok', file=sys.stderr)
