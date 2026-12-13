"""Poprawki bryły z Miora 3D (hy_*.bin), żeby twarz miała proporcje ze zdjęć i nie było słuchawek na szyi.

1. Twarz: głowa przeciągnięta w pionie (Y_MAPA), żeby oczy, nos, usta i broda były na wysokościach ze stylizowanych
   widoków. Wcześniej oczy siatki były ok. 40 px niżej, a dopasowanie zdjęcia do siatki robiło za wysokie czoło.
2. Słuchawki na szyi (na filmie referencyjnym ich nie ma): wierzchołki słuchawek wciągnięte do powierzchni szyi/kołnierza.
3. Wygładzenie (Taubin) okolic oczu i policzków: znikają „worki” i zmarszczki z bryły, kształt zostaje.
Pierwsze uruchomienie zachowuje oryginał jako hy_pozycje_oryg.bin / hy_normalne_oryg.bin; każde kolejne startuje od niego.
Uruchomienie: python3 narzedzia/marek3d/popraw_bryle.py, potem dopasuj.py i generuj.js.
"""
import json
import os
import shutil
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage, sparse

HERE = Path(__file__).resolve().parent
for n in ('pozycje', 'normalne'):
    if not (HERE / f'hy_{n}_oryg.bin').exists():
        shutil.copy(HERE / f'hy_{n}.bin', HERE / f'hy_{n}_oryg.bin')
P = np.fromfile(HERE / 'hy_pozycje_oryg.bin', np.float32).reshape(-1, 3).astype(np.float64)
I = np.fromfile(HERE / 'hy_indeksy.bin', np.uint32).reshape(-1, 3)
K = np.fromfile(HERE / 'hy_kosci.bin', np.uint16).reshape(-1, 4)
W = np.fromfile(HERE / 'hy_wagi.bin', np.float32).reshape(-1, 4)
B = json.loads((HERE / 'bryly.json').read_text())
D = json.loads((HERE / 'hy_dane.json').read_text())
# wierzchołki rozcięte na szwach UV: wspólny numer (żeby przesuwać je razem)
q = np.round(P * 10).astype(np.int64)
_, wid, inv_cnt = np.unique(q, axis=0, return_inverse=True, return_counts=True)
wid = wid.ravel()
NW = wid.max() + 1
PW = np.zeros((NW, 3))
PW[wid] = P
head_w = (np.isin(K, [D['kosci'].index('head')]) * W).sum(1)
HW = np.zeros(NW)
np.maximum.at(HW, wid, head_w)

# sąsiedztwo (po zespawaniu)
e = np.r_[I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]
e = wid[e]
A = sparse.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(NW, NW)).tocsr()
A.data[:] = 1
deg = np.asarray(A.sum(1)).ravel()
L = sparse.diags(1 / np.maximum(deg, 1)) @ A  # średnia sąsiadów


# --- 1. twarz
KROKI = os.environ.get('KROKI', '123')
# Główna różnica jest pionowa (oczy, nos i usta siatki ok. 40 j. niżej niż na zdjęciach, broda krótsza), więc głowa jest
# przeciągana w pionie funkcją wysokości (te same punkty z przodu i z boku dają zgodne przesunięcia). Resztę (uszy, nos
# w głąb) dopasowuje dopasuj.py, przesuwając zdjęcia.
Y_MAPA = [(1380, 1380), (1438, 1410), (1538, 1570), (1618, 1658), (1693, 1733), (1753, 1806), (1913, 1956), (2045, 2048)]


def y_map(y):
    from scipy.interpolate import PchipInterpolator
    a, b = np.array(Y_MAPA, float).T
    f = PchipInterpolator(a, b)
    y = np.asarray(y, float)
    return np.where((y > a[0]) & (y < a[-1]), f(np.clip(y, a[0], a[-1])), y)


if '1' in KROKI:
    head = HW > 0.05
    ny = y_map(PW[:, 1])
    PW[head, 1] += (ny[head] - PW[head, 1]) * np.clip(HW[head] / 0.6, 0, 1)
    print('twarz: przesunięcie w pionie maks.', np.abs(ny - PW[:, 1]).max().round(1))

# --- 2. słuchawki: wierzchołki w pasie szyi wystające poza obrys szyi/kołnierza
# obrys: dla każdej wysokości i kąta wokół osi szyi – promień powierzchni bez słuchawek z zakresu tuż nad i pod nimi
neck_c = np.array([PW[HW > 0.5, 0].mean(), PW[HW > 0.5, 2].mean()])
yb0, yb1 = 1225, 1445  # od mostka do tuż pod brodą (broda zostaje)  # pas słuchawek (jednostki modelu)
inband = (PW[:, 1] > yb0) & (PW[:, 1] < yb1)
ang = np.arctan2(PW[:, 2] - neck_c[1], PW[:, 0] - neck_c[0])
rad = np.hypot(PW[:, 0] - neck_c[0], PW[:, 2] - neck_c[1])
# słuchawki są ciemne na widokach real_* i jasne/skóra/koszula na styl_*: maska z różnicy w widoku z przodu i z boków
phones = np.zeros(NW, bool)
for k in ('przod', 'lewy', 'prawy', 'tyl'):
    p = cv2.imread(str(HERE / 'dopasowane' / f'sluchawki_{k}.png'), cv2.IMREAD_UNCHANGED)
    if p is None:
        continue
    R = B['reg'][k]
    f = p.shape[1] / R['w']
    r = {'przod': [1, 0, 0], 'tyl': [-1, 0, 0], 'lewy': [0, 0, -1], 'prawy': [0, 0, 1]}[k]
    c = {'przod': [0, 0, 1], 'tyl': [0, 0, -1], 'lewy': [1, 0, 0], 'prawy': [-1, 0, 0]}[k]
    px = ((R['c'] + PW @ np.array(r) * R['s']) * f).astype(int)
    py = ((R['bot'] - PW[:, 1] * R['s']) * f).astype(int)
    ok = (px >= 0) & (px < p.shape[1]) & (py >= 0) & (py < p.shape[0])
    depth = PW @ np.array(c)
    # widoczność: najbliższe kamerze w komórce 3x3 px
    zb = np.full(p.shape[:2], -1e9)
    np.maximum.at(zb, (py[ok], px[ok]), depth[ok])
    zb = ndimage.maximum_filter(zb, 3)
    vis = np.zeros(NW, bool)
    vis[ok] = depth[ok] > zb[py[ok], px[ok]] - 12
    phones |= vis & ok & (p[np.clip(py, 0, p.shape[0] - 1), np.clip(px, 0, p.shape[1] - 1)] > 127) & inband
# domknięcie po siatce (wnętrza nauszników, pałąk z tyłu)
for _ in range(2):  # pojedyncze wierzchołki to szum (np. kółko szelek z tyłu)
    phones = phones & ((L @ phones.astype(float)) > 0.4)
for _ in range(14):  # nauszniki i pałąk widać tylko z jednej strony – reszta przez sąsiedztwo na siatce
    phones = phones | ((L @ phones.astype(float)) > 0.25) & inband
print('słuchawki: wierzchołków', int(phones.sum()))
if os.environ.get('DEBUG'):
    np.save('/tmp/podglad/phones.npy', phones[wid])
if phones.any() and '2' in KROKI:
    # wierzchołki słuchawek dostają położenie z gładkiej błony rozpiętej na sąsiedniej powierzchni (szyja, kołnierz,
    # kamizelka): rozwiązanie równania Laplace'a z brzegiem = wierzchołki spoza słuchawek (dwuharmoniczne – gładziej)
    from scipy.sparse.linalg import spsolve
    Lap = sparse.identity(NW, format='csr') - L
    Bi = (Lap @ Lap).tocsr()
    u = np.flatnonzero(phones)
    k_ = np.flatnonzero(~phones)
    Auu = Bi[u][:, u].tocsc()
    Aub = Bi[u][:, k_]
    for c in range(3):
        PW[u, c] = spsolve(Auu, -Aub @ PW[k_, c])

# --- 3. wygładzenie twarzy (Taubin: bez kurczenia)
face = (HW > 0.5) & (PW[:, 1] > 1470) & (PW[:, 1] < 1800) & (PW[:, 2] > np.percentile(PW[HW > 0.5, 2], 55))
wf = face.astype(float)
for _ in range(6):  # łagodne przejście na brzegu obszaru
    wf = np.maximum(face.astype(float), L @ wf * 0.9)
wf = np.clip(wf, 0, 1)[:, None]
lam, mu = 0.5, -0.53
for _ in range(60 if '3' in KROKI else 0):
    PW += wf * lam * (L @ PW - PW)
    PW += wf * mu * (L @ PW - PW)

# --- zapis: pozycje i normalne (ważone polem, po zespawaniu – bez szwów cieniowania)
P2 = PW[wid].astype(np.float32)
tri = PW[wid[I]]
fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
NWn = np.zeros((NW, 3))
for a in range(3):
    np.add.at(NWn, wid[I[:, a]], fn)
NWn /= np.maximum(np.linalg.norm(NWn, axis=1, keepdims=True), 1e-9)
N2 = NWn[wid].astype(np.float32)
P2.tofile(HERE / 'hy_pozycje.bin')
N2.tofile(HERE / 'hy_normalne.bin')
print('zapisano hy_pozycje.bin, hy_normalne.bin')
