"""Build tattoo ink layer from a source image region and apply it to the figure's left arm.
Użycie: python3 tatuaz.py zrodla/klatka_filmu_9.9s.jpg figura_bez_lwa.png figura.png warstwa_tatuazu.png"""
import numpy as np, cv2, sys
from PIL import Image
srcp, figp, outp, layerp = sys.argv[1:5]
S = np.asarray(Image.open(srcp).convert('RGB')).astype(np.float64)
F = np.asarray(Image.open(figp).convert('RGB')).astype(np.float64)
# --- source polygon (video frame 9.9) around the tattoo
spoly = np.array([(490,548),(522,546),(560,572),(572,620),(570,662),(556,700),(530,706),(500,692),(472,668),(463,632),(474,592)], np.int32)
sx0, sy0, sx1, sy1 = 455, 540, 580, 712
crop = S[sy0:sy1, sx0:sx1]
L = crop.mean(-1)
skin = cv2.dilate(L.astype(np.float32), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17,17)))
skin = cv2.GaussianBlur(skin, (0,0), 6).astype(np.float64)
ratio = np.clip(L / np.maximum(skin, 1), 0, 1)
ink = np.clip((0.92 - ratio) / 0.6, 0, 1) ** 1.0
m = np.zeros(S.shape[:2], np.uint8); cv2.fillPoly(m, [spoly], 255)
m = cv2.GaussianBlur(m[sy0:sy1, sx0:sx1].astype(np.float64) / 255, (0,0), 3)
ink *= m
# light sharpening of the ink map
ink = np.clip(ink + 0.6 * (ink - cv2.GaussianBlur(ink, (0,0), 1.5)), 0, 1)
# --- map to figure: source bbox -> target region on left deltoid, rotate ~ -8 deg
th, tw = 200, 118
ink_r = cv2.resize(ink, (tw, th), interpolation=cv2.INTER_CUBIC)
cx, cy = 834, 948
M = cv2.getRotationMatrix2D((tw / 2, th / 2), 8, 1.0)
M[0, 2] += cx - tw / 2; M[1, 2] += cy - th / 2
Hh, Ww = F.shape[:2]
inkF = cv2.warpAffine(ink_r.astype(np.float32), M, (Ww, Hh), flags=cv2.INTER_CUBIC).astype(np.float64)
# keep inside arm: not sky, not shirt, x > 768
R, G, B = F[...,0], F[...,1], F[...,2]
arm = ((R - B) > 35) & (F.mean(-1) > 90)
arm = cv2.erode(arm.astype(np.uint8), np.ones((3,3), np.uint8))
arm = cv2.GaussianBlur(arm.astype(np.float64), (0,0), 1.2)
inkF *= arm
inkF = np.clip(inkF, 0, 1)
lum = F.mean(-1, keepdims=True) / 175.0
inkcol = np.array([48, 47, 52.0]) * lum
out = F * (1 - inkF[...,None] * 0.85) + inkcol * inkF[...,None] * 0.85
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(outp)
# layer png: RGBA, ink colour with alpha (for the app overlay)
lay = np.zeros((Hh, Ww, 4), np.uint8); lay[..., :3] = (40, 40, 46); lay[..., 3] = np.clip(inkF * 235, 0, 255)
Image.fromarray(lay).save(layerp)
print('ok')
