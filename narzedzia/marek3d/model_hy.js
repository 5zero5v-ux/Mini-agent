// Model Mini-Agenta z kształtu z Miora 3D (hy_przygotuj.py → hy_*.bin): kolory wypalane z 4 zdjęć i zbliżeń głowy
// (ten sam sposób co model.js), szkielet i animacje ze starego model/marek.glb (te same nazwy stawów).
// Uruchamia: GENERATOR=hy node narzedzia/marek3d/generuj.js → model/marek.glb.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const B = await fetch('bryly.json').then((r) => r.json());
const D = await fetch('hy_dane.json').then((r) => r.json());
const bin = async (n, T) => new T(await (await fetch(`hy_${n}.bin`)).arrayBuffer());
const texLoader = new THREE.TextureLoader();
const loadTex = (url) => new Promise((ok, err) => texLoader.load(url, ok, undefined, err));

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(await bin('pozycje', Float32Array), 3));
geo.setAttribute('normal', new THREE.BufferAttribute(await bin('normalne', Float32Array), 3));
geo.setAttribute('uv', new THREE.BufferAttribute(await bin('uv', Float32Array), 2));
geo.setIndex(new THREE.BufferAttribute(await bin('indeksy', Uint32Array), 1));
geo.setAttribute('skinIndex', new THREE.BufferAttribute(await bin('kosci', Uint16Array), 4));
geo.setAttribute('skinWeight', new THREE.BufferAttribute(await bin('wagi', Float32Array), 4));

// szkielet: ta sama hierarchia i nazwy co w model.js
const old = await new GLTFLoader().loadAsync('szkielet_animacje.glb');
const J = D.stawy;
const PARENT = { hips: null, spine: 'hips', head: 'spine', sluchawki: 'head', shoulderL: 'spine', elbowL: 'shoulderL', handL: 'elbowL',
  shoulderR: 'spine', elbowR: 'shoulderR', handR: 'elbowR', legL: 'hips', kneeL: 'legL', ankleL: 'kneeL', legR: 'hips', kneeR: 'legR', ankleR: 'kneeR' };
const root = new THREE.Group();
root.name = 'MiniMarek';
const bones = {};
for (const n of Object.keys(PARENT)) {
  const b = new THREE.Bone();
  b.name = n;
  const p = PARENT[n];
  b.position.fromArray(J[n]).sub(p ? new THREE.Vector3().fromArray(J[p]) : new THREE.Vector3());
  bones[n] = b;
  (p ? bones[p] : root).add(b);
}
{
  // słuchawki: pusta kość z pozą spoczynkową ze starego modelu (słuchawki są częścią siatki)
  const o = old.scene.getObjectByName('sluchawki');
  bones.sluchawki.position.copy(o.position);
  bones.sluchawki.quaternion.copy(o.quaternion);
  bones.sluchawki.scale.copy(o.scale);
}
const mat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0 });
const m = new THREE.SkinnedMesh(geo, mat);
m.name = 'postac';
m.frustumCulled = false;
root.add(m);
root.updateMatrixWorld(true);
m.bind(new THREE.Skeleton(D.kosci.map((n) => bones[n])));
const bakeList = [{ m: new THREE.Mesh(geo, mat), size: [4096, 4096] }];
// ?zblizenia=1: realistyczne zbliżenia głowy (brązowe oczy) mają pierwszeństwo na głowie; domyślnie wygląd ze stylizowanych
// widoków, jak na filmie referencyjnym
bakeList[0].m.name = new URLSearchParams(location.search).get('zblizenia') === '1' ? 'glowa' : 'postac';
bakeList[0].m.updateMatrixWorld(true);
// ---------- wypalanie tekstur z 4 zdjęć
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setSize(64, 64);
const VIEWS = ['przod', 'lewy', 'tyl', 'prawy'];
const DIRS = { przod: [[1, 0, 0], [0, 0, 1]], tyl: [[-1, 0, 0], [0, 0, -1]], lewy: [[0, 0, -1], [1, 0, 0]], prawy: [[0, 0, 1], [-1, 0, 0]] };
const views = [];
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
// zdjęcia dopasowane do siatki (dopasuj.py); ?zrodla=stare – pierwotne widoki ze stylizowanych zdjęć
const Q = new URLSearchParams(location.search);
const DIR = Q.get('zrodla') === 'stare' ? '' : 'dopasowane/';
const OSTROSC = +(Q.get('ostrosc') || 6); // wykładnik wagi widoku: większy = mniej przenikania sąsiednich zdjęć
for (const k of VIEWS) {
  const R = B.reg[k];
  const [right, cam] = DIRS[k].map((v) => new THREE.Vector3(...v));
  const tex = await loadTex(`${DIR}widok_${k}.png`);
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
  const htex = await loadTex(`${DIR}widok_glowa_${k}.png`);
  const arm = await loadTex(`${DIR}reka_${k}.png`).catch(() => null);
  views.push({ tex, depth: rt.texture, right, cam, R, htex, arm, q: new THREE.Vector4(...GLOWA[k]) });
}

const bakeMat = new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(views.flatMap((v, i) => [
    [`t${i}`, { value: v.tex }], [`d${i}`, { value: v.depth }], [`r${i}`, { value: v.right }], [`c${i}`, { value: v.cam }],
    [`p${i}`, { value: new THREE.Vector4(v.R.c, v.R.s, v.R.bot, 0) }], [`s${i}`, { value: new THREE.Vector2(v.R.w, v.R.h) }],
    [`h${i}`, { value: v.htex }], [`q${i}`, { value: v.q }], [`a${i}`, { value: v.arm }], [`ma${i}`, { value: v.arm ? 1 : 0 }],
  ]).concat([['uHead', { value: 0 }], ['uPow', { value: OSTROSC }]])),
  vertexShader: `varying vec3 vW; varying vec3 vN; attribute float part; varying float vPart;
    void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); vPart = part;
      gl_Position = vec4(uv*2.-1., 0., 1.); }`,
  fragmentShader: `varying vec3 vW; varying vec3 vN; varying float vPart;
    ${[0, 1, 2, 3].map((i) => `uniform sampler2D a${i}; uniform float ma${i}; uniform sampler2D t${i}; uniform sampler2D d${i}; uniform vec3 r${i}; uniform vec3 c${i}; uniform vec4 p${i}; uniform vec2 s${i}; uniform sampler2D h${i}; uniform vec4 q${i};`).join('\n')}
    uniform float uHead; uniform float uPow; const float HEAD_Y = 1340.;
    vec4 view(sampler2D am, float ma, sampler2D t, sampler2D d, vec3 r, vec3 c, vec4 p, vec2 s, sampler2D h, vec4 q, vec3 P, vec3 N){
      vec2 px = vec2(p.x + dot(P,r)*p.y, p.z - P.y*p.y);
      vec2 uv = vec2(px.x/s.x, 1. - px.y/s.y);
      if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec4(0.);
      float dz = dot(P,c) + 5000.;
      float dm = texture2D(d, uv).r;
      float vis = step(dm - 10., dz);
      float f = dot(N, c);
      float w = vis * smoothstep(0.05, 0.45, f) * pow(max(f, 0.), uPow);
      bool isArm = vPart > 2.5 && vPart < 4.5;
      if (!isArm && ma > 0.5) w *= 1. - texture2D(am, uv).r;
      vec4 col = texture2D(t, uv);
      float wb = w * smoothstep(0.5, 1.0, col.a);
      vec4 res = vec4(col.rgb*wb, wb);
      if (uHead > 0.5 && P.y > HEAD_Y) {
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
      vec4 a = view(a0,ma0,t0,d0,r0,c0,p0,s0,h0,q0,vW,N) + view(a1,ma1,t1,d1,r1,c1,p1,s1,h1,q1,vW,N) + view(a2,ma2,t2,d2,r2,c2,p2,s2,h2,q2,vW,N) + view(a3,ma3,t3,d3,r3,c3,p3,s3,h3,q3,vW,N);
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

// części ciała (głowa, tułów, ręce, nogi): texele, których nie widać na żadnym zdjęciu (spód ramienia, wnętrze ud,
// bok tułowia pod pachą), są wypełniane tylko kolorem tej samej części – inaczej skóra dłoni wpływa na spodnie itp.
const GRUPY = { head: 1, sluchawki: 1, hips: 2, spine: 2, shoulderL: 3, elbowL: 3, handL: 3, shoulderR: 4, elbowR: 4, handR: 4,
  legL: 5, kneeL: 5, ankleL: 5, legR: 6, kneeR: 6, ankleR: 6 };
{
  const si = geo.getAttribute('skinIndex'); const sw = geo.getAttribute('skinWeight');
  const part = new Float32Array(si.count);
  for (let v = 0; v < si.count; v += 1) {
    const acc = {};
    for (let c = 0; c < 4; c += 1) {
      const g = GRUPY[D.kosci[si.getComponent(v, c)]];
      acc[g] = (acc[g] || 0) + sw.getComponent(v, c);
    }
    part[v] = +Object.entries(acc).sort((a, b) => b[1] - a[1])[0][0];
  }
  geo.setAttribute('part', new THREE.BufferAttribute(part, 1));
}
const partMat = new THREE.ShaderMaterial({
  vertexShader: 'attribute float part; varying float vP; void main(){ vP = part; gl_Position = vec4(uv*2.-1., 0., 1.); }',
  fragmentShader: 'varying float vP; void main(){ gl_FragColor = vec4(vP/255., 0., 0., 1.); }',
  side: THREE.DoubleSide,
  depthTest: false,
});

function dilateParts(px, w, h, labels) {
  const done = new Uint8Array(w * h);
  for (let p = 1; p <= 6; p += 1) {
    const tmp = new Uint8Array(px);
    let any = false;
    for (let i = 0; i < w * h; i += 1) {
      if (labels[i] !== p) tmp[i * 4 + 3] = 0;
      else if (px[i * 4 + 3] > 0) any = true;
    }
    if (!any) continue;
    dilate(tmp, w, h);
    for (let i = 0; i < w * h; i += 1) {
      if (labels[i] === p && px[i * 4 + 3] === 0) {
        px[i * 4] = tmp[i * 4]; px[i * 4 + 1] = tmp[i * 4 + 1]; px[i * 4 + 2] = tmp[i * 4 + 2]; done[i] = 1;
      }
    }
  }
  for (let i = 0; i < w * h; i += 1) if (done[i]) px[i * 4 + 3] = 255;
  dilate(px, w, h); // reszta (tło atlasu między wyspami UV)
}

// texele niewidoczne na zdjęciach: kolor rozlewany po siatce (od sąsiednich widocznych wierzchołków tej samej części),
// potem wpisany do tekstury z interpolacją po trójkątach – gładko, bez „pikselozy” kwadratów z wypełniania piramidą
function meshFill(px, w, h) {
  const pos = geo.getAttribute('position'); const uvA = geo.getAttribute('uv'); const partA = geo.getAttribute('part');
  const idx = geo.getIndex().array; const n = pos.count;
  // wierzchołki rozcięte na szwach UV mają te same współrzędne: wspólny numer
  const key = new Map(); const wid = new Int32Array(n); let nw = 0;
  for (let v = 0; v < n; v += 1) {
    const k = `${Math.round(pos.getX(v) * 10)},${Math.round(pos.getY(v) * 10)},${Math.round(pos.getZ(v) * 10)}`;
    let id = key.get(k);
    if (id === undefined) { id = nw; nw += 1; key.set(k, id); }
    wid[v] = id;
  }
  const part = new Float32Array(nw); for (let v = 0; v < n; v += 1) part[wid[v]] = partA.getX(v);
  const nb = Array.from({ length: nw }, () => new Set());
  for (let i = 0; i < idx.length; i += 3) {
    for (let a = 0; a < 3; a += 1) {
      const p = wid[idx[i + a]]; const q = wid[idx[i + (a + 1) % 3]];
      if (part[p] === part[q]) { nb[p].add(q); nb[q].add(p); }
    }
  }
  const col = new Float32Array(nw * 3); const cnt = new Float32Array(nw);
  for (let v = 0; v < n; v += 1) {
    const x0 = Math.floor(uvA.getX(v) * w); const y0 = Math.floor(uvA.getY(v) * h);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = Math.min(w - 1, Math.max(0, x0 + dx)); const y = Math.min(h - 1, Math.max(0, y0 + dy));
        const i = (y * w + x) * 4;
        if (px[i + 3] === 0) continue;
        const o = wid[v] * 3;
        col[o] += px[i]; col[o + 1] += px[i + 1]; col[o + 2] += px[i + 2]; cnt[wid[v]] += 1;
      }
    }
  }
  const known = new Uint8Array(nw);
  for (let v = 0; v < nw; v += 1) if (cnt[v] > 0) { known[v] = 1; for (let c = 0; c < 3; c += 1) col[v * 3 + c] /= cnt[v]; }
  // najpierw front (najbliższy znany), potem wygładzanie tylko nieznanych
  const has = known.slice(); let front = [];
  for (let v = 0; v < nw; v += 1) if (has[v]) front.push(v);
  while (front.length) {
    const next = [];
    for (const v of front) {
      for (const q of nb[v]) {
        if (has[q]) continue;
        let r = 0; let g = 0; let b = 0; let k = 0;
        for (const z of nb[q]) if (has[z]) { r += col[z * 3]; g += col[z * 3 + 1]; b += col[z * 3 + 2]; k += 1; }
        col[q * 3] = r / k; col[q * 3 + 1] = g / k; col[q * 3 + 2] = b / k; has[q] = 1; next.push(q);
      }
    }
    front = next;
  }
  for (let it = 0; it < 60; it += 1) {
    for (let v = 0; v < nw; v += 1) {
      if (known[v] || !has[v] || !nb[v].size) continue;
      let r = 0; let g = 0; let b = 0;
      for (const z of nb[v]) { r += col[z * 3]; g += col[z * 3 + 1]; b += col[z * 3 + 2]; }
      const k = nb[v].size;
      col[v * 3] = r / k; col[v * 3 + 1] = g / k; col[v * 3 + 2] = b / k;
    }
  }
  const vc = new Float32Array(n * 3);
  for (let v = 0; v < n; v += 1) for (let c = 0; c < 3; c += 1) vc[v * 3 + c] = col[wid[v] * 3 + c] / 255;
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', pos); g2.setAttribute('uv', uvA); g2.setAttribute('vcol', new THREE.BufferAttribute(vc, 3));
  g2.setIndex(geo.getIndex());
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'attribute vec3 vcol; varying vec3 vC; void main(){ vC = vcol; gl_Position = vec4(uv*2.-1., 0., 1.); }',
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
    side: THREE.DoubleSide, depthTest: false,
  });
  const sc = new THREE.Scene(); const mm = new THREE.Mesh(g2, mat); mm.frustumCulled = false; sc.add(mm);
  const rt = new THREE.WebGLRenderTarget(w, h);
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, new THREE.Camera());
  const fp = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, fp);
  renderer.setRenderTarget(null);
  let filled = 0;
  for (let i = 0; i < w * h; i += 1) {
    if (px[i * 4 + 3] > 0 || fp[i * 4 + 3] === 0) continue;
    px[i * 4] = fp[i * 4]; px[i * 4 + 1] = fp[i * 4 + 1]; px[i * 4 + 2] = fp[i * 4 + 2]; px[i * 4 + 3] = 255; filled += 1;
  }
  window.__wypelnione = filled;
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
  tmp.material = partMat;
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(bakeScene, dummyCam);
  const lp = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, lp);
  renderer.setRenderTarget(null);
  const labels = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) labels[i] = lp[i * 4 + 3] > 0 ? lp[i * 4] : 0;
  bakeScene.remove(tmp);
  let valid = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 0) valid += 1;
  (window.__stats = window.__stats || {})[m.name] = +(valid / (w * h)).toFixed(3);
  meshFill(px, w, h);
  dilate(px, w, h); // tło atlasu między wyspami UV (mipmapy)
  geo.deleteAttribute('part'); // tylko do wypalania, nie do pliku GLB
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
const clips = old.animations;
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
