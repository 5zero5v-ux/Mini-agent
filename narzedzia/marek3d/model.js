// Generator modelu 3D Mini-Marka z 4 widoków figurki (narzedzia/zrodla/widoki/styl_*.jpg).
// Bryły części ciała powstają z przekrojów sylwetek (widoki.py → bryly.json), a tekstury są wypalane
// z czterech zdjęć z testem zasłaniania. Uruchamia go generuj.js w Chromium, wynik: model/marek.glb.
// Jednostki = piksele widoku z przodu, stopy na y = 0, przód = +z, lewa ręka postaci = +x.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const B = await fetch('bryly.json').then((r) => r.json());
const C = B.czesci;
const texLoader = new THREE.TextureLoader();
const loadTex = (url) => new Promise((ok, err) => texLoader.load(url, ok, undefined, err));
const std = (color, rough = 0.7, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const mPhones = std(0x1b1b1d, 0.38);
const mCushion = std(0x262628, 0.75);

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

// ---------- bryła z przekrojów: wiersze [y, xmin, xmax, zmin, zmax, (zTwarzy)], przekrój = nadelipsa
function loft(rows, { seg = 64, n = 2.3, nose = 0, from = -Infinity, to = Infinity } = {}) {
  const R = rows.filter((r) => r[0] >= from && r[0] <= to).sort((a, b) => a[0] - b[0]);
  const pos = [];
  const uv = [];
  const idx = [];
  const ring = seg + 1;
  const pw = 2 / n;
  R.forEach((r, j) => {
    const [y, x0, x1, z0, z1] = r;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const a = Math.max(2, (x1 - x0) / 2);
    const zb = Math.max(2, cz - z0);
    const zfMax = Math.max(2, z1 - cz);
    const zfFace = nose ? Math.max(2, Math.min(z1, r[5]) - cz) : zfMax;
    for (let i = 0; i <= seg; i += 1) {
      const t = -Math.PI / 2 + (i / seg) * Math.PI * 2; // szew z tyłu
      const c = Math.cos(t);
      const s = Math.sin(t);
      const ex = Math.sign(c) * Math.abs(c) ** pw;
      const ez = Math.sign(s) * Math.abs(s) ** pw;
      const x = cx + a * ex;
      let zf = zfFace;
      if (nose && s > 0) zf = zfFace + (zfMax - zfFace) * Math.exp(-(((a * ex) / (a * nose)) ** 2));
      const z = cz + (s > 0 ? zf : zb) * ez;
      pos.push(x, y, z);
      uv.push(i / seg, R.length > 1 ? j / (R.length - 1) : 0);
    }
    if (j > 0) {
      for (let i = 0; i < seg; i += 1) {
        const a0 = (j - 1) * ring + i;
        const b0 = j * ring + i;
        idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
      }
    }
  });
  // zamknięcia (biegun na środku skrajnych przekrojów)
  for (const [j, dir] of [[0, -1], [R.length - 1, 1]]) {
    const r = R[j];
    const k = pos.length / 3;
    pos.push((r[1] + r[2]) / 2, r[0] + dir * 2, (r[3] + r[4]) / 2);
    uv.push(0.5, j === 0 ? 0 : 1);
    for (let i = 0; i < seg; i += 1) {
      const a0 = j * ring + i;
      if (dir < 0) idx.push(k, a0, a0 + 1);
      else idx.push(k, a0 + 1, a0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const centerAt = (rows, y) => {
  const r = rows.reduce((best, q) => (Math.abs(q[0] - y) < Math.abs(best[0] - y) ? q : best));
  return [(r[1] + r[2]) / 2, y, (r[3] + r[4]) / 2];
};
// geometria jest w układzie świata (poza spoczynkowa); po podpięciu do węzła przesuwamy o jego pozycję w świecie
const bakeList = [];
function part(geo, parent, name, size) {
  root.updateMatrixWorld(true);
  geo.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.72 }));
  m.name = name;
  parent.add(m);
  bakeList.push({ m, size });
  return m;
}

// ---------- szkielet i bryły
const root = new THREE.Group();
root.name = 'MiniMarek';
const HIP_Y = 650;
const hips = node('hips', root, centerAt(C.tulow, HIP_Y));
const spine = node('spine', hips, [0, 20, 0]);
const torsoRows = C.tulow.filter((r) => r[0] <= 1408);
part(loft(torsoRows, { seg: 72, n: 2.6, from: HIP_Y - 10 }), spine, 'tulow', [1024, 1024]);
part(loft(torsoRows, { seg: 72, n: 2.6, to: HIP_Y + 10 }), hips, 'biodra', [1024, 256]);

const NECK_Y = 1430;
const neckC = centerAt(C.glowa, NECK_Y + 40);
root.updateMatrixWorld(true);
const head = node('head', spine, spine.worldToLocal(new THREE.Vector3(neckC[0], NECK_Y, neckC[2] - 30)).toArray());
part(loft(C.glowa, { seg: 96, n: 2.0, nose: 0.2 }), head, 'glowa', [4096, 2048]);

const arms = {};
for (const L of ['L', 'R']) {
  const rows = C[`reka${L}`];
  const top = Math.max(...rows.map((r) => r[0]));
  const sh = node(`shoulder${L}`, spine, [0, 0, 0]);
  root.updateMatrixWorld(true);
  sh.position.copy(spine.worldToLocal(new THREE.Vector3(...centerAt(rows, top - 70))));
  const ELB = 1010;
  const WR = 770;
  const el = node(`elbow${L}`, sh, [0, 0, 0]);
  root.updateMatrixWorld(true);
  el.position.copy(sh.worldToLocal(new THREE.Vector3(...centerAt(rows, ELB))));
  const hand = node(`hand${L}`, el, [0, 0, 0]);
  root.updateMatrixWorld(true);
  hand.position.copy(el.worldToLocal(new THREE.Vector3(...centerAt(rows, WR))));
  part(loft(rows, { seg: 40, n: 2.1, from: ELB - 12 }), sh, `ramie${L}`, [512, 1024]);
  part(loft(rows, { seg: 40, n: 2.1, from: WR - 12, to: ELB + 12 }), el, `przedramie${L}`, [512, 512]);
  part(loft(rows, { seg: 40, n: 2.1, to: WR + 12 }), hand, `dlon${L}`, [512, 512]);
  arms[L] = { sh, el };
}

for (const L of ['L', 'R']) {
  const rows = C[`noga${L}`];
  const KNEE = 420;
  const ANK = 205;
  const leg = node(`leg${L}`, hips, [0, 0, 0]);
  root.updateMatrixWorld(true);
  leg.position.copy(hips.worldToLocal(new THREE.Vector3(...centerAt(rows, 600))));
  const knee = node(`knee${L}`, leg, [0, 0, 0]);
  root.updateMatrixWorld(true);
  knee.position.copy(leg.worldToLocal(new THREE.Vector3(...centerAt(rows, KNEE))));
  const ankle = node(`ankle${L}`, knee, [0, 0, 0]);
  root.updateMatrixWorld(true);
  ankle.position.copy(knee.worldToLocal(new THREE.Vector3(...centerAt(rows, ANK + 40))));
  part(loft(rows, { seg: 48, n: 2.2, from: KNEE - 12 }), leg, `udo${L}`, [512, 512]);
  part(loft(rows, { seg: 48, n: 2.2, from: ANK - 6, to: KNEE + 12 }), knee, `golen${L}`, [512, 512]);
  part(loft(rows, { seg: 48, n: 3.2, to: ANK + 6 }), ankle, `but${L}`, [512, 512]);
}

root.updateMatrixWorld(true);
for (const { m } of bakeList) { const bb = new THREE.Box3().setFromObject(m); console.log('bryla', m.name, bb.min.toArray().map(Math.round).join(','), '|', bb.max.toArray().map(Math.round).join(',')); }
// ---------- wypalanie tekstur z 4 zdjęć
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setSize(64, 64);
const VIEWS = ['przod', 'lewy', 'tyl', 'prawy'];
const DIRS = { przod: [[1, 0, 0], [0, 0, 1]], tyl: [[-1, 0, 0], [0, 0, -1]], lewy: [[0, 0, -1], [1, 0, 0]], prawy: [[0, 0, 1], [-1, 0, 0]] };
const views = [];
root.updateMatrixWorld(true);
const depthMat = new THREE.ShaderMaterial({
  uniforms: { uCam: { value: new THREE.Vector3() } },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
  fragmentShader: 'uniform vec3 uCam; varying vec3 vW; void main(){ gl_FragColor = vec4(dot(vW,uCam)+5000., 0., 0., 1.); }',
  side: THREE.DoubleSide,
});
const depthScene = new THREE.Scene();
for (const { m } of bakeList) {
  const d = new THREE.Mesh(m.geometry, depthMat);
  d.matrixAutoUpdate = false;
  d.matrix.copy(m.matrixWorld);
  depthScene.add(d);
}
// zbliżenia głowy (glowa_zblizenia.py): obszar [x0,y0,szer,wys] w pikselach widoku całej postaci
const GLOWA = await (await fetch('glowa.json')).json();
for (const k of VIEWS) {
  const R = B.reg[k];
  const [right, cam] = DIRS[k].map((v) => new THREE.Vector3(...v));
  const tex = await loadTex(`widok_${k}.png`);
  const W = 1024;
  const Hh = Math.round((W * R.h) / R.w);
  const rt = new THREE.WebGLRenderTarget(W, Hh, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const oc = new THREE.OrthographicCamera((0 - R.c) / R.s, (R.w - R.c) / R.s, R.bot / R.s, (R.bot - R.h) / R.s, 1, 20000);
  oc.position.copy(cam.clone().multiplyScalar(8000));
  oc.up.set(0, 1, 0);
  oc.lookAt(0, 0, 0);
  // kamera patrzy na (0,0,0), więc pionowe granice już są w y świata; poziome w osi „right”
  oc.updateMatrixWorld();
  depthMat.uniforms.uCam.value.copy(cam);
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(depthScene, oc);
  renderer.setRenderTarget(null);
  const htex = await loadTex(`widok_glowa_${k}.png`);
  views.push({ tex, depth: rt.texture, right, cam, R, htex, q: new THREE.Vector4(...GLOWA[k]) });
}

const bakeMat = new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(views.flatMap((v, i) => [
    [`t${i}`, { value: v.tex }], [`d${i}`, { value: v.depth }], [`r${i}`, { value: v.right }], [`c${i}`, { value: v.cam }],
    [`p${i}`, { value: new THREE.Vector4(v.R.c, v.R.s, v.R.bot, 0) }], [`s${i}`, { value: new THREE.Vector2(v.R.w, v.R.h) }],
    [`h${i}`, { value: v.htex }], [`q${i}`, { value: v.q }],
  ]).concat([['uHead', { value: 0 }]])),
  vertexShader: `varying vec3 vW; varying vec3 vN;
    void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal);
      gl_Position = vec4(uv*2.-1., 0., 1.); }`,
  fragmentShader: `varying vec3 vW; varying vec3 vN;
    ${[0, 1, 2, 3].map((i) => `uniform sampler2D t${i}; uniform sampler2D d${i}; uniform vec3 r${i}; uniform vec3 c${i}; uniform vec4 p${i}; uniform vec2 s${i}; uniform sampler2D h${i}; uniform vec4 q${i};`).join('\n')}
    uniform float uHead;
    vec4 view(sampler2D t, sampler2D d, vec3 r, vec3 c, vec4 p, vec2 s, sampler2D h, vec4 q, vec3 P, vec3 N){
      vec2 px = vec2(p.x + dot(P,r)*p.y, p.z - P.y*p.y);
      vec2 uv = vec2(px.x/s.x, 1. - px.y/s.y);
      if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec4(0.);
      float dz = dot(P,c) + 5000.;
      float dm = texture2D(d, uv).r;
      float vis = step(dm - 10., dz);
      float f = dot(N, c);
      float w = vis * smoothstep(0.05, 0.45, f) * f * f;
      vec4 col = texture2D(t, uv);
      float wb = w * smoothstep(0.5, 1.0, col.a);
      vec4 res = vec4(col.rgb*wb, wb);
      if (uHead > 0.5) {
        // zbliżenie głowy: ~2,5× ostrzejsze, ma pierwszeństwo tam, gdzie je mamy
        vec2 uh = vec2((px.x - q.x)/q.z, 1. - (px.y - q.y)/q.w);
        if (uh.x >= 0. && uh.x <= 1. && uh.y >= 0. && uh.y <= 1.) {
          vec4 hc = texture2D(h, uh);
          float wh = w * hc.a * 20.;
          res += vec4(hc.rgb*wh, wh);
        }
      }
      return res;
    }
    void main(){
      vec3 N = normalize(vN);
      vec4 a = view(t0,d0,r0,c0,p0,s0,h0,q0,vW,N) + view(t1,d1,r1,c1,p1,s1,h1,q1,vW,N) + view(t2,d2,r2,c2,p2,s2,h2,q2,vW,N) + view(t3,d3,r3,c3,p3,s3,h3,q3,vW,N);
      gl_FragColor = a.a > 0.0005 ? vec4(a.rgb/a.a, 1.) : vec4(0.);
    }`,
  side: THREE.DoubleSide,
  depthTest: false,
});

function dilate(px, w, h) {
  // texele niewidoczne na żadnym zdjęciu: wypełnienie piramidą (push-pull) z kolorów sąsiadów
  const levels = [];
  let cw = w; let ch = h;
  let cur = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    const a = px[i * 4 + 3] > 0 ? 1 : 0;
    cur[i * 4] = px[i * 4] * a; cur[i * 4 + 1] = px[i * 4 + 1] * a; cur[i * 4 + 2] = px[i * 4 + 2] * a; cur[i * 4 + 3] = a;
  }
  levels.push({ d: cur, w: cw, h: ch });
  while (cw > 1 || ch > 1) {
    const nw = Math.max(1, cw >> 1); const nh = Math.max(1, ch >> 1);
    const nd = new Float32Array(nw * nh * 4);
    for (let y = 0; y < ch; y += 1) {
      for (let x = 0; x < cw; x += 1) {
        const i = (y * cw + x) * 4;
        const j = (Math.min(nh - 1, y >> 1) * nw + Math.min(nw - 1, x >> 1)) * 4;
        nd[j] += cur[i]; nd[j + 1] += cur[i + 1]; nd[j + 2] += cur[i + 2]; nd[j + 3] += cur[i + 3];
      }
    }
    levels.push({ d: nd, w: nw, h: nh });
    cur = nd; cw = nw; ch = nh;
  }
  for (let k = levels.length - 2; k >= 0; k -= 1) {
    const L = levels[k]; const U = levels[k + 1];
    for (let y = 0; y < L.h; y += 1) {
      for (let x = 0; x < L.w; x += 1) {
        const i = (y * L.w + x) * 4;
        if (L.d[i + 3] > 0) continue;
        const j = (Math.min(U.h - 1, y >> 1) * U.w + Math.min(U.w - 1, x >> 1)) * 4;
        const a = U.d[j + 3] || 1;
        L.d[i] = U.d[j] / a; L.d[i + 1] = U.d[j + 1] / a; L.d[i + 2] = U.d[j + 2] / a; L.d[i + 3] = 1;
      }
    }
  }
  const d = levels[0].d;
  for (let i = 0; i < w * h; i += 1) {
    if (px[i * 4 + 3] > 0) continue;
    const a = d[i * 4 + 3] || 1;
    px[i * 4] = d[i * 4] / a; px[i * 4 + 1] = d[i * 4 + 1] / a; px[i * 4 + 2] = d[i * 4 + 2] / a; px[i * 4 + 3] = 255;
  }
}

const bakeScene = new THREE.Scene();
const dummyCam = new THREE.Camera();
for (const { m, size } of bakeList) {
  const [w, h] = size;
  const rt = new THREE.WebGLRenderTarget(w, h);
  bakeMat.uniforms.uHead.value = m.name === 'glowa' ? 1 : 0;
  const tmp = new THREE.Mesh(m.geometry, bakeMat);
  tmp.frustumCulled = false;
  tmp.matrixAutoUpdate = false;
  tmp.matrix.copy(m.matrixWorld);
  tmp.matrixWorld.copy(m.matrixWorld);
  bakeScene.add(tmp);
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(bakeScene, dummyCam);
  const px = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
  renderer.setRenderTarget(null);
  bakeScene.remove(tmp);
  let valid = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 0) valid += 1;
  (window.__stats = window.__stats || {})[m.name] = +(valid / (w * h)).toFixed(3);
  dilate(px, w, h);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // odwrócenie w pionie
  ctx.putImageData(img, 0, 0);
  (window.__tex = window.__tex || {})[m.name] = cv;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.mimeType = 'image/jpeg';
  t.wrapS = THREE.RepeatWrapping;
  m.material.map = t;
  m.material.emissiveMap = t;
  m.material.emissive = new THREE.Color(0xffffff);
  m.material.emissiveIntensity = 0.22;
  m.material.needsUpdate = true;
  window.__bake = (window.__bake || 0) + 1;
}

// słuchawki: grupa ze środkiem w środku pałąka; na głowie albo zsunięte na szyję
const headTop = Math.max(...C.glowa.map((r) => r[0]));
const EAR_Y = 1700;
const earRow = C.glowa.reduce((b, q) => (Math.abs(q[0] - EAR_Y) < Math.abs(b[0] - EAR_Y) ? q : b));
const halfW = (earRow[2] - earRow[1]) / 2;
const earC = [(earRow[1] + earRow[2]) / 2, EAR_Y, (earRow[3] + earRow[4]) / 2 - 20];
const phones = node('sluchawki', head, [0, 0, 0]);
{
  const R = halfW + 40;
  mesh(new THREE.TorusGeometry(R + 10, 16, 10, 48, Math.PI), mPhones, phones, [0, 10, 0], [0, 0, 0], [1, Math.min(1.3, (headTop - EAR_Y + 10) / (R + 10)), 1.8]);
  for (const sx of [-1, 1]) {
    const cup = node(`muszla${sx > 0 ? 'L' : 'R'}`, phones, [sx * (R + 6), -10, 0]);
    mesh(new THREE.CylinderGeometry(88, 88, 52, 32), mPhones, cup, [sx * 10, 0, 0], [0, 0, Math.PI / 2]);
    mesh(new THREE.TorusGeometry(68, 22, 10, 28), mCushion, cup, [-sx * 18, 0, 0], [0, Math.PI / 2, 0]);
    mesh(new THREE.CylinderGeometry(54, 54, 5, 28), std(0x2c2c30, 0.3, 0.5), cup, [sx * 37, 0, 0], [0, 0, Math.PI / 2]);
  }
}
root.updateMatrixWorld(true);
const earLocal = head.worldToLocal(new THREE.Vector3(...earC));
const PH_HEAD = { pos: earLocal.toArray(), rot: [0, 0, 0], s: 1 };
const PH_NECK = { pos: [earLocal.x, -10, earLocal.z + 95], rot: [-Math.PI / 2 + 0.75, 0, 0], s: 0.64 };

// ---------- animacje
// geometria jest już w pozie ze zdjęć, więc spoczynek = brak obrotów
const REST = {
  hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0],
  shoulderL: [0, 0, 0], elbowL: [0, 0, 0], shoulderR: [0, 0, 0], elbowR: [0, 0, 0],
  legL: [0, 0, 0], kneeL: [0, 0, 0], ankleL: [0, 0, 0], legR: [0, 0, 0], kneeR: [0, 0, 0], ankleR: [0, 0, 0],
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
    hipPos.push(hips.position.x, HIPS_Y + (f.y || 0) * 1.3, hips.position.z);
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
