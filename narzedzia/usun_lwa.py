"""Usuwa tatuaż z lwem z prawego ramienia figury (współrzędne dobrane do zrodla/figura_gemini.jpg).
Użycie: python3 usun_lwa.py zrodla/figura_gemini.jpg figura_bez_lwa.png"""
import numpy as np, cv2, sys
from PIL import Image
from scipy.sparse import lil_matrix
from scipy.sparse.linalg import spsolve
src, out = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert('RGB')).astype(np.float64)
H, W = im.shape[:2]
x0, y0, x1, y1 = 185, 800, 375, 1140
roi = im[y0:y1, x0:x1].copy()
r, g, b = roi[...,0], roi[...,1], roi[...,2]
h, w = r.shape
yy, xx = np.mgrid[y0:y1, x0:x1]
poly = np.array([(288,832),(332,832),(356,858),(356,962),(334,994),(312,1030),(296,1078),
                 (255,1088),(196,1088),(196,1040),(215,990),(232,930),(258,868)], np.int32)
fA = np.zeros((H, W), np.uint8); cv2.fillPoly(fA, [poly], 1)
fill = fA[y0:y1, x0:x1].astype(bool)
shirt = (xx > 345) & ((r + g + b) / 3 < 70)
sky = ((b - r) > -12) & ((r + g + b) / 3 > 165)
# silhouette: leftmost non-sky pixel per row, robust cubic fit for rows inside the tattoo band
ys, xs = [], []
for i in range(h):
    nz = np.nonzero(~sky[i])[0]
    if len(nz): ys.append(y0 + i); xs.append(x0 + nz[0])
ys = np.array(ys, float); xs = np.array(xs, float)
band = (ys >= 824)
yb, xb = ys[band], xs[band]
keep = np.ones(len(yb), bool)
for _ in range(5):
    c = np.polyfit(yb[keep], xb[keep], 3)
    resd = xb - np.polyval(c, yb)
    keep = np.abs(resd) < max(2.0, 2.5 * np.std(resd[keep]))
xedge = np.polyval(c, np.arange(y0, y1))
print('edge samples', [(int(y), round(float(np.polyval(c, y)),1)) for y in (850, 900, 950, 1000, 1050, 1100)])
alpha = np.zeros((h, w))
for i in range(h):
    if y0 + i < 824: alpha[i] = (~sky[i]).astype(float)
    else:
        alpha[i] = np.clip(xx[i] - xedge[i] + 0.5, 0, 1)
        if y0 + i < 850: alpha[i] = np.minimum(alpha[i], cv2.GaussianBlur((~sky).astype(float), (0,0), 0.7)[i])
fillD = cv2.dilate(fill.astype(np.uint8), np.ones((5,5), np.uint8)).astype(bool)
mask = fillD & (alpha > 0) & ~shirt
clean = (~mask) & (alpha >= 1) & ~shirt & ((r - b) > 40)
print('mask', mask.sum(), 'clean', clean.sum())
# exact Laplace solve on mask; neighbours: clean -> Dirichlet, mask -> unknown, else -> ignored (Neumann)
idx = -np.ones((h, w), int); mi = np.argwhere(mask); idx[mask] = np.arange(len(mi))
n = len(mi); A = lil_matrix((n, n)); rhs = np.zeros((n, 3))
for k, (i, j) in enumerate(mi):
    cnt = 0
    for di, dj in ((1,0),(-1,0),(0,1),(0,-1)):
        a, bb = i + di, j + dj
        if not (0 <= a < h and 0 <= bb < w): continue
        if mask[a, bb]: A[k, idx[a, bb]] = -1; cnt += 1
        elif clean[a, bb]: rhs[k] += roi[a, bb]; cnt += 1
    A[k, k] = max(cnt, 1)
A = A.tocsr()
sol = np.stack([spsolve(A, rhs[:, c]) for c in range(3)], -1)
filled = roi.copy(); filled[mask] = sol
rng = np.random.default_rng(1)
nsd = np.std((roi - cv2.GaussianBlur(roi, (0,0), 1.5))[clean], axis=0)
filled[mask] += (cv2.GaussianBlur(rng.normal(0, 1, roi.shape), (0,0), 0.5) * nsd * 1.3)[mask]
# smooth sky model from clean sky pixels in ROI
sk = sky & ~fillD
sy, sx = np.nonzero(sk)
def D(xv, yv):
    u = (xv - 280) / 100.0; v = (yv - 960) / 150.0
    return np.stack([np.ones_like(u), u, v, u*u, u*v, v*v], -1)
skyc = np.zeros_like(roi)
Df = D(xx.astype(float), yy.astype(float))
for c in range(3):
    co, *_ = np.linalg.lstsq(D(sx + x0.__float__(), sy + y0.__float__()), roi[sy, sx, c], rcond=None)
    skyc[..., c] = Df @ co
skyc += rng.normal(0, 1, roi.shape) * 1.2
comp = filled * alpha[...,None] + skyc * (1 - alpha[...,None])
fm = cv2.GaussianBlur(fillD.astype(np.float64), (0,0), 1.2)
fm = np.where(fillD, np.clip(fm * 2, 0, 1), fm)
new = roi * (1 - fm[...,None]) + comp * fm[...,None]
o = im.copy(); o[y0:y1, x0:x1] = new
Image.fromarray(np.clip(o, 0, 255).astype(np.uint8)).save(out)
