"""Model postaci z gotowej, oteksturowanej bryły (np. postac.glb z generatora 3D): zmniejszenie siatki, dopasowanie
do układu szkieletu Mini-Agenta i przeniesienie wag kości z siatki hy (najbliższy punkt + wygładzenie).

Wejście: plik GLB (argument; domyślnie narzedzia/zrodla/postac/postac.glb). Wynik: pc_*.bin, pc_tekstura.jpg,
pc_dane.json w tym katalogu. Potem: GENERATOR=pc node narzedzia/marek3d/generuj.js → model/marek.glb.
Wymaga: pip install trimesh pymeshlab scipy opencv-python-headless (pymeshlab potrzebuje libOpenGL.so.0).
"""
import json
import struct
import sys
from pathlib import Path

import cv2
import numpy as np
import trimesh
from scipy import sparse
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / 'zrodla' / 'postac' / 'postac.glb'
TROJKATY = int(__import__('os').environ.get('TROJKATY', 100000))

# --- tekstura z GLB (baseColor)
b = SRC.read_bytes()
n = struct.unpack('<I', b[12:16])[0]
J = json.loads(b[20:20 + n])
b0 = 20 + n + 8
tex_i = J['textures'][J['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
bv = J['bufferViews'][J['images'][tex_i]['bufferView']]
img = cv2.imdecode(np.frombuffer(b[b0 + bv.get('byteOffset', 0):b0 + bv.get('byteOffset', 0) + bv['byteLength']], np.uint8), 1)

# --- zmniejszenie siatki: sama geometria (quadric), nowe UV (xatlas) i tekstura przeniesiona z pełnej siatki
#     (dla każdego texela najbliższy trójkąt oryginału i jego UV). Zmniejszanie razem z UV rozmazywało twarz.
m = trimesh.load(SRC, force='mesh', process=False)
V0 = np.asarray(m.vertices, np.float64)
F0 = np.asarray(m.faces)
UV0 = np.asarray(m.visual.uv, np.float64)
import pymeshlab  # noqa: E402

ms = pymeshlab.MeshSet()
ms.add_mesh(pymeshlab.Mesh(V0, F0))
ms.meshing_remove_duplicate_vertices()
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=TROJKATY, preserveboundary=True, boundaryweight=2,
                                            planarquadric=True, qualitythr=0.5, preservenormal=True, optimalplacement=True)
cm = ms.current_mesh()
Vd, Fd = cm.vertex_matrix(), cm.face_matrix()
import xatlas  # noqa: E402

vmap, I, UV = xatlas.parametrize(Vd, Fd)
P = Vd[vmap].astype(np.float64)
I = I.astype(np.uint32)
UV = UV.astype(np.float32)
print(f'siatka: {len(F0)} → {len(I)} trójkątów, {len(P)} wierzchołków')

R = int(__import__('os').environ.get('TEKSTURA', 4096))
ids = np.full((R, R), -1, np.int32)
tuv = UV[I] * [R, R]
tuv[..., 1] = R - tuv[..., 1]  # obraz: y w dół
for t in range(len(I)):
    cv2.fillConvexPoly(ids, np.round(tuv[t] * 16).astype(np.int32), int(t), lineType=cv2.LINE_8, shift=4)
ys, xs = np.nonzero(ids >= 0)
t = ids[ys, xs]
pp = np.stack([xs + 0.5, ys + 0.5], 1)
a_, b_, c_ = tuv[t, 0], tuv[t, 1], tuv[t, 2]
v0, v1, v2 = b_ - a_, c_ - a_, pp - a_
den = v0[:, 0] * v1[:, 1] - v1[:, 0] * v0[:, 1]
den[np.abs(den) < 1e-12] = 1e-12
l1 = (v2[:, 0] * v1[:, 1] - v1[:, 0] * v2[:, 1]) / den
l2 = (v0[:, 0] * v2[:, 1] - v2[:, 0] * v0[:, 1]) / den
bc = np.clip(np.stack([1 - l1 - l2, l1, l2], 1), 0, 1)
bc /= bc.sum(1, keepdims=True)
X = (P[I[t]] * bc[..., None]).sum(1)
# najbliższy trójkąt oryginału: kandydaci po środkach trójkątów, potem rzut na płaszczyznę i współrzędne barycentryczne
T0 = V0[F0]
cen = T0.mean(1)
_, cand = cKDTree(cen).query(X, k=6)
best, bestd, bestb = np.zeros(len(X), np.int64), np.full(len(X), np.inf), np.zeros((len(X), 3))
for k in range(cand.shape[1]):
    f = cand[:, k]
    A0, B0, C0 = T0[f, 0], T0[f, 1], T0[f, 2]
    e0, e1, e2 = B0 - A0, C0 - A0, X - A0
    d00, d01, d11 = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1)
    d20, d21 = (e2 * e0).sum(1), (e2 * e1).sum(1)
    dn = d00 * d11 - d01 * d01
    dn[np.abs(dn) < 1e-20] = 1e-20
    w1 = (d11 * d20 - d01 * d21) / dn
    w2 = (d00 * d21 - d01 * d20) / dn
    bb = np.clip(np.stack([1 - w1 - w2, w1, w2], 1), 0, 1)
    bb /= bb.sum(1, keepdims=True)
    Q = (T0[f] * bb[..., None]).sum(1)
    dd = np.linalg.norm(Q - X, axis=1)
    better = dd < bestd
    best[better], bestd[better], bestb[better] = f[better], dd[better], bb[better]
uvs = (UV0[F0[best]] * bestb[..., None]).sum(1)
th, tw_ = img.shape[:2]
mx = (uvs[:, 0] % 1) * tw_ - 0.5
my = (1 - uvs[:, 1] % 1) * th - 0.5
pad = (-len(mx)) % 4096
mxp = np.r_[mx, np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
myp = np.r_[my, np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
col = np.concatenate([cv2.remap(img, mxp[i:i + 4096], myp[i:i + 4096], cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
                      .reshape(-1, 3) for i in range(0, len(mxp), 4096)])[:len(mx)]
# --- kolory bliżej wzoru (zdjęcia real_*): broda i włosy mniej rude, nos mniej czerwony
glowa_w = np.clip((X[:, 1] - 0.10) / 0.04, 0, 1)  # głowa z brodą (od szyi w górę, łagodne przejście)
glowa_y = glowa_w > 0
hsv = cv2.cvtColor(col.reshape(-1, 1, 3), cv2.COLOR_BGR2HSV).reshape(-1, 3).astype(np.float32)
h, sat, val = hsv[:, 0], hsv[:, 1], hsv[:, 2]
wlos = glowa_y & (val < 175) & (sat > 90) & ((h < 25) | (h > 170))
gw = glowa_w[wlos]
h[wlos] = np.where(h[wlos] > 170, h[wlos] - 180, h[wlos]) + 3 * gw
sat[wlos] *= 1 - 0.2 * gw
head = V0[:, 1] > np.percentile(V0[:, 1], 85)
nos = V0[head][np.argmax(V0[head][:, 2])]
skora = glowa_y & ~wlos & (val > 170) & (np.abs(X[:, 0] - nos[0]) < 0.06) & (np.abs(X[:, 1] - nos[1]) < 0.03) \
    & (np.linalg.norm(X - nos, axis=1) > 0.045)
sk_h, sk_s = np.median(h[skora]), np.median(sat[skora])
w = np.clip(1.4 - np.linalg.norm(X - nos, axis=1) / 0.04, 0, 1) * glowa_y * ~wlos * ((h < 7) | (h > 165))
h[:] = np.where(w > 0, h * (1 - w) + sk_h * w, h)
sat[:] = np.where(w > 0, sat * (1 - w) + sk_s * 0.85 * w, sat)
hsv[:, 0] = np.mod(h, 180)
col = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8).reshape(-1, 1, 3), cv2.COLOR_HSV2BGR).reshape(-1, 3)
print(f'kolory: włosy/broda {wlos.sum()} texeli, nos {np.round(nos, 3)}, skóra H={sk_h:.0f} S={sk_s:.0f}')
out = np.zeros((R, R, 3), np.uint8)
out[ys, xs] = col
known = ids >= 0
for _ in range(24):  # margines wokół wysp UV (bez czarnych szwów przy filtrowaniu)
    grow = cv2.dilate(out, np.ones((3, 3), np.uint8))
    kd = cv2.dilate(known.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    nw = kd & ~known
    out[nw] = grow[nw]
    known = kd
cv2.imwrite(str(HERE / 'pc_tekstura.jpg'), out, [cv2.IMWRITE_JPEG_QUALITY, 90])
print(f'tekstura {R}x{R}: odległość do oryginału mediana {np.median(bestd):.5f}, 99% {np.percentile(bestd, 99):.5f}')

# --- układ szkieletu: ta sama wysokość, środek w X i Z jak siatka hy (przód = +Z)
D = json.loads((HERE / 'hy_dane.json').read_text())
H = np.fromfile(HERE / 'hy_pozycje_oryg.bin', np.float32).reshape(-1, 3)
HK = np.fromfile(HERE / 'hy_kosci.bin', np.uint16).reshape(-1, 4)
HWg = np.fromfile(HERE / 'hy_wagi.bin', np.float32).reshape(-1, 4)
s = (H[:, 1].max() - H[:, 1].min()) / (P[:, 1].max() - P[:, 1].min())
ch, cp = (H.min(0) + H.max(0)) / 2, (P.min(0) + P.max(0)) / 2
A = (P - cp) * s
A[:, 1] += H[:, 1].min() - A[:, 1].min()
A[:, 0] += ch[0]
A[:, 2] += ch[2]

# --- wagi: pełna macierz wierzchołek × kość z siatki hy, najbliższe 8 punktów, potem wygładzenie po siatce
NB = len(D['kosci'])
Wh = np.zeros((len(H), NB), np.float32)
for c in range(4):
    np.add.at(Wh, (np.arange(len(H)), HK[:, c]), HWg[:, c])
dist, idx = cKDTree(H).query(A, k=8)
w = 1 / np.maximum(dist, 1e-3) ** 2
W = (Wh[idx] * w[..., None]).sum(1) / w.sum(1, keepdims=True)
q = np.round(A * 10).astype(np.int64)
_, wid = np.unique(q, axis=0, return_inverse=True)
wid = wid.ravel()
NW = wid.max() + 1
e = wid[np.r_[I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]]
Adj = sparse.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(NW, NW)).tocsr()
Adj.data[:] = 1
L = sparse.diags(1 / np.maximum(np.asarray(Adj.sum(1)).ravel(), 1)) @ Adj
WW = np.zeros((NW, NB))
np.add.at(WW, wid, W)
WW /= np.maximum(np.bincount(wid, minlength=NW), 1)[:, None]
for _ in range(int(__import__('os').environ.get('WYGLADZ', 8))):
    WW = 0.5 * WW + 0.5 * (L @ WW)
W = WW[wid]
top = np.argsort(-W, 1)[:, :4]
tw = np.take_along_axis(W, top, 1)
tw /= tw.sum(1, keepdims=True)

# normalne ważone polem, po zespawaniu (bez szwów cieniowania na szwach UV)
tri = A[I]
fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
NWn = np.zeros((NW, 3))
for a in range(3):
    np.add.at(NWn, wid[I[:, a]], fn)
NWn /= np.maximum(np.linalg.norm(NWn, axis=1, keepdims=True), 1e-9)

A.astype(np.float32).tofile(HERE / 'pc_pozycje.bin')
NWn[wid].astype(np.float32).tofile(HERE / 'pc_normalne.bin')
UV.tofile(HERE / 'pc_uv.bin')
I.astype(np.uint32).tofile(HERE / 'pc_indeksy.bin')
top.astype(np.uint16).tofile(HERE / 'pc_kosci.bin')
tw.astype(np.float32).tofile(HERE / 'pc_wagi.bin')
(HERE / 'pc_dane.json').write_text(json.dumps({'zrodlo': SRC.name, 'skala': s, 'trojkaty': len(I)}))
print('zapisano pc_*.bin, pc_tekstura.jpg')
