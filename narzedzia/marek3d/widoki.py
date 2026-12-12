"""Pomiary sylwetek z 4 widoków figurki (przód, lewy bok, tył, prawy bok) i obrazy do wypalania tekstur.

Wynik w narzedzia/marek3d/:
  widok_{przod,lewy,tyl,prawy}.png – zdjęcie z maską w kanale alfa (bez tła),
  bryly.json – rejestracja widoków (jak przeliczyć punkt modelu na piksel zdjęcia) i przekroje części ciała
               w kolejnych wierszach: [y, xmin, xmax, zmin, zmax] w jednostkach modelu (piksele widoku z przodu,
               y = 0 na podeszwie, x w lewo postaci, z do przodu).
"""
import json
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage

SRC = Path(__file__).resolve().parents[1] / 'zrodla' / 'widoki'
OUT = Path(__file__).resolve().parent
NAMES = {'przod': 'styl_przod.jpg', 'lewy': 'styl_lewy.jpg', 'tyl': 'styl_tyl.jpg', 'prawy': 'styl_prawy.jpg'}


RAW = {}


def load(name):
    im = cv2.imread(str(SRC / NAMES[name])).astype(np.float32)
    ref = (im[:, :30].mean(1)[:, None, :] + im[:, -30:].mean(1)[:, None, :]) / 2
    m = np.abs(im - ref).sum(2) > 36
    m = ndimage.binary_opening(m, iterations=2)
    lab, n = ndimage.label(m)
    sz = ndimage.sum(m, lab, range(1, n + 1))
    m = lab == (np.argmax(sz) + 1)
    raw = m.copy()  # bez wypełniania dziur: prześwity między nogami i przy rękach to tło
    m = ndimage.binary_fill_holes(m)
    hsv = cv2.cvtColor(im.astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    b, g, r = im[..., 0], im[..., 1], im[..., 2]
    skin = m & (r > 95) & (r > b + 28) & (r > g + 8)
    skin = ndimage.binary_closing(skin, iterations=3)
    dark = m & (hsv[..., 2] < 80)
    RAW[name] = raw
    return im, m, skin, dark


V = {k: load(k) for k in NAMES}

# rejestracja: czubek głowy, spód podeszwy, środek nóg na wysokości kolan
REG = {}
for k, (im, m, skin, dark) in V.items():
    rows = np.nonzero(m.any(1))[0]
    top = rows[0]
    dk = np.nonzero(dark.sum(1) > 60)[0]
    bot = dk[-1]
    knee = int(top + 0.77 * (bot - top))
    xs = np.nonzero(m[knee])[0]
    REG[k] = {'top': int(top), 'bot': int(bot), 'c': float((xs[0] + xs[-1]) / 2)}
F = REG['przod']
H = F['bot'] - F['top']
for k in REG:
    REG[k]['s'] = (REG[k]['bot'] - REG[k]['top']) / H  # piksele widoku na jednostkę modelu
# znak osi poziomej: przód: x = px - c; tył: x = -(px - c); lewy bok (patrzy w lewo): z = -(px - c); prawy: z = px - c
SIGN = {'przod': 1, 'tyl': -1, 'lewy': -1, 'prawy': 1}
AXIS = {'przod': 'x', 'tyl': 'x', 'lewy': 'z', 'prawy': 'z'}


def row_px(k, y):
    """wiersz zdjęcia k dla wysokości modelu y"""
    return int(round(REG[k]['bot'] - y * REG[k]['s']))


def to_model(k, px):
    return SIGN[k] * (px - REG[k]['c']) / REG[k]['s']


def run_around(row, center):
    """ciągły odcinek maski zawierający kolumnę center (albo najbliższy)"""
    xs = np.nonzero(row)[0]
    if not len(xs):
        return None
    d = np.diff(np.r_[0, row.astype(int), 0])
    s = np.nonzero(d == 1)[0]
    e = np.nonzero(d == -1)[0] - 1
    best = None
    for a, b in zip(s, e):
        dist = 0 if a <= center <= b else min(abs(a - center), abs(b - center))
        if best is None or dist < best[0]:
            best = (dist, a, b)
    return best[1], best[2]


def span(k, y, sel='all', center=None, xlim=None):
    im, m, skin, dark = V[k]
    r = row_px(k, y)
    if r < 0 or r >= m.shape[0]:
        return None
    row = {'all': m, 'skin': skin, 'noskin': m & ~skin, 'dark': dark}[sel][r].copy()
    if sel == 'noskin':  # dekolt/szyja w środku koszuli nie może rozciąć tułowia
        cc = int(REG[k]['c'])
        row[cc - 140:cc + 140] |= m[r][cc - 140:cc + 140]
    if xlim is not None:
        lo, hi = xlim
        cols = np.arange(row.size)
        row &= (cols >= lo) & (cols <= hi)
    c = REG[k]['c'] if center is None else center
    rr = run_around(row, c) if center is not False else None
    if center is False:
        xs = np.nonzero(row)[0]
        if not len(xs):
            return None
        rr = (xs[0], xs[-1])
    if rr is None:
        return None
    a, b = sorted((to_model(k, rr[0]), to_model(k, rr[1])))
    return a, b


def side_z(y, sel='all', which=('lewy', 'prawy'), xlim_model=None):
    zs = []
    for k in which:
        lim = None
        if xlim_model is not None:  # zakres z w modelu → kolumny zdjęcia
            p = [REG[k]['c'] + SIGN[k] * v * REG[k]['s'] for v in xlim_model]
            lim = (min(p), max(p))
        sp = span(k, y, sel, center=False, xlim=lim)
        if sp:
            zs.append(sp)
    if not zs:
        return None
    return float(np.mean([z[0] for z in zs])), float(np.mean([z[1] for z in zs]))


def ymodel(row_front):
    return (F['bot'] - row_front) / F['s']


def smooth(arr, sigma):
    a = np.array(arr, dtype=np.float32)
    for c in range(1, a.shape[1]):
        a[:, c] = ndimage.gaussian_filter1d(a[:, c], sigma, mode='nearest')
    return a.tolist()


parts = {}
# --- głowa: wiersze od czubka do brody; uszy przycięte (interpolacja szerokości nad wierszami uszu)
head = []
EAR = (ymodel(600), ymodel(435))
for rf in range(F['top'] + 2, 792, 4):
    y = ymodel(rf)
    sx = span('przod', y)
    sz = side_z(y)
    if not sx or not sz:
        continue
    head.append([y, sx[0], sx[1], sz[0], sz[1]])
head = np.array(head)
ear = (head[:, 0] > EAR[0]) & (head[:, 0] < EAR[1])
for c in (1, 2):
    head[ear, c] = np.interp(head[ear, 0], head[~ear, 0][::-1], head[~ear, c][::-1])
# nos: osobno profil środka twarzy (zf) i gładka „twarz” bez nosa (otwarcie morfologiczne)
zf = head[:, 4].copy()
face = ndimage.grey_opening(zf, size=45)
head = np.c_[head, face]
parts['glowa'] = smooth(head, 1.5)

# --- tułów (koszula, pas, góra spodni): bez skóry rąk
torso = []
for rf in range(782, 1625, 6):
    y = ymodel(rf)
    sx = span('przod', y, 'noskin')
    sz = side_z(y, 'noskin')
    if not sx or not sz:
        continue
    torso.append([y, sx[0], sx[1], sz[0], sz[1]])
torso = np.array(torso)
# poniżej ramion tułów nie może być szerszy niż między rękami
parts['tulow'] = smooth(torso, 2)

# --- ręce: skóra z boku tułowia (przód) i skóra na widoku z boku (lewy bok = lewa ręka +x)
cx = F['c']
for side, sgn, view in (('L', 1, 'lewy'), ('R', -1, 'prawy')):
    arm = []
    for rf in range(842, 1600, 6):
        y = ymodel(rf)
        lim = (cx + 130, 1752) if sgn > 0 else (0, cx - 130)
        sx = span('przod', y, 'skin', center=False, xlim=lim)
        sz = side_z(y, 'skin', which=(view,))
        if not sx or not sz:
            continue
        arm.append([y, sx[0], sx[1], sz[0], sz[1]])
    arm = np.array(arm)
    # zegarek (czarny pasek na lewym nadgarstku) przerywa skórę – wypełnij interpolacją po wierszach
    arm = np.array(arm, dtype=np.float32)
    # wiersze, gdzie szerokość lub środek odskakuje od sąsiadów (zegarek), zastąp interpolacją
    wx, wz = arm[:, 2] - arm[:, 1], arm[:, 4] - arm[:, 3]
    mx, mz = (arm[:, 1] + arm[:, 2]) / 2, (arm[:, 3] + arm[:, 4]) / 2
    bad = np.zeros(len(arm), bool)
    for v, tol in ((wx, 0.25), (wz, 0.25), (mx, 0.15), (mz, 0.15)):
        med = ndimage.median_filter(v, size=25, mode='nearest')
        ref = ndimage.median_filter(wx, size=25, mode='nearest')
        bad |= np.abs(v - med) > tol * np.maximum(ref, 40) * (2 if tol < 0.2 else 1)
    bad = ndimage.binary_dilation(bad, iterations=2)
    print('reka', side, 'poprawione wiersze', int(bad.sum()))
    for c in range(1, 5):
        arm[bad, c] = np.interp(arm[bad, 0], arm[~bad, 0][::-1], arm[~bad, c][::-1])
    parts[f'reka{side}'] = smooth(arm, 2)

# --- nogi i buty: podział w środku, głębokość z boku
for side, sgn in (('L', 1), ('R', -1)):
    leg = []
    for rf in range(1590, F['bot'] + 1, 6):
        y = ymodel(rf)
        im, m, skin, dark = V['przod']
        r = row_px('przod', y)
        xs = np.nonzero(m[r] if rf < 2000 else dark[r])[0]
        xs = xs[xs > cx] if sgn > 0 else xs[xs < cx]
        if len(xs) < 5:
            continue
        a, b = sorted((to_model('przod', xs[0]), to_model('przod', xs[-1])))
        if sgn > 0:
            a = max(a, 4)
        else:
            b = min(b, -4)
        sz = side_z(y, 'all' if rf < 2000 else 'dark')
        if not sz:
            continue
        leg.append([y, a, b, sz[0], sz[1]])
    parts[f'noga{side}'] = smooth(np.array(leg), 1.5)

# obrazy widoków z maską (lekko zwężoną, żeby nie łapać tła na krawędziach)
for k, (im, m, skin, dark) in V.items():
    a = ndimage.binary_erosion(RAW[k], iterations=3).astype(np.uint8) * 255
    rgba = np.dstack([im.astype(np.uint8), a])
    small = cv2.resize(rgba, (rgba.shape[1] // 2, rgba.shape[0] // 2), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(OUT / f'widok_{k}.png'), small)
    REG[k]['w'] = small.shape[1] * 2
    REG[k]['h'] = small.shape[0] * 2

json.dump({'reg': REG, 'sign': SIGN, 'axis': AXIS, 'wysokosc': H, 'czesci': parts}, open(OUT / 'bryly.json', 'w'))
for k, v in parts.items():
    v = np.array(v)
    print(k, len(v), 'y', v[0, 0].round(), '-', v[-1, 0].round(), 'x', v[:, 1].min().round(), v[:, 2].max().round(),
          'z', v[:, 3].min().round(), v[:, 4].max().round())
print(REG)
