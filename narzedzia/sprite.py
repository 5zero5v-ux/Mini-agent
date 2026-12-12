"""Cut the figure out of the sky background and split into body + two legs.
Użycie: python3 sprite.py figura.png ../assets 520"""
import numpy as np, cv2, sys, json, os
from PIL import Image
figp, outd = sys.argv[1], sys.argv[2]
TH = int(sys.argv[3]) if len(sys.argv) > 3 else 520
os.makedirs(outd, exist_ok=True)
F = np.asarray(Image.open(figp).convert('RGB'))
f = F.astype(np.int32)
r, g, b = f[...,0], f[...,1], f[...,2]
H, W = r.shape
skylike = (((b - r) > -14) & (f.mean(-1) > 150)).astype(np.uint8)
# flood fill background from the border through sky-like pixels
bg = np.zeros((H + 2, W + 2), np.uint8)
work = skylike.copy() * 255
seeds = [(x, 0) for x in range(0, W, 25)] + [(x, H - 1) for x in range(0, W, 25)] + \
        [(0, y) for y in range(0, H, 25)] + [(W - 1, y) for y in range(0, H, 25)]
for (x, y) in seeds:
    if work[y, x] == 255:
        cv2.floodFill(work, bg, (x, y), 128)
fg = (work != 128).astype(np.uint8)
# keep the largest component (the figure) and fill tiny holes
n, lab, st, _ = cv2.connectedComponentsWithStats(fg, 8)
big = 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])
fg = (lab == big).astype(np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
core = cv2.erode(fg, np.ones((3, 3), np.uint8), iterations=1)
alpha = cv2.GaussianBlur(core.astype(np.float32), (0, 0), 1.0)
# decontaminate edge colours: propagate interior colours outward
inner = cv2.erode(fg, np.ones((3, 3), np.uint8), iterations=2)
ring = ((alpha > 0.001) & (inner == 0)).astype(np.uint8) * 255
col = cv2.inpaint(F, ring, 3, cv2.INPAINT_TELEA)
ys, xs = np.nonzero(alpha > 0.02)
x0, x1, y0, y1 = xs.min() - 4, xs.max() + 5, ys.min() - 4, ys.max() + 5
# --- part geometry in source pixels
CROTCH_X = 562         # vertical split between legs
CUT_Y = 1372           # legs start here
OVER_Y = 1432          # body keeps jeans down to here (feathered) so the leg tops hide behind it
PIV_L = (466, 1385); PIV_R = (676, 1385)
yy, xx = np.mgrid[0:H, 0:W]
body_a = alpha.copy()
feather = np.clip((OVER_Y - yy) / (OVER_Y - CUT_Y - 20), 0, 1)       # 1 above, fades to 0 at OVER_Y
legzone = (yy >= CUT_Y) & (((xx > 330) & (xx < 820)) | (yy > 1500))  # hands end above y=1500
body_a = np.where(legzone, alpha * feather, alpha)
leg_a = np.where(legzone, alpha, 0)
legL_a = leg_a * (xx < CROTCH_X); legR_a = leg_a * (xx >= CROTCH_X)
s = TH / (y1 - y0)
def save(a, name):
    rgba = np.dstack([col, np.clip(a * 255, 0, 255).astype(np.uint8)])[y0:y1, x0:x1]
    im = Image.fromarray(rgba, 'RGBA')
    # premultiplied resize to avoid dark fringes
    arr = np.asarray(im).astype(np.float32) / 255
    pm = arr.copy(); pm[..., :3] *= pm[..., 3:4]
    nw, nh = round((x1 - x0) * s), round((y1 - y0) * s)
    pm = cv2.resize(pm, (nw, nh), interpolation=cv2.INTER_AREA)
    out = pm.copy(); out[..., :3] = np.where(pm[..., 3:4] > 1e-4, pm[..., :3] / np.maximum(pm[..., 3:4], 1e-4), 0)
    Image.fromarray(np.clip(out * 255, 0, 255).astype(np.uint8), 'RGBA').save(os.path.join(outd, name), optimize=True)
    return nw, nh
nw, nh = save(body_a, 'body.png'); save(legL_a, 'leg_l.png'); save(legR_a, 'leg_r.png')
save(alpha, 'figure.png')
P = lambda p: [round(float((p[0] - x0) * s), 1), round(float((p[1] - y0) * s), 1)]
layout = {"width": int(nw), "height": int(nh), "pivotLegL": P(PIV_L), "pivotLegR": P(PIV_R),
          "neck": P((560, 1010)), "hips": P((562, 1330)), "feetY": round(float((ys.max() - y0) * s), 1)}
json.dump(layout, open(os.path.join(outd, 'layout.json'), 'w'), indent=2)
# tray icon from face
face = np.dstack([col, (alpha * 255).astype(np.uint8)])[330:820, 320:810]
Image.fromarray(face, 'RGBA').resize((64, 64), Image.LANCZOS).save(os.path.join(outd, 'tray.png'))
Image.fromarray(face, 'RGBA').resize((256, 256), Image.LANCZOS).save(os.path.join(outd, 'icon.png'))
print(layout)
