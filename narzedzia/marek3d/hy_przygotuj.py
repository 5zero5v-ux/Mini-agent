"""Model z Miora 3D (Hunyuan, zrodla/miora/ksztalt.glb: sam kształt, bez UV, koloru i szkieletu) → dane dla model_hy.js.

1. Dopasowanie do układu zdjęć (jednostki = piksele widoku z przodu, stopy na y=0, przód = +z):
   skala i przesunięcie z sylwetek przód/tył, głębokość z boku, potem wygięcie w osi z na każdej
   wysokości, żeby profil zgadzał się z bocznymi zdjęciami (inaczej tekstura z boku by się rozjeżdżała).
2. Rozkład UV (xatlas).
3. Stawy szkieletu jak w starym marek.glb (te same nazwy – działają stare animacje), położone na nowej
   siatce, i wagi skóry (odległość od kości, maks. 4 kości na wierzchołek).
Wynik: hy_dane.json + hy_*.bin w tym katalogu.
"""
import json
from pathlib import Path

import cv2
import numpy as np
import trimesh
import xatlas
from scipy.ndimage import gaussian_filter1d

HERE = Path(__file__).parent
B = json.loads((HERE / 'bryly.json').read_text())
m = trimesh.load(HERE.parent / 'zrodla' / 'miora' / 'ksztalt.glb', force='mesh')
m.merge_vertices()
V = np.array(m.vertices, dtype=np.float64)
F = np.array(m.faces)
DIRS = {'przod': ([1, 0, 0], [0, 0, 1]), 'tyl': ([-1, 0, 0], [0, 0, -1]), 'lewy': ([0, 0, -1], [1, 0, 0]), 'prawy': ([0, 0, 1], [-1, 0, 0])}
masks = {k: cv2.imread(str(HERE / f'widok_{k}.png'), cv2.IMREAD_UNCHANGED)[..., 3] > 128 for k in DIRS}
WYS = 2075  # wysokość postaci w starym modelu


def proj(P, k):
    r = np.array(DIRS[k][0]); R = B['reg'][k]; f = masks[k].shape[1] / R['w']
    return np.stack([R['c'] + P @ r * R['s'], R['bot'] - P[:, 1] * R['s']], 1) * f


def sil(P, k):
    img = np.zeros(masks[k].shape, np.uint8)
    cv2.fillPoly(img, [t.astype(np.int32) for t in proj(P, k)[F]], 1)
    return img > 0


def iou(a, b):
    return (a & b).sum() / max(1, (a | b).sum())


H0 = V[:, 1].max()
C0 = np.array([(V[:, 0].max() + V[:, 0].min()) / 2, 0, (V[:, 2].max() + V[:, 2].min()) / 2])
place = lambda k, tx, ty, tz: (V - C0) * (WYS / H0 * k) + [tx, ty, tz]
fb = lambda P: iou(sil(P, 'przod'), masks['przod']) + iou(sil(P, 'tyl'), masks['tyl'])
best = (0, 1, 0, 0)
for k in np.linspace(0.9, 1.1, 11):
    for tx in np.linspace(-60, 60, 7):
        i = fb(place(k, tx, 0, 0))
        if i > best[0]: best = (i, k, tx, 0)
_, k0, tx0, _ = best
for k in np.linspace(k0 - 0.02, k0 + 0.02, 5):
    for tx in np.linspace(tx0 - 10, tx0 + 10, 5):
        for ty in np.linspace(-30, 30, 5):
            i = fb(place(k, tx, ty, 0))
            if i > best[0]: best = (i, k, tx, ty)
_, k0, tx0, ty0 = best
bz = (0, 0)
for tz in np.linspace(-150, 150, 31):
    P = place(k0, tx0, ty0, tz)
    i = iou(sil(P, 'lewy'), masks['lewy']) + iou(sil(P, 'prawy'), masks['prawy'])
    if i > bz[0]: bz = (i, tz)
P = place(k0, tx0, ty0, bz[1])
print(f'dopasowanie: skala {k0:.3f}, przesunięcie {tx0:.0f} {ty0:.0f} {bz[1]:.0f}')

# wygięcie głębokości na każdej wysokości
ys = np.arange(0, 2100, 10.0)


def zext(k, img):
    R = B['reg'][k]; f = img.shape[1] / R['w']; r = np.array(DIRS[k][0]); out = []
    for y in ys:
        row = int(round((R['bot'] - y * R['s']) * f))
        a = np.flatnonzero(img[row]) if 0 <= row < img.shape[0] else []
        if len(a) < 2:
            out.append((np.nan, np.nan)); continue
        z = (np.array([a.min(), a.max()]) / f - R['c']) / R['s'] * r[2]
        out.append((z.min(), z.max()))
    return np.array(out)


with np.errstate(all='ignore'):
    mz = np.nanmean([zext('lewy', masks['lewy']), zext('prawy', masks['prawy'])], 0)
    sz = np.nanmean([zext('lewy', sil(P, 'lewy')), zext('prawy', sil(P, 'prawy'))], 0)
    a = (mz[:, 1] - mz[:, 0]) / (sz[:, 1] - sz[:, 0]); b = mz[:, 0] - a * sz[:, 0]
ok = np.isfinite(a) & np.isfinite(b) & (ys > 120) & (ys < 1990)
a = gaussian_filter1d(np.interp(ys, ys[ok], np.clip(a[ok], 0.8, 1.25)), 4)
b = gaussian_filter1d(np.interp(ys, ys[ok], b[ok]), 4)
P[:, 2] = np.interp(P[:, 1], ys, a) * P[:, 2] + np.interp(P[:, 1], ys, b)
for k in DIRS: print(f'  zgodność sylwetki {k}: {iou(sil(P, k), masks[k]):.3f}')

N = trimesh.Trimesh(P, F, process=False).vertex_normals

# ---- stawy: pozycje ze starego modelu, poprawione do nowej siatki (środek przekroju w danym miejscu)
old = trimesh.load(HERE / 'szkielet_animacje.glb')  # stary model z model.js: stawy i animacje
J = {n: old.graph.get(n)[0][:3, 3].copy() for n in
     ['hips', 'spine', 'head', 'sluchawki', 'shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR',
      'legL', 'kneeL', 'ankleL', 'legR', 'kneeR', 'ankleR']}


def centroid(y, xmin_abs, sd, dy=22):
    s = (np.abs(P[:, 1] - y) < dy) & (P[:, 0] * sd > xmin_abs)
    return P[s].mean(0) if s.sum() > 20 else None


for L, sd in (('L', 1), ('R', -1)):
    for n, xm in ((f'elbow{L}', 250), (f'hand{L}', 250)):
        c = centroid(J[n][1], xm, sd)
        if c is not None: J[n][[0, 2]] = c[[0, 2]]
    c = centroid(J[f'shoulder{L}'][1] - 60, 230, sd)
    if c is not None: J[f'shoulder{L}'][[0, 2]] = [c[0] - sd * 25, c[2]]
    for n in (f'knee{L}', f'ankle{L}'):
        c = centroid(J[n][1], 25, sd)
        if c is not None: J[n][[0, 2]] = c[[0, 2]]
    # biodro: x ze starego modelu (na tej wysokości przekrój obejmuje całą miednicę), z z kolana
    J[f'leg{L}'][2] = J[f'knee{L}'][2]
for n in ('head',):
    c = centroid(J[n][1], -1e9, 1, dy=15)
    if c is not None: J[n][2] = c[2]
for n in sorted(J): print(f'  staw {n}: {np.round(J[n], 1)}')

# ---- wagi skóry: odległość od odcinków kości
BONES = ['hips', 'spine', 'head', 'shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR',
         'legL', 'kneeL', 'ankleL', 'legR', 'kneeR', 'ankleR']
neck = np.array([J['spine'][0], (J['shoulderL'][1] + J['head'][1]) / 2 - 20, J['head'][2] - 10])
seg = {
    'hips': (J['hips'] + [0, -40, 0], J['hips'] + [0, 60, 0]),
    'spine': (J['spine'] + [0, 40, 0], neck),
    'head': (J['head'] - [0, 40, 0], J['head'] + [0, 560, 0]),
}
for L in 'LR':
    sh, el, ha = J[f'shoulder{L}'], J[f'elbow{L}'], J[f'hand{L}']
    seg[f'shoulder{L}'] = (sh, el)
    seg[f'elbow{L}'] = (el, ha)
    seg[f'hand{L}'] = (ha, ha + (ha - el) * 0.55)
    lg, kn, an = J[f'leg{L}'], J[f'knee{L}'], J[f'ankle{L}']
    seg[f'leg{L}'] = (lg, kn)
    seg[f'knee{L}'] = (kn, an)
    seg[f'ankle{L}'] = (an, an + [0, -200, 170])


def dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


# granica ręka/tułów: przerwa między ręką a tułowiem w sylwetce siatki z przodu (pod pachą),
# powyżej pachy – pionowa linia z miejsca, gdzie przerwa się kończy
front = np.zeros((2400, 1200), np.uint8)
fp = np.stack([P[:, 0] + 600, 2300 - P[:, 1]], 1)
for t in fp[F].astype(np.int32):
    cv2.fillConvexPoly(front, t, 1)  # fillPoly z wieloma trójkątami daje XOR (siatka zamiast sylwetki)
gapx = {}
for L, sd in (('L', 1), ('R', -1)):
    xs = {}
    miss = 0
    for y in range(int(J[f'hand{L}'][1]) - 160, int(J[f'shoulder{L}'][1])):
        row = front[2300 - y, 600:] if sd > 0 else front[2300 - y, 600::-1]
        on = np.flatnonzero(row)
        runs = np.split(on, np.flatnonzero(np.diff(on) > 3) + 1) if len(on) else []
        # ręka = skrajny odcinek (węższy niż 240), tułów = poprzedni; granica w środku przerwy
        # tułów = odcinek od środka; granica w środku przerwy za nim (kciuk po stronie ręki)
        if len(runs) >= 2 and runs[0][0] < 60 and runs[-1][-1] - runs[1][0] < 240 and runs[1][0] - runs[0][-1] > 4:
            xs[y] = sd * (runs[0][-1] + runs[1][0]) / 2
            miss = 0
        else:
            miss += 1
            if xs and miss > 12 and y > J[f'elbow{L}'][1]:
                break
    pach = max(xs) if xs else J[f'shoulder{L}'][1]
    gapx[L] = (xs, pach, xs.get(pach, J[f'shoulder{L}'][0] * 0.75))
    print(f'  pacha {L}: y={pach}, granica x={gapx[L][2]:.0f}')


def arm_side(L, sd):
    xs, pach, xp = gapx[L]
    ky = np.array(sorted(xs)); kx = np.abs([xs[k] for k in ky])
    g = np.where(P[:, 1] < pach, np.interp(P[:, 1], ky, kx), abs(xp))  # brakujące wiersze – z sąsiednich
    return (P[:, 0] * sd > g - 4) & (P[:, 1] >= ky[0] - 3)  # poniżej dłoni nie ma ręki


D = np.stack([dist(P, *seg[n]) for n in BONES], 1)
for i, n in enumerate(BONES):
    if n[-1] in 'LR':
        sd = 1 if n[-1] == 'L' else -1
        if n.startswith(('shoulder', 'elbow', 'hand')):
            # ręka tylko poza tułowiem (pod pachą tułów nie może iść za ręką)
            bad = ~arm_side(n[-1], sd) & (P[:, 1] < J[f'shoulder{n[-1]}'][1] + 40)
        else:
            bad = P[:, 0] * sd < -15
            bad |= P[:, 1] > J['hips'][1] + 60
            bad |= arm_side(n[-1], sd) & (P[:, 1] > J[f'hand{n[-1]}'][1] - 160)  # dłoń przy udzie
        D[bad, i] = 1e9
for L, sd in (('L', 1), ('R', -1)):
    arm = arm_side(L, sd) & (P[:, 1] < J[f'shoulder{L}'][1] - 30)
    for n in ('spine', 'hips', 'head', f'leg{L}', f'knee{L}'):
        D[arm, BONES.index(n)] = 1e9
W = 1 / (D + 8) ** 6
idx = np.argsort(-W, 1)[:, :4]
w4 = np.take_along_axis(W, idx, 1)
w4[w4 < w4[:, :1] * 0.02] = 0
w4 /= w4.sum(1, keepdims=True)
print('  wierzchołki wg głównej kości:', {BONES[i]: int((idx[:, 0] == i).sum()) for i in range(len(BONES))})

# ---- UV
vmap, ind, uv = xatlas.parametrize(P.astype(np.float32), F.astype(np.uint32))
print(f'  UV: {len(vmap)} wierzchołków, {len(ind)} trójkątów')
out = {
    'pozycje': P[vmap].astype(np.float32), 'normalne': N[vmap].astype(np.float32), 'uv': uv.astype(np.float32),
    'indeksy': ind.astype(np.uint32).ravel(), 'kosci': idx[vmap].astype(np.uint16).ravel(), 'wagi': w4[vmap].astype(np.float32).ravel(),
}
for k, v in out.items(): (HERE / f'hy_{k}.bin').write_bytes(np.ascontiguousarray(v).tobytes())
(HERE / 'hy_dane.json').write_text(json.dumps({
    'liczba': int(len(vmap)), 'kosci': BONES, 'stawy': {k: [round(float(x), 2) for x in v] for k, v in J.items()},
}, indent=1))
