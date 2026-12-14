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

# --- kółko w lewym uchu spłaszczone do małego krążka przy płatku (tunel); kolor daje tekstura
# (kółko przechodzi przez płatek: część przed płatkiem x > 221, część za nim x < 200; płatek ma x ok. 205–220)
# Nowa bryła (2026-12-13 wieczór) ma w uchu gotowy tunel (krążek), nie kółko: KOLKO=1 tylko dla starej bryły.
KOLKO = __import__('os').environ.get('KOLKO', '0') == '1'
elip = (((A[:, 2] - 24) / 27) ** 2 + ((A[:, 1] - 1648) / 31) ** 2 < 1) & KOLKO
kolko = elip & ((A[:, 0] > 221) | ((A[:, 0] > 175) & (A[:, 0] < 200)))
# trójkąty łączące kółko z płatkiem też znikają (inaczej zostaje czarna „kokardka”); dziurę zakrywa krążek tunelu
kolko_tri = np.zeros(len(I), bool)
if kolko.any():
    # kółko dociśnięte do powierzchni płatka (najbliższy wierzchołek płatka): bez dziury i bez wystającej obręczy;
    # tunel to czarny krążek na teksturze, reszta dawnego kółka dostaje kolor skóry
    platek = ~kolko & (np.hypot(A[:, 2] - 24, A[:, 1] - 1648) < 45) & (A[:, 0] > 200) & (A[:, 0] < 222)
    _, jn = cKDTree(A[platek]).query(A[kolko])
    A[kolko] = A[platek][jn] - [1.5, 0, 0]  # tuż pod powierzchnią płatka
    kolko_tri = kolko[I].any(1)
    print(f'kółko w uchu: {kolko.sum()} wierzchołków')


# --- bez słuchawek (decyzja użytkownika): szyja i górna część piersi dociągnięte do siatki hy, z której słuchawki
#     usunął popraw_bryle.py (tylko punkty wystające na zewnątrz – słuchawki leżą na kamizelce); kolor tych miejsc
#     z tekstury modelu hy (hy_tekstura.jpg, wypalona ze zdjęć bez słuchawek)
BEZ_SLUCHAWEK = __import__('os').environ.get('SLUCHAWKI', '0') != '1'
w_sl = np.zeros(len(A))
if BEZ_SLUCHAWEK:
    import trimesh as _tm
    HP = np.fromfile(HERE / 'hy_pozycje.bin', np.float32).reshape(-1, 3)
    HI = np.fromfile(HERE / 'hy_indeksy.bin', np.uint32).reshape(-1, 3)
    HUV = np.fromfile(HERE / 'hy_uv.bin', np.float32).reshape(-1, 2)
    hm = _tm.Trimesh(HP, HI, process=False)
    if __import__('os').environ.get('SLUCHAWKI_METODA', 'profil') == 'hy':
        # stara bryła (postać sprzed 2026-12-13 wieczór): szyja dociągnięta do siatki hy
        gor = np.where(A[:, 2] < 30, 1545, 1460)  # z tyłu pałąk sięga wyżej (nad kołnierz); z przodu broda zostaje
        pas = (A[:, 1] > 1270) & (A[:, 1] < gor) & (np.abs(A[:, 0]) < 235)
        cp_, dist_, fid_ = _tm.proximity.closest_point(hm, A[pas])
        na_zewn = ((A[pas] - cp_) * hm.face_normals[fid_]).sum(1) > 0

        def _g(a, b, v):
            u = np.clip((v - a) / (b - a), 0, 1)
            return u * u * (3 - 2 * u)
        y_, x_ = A[pas, 1], np.abs(A[pas, 0])
        w_ = _g(1270, 1300, y_) * (1 - _g(gor[pas] - 30, gor[pas], y_)) * (1 - _g(205, 235, x_)) * na_zewn * _g(3, 8, dist_)
    else:
        # słuchawki są zrośnięte z szyją i kamizelką (jedna bryła): w każdym przekroju poziomym wokół osi szyi
        # liczony jest „wewnętrzny” profil ciała (najmniejszy promień w danym kierunku, wygładzony), a wszystko,
        # co wystaje dalej (muszle na piersi, obręcze przy brodzie, pałąk na karku), jest na niego rzutowane
        from scipy.ndimage import gaussian_filter, median_filter

        def _g0(a, b, v):
            u = np.clip((v - a) / (b - a), 0, 1)
            return u * u * (3 - 2 * u)
        OS_Z = 40.0
        Y0, Y1, DY, NT = 1262, 1590, 4, 180
        gor = 1530 + 55 * _g0(120, 40, A[:, 2])  # z tyłu pałąk sięga wyżej (na kark), z przodu broda zostaje
        pas = (A[:, 1] > 1268) & (A[:, 1] < gor) & (np.abs(A[:, 0]) < 245)
        ang = np.arctan2(A[:, 0], A[:, 2] - OS_Z)
        rad = np.hypot(A[:, 0], A[:, 2] - OS_Z)
        bins = (np.abs(A[:, 0]) < 245) & (A[:, 1] > Y0) & (A[:, 1] < Y1)
        iy = ((A[bins, 1] - Y0) // DY).astype(int)
        it = (((ang[bins] + np.pi) / (2 * np.pi) * NT).astype(int)) % NT
        ny = (Y1 - Y0) // DY + 1
        prof = np.full((ny, NT), np.inf)
        np.minimum.at(prof, (iy, it), rad[bins])
        for _ in range(40):  # puste komórki: najbliższe sąsiednie
            pusto = ~np.isfinite(prof)
            if not pusto.any():
                break
            pp_ = np.where(pusto, np.inf, prof)
            sasiad = np.min(np.stack([np.roll(pp_, 1, 1), np.roll(pp_, -1, 1), np.roll(pp_, 1, 0), np.roll(pp_, -1, 0)]), 0)
            prof = np.where(pusto & np.isfinite(sasiad), sasiad, prof)
        _pw = np.pad(prof, ((0, 0), (8, 8)), mode='wrap')
        prof = median_filter(_pw, size=(5, 7), mode='nearest')[:, 8:-8]
        prof = np.minimum(prof, gaussian_filter(prof, (2.5, 3), mode=('nearest', 'wrap')) + 2)
        prof = gaussian_filter(prof, (1.5, 2), mode=('nearest', 'wrap'))
        jy = np.clip(((A[pas, 1] - Y0) / DY).astype(int), 0, ny - 1)
        jt = (((ang[pas] + np.pi) / (2 * np.pi) * NT).astype(int)) % NT
        r_cel = prof[jy, jt]
        dist_ = rad[pas] - r_cel
        cp_ = A[pas].copy()
        cp_[:, 0] = np.sin(ang[pas]) * r_cel
        cp_[:, 2] = OS_Z + np.cos(ang[pas]) * r_cel

        def _g(a, b, v):
            u = np.clip((v - a) / (b - a), 0, 1)
            return u * u * (3 - 2 * u)
        y_, x_ = A[pas, 1], np.abs(A[pas, 0])
        w_ = _g(1268, 1285, y_) * (1 - _g(gor[pas] - 20, gor[pas], y_)) * (1 - _g(225, 245, x_)) * _g(3, 9, dist_)
    # wygładzenie wag po siatce (bez ostrych krawędzi)
    w_sl[np.flatnonzero(pas)] = w_
    qq = np.round(A * 10).astype(np.int64)
    _, wid_ = np.unique(qq, axis=0, return_inverse=True)
    wid_ = wid_.ravel()
    e_ = wid_[np.r_[I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]]
    nw_ = wid_.max() + 1
    Adj_ = sparse.coo_matrix((np.ones(len(e_) * 2), (np.r_[e_[:, 0], e_[:, 1]], np.r_[e_[:, 1], e_[:, 0]])),
                             shape=(nw_, nw_)).tocsr()
    Adj_.data[:] = 1
    L_ = sparse.diags(1 / np.maximum(np.asarray(Adj_.sum(1)).ravel(), 1)) @ Adj_
    ww_ = np.zeros(nw_)
    np.maximum.at(ww_, wid_, w_sl)
    for _ in range(3):
        ww_ = np.maximum(ww_, L_ @ ww_)
    for _ in range(4):
        ww_ = 0.5 * ww_ + 0.5 * (L_ @ ww_)
    w_sl = ww_[wid_] * pas
    cel = A.copy()
    cel[pas] = cp_
    A = A + w_sl[:, None] * (cel - A)
    if __import__('os').environ.get('SLUCHAWKI_METODA', 'profil') != 'hy':
        # po rzucie muszle są „zgniecione” na powierzchni (zakładki trójkątów): rozluźnienie siatki w tym miejscu
        # (średnia sąsiadów) i ponowny rzut na profil, kilka razy
        ruch = np.zeros(nw_)
        np.maximum.at(ruch, wid_, w_sl)
        Aw = np.zeros((nw_, 3))
        Aw[wid_] = A
        for _ in range(int(__import__('os').environ.get('ROZLUZNIJ', 40))):
            Aw = Aw + ruch[:, None] * 0.7 * ((L_ @ Aw) - Aw)
            ang_w = np.arctan2(Aw[:, 0], Aw[:, 2] - OS_Z)
            jy_w = np.clip(((Aw[:, 1] - Y0) / DY).astype(int), 0, ny - 1)
            jt_w = (((ang_w + np.pi) / (2 * np.pi) * NT).astype(int)) % NT
            r_w = prof[jy_w, jt_w]
            rr = np.hypot(Aw[:, 0], Aw[:, 2] - OS_Z)
            k_w = np.where(ruch > 0.5, r_w / np.maximum(rr, 1e-6), 1)
            Aw[:, 0] *= k_w
            Aw[:, 2] = OS_Z + (Aw[:, 2] - OS_Z) * k_w
        A = Aw[wid_]
    print(f'słuchawki: {int((w_sl > 0.5).sum())} wierzchołków dociągniętych do szyi/kamizelki')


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
# oczy większe jak na zdjęciach (ok. 1,35×): texele przy oku biorą kolor z punktu bliżej środka oka.
# Środki oczu w jednostkach szkieletu (jak siatka hy), przeliczone na układ tej bryły.
_H = np.fromfile(HERE / 'hy_pozycje_oryg.bin', np.float32).reshape(-1, 3)
_s = (_H[:, 1].max() - _H[:, 1].min()) / (P[:, 1].max() - P[:, 1].min())
_ch, _cp = (_H.min(0) + _H.max(0)) / 2, (P.min(0) + P.max(0)) / 2
def do_bryly(q):
    q = np.array(q, float)
    return np.array([(q[0] - _ch[0]) / _s + _cp[0], (q[1] - _H[:, 1].min()) / _s + P[:, 1].min(), 0])
OKO_POW = float(__import__('os').environ.get('OKO_POW', 1.0))  # przy twarzy ze zdjęcia niepotrzebne
Xs = X.copy()
for ex, ey in ((-90, 1712), (90, 1714)):
    c = do_bryly((ex, ey))
    blisko = (np.abs(X[:, 0] - c[0]) < 60 / _s) & (np.abs(X[:, 1] - c[1]) < 60 / _s)
    c[2] = np.percentile(X[blisko, 2], 90) if blisko.any() else 0
    dxy = np.hypot(X[:, 0] - c[0], (X[:, 1] - c[1]) * 1.25) * _s  # oko szersze niż wyższe
    k = np.where(dxy < 30, OKO_POW, np.where(dxy < 50, 1 + (OKO_POW - 1) * (50 - dxy) / 20, 1))
    front = X[:, 2] > c[2] - 40 / _s
    k = np.where(front, k, 1)
    Xs[:, :2] = np.where((k > 1)[:, None], c[:2] + (X[:, :2] - c[:2]) / k[:, None], Xs[:, :2])
# najbliższy trójkąt oryginału: kandydaci po środkach trójkątów, potem rzut na płaszczyznę i współrzędne barycentryczne
T0 = V0[F0]
cen = T0.mean(1)
_, cand = cKDTree(cen).query(Xs, k=6)
best, bestd, bestb = np.zeros(len(X), np.int64), np.full(len(X), np.inf), np.zeros((len(X), 3))
for k in range(cand.shape[1]):
    f = cand[:, k]
    A0, B0, C0 = T0[f, 0], T0[f, 1], T0[f, 2]
    e0, e1, e2 = B0 - A0, C0 - A0, Xs - A0
    d00, d01, d11 = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1)
    d20, d21 = (e2 * e0).sum(1), (e2 * e1).sum(1)
    dn = d00 * d11 - d01 * d01
    dn[np.abs(dn) < 1e-20] = 1e-20
    w1 = (d11 * d20 - d01 * d21) / dn
    w2 = (d00 * d21 - d01 * d20) / dn
    bb = np.clip(np.stack([1 - w1 - w2, w1, w2], 1), 0, 1)
    bb /= bb.sum(1, keepdims=True)
    Q = (T0[f] * bb[..., None]).sum(1)
    dd = np.linalg.norm(Q - Xs, axis=1)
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
# --- twarz ze zdjęcia wzoru (real_przod): rzut z przodu, dopasowany punktami (oczy, brwi, nos, usta, broda),
#     z miękkim brzegiem; reszta głowy zostaje z tekstury modelu. Punkty: (x, y) w jednostkach szkieletu → piksel zdjęcia.
TWARZ = [((-97, 1712), (785, 470)), ((92, 1712), (965, 470)), ((-100, 1765), (790, 420)), ((100, 1765), (960, 420)),
         ((0, 1630), (875, 545)), ((0, 1595), (875, 580)), ((0, 1560), (875, 635)), ((-75, 1555), (790, 625)),
         ((80, 1555), (960, 625)), ((0, 1445), (875, 790)), ((-210, 1700), (657, 470)), ((215, 1700), (1090, 470)),
         ((0, 1850), (875, 320)), ((-150, 1830), (720, 340)), ((150, 1830), (1030, 340)),
         ((-170, 1500), (700, 730)), ((170, 1500), (1050, 730)), ((-55, 1610), (815, 560)), ((55, 1610), (935, 560))]
# Boki głowy: (z, y) w jednostkach szkieletu → piksel zdjęcia real_lewy / real_prawy (ucho, oko, nos, usta, broda, brew).
BOK = [((-15, 1705), (965, 505), (785, 515)), ((-20, 1775), (965, 440), (785, 440)), ((20, 1650), (933, 565), (810, 590)),
       ((250, 1715), (695, 475), (1050, 480)), ((357, 1625), (595, 565), (1155, 565)), ((290, 1570), (680, 640), (1065, 640)),
       ((290, 1450), (640, 760), (1100, 760)), ((300, 1780), (630, 415), (1130, 430))]
if __import__('os').environ.get('TWARZ', '1') == '1':
    from scipy.interpolate import RBFInterpolator
    tri_n = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    tri_n /= np.maximum(np.linalg.norm(tri_n, axis=1, keepdims=True), 1e-12)
    # gładkie normalne wierzchołków (bez schodków na granicach trójkątów)
    vn = np.zeros_like(P)
    for a_i in range(3):
        np.add.at(vn, I[:, a_i], tri_n)
    qv = np.round(P * 1e5).astype(np.int64)
    _, wv = np.unique(qv, axis=0, return_inverse=True)
    wv = wv.ravel()
    acc = np.zeros((wv.max() + 1, 3))
    np.add.at(acc, wv, vn)
    vn = acc[wv]
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
    nrm = (vn[I[t]] * bc[..., None]).sum(1)
    xs_h = (X[:, 0] - _cp[0]) * _s + _ch[0]
    ys_h = (X[:, 1] - P[:, 1].min()) * _s + _H[:, 1].min()
    zs_h = (X[:, 2] - _cp[2]) * _s + _ch[2]

    def gladko(a, b, v):
        u = np.clip((v - a) / (b - a), 0, 1)
        return u * u * (3 - 2 * u)

    def probka(nazwa, pts):
        foto = cv2.imread(str(HERE.parent / 'zrodla' / 'widoki' / nazwa))
        pts = pts.astype(np.float32)
        pad = (-len(pts)) % 4096
        fx = np.r_[pts[:, 0], np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
        fy = np.r_[pts[:, 1], np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
        return np.concatenate([cv2.remap(foto, fx[i:i + 4096], fy[i:i + 4096], cv2.INTER_LINEAR,
                                         borderMode=cv2.BORDER_REPLICATE).reshape(-1, 3)
                               for i in range(0, len(fx), 4096)])[:len(pts)].astype(np.float32)

    obszar = gladko(1440, 1475, ys_h) * (1 - gladko(1820, 1885, ys_h))
    gora = gladko(1790, 1820, ys_h)  # nad brwiami zdjęcie ma już włosy na skroniach: węższy pas
    w_f = gladko(0.3, 0.7, nrm[:, 2]) * (1 - gladko(150 - 40 * gora, 195 - 50 * gora, np.abs(xs_h)))
    w_l = gladko(0.55, 0.9, nrm[:, 0]) * gladko(-60, -20, zs_h)
    w_r = gladko(0.55, 0.9, -nrm[:, 0]) * gladko(-60, -20, zs_h)
    # brwi z boku: zdjęcie boczne kładło drugą brew na skroni – nad oczami boki tylko z tyłu twarzy
    bok_brwi = 1 - gladko(1735, 1755, ys_h) * gladko(170, 220, zs_h)
    w_l *= bok_brwi
    w_r *= bok_brwi
    suma = w_f + w_l + w_r
    wt = np.clip(suma, 0, 1) * obszar
    # miejsca po słuchawkach bez zdjęcia twarzy (na zdjęciu z przodu słuchawki wiszą na szyi)
    wt *= 1 - np.clip((w_sl[I[t]] * bc).sum(1) * 1.6, 0, 1)
    sel = wt > 0.001
    fc = np.zeros((sel.sum(), 3), np.float32)
    src = np.array([do_bryly(a)[:2] for a, _ in TWARZ])
    tps = RBFInterpolator(src, np.array([b for _, b in TWARZ], float), kernel='thin_plate_spline', smoothing=0.5)
    fc += w_f[sel, None] * probka('real_przod.jpg', tps(X[sel][:, :2]))
    zy = np.array([(z, y) for (z, y), _, _ in BOK], float)
    q = np.stack([zs_h[sel], ys_h[sel]], 1)
    for k_, nazwa, ww in ((1, 'real_lewy.jpg', w_l), (2, 'real_prawy.jpg', w_r)):
        tp = RBFInterpolator(zy, np.array([r[k_] for r in BOK], float), kernel='thin_plate_spline', smoothing=0.5)
        m_ = ww[sel] > 0.001
        part = np.zeros((sel.sum(), 3), np.float32)
        part[m_] = probka(nazwa, tp(q[m_]))
        fc += ww[sel, None] * part
    fc /= np.maximum(suma[sel], 1e-6)[:, None]
    # jasność i barwa zdjęć dopasowane do tekstury w pasie przejścia (bez widocznej granicy)
    ring = (wt[sel] > 0.05) & (wt[sel] < 0.6)
    gain = col[sel][ring].astype(np.float32).mean(0) / np.maximum(fc[ring].mean(0), 1)
    fc = np.clip(fc * (1 + (gain - 1) * 0.7), 0, 255)
    ws = wt[sel][:, None]
    col = col.copy()
    col[sel] = np.clip(col[sel] * (1 - ws) + fc * ws, 0, 255).astype(np.uint8)
    print(f'głowa ze zdjęć: {sel.sum()} texeli, korekta barwy {np.round(gain, 2)}')
    # tatuaż na lewym ramieniu (niedźwiedź i wojownik) ze zdjęcia real_lewy: rzut z boku, punkty: bark, krawędzie
    # ramienia, łokieć, zegarek. (z, y) w jednostkach szkieletu → piksel zdjęcia.
    RAMIE = [((-46, 1404), (1033, 801)), ((-183, 1267), (1118, 936)), ((83, 1292), (892, 889)), ((29, 1083), (933, 1148)),
             ((-175, 1158), (1092, 1113)), ((-154, 1050), (1086, 1184)), ((71, 883), (945, 1348)),
             ((-37, 900), (1021, 1325))]
    w_a = gladko(225, 245, xs_h) * gladko(0.0, 0.35, nrm[:, 0]) * gladko(1000, 1060, ys_h) * (1 - gladko(1400, 1440, ys_h))
    sa = w_a > 0.01
    if sa.any():
        tpa = RBFInterpolator(np.array([a for a, _ in RAMIE], float), np.array([b for _, b in RAMIE], float),
                              kernel='thin_plate_spline', smoothing=1.0)
        fa = probka('real_lewy.jpg', tpa(np.stack([zs_h[sa], ys_h[sa]], 1)))
        # tylko skóra i tusz (nie czarna kamizelka za ramieniem na zdjęciu): bardzo ciemne piksele odrzucone
        jasn = fa.mean(1)
        wa = w_a[sa] * gladko(25, 45, jasn)
        ring_a = (w_a[sa] > 0.2) & (jasn > 120)
        g_a = col[sa][ring_a].astype(np.float32).mean(0) / np.maximum(fa[ring_a].mean(0), 1) if ring_a.any() else 1
        fa = np.clip(fa * (1 + (g_a - 1) * 0.8), 0, 255)
        col = col.copy()
        col[sa] = np.clip(col[sa] * (1 - wa[:, None]) + fa * wa[:, None], 0, 255).astype(np.uint8)
        print(f'tatuaż: {sa.sum()} texeli, korekta barwy {np.round(g_a, 2)}')
    # czarny tunel w lewym uchu (jak na zdjęciach) zamiast kółka: czarny krążek na płatku ucha
    # (z, y) środka i promień, lewe ucho = +X; stara bryła: TUNEL=24,1648,10 TUNEL_X=190
    TUNEL = [float(v) for v in __import__('os').environ.get('TUNEL', '34,1643,11').split(',')]
    TUNEL_X = float(__import__('os').environ.get('TUNEL_X', 230))
    d_t = np.hypot(zs_h - TUNEL[0], ys_h - TUNEL[1])
    w_t = (1 - gladko(TUNEL[2] - 1, TUNEL[2] + 1, d_t)) * gladko(TUNEL_X, TUNEL_X + 6, xs_h)
    # dawne kółko poza krążkiem: kolor skóry płatka (mediana sąsiednich texeli)
    st = kolko_tri[t]
    ok_s = (d_t < 30) & (d_t > 14) & ~kolko_tri[t] & (xs_h > 195)
    if st.any() and ok_s.any():
        col = col.copy()
        col[st] = np.median(col[ok_s], 0).astype(np.uint8)
    col = np.clip(col * (1 - w_t[:, None]) + np.array([18, 18, 20]) * w_t[:, None], 0, 255).astype(np.uint8)
    # broda gęsta jak na zdjęciach: od kącików ust przez policzki do baków przed uszami, z wąsami i pod żuchwą;
    # kolor brody ze zdjęcia, włoski jako szum wydłużony w pionie (usta zostają)
    if float(__import__('os').environ.get('BRODA', 1.0)) > 0:
        from scipy.ndimage import map_coordinates
        ax_ = np.abs(xs_h)
        gora_b = np.interp(ax_, [0, 35, 60, 85, 130, 175, 200, 240], [1603, 1598, 1580, 1572, 1612, 1665, 1725, 1725])
        boki = np.where(ax_ > 185, gladko(58, 78, zs_h), gladko(30, 55, zs_h))  # tylko przed uchem (bez płatka)
        w_b = (1 - gladko(gora_b - 12, gora_b + 4, ys_h)) * gladko(1360, 1400, ys_h) * boki * (1 - gladko(225, 245, ax_))
        # z przodu pod żuchwą broda schodzi niżej (szyja pod podbródkiem)
        usta = (ax_ < 72) & (ys_h > 1520) & (ys_h < 1567) & (nrm[:, 2] > 0.3)  # usta na bryle: 1525–1565
        hs_ = cv2.cvtColor(col.reshape(-1, 1, 3), cv2.COLOR_BGR2HSV).reshape(-1, 3).astype(np.float32)
        warga = usta & (((hs_[:, 0] < 9) | (hs_[:, 0] > 168)) & (hs_[:, 2] > 95) | (ys_h > 1532) & (ys_h < 1563) & (ax_ < 58))
        w_b = w_b * (1 - warga)
        # szum włosków: siatka losowa 3D, wydłużona w pionie i lekko skośna
        rng = np.random.default_rng(7)
        siatka = rng.random((400, 100, 400)).astype(np.float32)
        q = np.stack([(xs_h + 300) / 1.4, (ys_h - 1300) / 5.0, (zs_h + 300) / 1.4], 0)
        sz = w_b > 0.01
        n1 = map_coordinates(siatka, q[:, sz], order=1, mode='wrap')
        n2 = map_coordinates(siatka, q[:, sz] * np.array([[0.45], [0.4], [0.45]]), order=1, mode='wrap')
        szum = 0.65 * n1 + 0.35 * n2 - 0.5
        BAZA = np.array([54, 70, 96], np.float32)
        # pod podbródkiem i przy żuchwie ciemniej (cień), na policzkach jaśniej
        jasn = 1 + 0.10 * gladko(1450, 1560, ys_h[sz]) - 0.12 * gladko(0.0, -0.5, nrm[sz, 1])
        broda_c = BAZA * jasn[:, None] * (1 + 1.3 * szum)[:, None] + np.clip(szum - 0.2, 0, 1)[:, None] * 120  # jaśniejsze końcówki
        # przy górnej granicy (policzki) rzadsza: miesza się ze skórą przez szum
        rzadka = gladko(gora_b[sz] - 45, gora_b[sz] - 5, ys_h[sz]) * gladko(80, 110, ax_[sz])  # wąsy pełne
        wb = w_b[sz] * np.clip(1 - rzadka * (0.7 - szum * 1.5), 0, 1)
        col = col.copy()
        col[sz] = np.clip(col[sz] * (1 - wb[:, None]) + broda_c * wb[:, None], 0, 255).astype(np.uint8)
        print(f'broda (kolor): {int((w_b > 0.5).sum())} texeli')
if BEZ_SLUCHAWEK and (w_sl > 0).any():
    # kolor miejsc po słuchawkach z tekstury modelu hy (wypalonej ze zdjęć bez słuchawek): kołnierz, kark, kamizelka
    w_tx = (w_sl[I[t]] * bc).sum(1)
    sel_s = w_tx > 0.01
    XA = (A[I[t[sel_s]]] * bc[sel_s][..., None]).sum(1)
SL_PROFIL = __import__('os').environ.get('SLUCHAWKI_METODA', 'profil') != 'hy'
if BEZ_SLUCHAWEK and (w_sl > 0).any() and SL_PROFIL:
    # kolor miejsc po słuchawkach jak na zdjęciach bez słuchawek: dół to czarny kołnierz koszuli/kamizelki,
    # wyżej kolor z pasa tuż nad miejscem po słuchawkach w tym samym kierunku (kark, skóra szyi, broda z przodu)
    XT = (A[I[t]] * bc[..., None]).sum(1)
    from scipy.ndimage import gaussian_filter1d
    NTc = 72
    th_tf = ((np.arctan2(XT[:, 0], XT[:, 2] - OS_Z) + np.pi) / (2 * np.pi) * NTc) % NTc
    th_t = th_tf.astype(int) % NTc
    th_v = (((np.arctan2(A[:, 0], A[:, 2] - OS_Z) + np.pi) / (2 * np.pi) * NTc).astype(int)) % NTc
    mv = w_sl > 0.5
    y_lo = np.full(NTc, np.nan)
    y_hi = np.full(NTc, np.nan)
    for k_ in range(NTc):
        q_ = A[mv & (th_v == k_), 1]
        if len(q_) > 5:
            y_lo[k_], y_hi[k_] = np.percentile(q_, 3), np.percentile(q_, 97)
    ok_ = ~np.isnan(y_lo)
    xx_ = np.arange(NTc)
    y_lo = gaussian_filter1d(np.interp(xx_, xx_[ok_], y_lo[ok_], period=NTc), 2.5, mode='wrap')
    y_hi = gaussian_filter1d(np.interp(xx_, xx_[ok_], y_hi[ok_], period=NTc), 2.5, mode='wrap')
    # górna granica pasa do kolorowania: na bokach i z tyłu goła szyja sięga wyżej niż słuchawki (do żuchwy i karku)
    kat_c = (xx_ + 0.5) / NTc * 2 * np.pi - np.pi  # 0 = przód
    y_hi = np.maximum(y_hi, gaussian_filter1d(1545 - 90 * np.maximum(np.cos(kat_c), 0) ** 2, 2, mode='wrap'))
    gora_c = np.full((NTc, 3), np.nan, np.float32)
    nieruch = w_tx < 0.02
    hsv_all = cv2.cvtColor(col.reshape(-1, 1, 3), cv2.COLOR_BGR2HSV).reshape(-1, 3)
    jasne = hsv_all[:, 2] > 70
    for k_ in range(NTc):
        q_ = nieruch & jasne & (th_t == k_) & (XT[:, 1] > y_hi[k_]) & (XT[:, 1] < y_hi[k_] + 30)
        if q_.sum() > 20:
            gora_c[k_] = np.median(col[q_], 0)
    # z przodu (pod brodą) broda schodzi do kołnierza jak na zdjęciach: kolor brody spod podbródka
    broda = nieruch & jasne & wlos & (XT[:, 1] > 1440) & (XT[:, 1] < 1500) & (np.abs(XT[:, 0]) < 70) & (XT[:, 2] > 150)
    kol_brody = np.median(col[broda], 0) if broda.sum() > 50 else None
    ok_ = ~np.isnan(gora_c[:, 0])
    for c_ in range(3):
        gora_c[:, c_] = np.interp(xx_, xx_[ok_], gora_c[ok_, c_], period=NTc)
    if kol_brody is not None:
        kat = (xx_ + 0.5) / NTc * 2 * np.pi - np.pi  # 0 = przód
        wb = np.clip((np.cos(kat) - 0.55) / 0.3, 0, 1)[:, None]
        gora_c = gora_c * (1 - wb) + kol_brody * wb
    gora_c = gaussian_filter1d(gora_c, 1.5, axis=0, mode='wrap')
    print(f'po słuchawkach: kolor brody {kol_brody}'); print('y_lo', np.round(y_lo[::4])); print('y_hi', np.round(y_hi[::4]))

    def po_kacie(tab, f):  # liniowo między środkami przedziałów kąta
        f0 = np.floor(f - 0.5).astype(int)
        a_ = (f - 0.5 - f0)
        a_ = a_[:, None] if tab.ndim == 2 else a_
        return tab[f0 % NTc] * (1 - a_) + tab[(f0 + 1) % NTc] * a_
    vest = nieruch & (XT[:, 1] > 1150) & (XT[:, 1] < 1260) & (np.abs(XT[:, 0]) < 150)
    vh = hsv_all[vest]
    czarny = np.median(col[vest][vh[:, 2] < 80], 0).astype(np.float32)
    # cały pas szyi (także goła skóra, która była pod muszlami i pałąkiem) dostaje kołnierz i kolor karku/brody
    # jak na zdjęciach bez słuchawek; tylko powierzchnia przy profilu (bez ramion i barków)
    ylo_a, yhi_a = po_kacie(y_lo, th_tf), po_kacie(y_hi, th_tf)
    u_a = (XT[:, 1] - ylo_a) / np.maximum(yhi_a - ylo_a, 1)
    ang_a = np.arctan2(XT[:, 0], XT[:, 2] - OS_Z)
    jy_a = np.clip(((XT[:, 1] - Y0) / DY).astype(int), 0, ny - 1)
    jt_a = (((ang_a + np.pi) / (2 * np.pi) * NT).astype(int)) % NT
    przy = np.hypot(XT[:, 0], XT[:, 2] - OS_Z) - prof[jy_a, jt_a]
    pas_s = (u_a > 0.0) * (1 - gladko(0.92, 1.0, u_a)) * (1 - gladko(4, 10, przy)) * (1 - gladko(170, 200, np.abs(XT[:, 0])))
    w_tx = np.maximum(w_tx, pas_s * 0.7)
    # resztki pałąka leżące płasko na szyi (nie wystają, więc nie zostały przesunięte): ciemne, szare texele
    # w górnej części pasa po słuchawkach dostają kolor karku/brody
    u_all = (XT[:, 1] - po_kacie(y_lo, th_tf)) / np.maximum(po_kacie(y_hi, th_tf) - po_kacie(y_lo, th_tf), 1)
    resztki = (u_all > 0.5) & (u_all < 1.25) & (hsv_all[:, 2] < 95) & (hsv_all[:, 1] < 90) & (np.abs(XT[:, 0]) < 240)
    w_tx = np.maximum(w_tx, resztki * 1.0)
    sel_s = w_tx > 0.01
    ys_ = XT[sel_s, 1]
    tf = th_tf[sel_s]
    ylo_t, yhi_t = po_kacie(y_lo, tf), po_kacie(y_hi, tf)
    u_ = (ys_ - ylo_t) / np.maximum(yhi_t - ylo_t, 1)
    KOL = float(__import__('os').environ.get('KOLNIERZ', 0.62))  # wysokość kołnierza (część pasa po słuchawkach)
    f_ = gladko(KOL - 0.04, KOL + 0.04, u_)[:, None]
    kol = czarny * (1 - f_) + po_kacie(gora_c, tf) * f_
    # krawędź kołnierza lekko przyciemniona, kołnierz z delikatnym połyskiem ku górze
    kol *= (1 - 0.25 * np.exp(-((u_ - KOL) / 0.03) ** 2))[:, None]
    kol = np.where(f_ < 0.5, kol * (0.85 + 0.3 * np.clip(u_ / KOL, 0, 1))[:, None], kol)
    wq = np.clip(w_tx[sel_s] * 1.6, 0, 1)[:, None]
    col = col.copy()
    col[sel_s] = np.clip(col[sel_s] * (1 - wq) + kol * wq, 0, 255).astype(np.uint8)
    print(f'słuchawki: {sel_s.sum()} texeli z sąsiedztwa')
elif BEZ_SLUCHAWEK and (w_sl > 0).any():
    cps = np.zeros_like(XA)
    fids = np.zeros(len(XA), np.int64)
    for i0 in range(0, len(XA), 20000):  # partiami: closest_point zużywa dużo pamięci
        cps[i0:i0 + 20000], _, fids[i0:i0 + 20000] = _tm.proximity.closest_point(hm, XA[i0:i0 + 20000])
    bcs = np.clip(_tm.triangles.points_to_barycentric(HP[HI[fids]], cps), 0, 1)
    uvh = (HUV[HI[fids]] * (bcs / bcs.sum(1, keepdims=True))[..., None]).sum(1)
    ht = cv2.imread(str(HERE / 'hy_tekstura.jpg'))
    hx = (uvh[:, 0] * ht.shape[1] - 0.5).astype(np.float32)
    hy_ = (uvh[:, 1] * ht.shape[0] - 0.5).astype(np.float32)  # UV hy: v w dół obrazu (bez odwracania)
    pad = (-len(hx)) % 4096
    hxp = np.r_[hx, np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
    hyp = np.r_[hy_, np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
    hc = np.concatenate([cv2.remap(ht, hxp[i:i + 4096], hyp[i:i + 4096], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
                         .reshape(-1, 3) for i in range(0, len(hxp), 4096)])[:len(hx)].astype(np.float32)
    # z przodu, z tyłu i z boków lepiej wyglądają zdjęcia styl_* (bez słuchawek) rzucone wprost na bryłę;
    # tekstura hy zostaje tam, gdzie zdjęcia patrzą pod ostrym kątem
    REG = json.loads((HERE / 'bryly.json').read_text())['reg']
    tn = np.cross(A[I[:, 1]] - A[I[:, 0]], A[I[:, 2]] - A[I[:, 0]])
    tn /= np.maximum(np.linalg.norm(tn, axis=1, keepdims=True), 1e-12)
    ns = tn[t[sel_s]]
    acc_c = np.zeros_like(hc)
    acc_w = np.zeros(len(hc))
    for k_, os_, zn, nidx, nzn in (('przod', 0, 1, 2, 1), ('tyl', 0, -1, 2, -1), ('lewy', 2, -1, 0, 1), ('prawy', 2, 1, 0, -1)):
        R_ = REG[k_]
        foto = cv2.imread(str(HERE.parent / 'zrodla' / 'widoki' / f'styl_{k_}.jpg'))
        fx_ = (R_['c'] + XA[:, os_] * zn * R_['s']).astype(np.float32)
        fy_ = (R_['bot'] - XA[:, 1] * R_['s']).astype(np.float32)
        pad = (-len(fx_)) % 4096
        a1 = np.r_[fx_, np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
        a2 = np.r_[fy_, np.zeros(pad)].astype(np.float32).reshape(-1, 4096)
        c_ = np.concatenate([cv2.remap(foto, a1[i:i + 4096], a2[i:i + 4096], cv2.INTER_LINEAR,
                                       borderMode=cv2.BORDER_REPLICATE).reshape(-1, 3)
                             for i in range(0, len(a1), 4096)])[:len(fx_)].astype(np.float32)
        wv = np.clip(ns[:, nidx] * nzn, 0, 1) ** 4
        acc_c += c_ * wv[:, None]
        acc_w += wv
    fot = acc_w > 0.05
    hc[fot] = acc_c[fot] / acc_w[fot, None] * np.clip(acc_w[fot] / 0.3, 0, 1)[:, None] \
        + hc[fot] * (1 - np.clip(acc_w[fot] / 0.3, 0, 1))[:, None]
    ww = np.clip(w_tx[sel_s] * 1.6, 0, 1)[:, None]
    col = col.copy()
    col[sel_s] = np.clip(col[sel_s] * (1 - ww) + hc * ww, 0, 255).astype(np.uint8)
    # kołnierz i kamizelka są z czarnej skóry: jasne smugi z rzutu przygaszone (skóra karku z tyłu zostaje)
    hsv_c = cv2.cvtColor(col[sel_s].reshape(-1, 1, 3), cv2.COLOR_BGR2HSV).reshape(-1, 3).astype(np.float32)
    ciem = (w_tx[sel_s] > 0.2) & (hsv_c[:, 1] < 110)
    hsv_c[ciem, 2] = np.minimum(hsv_c[ciem, 2], 38 + 0.15 * hsv_c[ciem, 2])
    col[sel_s] = cv2.cvtColor(hsv_c.astype(np.uint8).reshape(-1, 1, 3), cv2.COLOR_HSV2BGR).reshape(-1, 3)
    czern = hc.mean(0).round()
    print(f'słuchawki: {sel_s.sum()} texeli z tekstury hy (średnio {czern})')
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

# --- broda dłuższa i pełniejsza jak na zdjęciach: wierzchołki brody (brązowe texele w dolnej części głowy, maska
#     wygładzona po siatce) wypchnięte na zewnątrz, pod brodą dodatkowo w dół i do przodu. Wagi kości liczone
#     wcześniej (broda zostaje na kości głowy).
BRODA = float(__import__('os').environ.get('BRODA', 1.0))
if BRODA > 0:
    uvp = np.stack([UV[:, 0] * (R - 1), (1 - UV[:, 1]) * (R - 1)], 1).astype(np.float32)
    pad_ = (-len(uvp)) % 4096
    bx_ = np.r_[uvp[:, 0], np.zeros(pad_)].astype(np.float32).reshape(-1, 4096)
    by_ = np.r_[uvp[:, 1], np.zeros(pad_)].astype(np.float32).reshape(-1, 4096)
    kol_v = np.concatenate([cv2.remap(cv2.GaussianBlur(out, (0, 0), 6), bx_[i:i + 4096], by_[i:i + 4096], cv2.INTER_LINEAR)
                            .reshape(-1, 3) for i in range(0, len(bx_), 4096)])[:len(uvp)]
    hv_ = cv2.cvtColor(kol_v.reshape(-1, 1, 3), cv2.COLOR_BGR2HSV).reshape(-1, 3).astype(np.float32)
    brazowy = (hv_[:, 0] >= 5) & (hv_[:, 0] <= 22) & (hv_[:, 1] > 70) & (hv_[:, 2] < 150) & (hv_[:, 2] > 35)
    # tylko dolna część twarzy, od uszu do przodu (bez włosów na głowie i karku)
    rejon = (A[:, 1] > 1380) & (A[:, 1] < 1690) & (A[:, 2] > 20) & (np.abs(A[:, 0]) < 235)
    mb = np.zeros(NW)
    np.maximum.at(mb, wid, (brazowy & rejon).astype(float))
    for _ in range(6):
        mb = 0.5 * mb + 0.5 * (L @ mb)
    mb = np.clip((mb - 0.25) / 0.4, 0, 1)
    for _ in range(4):
        mb = 0.5 * mb + 0.5 * (L @ mb)
    rejon_w = np.zeros(NW)
    np.maximum.at(rejon_w, wid, rejon.astype(float))
    mb *= rejon_w
    tri_b = A[I]
    fn_b = np.cross(tri_b[:, 1] - tri_b[:, 0], tri_b[:, 2] - tri_b[:, 0])
    nb_ = np.zeros((NW, 3))
    for a in range(3):
        np.add.at(nb_, wid[I[:, a]], fn_b)
    nb_ /= np.maximum(np.linalg.norm(nb_, axis=1, keepdims=True), 1e-9)
    Aw_b = np.zeros((NW, 3))
    Aw_b[wid] = A

    def _gb(a, b, v):
        u = np.clip((v - a) / (b - a), 0, 1)
        return u * u * (3 - 2 * u)
    yb = Aw_b[:, 1]
    grub = BRODA * (9 + 16 * _gb(1600, 1470, yb))  # grubość: przy policzkach cienka, przy podbródku gruba
    dol = BRODA * 38 * _gb(1530, 1440, yb) * _gb(0.0, 0.5, nb_[:, 2] - nb_[:, 1] * 0.3)  # podbródek dłuższy
    przes = nb_ * grub[:, None] + np.array([0, -1.0, 0.35]) * dol[:, None]
    przes *= mb[:, None]
    for _ in range(6):
        przes = 0.5 * przes + 0.5 * (L @ przes)
    A = A + przes[wid]
    print(f'broda: {int((mb > 0.5).sum())} wierzchołków, wysunięcie maks. {np.linalg.norm(przes, axis=1).max():.0f}')

# normalne ważone polem, po zespawaniu (bez szwów cieniowania na szwach UV)
tri = A[I]
fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
NWn = np.zeros((NW, 3))
for a in range(3):
    np.add.at(NWn, wid[I[:, a]], fn)
NWn /= np.maximum(np.linalg.norm(NWn, axis=1, keepdims=True), 1e-9)

if BEZ_SLUCHAWEK and SL_PROFIL and (w_sl > 0).any():
    # w miejscu po słuchawkach normalne z kształtu profilu (poziomo od osi szyi), bez plam z zakładek trójkątów
    wn_ = np.zeros(NW)
    np.maximum.at(wn_, wid, w_sl)
    Aw_ = np.zeros((NW, 3))
    Aw_[wid] = A
    radial = np.stack([Aw_[:, 0], np.zeros(NW), Aw_[:, 2] - OS_Z], 1)
    radial /= np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-9)
    NWn = NWn * (1 - wn_[:, None]) + radial * wn_[:, None]
    NWn /= np.maximum(np.linalg.norm(NWn, axis=1, keepdims=True), 1e-9)
A.astype(np.float32).tofile(HERE / 'pc_pozycje.bin')
NWn[wid].astype(np.float32).tofile(HERE / 'pc_normalne.bin')
UV.tofile(HERE / 'pc_uv.bin')
I.astype(np.uint32).tofile(HERE / 'pc_indeksy.bin')
top.astype(np.uint16).tofile(HERE / 'pc_kosci.bin')
tw.astype(np.float32).tofile(HERE / 'pc_wagi.bin')
(HERE / 'pc_dane.json').write_text(json.dumps({'zrodlo': SRC.name, 'skala': s, 'trojkaty': len(I)}))
print('zapisano pc_*.bin, pc_tekstura.jpg')
