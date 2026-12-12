// Generator modelu 3D Mini-Marka (figurka art toy) z animacjami. Uruchamia go generuj.js w Chromium,
// wynik: model/marek.glb. Jednostki = piksele grafiki figura_poprawiona.jpg, stopy na y = 0, przód = +z,
// lewa ręka postaci = +x (na grafice po prawej).
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const P = await fetch('profil.json').then((r) => r.json());
const texLoader = new THREE.TextureLoader();
const loadTex = (url) => new Promise((ok, err) => texLoader.load(url, ok, undefined, err));

const srgb = (rgb) => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
const SKIN = srgb(P.skora).multiplyScalar(0.86).offsetHSL(0.005, 0.12, -0.04);
const HAIR = srgb(P.wlosy).multiplyScalar(0.72);
const std = (color, rough = 0.7, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });

const mSkin = std(SKIN, 0.55);
const mShirt = std(0x1d1d20, 0.82);
const mLeather = std(0x141415, 0.45);
const mMetal = std(0xd0d0d4, 0.28, 1);
const mPhones = std(0x1b1b1d, 0.38);
const mCushion = std(0x262628, 0.75);
const mSole = std(0x0c0c0c, 0.9);
const mLace = std(0x2e2e2e, 0.8);
const mThread = std(0xe6e2da, 0.9);
const mHair = std(HAIR, 0.7);

// dżins: ciemna tkanina w skośne prążki
function denimTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2f343d';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i += 1) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const l = 30 + rnd() * 40;
    g.fillStyle = `rgba(${l},${l + 6},${l + 16},0.35)`;
    g.fillRect(x, y, 2, 1);
  }
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  for (let i = -256; i < 512; i += 5) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 256, 256);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
const mJeans = std(0xffffff, 0.92, 0, { map: denimTexture() });
const mCuff = std(0x50596a, 0.92);

const mesh = (geo, mat, parent, pos = [0, 0, 0], rot = [0, 0, 0], scale = null, name = '') => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  if (scale) m.scale.set(...scale);
  if (name) m.name = name;
  parent.add(m);
  return m;
};
const node = (name, parent, pos) => {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...pos);
  parent.add(g);
  return g;
};
const capsule = (r, len, seg = 20) => new THREE.CapsuleGeometry(r, len, 8, seg);
const lathe = (pts, seg = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

// ---------- szkielet (węzły) i bryły
const root = new THREE.Group();
root.name = 'MiniMarek';
const hips = node('hips', root, [0, 540, 0]);
const DEPTH = 0.6; // spłaszczenie tułowia w osi z

// spodnie (góra) i pasek z ćwiekami
mesh(lathe([[0, -70], [150, -68], [192, -40], [196, 0], [194, 30], [0, 30]]), mJeans, hips, [0, 0, 0], [0, 0, 0], [1, 1, DEPTH]);
mesh(new THREE.CylinderGeometry(199, 198, 28, 48, 1, true), mLeather, hips, [0, 12, 0], [0, 0, 0], [1, 1, DEPTH + 0.02]);
root.updateMatrixWorld(true);
for (let i = 0; i < 26; i += 1) {
  const a = (i / 26) * Math.PI * 2;
  if (Math.abs(Math.sin(a) - 1) < 0.08) continue; // miejsce na klamrę
  const x = Math.cos(a) * 200;
  const z = Math.sin(a) * 200 * (DEPTH + 0.02);
  const stud = mesh(new THREE.ConeGeometry(7, 9, 4), mMetal, hips, [x, 12, z]);
  stud.lookAt(hips.localToWorld(new THREE.Vector3(x * 2, 12, z * 2)));
  stud.rotateX(Math.PI / 2);
}
mesh(new RoundedBoxGeometry(54, 38, 8, 2, 3), mMetal, hips, [0, 12, 200 * (DEPTH + 0.02) + 3]);
mesh(new RoundedBoxGeometry(38, 22, 9, 2, 2), mLeather, hips, [0, 12, 200 * (DEPTH + 0.02) + 4]);

const spine = node('spine', hips, [0, 26, 0]);
const torsoProf = [[0, 0], [194, 0], [199, 60], [204, 150], [206, 250], [202, 330], [186, 378], [140, 405], [80, 418], [0, 420]];
mesh(lathe(torsoProf, 48), mShirt, spine, [0, 0, 0], [0, 0, 0], [1, 1, DEPTH]);
const torsoR = (y) => {
  for (let i = 1; i < torsoProf.length; i += 1) {
    const [r1, y1] = torsoProf[i];
    const [r0, y0] = torsoProf[i - 1];
    if (y <= y1 && y1 > y0) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
};
// szyja, kołnierzyk, guziki
mesh(new THREE.CylinderGeometry(62, 70, 70, 24), mSkin, spine, [0, 432, 8]);
const collar = mesh(new THREE.TorusGeometry(78, 13, 10, 32, Math.PI * 1.55), mShirt, spine, [0, 418, 6], [Math.PI / 2 - 0.25, 0, Math.PI / 2 + Math.PI * 0.225]);
collar.scale.set(1, 0.9, 1);
for (let i = 0; i < 5; i += 1) {
  const y = 70 + i * 66;
  mesh(new THREE.SphereGeometry(7, 10, 8), std(0x2a2a2e, 0.4), spine, [0, y, torsoR(y) * DEPTH + 2], [0, 0, 0], [1, 1, 0.5]);
}
// szelki: wstęga po przodzie i z tyłu, przez ramię
function ribbon(pts, width, mat, parent) {
  const pos = [];
  const idx = [];
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const N = 60;
  for (let i = 0; i <= N; i += 1) {
    const p = curve.getPoint(i / N);
    const t = curve.getTangent(i / N);
    const side = new THREE.Vector3(1, 0, 0);
    const nrm = new THREE.Vector3().crossVectors(side, t).normalize();
    const s2 = new THREE.Vector3().crossVectors(t, nrm).normalize().multiplyScalar(width / 2);
    const off = nrm.clone().multiplyScalar(1.5);
    pos.push(...p.clone().add(s2).add(off).toArray(), ...p.clone().sub(s2).add(off).toArray());
    if (i < N) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.material.side = THREE.DoubleSide;
  parent.add(m);
  return m;
}
const mStrap = std(0x0f0f10, 0.5, 0, { side: THREE.DoubleSide });
for (const sx of [-1, 1]) {
  const x0 = 98 * sx;
  const front = [0, 80, 160, 240, 320].map((y) => [x0 + sx * y * 0.03, y, torsoR(y) * DEPTH + 3]);
  ribbon([...front, [x0 + sx * 18, 372, 92], [x0 + sx * 26, 408, 40], [x0 + sx * 26, 412, -10], [x0 + sx * 20, 380, -88],
    ...[300, 200, 100, 0].map((y) => [x0 * 0.7 + sx * y * 0.05, y, -(torsoR(y) * DEPTH + 3)])], 30, mStrap, spine);
  // klipsy przy pasku i sprzączki regulacji
  mesh(new RoundedBoxGeometry(30, 34, 8, 2, 3), mMetal, spine, [x0, 14, torsoR(14) * DEPTH + 6]);
  mesh(new RoundedBoxGeometry(36, 22, 7, 2, 2), mMetal, spine, [x0 + sx * 9, 300, torsoR(300) * DEPTH + 6]);
}

// ---------- głowa: kształt = sylwetka z grafiki, tekstura = twarz z grafiki
const head = node('head', spine, [0, 440, 0]);
const headTex = await loadTex('glowa.jpg');
headTex.colorSpace = THREE.SRGBColorSpace;
headTex.userData.mimeType = 'image/jpeg';
headTex.anisotropy = 8;
const prof = P.profil;
const widthAt = (y) => {
  for (let i = 1; i < prof.length; i += 1) {
    const [y1, w1] = prof[i];
    const [y0, w0] = prof[i - 1];
    if (y <= y1) return w0 + ((w1 - w0) * (y - y0)) / (y1 - y0);
  }
  return 0;
};
{
  const g = new THREE.SphereGeometry(1, 96, 72);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const H = P.bot - P.top;
  for (let i = 0; i < pos.count; i += 1) {
    const phi = uv.getX(i) * Math.PI * 2;
    const theta = (1 - uv.getY(i)) * Math.PI;
    const yImg = P.top + (theta / Math.PI) * H;
    const w = widthAt(yImg);
    let x = -Math.cos(phi) * w;
    const y = P.bot - yImg;
    let z = Math.sin(phi) * w * 0.9;
    if (z > 0) { // nos i lekko wypukłe policzki z przodu
      const nx = x / 30;
      const ny = (P.bot - 640 - y) / 34;
      z += 26 * Math.exp(-(nx * nx + ny * ny)) * Math.sin(phi);
      x *= 1;
    }
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  mesh(g, std(0xffffff, 0.62, 0, { map: headTex }), head, [0, -28, 30], [0, 0, 0], null, 'glowa');
}
const HEAD_Y = -28; // przesunięcie bryły głowy względem węzła szyi
const HZ = 30;
const headY = (yImg) => HEAD_Y + (P.bot - yImg);
// kępki włosów na czubku (żeby sylwetka nie była gładką kopułą)
root.updateMatrixWorld(true);
for (let i = 0; i < 22; i += 1) {
  const a = Math.PI + (i / 21) * Math.PI * 1.25 - Math.PI * 0.12; // bez przodu (czoło ma włosy z tekstury)
  const rr = 40 + rnd() * 110;
  const yImg = 262 + (rr / 150) * 55;
  const w = widthAt(yImg) * 0.92;
  const x = Math.cos(a) * Math.min(rr, w);
  const z = Math.sin(a) * Math.min(rr, w) * 0.9 + HZ;
  const tuft = mesh(new THREE.ConeGeometry(26 + rnd() * 10, 70 + rnd() * 40, 6), mHair, head, [x, headY(yImg) + 8, z]);
  tuft.lookAt(head.localToWorld(new THREE.Vector3(x * 1.8 + 30, headY(yImg) + 150, z * 1.6 + 60)));
  tuft.rotateX(Math.PI / 2);
}
// uszy i kolczyk w lewym uchu
for (const sx of [1, -1]) {
  const ear = mesh(new THREE.SphereGeometry(1, 20, 14), mSkin, head, [sx * (widthAt(590) - 6), headY(592), HZ - 22], [0, sx * 0.35, sx * -0.08], [20, 50, 34]);
  mesh(new THREE.SphereGeometry(1, 14, 10), std(SKIN.clone().multiplyScalar(0.8), 0.6), ear, [sx * 0.45, 0, 0.1], [0, 0, 0], [0.55, 0.62, 0.62]);
}
mesh(new THREE.TorusGeometry(9, 3.5, 8, 20), std(0x101010, 0.25, 0.6), head, [widthAt(635) + 14, headY(636), HZ - 16], [0, Math.PI / 2, 0]);

// słuchawki: grupa ze środkiem w środku pałąka; na głowie albo zsunięte na szyję
const phones = node('sluchawki', head, [0, 0, 0]);
{
  const R = 218;
  mesh(new THREE.TorusGeometry(R, 13, 10, 48, Math.PI), mPhones, phones, [0, 0, 0], [0, 0, 0], [1, 1.02, 1.6]);
  for (const sx of [-1, 1]) {
    const cup = node(`muszla${sx > 0 ? 'L' : 'R'}`, phones, [sx * (R + 8), -10, 0]);
    mesh(new THREE.CylinderGeometry(66, 66, 40, 28), mPhones, cup, [sx * 8, 0, 0], [0, 0, Math.PI / 2]);
    mesh(new THREE.TorusGeometry(52, 16, 10, 28), mCushion, cup, [-sx * 14, 0, 0], [0, Math.PI / 2, 0]);
    mesh(new THREE.CylinderGeometry(40, 40, 4, 24), std(0x2c2c30, 0.3, 0.5), cup, [sx * 30, 0, 0], [0, 0, Math.PI / 2]);
    mesh(new RoundedBoxGeometry(20, 60, 26, 2, 6), mPhones, cup, [sx * -2, 58, 0]);
  }
}
const PH_HEAD = { pos: [0, headY(560), HZ - 4], rot: [0, 0, 0], s: 1 };
const PH_NECK = { pos: [0, HEAD_Y - 30, HZ - 6], rot: [-Math.PI / 2 + 0.2, 0, 0], s: 0.74 };

// ---------- ręce
const tattooTex = await loadTex('tatuaz.png');
tattooTex.colorSpace = THREE.SRGBColorSpace;
const mTattoo = std(0xffffff, 0.6, 0, { map: tattooTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
const arms = {};
for (const sx of [1, -1]) {
  const L = sx > 0 ? 'L' : 'R';
  const sh = node(`shoulder${L}`, spine, [sx * 200, 372, 0]);
  mesh(new THREE.SphereGeometry(64, 28, 20), mSkin, sh, [sx * 6, -8, 0], [0, 0, 0], [1, 1.05, 0.95]);
  const upper = mesh(capsule(56, 150), mSkin, sh, [0, -105, 0], [0, 0, 0], null, `ramie${L}`);
  const el = node(`elbow${L}`, sh, [0, -210, 0]);
  mesh(capsule(50, 170), mSkin, el, [0, -110, 0]);
  const hand = node(`hand${L}`, el, [0, -232, 0]);
  mesh(new THREE.SphereGeometry(1, 24, 18), mSkin, hand, [0, -28, 6], [0, 0, 0], [50, 66, 36]);
  mesh(capsule(15, 34, 10), mSkin, hand, [-sx * -2 + sx * -30, -12, 24], [0.6, 0, sx * 0.5]);
  for (let f = 0; f < 4; f += 1) mesh(capsule(11.5, 30, 8), mSkin, hand, [sx * (-27 + f * 17), -86, 14], [0.25, 0, 0]);
  if (sx > 0) { // zegarek na lewym nadgarstku
    mesh(new THREE.CylinderGeometry(53, 53, 26, 28), mLeather, el, [0, -200, 0]);
    mesh(new THREE.CylinderGeometry(26, 26, 10, 24), std(0x111114, 0.25, 0.7), el, [52, -200, 0], [0, 0, Math.PI / 2]);
    mesh(new THREE.CylinderGeometry(20, 20, 11, 24), std(0x2b3036, 0.15, 0.2), el, [53, -200, 0], [0, 0, Math.PI / 2]);
  }
  arms[L] = { sh, el, upper };
}

// ---------- nogi
for (const sx of [1, -1]) {
  const L = sx > 0 ? 'L' : 'R';
  const leg = node(`leg${L}`, hips, [sx * 104, -30, 0]);
  mesh(capsule(84, 120), mJeans, leg, [0, -90, 0]);
  const knee = node(`knee${L}`, leg, [0, -195, 0]);
  mesh(capsule(76, 120), mJeans, knee, [0, -80, 0]);
  // przetarcie na kolanie: kawałek skóry i nitki
  const rip = node(`dziura${L}`, knee, [sx * 8, -6, 72]);
  mesh(new THREE.SphereGeometry(1, 16, 10), mSkin, rip, [0, 0, 0], [0, 0, 0], [28, 16, 8]);
  for (let i = 0; i < 4; i += 1) mesh(new THREE.CylinderGeometry(1.6, 1.6, 58, 4), mThread, rip, [0, -12 + i * 8, 7], [0, 0, Math.PI / 2 + (i - 1.5) * 0.08]);
  mesh(new THREE.CylinderGeometry(82, 80, 26, 28), mCuff, knee, [0, -158, 0]);
  const ankle = node(`ankle${L}`, knee, [0, -190, 0]);
  // glany: cholewka, przód, podeszwa, sznurowadła
  mesh(new THREE.CylinderGeometry(76, 80, 80, 28), mLeather, ankle, [0, -30, 0]);
  mesh(new RoundedBoxGeometry(158, 104, 250, 4, 40), mLeather, ankle, [0, -84, 38]);
  mesh(new RoundedBoxGeometry(166, 30, 262, 2, 12), mSole, ankle, [0, -126, 40]);
  for (let i = 0; i < 4; i += 1) mesh(new THREE.CylinderGeometry(3.5, 3.5, 70, 6), mLace, ankle, [0, -12 - i * 18, 80 + i * 14], [0.5, 0, Math.PI / 2]);
}

// tatuaż na lewym barku: naklejka dopasowana do powierzchni ramienia
root.updateMatrixWorld(true);
{
  const upper = arms.L.upper;
  const p = new THREE.Vector3(66, -82, 22);
  arms.L.sh.localToWorld(p);
  const dir = new THREE.Vector3(1, 0, 0.45).normalize();
  const o = new THREE.Object3D();
  o.position.copy(p);
  o.lookAt(p.clone().add(dir));
  const dg = new DecalGeometry(upper, p, o.rotation, new THREE.Vector3(120, 196, 160));
  dg.applyMatrix4(new THREE.Matrix4().copy(arms.L.sh.matrixWorld).invert());
  const dm = new THREE.Mesh(dg, mTattoo);
  dm.name = 'tatuaz';
  dm.renderOrder = 2;
  arms.L.sh.add(dm);
}

// ---------- animacje
const REST = {
  hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0],
  shoulderL: [0, 0, 0.13], elbowL: [-0.12, 0, 0], shoulderR: [0, 0, -0.13], elbowR: [-0.12, 0, 0],
  legL: [0, 0, 0.02], kneeL: [0, 0, 0], ankleL: [0, 0, -0.02], legR: [0, 0, -0.02], kneeR: [0, 0, 0], ankleR: [0, 0, 0.02],
};
const JOINTS = Object.keys(REST);
const byName = Object.fromEntries(JOINTS.map((n) => [n, root.getObjectByName(n)]));
const HIPS_Y = hips.position.y;
const TAU = Math.PI * 2;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a + (b - a) * k;
const lerp3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
const pump = (b) => 0.5 + 0.5 * Math.cos(TAU * b); // 1 na uderzeniu

// każda funkcja zwraca przesunięcia kątów (euler XYZ) i opcjonalnie: y – podskok bioder, ph – 0 szyja … 1 głowa
const CLIPS = {
  Bezczynnosc: { dur: 4, f(t) {
    const p = (TAU * t) / 4;
    return { y: 3 * Math.sin(2 * p), spine: [0.02 * Math.sin(2 * p), 0, 0], head: [0.03 * Math.sin(p + 1), 0.08 * Math.sin(p), 0.04 * Math.sin(p)],
      shoulderL: [0.04 * Math.sin(p), 0, 0.03 * Math.sin(2 * p)], shoulderR: [-0.04 * Math.sin(p), 0, -0.03 * Math.sin(2 * p)],
      hips: [0, 0, 0.015 * Math.sin(p)] };
  } },
  Chod: { dur: 1.4, f(t) {
    const p = (TAU * t) / 1.4;
    const s = Math.sin(p);
    const kL = 0.08 + 0.62 * Math.max(0, Math.cos(p)) ** 2;
    const kR = 0.08 + 0.62 * Math.max(0, -Math.cos(p)) ** 2;
    return { y: 7 * Math.cos(2 * p) - 4,
      legL: [-0.34 * s - 0.1 * Math.max(0, Math.cos(p)), 0, 0], legR: [0.34 * s - 0.1 * Math.max(0, -Math.cos(p)), 0, 0],
      kneeL: [kL, 0, 0], kneeR: [kR, 0, 0], ankleL: [-0.2 * kL + 0.15 * s, 0, 0], ankleR: [-0.2 * kR - 0.15 * s, 0, 0],
      hips: [0, 0.09 * s, 0], spine: [0.04, -0.13 * s, 0], head: [0, 0.05 * s, 0],
      shoulderL: [0.36 * s, 0, 0], shoulderR: [-0.36 * s, 0, 0], elbowL: [-0.25 - 0.15 * Math.max(0, -s), 0, 0], elbowR: [-0.25 - 0.15 * Math.max(0, s), 0, 0] };
  } },
  // 8 uderzeń przy 120 BPM: przysiad na uderzenie, kiwanie głową, „pompowanie” pięścią raz prawą, raz lewą
  Taniec: { dur: 4, f(t) {
    const b = t / 0.5;
    const d = pump(b);
    const k = sm(3.6, 4.0, b) - sm(7.6, 8.0, b); // 0 = prawa ręka w górze, 1 = lewa
    const up = (v) => [-2.55 + 0.38 * v, 0.15, 0];
    const low = (v) => [-0.55 - 0.25 * v, 0, 0];
    const sway = Math.sin(Math.PI * b);
    const rUp = up(d); const lUp = up(d);
    const sR = lerp3(rUp, low(d), k); const sL = lerp3(low(d), lUp, k);
    return { ph: 1, y: -30 * d,
      hips: [0, 0.16 * sway, 0.03 * sway], spine: [0.1 * d, -0.08 * sway, 0], head: [0.24 * d - 0.06, 0.1 * sway, 0],
      legL: [-0.32 * d, 0, 0.04], legR: [-0.32 * d, 0, -0.04], kneeL: [0.62 * d, 0, 0], kneeR: [0.62 * d, 0, 0],
      ankleL: [-0.3 * d, 0, 0], ankleR: [-0.3 * d, 0, 0],
      shoulderR: [sR[0], -sR[1], -0.25 + 0.1 * k], elbowR: [mix(-0.55 - 0.2 * d, -1.5, k), 0, 0],
      shoulderL: [sL[0], sL[1], 0.25 - 0.1 * (1 - k)], elbowL: [mix(-1.5, -0.55 - 0.2 * d, k), 0, 0] };
  } },
  // salto: obrót robi program, klip daje przysiad, wybicie, kulenie i lądowanie (1,1 s)
  Salto: { dur: 1.1, once: true, f(t) {
    const crouch = sm(0, 0.13, t) * (1 - sm(0.13, 0.22, t)) + sm(0.92, 1.0, t) * (1 - sm(1.0, 1.1, t)) * 0.7;
    const tuck = sm(0.28, 0.45, t) * (1 - sm(0.78, 0.92, t));
    const reach = sm(0.13, 0.22, t) * (1 - sm(0.28, 0.4, t));
    return { y: -40 * crouch,
      legL: [-0.5 * crouch - 1.55 * tuck, 0, 0.1 * tuck], legR: [-0.5 * crouch - 1.55 * tuck, 0, -0.1 * tuck],
      kneeL: [1.0 * crouch + 2.0 * tuck, 0, 0], kneeR: [1.0 * crouch + 2.0 * tuck, 0, 0], ankleL: [-0.5 * crouch, 0, 0], ankleR: [-0.5 * crouch, 0, 0],
      spine: [0.25 * crouch + 0.45 * tuck, 0, 0], head: [0.3 * tuck - 0.15 * reach, 0, 0],
      shoulderL: [0.6 * crouch - 2.7 * reach - 0.9 * tuck, 0, -0.05 * tuck], shoulderR: [0.6 * crouch - 2.7 * reach - 0.9 * tuck, 0, 0.05 * tuck],
      elbowL: [-1.2 * tuck, 0, 0], elbowR: [-1.2 * tuck, 0, 0] };
  } },
  Machanie: { dur: 2.2, once: true, f(t) {
    const r = sm(0, 0.35, t) * (1 - sm(1.8, 2.2, t));
    const w = Math.sin(TAU * 2.6 * t) * r;
    return { head: [0, -0.12 * r, -0.1 * r], spine: [0, -0.06 * r, 0.04 * r],
      shoulderR: [-0.2 * r, 0, -2.55 * r], elbowR: [-0.12, 0, -0.5 * r + 0.45 * w], shoulderL: [0, 0, 0.03 * r] };
  } },
  Mowienie: { dur: 2, f(t) {
    const p = (TAU * t) / 2;
    return { head: [0.07 * Math.sin(2 * p), 0.1 * Math.sin(p), 0.04 * Math.sin(p + 1)], spine: [0.02, 0.04 * Math.sin(p), 0],
      shoulderL: [-0.35 - 0.12 * Math.sin(p + 0.6), 0.15, 0.05], elbowL: [-1.15 - 0.2 * Math.sin(2 * p), 0, 0],
      shoulderR: [-0.35 - 0.12 * Math.sin(p), -0.15, -0.05], elbowR: [-1.15 - 0.2 * Math.sin(2 * p + 1.5), 0, 0] };
  } },
  Spadanie: { dur: 1, f(t) {
    const p = TAU * t;
    return { shoulderL: [0, 0, 2.3 + 0.35 * Math.sin(2 * p)], shoulderR: [0, 0, -2.3 - 0.35 * Math.sin(2 * p + 1)],
      elbowL: [-0.4, 0, 0.3 * Math.sin(2 * p)], elbowR: [-0.4, 0, -0.3 * Math.sin(2 * p)],
      legL: [-0.35 * Math.sin(2 * p) - 0.2, 0, 0.1], legR: [0.35 * Math.sin(2 * p) - 0.2, 0, -0.1], kneeL: [0.6, 0, 0], kneeR: [0.6, 0, 0],
      head: [-0.15, 0, 0.08 * Math.sin(p)], spine: [-0.08, 0, 0] };
  } },
  // oparty o monitor: ręce skrzyżowane jak na filmie, nogi skrzyżowane w kostkach
  Oparcie: { dur: 4, f(t) {
    const p = (TAU * t) / 4;
    return { y: 2 * Math.sin(2 * p), head: [0.02, 0.1 + 0.06 * Math.sin(p), 0.08], spine: [-0.04 + 0.015 * Math.sin(2 * p), 0, 0],
      shoulderL: [-0.55, -0.55, 0.05], elbowL: [-1.75, 0, 0], shoulderR: [-0.5, 0.55, -0.05], elbowR: [-1.8, 0, 0],
      legL: [0.02, 0, -0.16], legR: [-0.04, 0, 0.13], kneeL: [0.05, 0, 0], ankleL: [0, 0, 0.14], ankleR: [0, 0, -0.11] };
  } },
  // zakładanie słuchawek z szyi na uszy (przed tańcem)
  Sluchawki: { dur: 2.2, once: true, f(t) {
    const r = sm(0, 0.55, t) * (1 - sm(1.55, 2.1, t));
    const ph = sm(0.6, 1.45, t);
    return { ph, head: [-0.1 * r, 0, 0], spine: [-0.03 * r, 0, 0],
      shoulderL: [-0.35 * r, 0, 2.25 * r], elbowL: [-0.12 - 1.75 * r, 0, 0.35 * r],
      shoulderR: [-0.35 * r, 0, -2.25 * r], elbowR: [-0.12 - 1.75 * r, 0, -0.35 * r] };
  } },
};

const clips = [];
const FPS = 30;
const e = new THREE.Euler();
const q = new THREE.Quaternion();
for (const [name, c] of Object.entries(CLIPS)) {
  const n = Math.round(c.dur * FPS);
  const times = [];
  const rot = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const hipPos = [];
  const phPos = []; const phRot = []; const phScale = [];
  for (let i = 0; i <= n; i += 1) {
    const t = (i / n) * c.dur;
    times.push(t);
    const f = c.f(t);
    for (const j of JOINTS) {
      const d = f[j] || [0, 0, 0];
      e.set(REST[j][0] + d[0], REST[j][1] + d[1], REST[j][2] + d[2], 'XYZ');
      q.setFromEuler(e);
      rot[j].push(q.x, q.y, q.z, q.w);
    }
    hipPos.push(0, HIPS_Y + (f.y || 0), 0);
    const k = f.ph || 0;
    const pp = lerp3(PH_NECK.pos, PH_HEAD.pos, k);
    phPos.push(...pp);
    // po drodze słuchawki unoszą się łukiem nad brodą
    phPos[phPos.length - 2] += Math.sin(Math.PI * k) * 40;
    q.setFromEuler(e.set(...lerp3(PH_NECK.rot, PH_HEAD.rot, k), 'XYZ'));
    phRot.push(q.x, q.y, q.z, q.w);
    const s = mix(PH_NECK.s, PH_HEAD.s, k);
    phScale.push(s, s, s);
  }
  const tracks = JOINTS.map((j) => new THREE.QuaternionKeyframeTrack(`${j}.quaternion`, times, rot[j]));
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, hipPos));
  tracks.push(new THREE.VectorKeyframeTrack('sluchawki.position', times, phPos));
  tracks.push(new THREE.QuaternionKeyframeTrack('sluchawki.quaternion', times, phRot));
  tracks.push(new THREE.VectorKeyframeTrack('sluchawki.scale', times, phScale));
  clips.push(new THREE.AnimationClip(name, c.dur, tracks));
}

// poza spoczynkowa = pierwsza klatka „Bezczynnosc”
for (const j of JOINTS) byName[j].rotation.set(...REST[j]);
phones.position.set(...PH_NECK.pos);
phones.rotation.set(...PH_NECK.rot);
phones.scale.setScalar(PH_NECK.s);

window.__model = { root, clips };
window.exportGLB = () => new Promise((ok, err) => {
  new GLTFExporter().parse(root, (buf) => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    ok(btoa(s));
  }, err, { binary: true, animations: clips });
});
window.__ready = true;
