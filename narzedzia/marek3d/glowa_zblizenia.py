"""Zbliżenia głowy (narzedzia/zrodla/glowa/{przod,lewy,tyl,prawy}.jpg) jako ostrzejsze źródło tekstury głowy.

Każde zbliżenie jest dopasowywane do głowy na widoku całej postaci (styl_*.jpg) przez dopasowanie wzorca
w kilku skalach (sama skala + przesunięcie), potem przenoszone do układu pikseli widoku całej postaci
w powiększeniu F. Wynik:
  widok_glowa_{k}.png – RGBA (alfa = postać bez tła i bez słuchawek z szyi), obszar głowy w powiększeniu F,
  glowa.json         – {k: [x0, y0, szer, wys]} obszar w pikselach widoku całej postaci (do mapowania w model.js).
"""
import json
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage

HERE = Path(__file__).parent
SRC = HERE.parent / 'zrodla'
B = json.loads((HERE / 'bryly.json').read_text())
F = 2.5  # powiększenie względem widoku całej postaci (zbliżenia mają ~2,7× więcej pikseli na głowę)
out = {}
for k in ['przod', 'lewy', 'tyl', 'prawy']:
    full = cv2.imread(str(SRC / 'widoki' / f'styl_{k}.jpg'))
    r = B['reg'][k]
    top, c = r['top'], int(r['c'])
    y0, y1, x0, x1 = max(0, top - 80), top + 800, c - 600, c + 600
    reg = cv2.cvtColor(full[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY).astype(np.float32)
    cu = cv2.imread(str(SRC / 'glowa' / f'{k}.jpg'))
    tpl = cv2.cvtColor(cu[60:1350], cv2.COLOR_BGR2GRAY).astype(np.float32)  # część nad słuchawkami
    best = (-1, 0, (0, 0))
    for sc in np.arange(0.33, 0.42, 0.0025):
        t = cv2.resize(tpl, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA)
        _, mv, _, ml = cv2.minMaxLoc(cv2.matchTemplate(reg, t, cv2.TM_CCOEFF_NORMED))
        if mv > best[0]:
            best = (mv, sc, ml)
    mv, sc, (mx, my) = best
    tx, ty = x0 + mx, y0 + my - 60 * sc  # px widoku całej postaci = sc * px zbliżenia + (tx, ty)

    # maska: postać bez tła; słuchawki i kołnierz (ciemne, w dolnej części zbliżenia) poza maską
    im = cu.astype(np.float32)
    ref = (im[:, :30].mean(1)[:, None, :] + im[:, -30:].mean(1)[:, None, :]) / 2
    m = np.abs(im - ref).sum(2) > 36
    m = ndimage.binary_opening(m, iterations=2)
    m = ndimage.binary_fill_holes(m)  # źrenice, kolczyki itp. nie robią dziur
    hsv = cv2.cvtColor(cu, cv2.COLOR_BGR2HSV)
    rows = np.arange(cu.shape[0])[:, None]
    # słuchawki i kamizelka: duże, prawie czarne i nienasycone plamy (broda jest brązowa, zostaje)
    dark = (hsv[..., 2] < 60) & (hsv[..., 1] < 90) & (rows > 1150)
    lab, n = ndimage.label(ndimage.binary_closing(dark, iterations=3))
    sizes = ndimage.sum(dark, lab, range(1, n + 1))
    big = np.isin(lab, 1 + np.flatnonzero(sizes > 15000))
    big = ndimage.binary_dilation(big, iterations=12)
    m &= ~big
    ys = np.flatnonzero(big.any(1))
    m &= rows < (ys.min() + 300 if len(ys) else 1900)  # niżej tylko szyja i ramiona – z widoku całej postaci
    m &= ~ndimage.binary_dilation((hsv[..., 1] < 45) & (rows > 1150), iterations=8)  # szare obszycie kamizelki
    m = ndimage.binary_fill_holes(m)
    lab, n = ndimage.label(m)
    if n > 1:
        m = lab == 1 + np.argmax(ndimage.sum(m, lab, range(1, n + 1)))  # tylko główna bryła
    m = ndimage.binary_erosion(m, iterations=6)
    alpha = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 6) * m  # miękka krawędź do środka
    rgba = np.dstack([cu, (alpha * 255).astype(np.uint8)])

    # obszar głowy w pikselach widoku całej postaci i przeniesienie zbliżenia w powiększeniu F
    X0, Y0, W, H = c - 420, max(0, top - 60), 840, 820
    M = np.array([[sc * F, 0, (tx - X0) * F], [0, sc * F, (ty - Y0) * F]])
    warp = cv2.warpAffine(rgba, M, (int(W * F), int(H * F)), flags=cv2.INTER_AREA, borderValue=(0, 0, 0, 0))
    cv2.imwrite(str(HERE / f'widok_glowa_{k}.png'), warp, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    out[k] = [X0, Y0, W, H]
    print(f'{k}: dopasowanie {mv:.3f}, skala {sc:.4f}, obszar {out[k]}')
(HERE / 'glowa.json').write_text(json.dumps(out))
