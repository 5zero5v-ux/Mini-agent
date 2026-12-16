"""Dopasowanie zdjęć do siatki z Miora 3D przed wypalaniem tekstury (wynik w dopasowane/).

Siatka (hy_*.bin) w szczegółach nie pokrywa się ze zdjęciami: twarz siatki leży niżej niż na zdjęciu (wąsy lądowały na nosie, oczy pod oczodołami), a na widokach
z boku ręka siatki stoi gdzie indziej niż ręka na zdjęciu (skóra ręki trafiała na bok koszuli).
Skrypt przesuwa piksele zdjęć tak, żeby leżały na odpowiednich miejscach siatki:
  1. widoki styl_* (wygląd jak na filmie z Gemini) i real_* (tylko słuchawki na szyi, które ma bryła)
     → układ widoków z bryly.json (przesunięcie o różnicę podeszwy i środka),
  2. głowa: pionowe wygięcie wierszy wg punktów kontrolnych (twarz siatki → twarz zdjęcia),
  3. ręce na widokach z boku: ręka ze zdjęcia przesunięta w poziomie, wiersz po wierszu, na rękę siatki;
     odsłonięty bok tułowia jest uzupełniany kolorem sąsiednich pikseli postaci, a reszta ręki ze zdjęcia wycięta z maski.
Wynik: dopasowane/widok_{k}.png (pół rozdzielczości, alfa = postać) i dopasowane/widok_glowa_{k}.png
(zbliżenia głowy z tym samym wygięciem). Kontrola: dopasowane/kontrola_{k}.jpg (krawędzie zdjęcia na siatce).
Uruchomienie: python3 narzedzia/marek3d/dopasuj.py, potem GENERATOR=hy node narzedzia/marek3d/generuj.js.
"""
import json
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage
from scipy.interpolate import RBFInterpolator

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / 'zrodla' / 'widoki'
OUT = HERE / 'dopasowane'
OUT.mkdir(exist_ok=True)
B = json.loads((HERE / 'bryly.json').read_text())
D = json.loads((HERE / 'hy_dane.json').read_text())
GLOWA = json.loads((HERE / 'glowa.json').read_text())
VIEWS = ['przod', 'lewy', 'tyl', 'prawy']
DIRS = {'przod': ([1, 0, 0], [0, 0, 1]), 'tyl': ([-1, 0, 0], [0, 0, -1]), 'lewy': ([0, 0, -1], [1, 0, 0]),
        'prawy': ([0, 0, 1], [-1, 0, 0])}

# głowa: punkty charakterystyczne (piksel siatki → piksel zdjęcia real_* po przesunięciu do bryly.json),
# odczytane z nałożenia rzutu siatki na zdjęcie (oczy, nos, usta, broda, uszy, linia włosów, kołnierz).
# Między punktami wygięcie cienkiej płytki (thin plate spline); poza obszarem głowy obraz bez zmian.
PUNKTY = {
    'styl': {
        'przod': [((790, 515), (782, 475)), ((970, 515), (968, 475)),
                  # oczy o ok. 25% większe niż na zdjęciu (jak na filmie; powieki bryły są spłaszczone w popraw_bryle.py)
                  ((730, 515), (734, 475)), ((850, 515), (830, 475)), ((790, 489), (782, 450)), ((790, 541), (782, 500)),
                  ((910, 515), (920, 475)), ((1030, 515), (1016, 475)), ((970, 489), (968, 450)), ((970, 541), (968, 500)), ((875, 590), (875, 550)), ((870, 670), (875, 638)),
                  ((760, 665), (785, 620)), ((980, 665), (968, 620)), ((870, 770), (875, 800)), ((775, 455), (770, 390)),
                  ((965, 455), (975, 390)), ((860, 295), (875, 250)), ((860, 150), (875, 145)), ((625, 520), (625, 520)),
                  ((1125, 520), (1130, 520)), ((680, 680), (680, 680)), ((1060, 680), (1070, 680))],
        'lewy': [((605, 595), (592, 560)), ((670, 520), (685, 480)), ((655, 465), (680, 400)), ((910, 520), (930, 500)),
                 ((920, 465), (930, 450)), ((875, 580), (895, 565)), ((670, 670), (665, 630)), ((670, 850), (680, 780)),
                 ((1125, 480), (1125, 480)), ((920, 170), (880, 165)), ((1040, 670), (1060, 650))],
        'prawy': [((1162, 590), (1180, 560)), ((1110, 525), (1085, 480)), ((1105, 470), (1090, 400)), ((855, 540), (840, 510)),
                  ((860, 470), (840, 440)), ((845, 610), (875, 570)), ((1100, 690), (1120, 640)), ((1080, 850), (1110, 790)),
                  ((645, 480), (645, 480)), ((720, 670), (730, 690))],
        'tyl': [((875, 695), (875, 705)), ((660, 555), (660, 540)), ((1100, 555), (1095, 540)), ((880, 200), (880, 165)),
                ((870, 760), (870, 770))],
    },
    'real': {
        'przod': [((780, 515), (782, 470)), ((960, 515), (965, 470)), ((875, 590), (875, 550)), ((870, 670), (875, 638)),
                  ((760, 665), (785, 625)), ((980, 665), (970, 625)), ((870, 770), (875, 795)), ((775, 455), (782, 400)),
                  ((965, 455), (965, 400)), ((860, 295), (870, 260)), ((860, 150), (870, 140)), ((625, 520), (630, 520)),
                  ((1125, 520), (1130, 520)), ((680, 680), (670, 660)), ((1060, 680), (1080, 660))],
        'lewy': [((606, 590), (603, 550)), ((675, 515), (695, 470)), ((905, 540), (960, 500)), ((925, 460), (955, 430)),
                 ((875, 580), (930, 560)), ((670, 650), (700, 640)), ((670, 850), (640, 790)), ((1120, 480), (1120, 480)),
                 ((1050, 670), (1070, 650)), ((685, 460), (700, 410))],
        'prawy': [((1160, 590), (1165, 550)), ((1110, 525), (1050, 470)), ((1110, 470), (1070, 410)), ((1090, 690), (1080, 650)),
                  ((855, 540), (795, 510)), ((860, 470), (790, 430)), ((845, 610), (800, 580)), ((1090, 830), (1100, 790)),
                  ((650, 550), (640, 550)), ((720, 670), (690, 650))],
        'tyl': [((870, 695), (870, 655)), ((660, 555), (650, 530)), ((1100, 555), (1095, 530)), ((870, 200), (870, 150)),
                ((870, 300), (870, 260)), ((870, 760), (870, 740))],
    },
}
SLUCHAWKI = False  # słuchawki na szyi w teksturze (bryła poprawiona przez popraw_bryle.py ich nie ma)
POPRAWIONA = (HERE / 'hy_pozycje_oryg.bin').exists()
_t = (HERE / 'popraw_bryle.py').read_text()
_g = {'np': np}
exec(_t[_t.index('Y_MAPA = '):_t.index("if '1' in KROKI:")], _g)
y_map = _g['y_map']
OBSZAR = (450, 40, 1320, 920)  # x0, y0, x1, y1: brzeg obszaru zostaje na miejscu


def head_warp(k, h, w, zrodlo):
    """mapa (mapx, mapy) dla cv2.remap: piksel wyniku (układ siatki) → piksel zdjęcia"""
    x0, y0, x1, y1 = OBSZAR
    src = [p[0] for p in PUNKTY[zrodlo][k]]
    dst = [p[1] for p in PUNKTY[zrodlo][k]]
    if POPRAWIONA:
        # popraw_bryle.py przeciągnął głowę siatki w pionie: punkty siatki są teraz wyżej/niżej o Y_MAPA
        R = B['reg'][k]
        src = [(x, R['bot'] - y_map((R['bot'] - y) / R['s']) * R['s']) for x, y in src]
    for t in np.linspace(0, 1, 9):
        for q in ((x0 + t * (x1 - x0), y0), (x0 + t * (x1 - x0), y1), (x0, y0 + t * (y1 - y0)), (x1, y0 + t * (y1 - y0))):
            src.append(q)
            dst.append(q)
    src, dst = np.array(src, np.float64), np.array(dst, np.float64)
    rbf = RBFInterpolator(src, dst - src, kernel='thin_plate_spline', smoothing=1.0)
    gy, gx = np.mgrid[y0:y1 + 1:4, x0:x1 + 1:4]
    d = rbf(np.c_[gx.ravel(), gy.ravel()]).reshape(gx.shape + (2,)).astype(np.float32)
    mapx = np.repeat(np.arange(w, dtype=np.float32)[None], h, 0)
    mapy = np.repeat(np.arange(h, dtype=np.float32)[:, None], w, 1)
    dd = cv2.resize(d, (x1 - x0 + 1, y1 - y0 + 1), interpolation=cv2.INTER_LINEAR)
    mapx[y0:y1 + 1, x0:x1 + 1] += dd[..., 0]
    mapy[y0:y1 + 1, x0:x1 + 1] += dd[..., 1]
    return mapx, mapy


P = np.fromfile(HERE / 'hy_pozycje.bin', np.float32).reshape(-1, 3)
N = np.fromfile(HERE / 'hy_normalne.bin', np.float32).reshape(-1, 3)
I = np.fromfile(HERE / 'hy_indeksy.bin', np.uint32).reshape(-1, 3)
K = np.fromfile(HERE / 'hy_kosci.bin', np.uint16).reshape(-1, 4)
W = np.fromfile(HERE / 'hy_wagi.bin', np.float32).reshape(-1, 4)
ARM = [D['kosci'].index(n) for n in ('shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR')]
arm_w = (np.isin(K, ARM) * W).sum(1)


def render(k):
    """rzut siatki w pikselach zdjęcia widoku k: cieniowanie (do kontroli) i maska ręki"""
    r, c = map(np.array, DIRS[k])
    R = B['reg'][k]
    px = np.stack([R['c'] + P @ r * R['s'], R['bot'] - P[:, 1] * R['s']], 1)
    lw = 0.3 * r + 0.5 * np.array([0, 1, 0]) + 0.8 * c
    sh = np.clip(N @ (lw / np.linalg.norm(lw)), 0, 1) * 0.8 + 0.2
    shade = np.zeros((R['h'], R['w']), np.float32)
    arm = np.zeros((R['h'], R['w']), np.uint8)
    order = np.argsort((P @ c)[I].mean(1))
    pts = np.round(px[I] * 4).astype(np.int32)
    fa = arm_w[I].mean(1) > 0.5
    for f in order:
        cv2.fillPoly(shade, [pts[f]], float(sh[I[f]].mean()), shift=2)
        cv2.fillPoly(arm, [pts[f]], int(fa[f]), shift=2)
    return (shade * 255).astype(np.uint8), arm > 0


def load(k, zrodlo='styl'):
    im = cv2.imread(str(SRC / f'{zrodlo}_{k}.jpg'))
    f = im.astype(np.float32)
    ref = (f[:, :30].mean(1)[:, None, :] + f[:, -30:].mean(1)[:, None, :]) / 2
    m = np.abs(f - ref).sum(2) > 36
    m = ndimage.binary_opening(m, iterations=2)
    lab, n = ndimage.label(m)
    m = lab == (np.argmax(ndimage.sum(m, lab, range(1, n + 1))) + 1)
    full = ndimage.binary_fill_holes(m)
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
    dark = full & (hsv[..., 2] < 80)
    rows = np.nonzero(full.any(1))[0]
    bot = np.nonzero(dark.sum(1) > 60)[0][-1]
    knee = int(rows[0] + 0.77 * (bot - rows[0]))
    xs = np.nonzero(full[knee])[0]
    return im, m, {'bot': int(bot), 'c': (xs[0] + xs[-1]) / 2}


def skin_mask(im, m):
    b, g, r = [im[..., i].astype(np.int16) for i in range(3)]
    skin = m & (r > 95) & (r > b + 28) & (r > g + 8)
    skin = ndimage.binary_closing(skin, iterations=6)  # tusz tatuażu i zegarek w środku ręki
    return ndimage.binary_fill_holes(skin)


def fill(im, known, hole):
    """piksele hole uzupełnione średnią z najbliższych pikseli known (push-pull)"""
    lv = [(im.astype(np.float32) * known[..., None], known.astype(np.float32))]
    while min(lv[-1][1].shape) > 8:
        c, a = lv[-1]
        lv.append((cv2.pyrDown(c), cv2.pyrDown(a)))
    c, a = lv[-1]
    for c2, a2 in reversed(lv[:-1]):
        t = (1 - np.clip(a2, 0, 1))
        c = c2 + cv2.resize(c, (c2.shape[1], c2.shape[0]), interpolation=cv2.INTER_LINEAR) * t[..., None]
        a = a2 + cv2.resize(a, (a2.shape[1], a2.shape[0]), interpolation=cv2.INTER_LINEAR) * t
    res = c / np.maximum(a, 1e-4)[..., None]
    out = im.copy()
    out[hole] = np.clip(res[hole], 0, 255).astype(np.uint8)
    return out


for k in VIEWS:
    R = B['reg'][k]
    h, w = 2336, 1752
    shade, arm = render(k)
    def prepare(zrodlo):
        hx, hy = head_warp(k, h, w, 'real' if zrodlo == 'sluch' else zrodlo)
        im, m, r0 = load(k, zrodlo)
        # 1. przesunięcie do układu bryly.json
        T = np.float32([[1, 0, R['c'] - r0['c']], [0, 1, R['bot'] - r0['bot']]])
        im = cv2.warpAffine(im, T, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        m = cv2.warpAffine(m.astype(np.uint8), T, (w, h), flags=cv2.INTER_NEAREST) > 0
        # 2. głowa
        im = cv2.remap(im, hx, hy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        m = cv2.remap(m.astype(np.uint8), hx, hy, cv2.INTER_NEAREST) > 0
        return im, m

    # wygląd ze stylizowanych widoków (jak na filmie: gładka figurka, niebieskie oczy),
    # słuchawki na szyi (są w bryle, a na stylizowanych widokach ich nie ma) z widoków real_*
    im, m = prepare('styl')
    ri, rm = prepare('real')
    hsv = cv2.cvtColor(ri, cv2.COLOR_BGR2HSV)
    rows = np.arange(h)[:, None]
    top = R['top']
    phones = rm & (hsv[..., 2] < 75) & (hsv[..., 1] < 90) & (rows > top + 540) & (rows < top + 820)
    phones = ndimage.binary_opening(phones, iterations=2)
    lab, n = ndimage.label(phones)
    if n:
        sz = ndimage.sum(phones, lab, range(1, n + 1))
        phones = np.isin(lab, 1 + np.flatnonzero(sz > 3000))
    if not POPRAWIONA and k in ('przod', 'tyl'):
        # maska słuchawek dla popraw_bryle.py (wciąga je do szyi): różnica między widokiem ze słuchawkami na szyi (real_*)
        # i na głowie (sluch_*) w pasie szyi; z boku pozy różnią się za bardzo, więc tylko przód i tył
        si, _ = prepare('sluch')
        dd = np.abs(cv2.GaussianBlur(ri, (0, 0), 3).astype(int) - cv2.GaussianBlur(si, (0, 0), 3).astype(int)).sum(2)
        phones = rm & (dd > 90) & (rows > top + 560) & (rows < top + 860)
        phones = ndimage.binary_opening(phones, iterations=3)
        cv2.imwrite(str(OUT / f'sluchawki_{k}.png'),
                    cv2.resize(ndimage.binary_dilation(phones, iterations=4).astype(np.uint8) * 255, (w // 2, h // 2)))
    if SLUCHAWKI:
        soft = cv2.GaussianBlur(phones.astype(np.float32), (0, 0), 2)[..., None]
        im = (im * (1 - soft) + ri * soft).astype(np.uint8)
        m |= phones
    # 3. ręce z boku
    if k in ('lewy', 'prawy'):
        skin = skin_mask(im, m)
        rows = np.arange(h)[:, None]
        # ręka ze zdjęcia: spójny kawałek skóry poniżej brody (słuchawki i kamizelka oddzielają go od twarzy),
        # (ramię i dłoń, zegarek może je rozdzielić; drobne kawałki to druga dłoń za biodrem)
        y_cut = R['bot'] - 1360 * R['s']
        # tusz tatuażu nie jest „skórą” – mocne domknięcie skleja ramię z tatuażem w jedną bryłę
        parm = ndimage.binary_fill_holes(ndimage.binary_closing(skin & (rows > y_cut), iterations=22)) & m
        lab, n = ndimage.label(parm)
        if n:
            sz = ndimage.sum(parm, lab, range(1, n + 1))
            parm = np.isin(lab, 1 + np.flatnonzero(sz > max(20000, 0.2 * sz.max())))
            parm = ndimage.binary_closing(parm, iterations=30) & m  # zegarek między przedramieniem a dłonią
        marm = arm & (rows > y_cut)
        shift = np.zeros(h, np.float32)
        valid = np.zeros(h, bool)
        for y in range(h):
            a = np.nonzero(parm[y])[0]
            b = np.nonzero(marm[y])[0]
            if len(a) > 8 and len(b) > 8:
                # środek najdłuższego odcinka (bez drugiej dłoni za biodrem)
                shift[y] = (b[0] + b[-1]) / 2 - (a[0] + a[-1]) / 2
                valid[y] = True
        ys = np.nonzero(valid)[0]
        shift = np.interp(np.arange(h), ys, ndimage.median_filter(shift[ys], 31))
        shift = ndimage.gaussian_filter1d(shift, 15)
        print(k, 'ręka: przesunięcie', np.round(np.percentile(shift[ys], [5, 50, 95])).tolist())
        # ręka zdjęcia (z marginesem) przesunięta na rękę siatki
        band = ndimage.binary_dilation(parm, iterations=10)
        mx = (np.arange(w, dtype=np.float32)[None] - shift[:, None]).astype(np.float32)
        my = np.repeat(np.arange(h, dtype=np.float32)[:, None], w, 1)
        arm_img = cv2.remap(im, mx, my, cv2.INTER_LINEAR)
        arm_band = cv2.remap(band.astype(np.uint8), mx, my, cv2.INTER_NEAREST) > 0
        # tułów za ręką: wypełnienie tylko z pikseli postaci (bez tła), piramidą jak w model_hy.js
        hole = band & m
        im = fill(im, m & ~hole & ~skin, hole)  # z kamizelki i spodni, nie ze skóry
        # po przesunięciu: tułów bez dziury, ręka siatki z ręką zdjęcia (tylko w obrębie ręki siatki)
        put = arm_band & ndimage.binary_dilation(marm, iterations=4)
        im = np.where(put[..., None], arm_img, im)
        m = m | put
        # tam, gdzie siatka ma rękę, a zdjęcie po przesunięciu jej nie ma: brak danych (inne widoki/wypełnienie)
        m &= ~(marm & ~arm_band)
    alpha = ndimage.binary_erosion(m, iterations=3).astype(np.uint8) * 255
    # maska rąk na zdjęciu (skóra poniżej brody): w model_hy.js tułów i nogi nie biorą z niej koloru, więc skóra
    # ręki nie trafia na biodro czy bok koszuli, gdy ręka siatki stoi trochę inaczej niż na zdjęciu
    yy = np.arange(h)[:, None]
    reka = skin_mask(im, m) & (yy > R['bot'] - 1340 * R['s']) & (yy < R['bot'] - 650 * R['s'])  # bez dziur na kolanach
    reka = ndimage.binary_dilation(reka, iterations=8).astype(np.uint8) * 255
    cv2.imwrite(str(OUT / f'reka_{k}.png'), cv2.resize(reka, (w // 2, h // 2), interpolation=cv2.INTER_AREA))
    rgba = np.dstack([im, alpha])
    cv2.imwrite(str(OUT / f'widok_{k}.png'), cv2.resize(rgba, (w // 2, h // 2), interpolation=cv2.INTER_AREA))
    # kontrola: krawędzie zdjęcia na cieniowanej siatce
    e = cv2.Canny(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), 60, 140)
    ctl = cv2.addWeighted(cv2.cvtColor(shade, cv2.COLOR_GRAY2BGR), 0.55, im, 0.45, 0)
    ctl[e > 0] = (0, 0, 255)
    cv2.imwrite(str(OUT / f'kontrola_{k}.jpg'), ctl, [cv2.IMWRITE_JPEG_QUALITY, 85])

    # zbliżenie głowy: to samo wygięcie, w układzie obszaru GLOWA w powiększeniu F
    g = cv2.imread(str(HERE / f'widok_glowa_{k}.png'), cv2.IMREAD_UNCHANGED)
    X0, Y0, GW, GH = GLOWA[k]
    F = g.shape[0] / GH
    hx, hy = head_warp(k, h, w, 'real')  # zbliżenia to ta sama twarz co widoki real_*
    gy, gx = np.mgrid[0:g.shape[0], 0:g.shape[1]].astype(np.float32)
    fx, fy = X0 + gx / F, Y0 + gy / F  # piksel widoku całej postaci
    sx = cv2.remap(hx, fx, fy, cv2.INTER_LINEAR)
    sy = cv2.remap(hy, fx, fy, cv2.INTER_LINEAR)
    gx, gy = (sx - X0) * F, (sy - Y0) * F
    cv2.imwrite(str(OUT / f'widok_glowa_{k}.png'), cv2.remap(g, gx, gy, cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0)),
                [cv2.IMWRITE_PNG_COMPRESSION, 9])
print('zapisano', OUT)
