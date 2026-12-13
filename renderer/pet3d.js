// Mini-Agent 3D: model ze szkieletem i animacjami (GLB/GLTF/FBX), ruch po pulpicie, taniec w rytm, czat.
import * as THREE from './vendor/three/build/three.module.js';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from './vendor/three/examples/jsm/loaders/FBXLoader.js';

const api = window.awatar || null; // null = podgląd w przeglądarce
const PREVIEW = !api;
const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const sayEl = $('say');
const chatEl = $('chat');
const logEl = $('log');
const formEl = $('chatForm');
const inputEl = $('chatInput');

const info = api ? await api.getConfig() : await previewInfo();
const cfg = info.config || {};
const M = cfg.model3d || {};

const SIZE = cfg.rozmiar || 220;            // wysokość postaci w px
const CW = Math.round(SIZE * 1.7);          // płótno wędruje razem z postacią
const CH = Math.round(SIZE * 1.6);
const FEET = 0.84;                          // stopy na 84% wysokości płótna
const SPEED = cfg.predkosc || 60;
const BPM = cfg.bpm || 150;
const LINES = cfg.teksty || ['Unc, unc, unc…', 'Kliknij, pogadamy.'];
const DEG = Math.PI / 180;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
const now = () => performance.now() / 1000;
const ground = () => window.innerHeight - (cfg.odstepOdDolu || 0) - (PREVIEW ? 30 : 0);

// ---------- scena
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(CW, CH);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = M.ekspozycja || 1.0;

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a48, 1.5));
const key = new THREE.DirectionalLight(0xffffff, 2.3);
key.position.set(260, 520, 700);
scene.add(key);
const rim = new THREE.DirectionalLight(0xc4d6ff, 1.3);
rim.position.set(-520, 380, -520);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffe0c4, 0.6);
fill.position.set(-420, 120, 420);
scene.add(fill);

// kamera ortogonalna (1 jednostka = 1 px), lekko z góry
const camera = new THREE.OrthographicCamera(-CW / 2, CW / 2, CH / 2, -CH / 2, 1, 8000);
const TILT = 8 * DEG;
camera.position.set(0, SIZE * 0.5 + Math.sin(TILT) * 3000, Math.cos(TILT) * 3000);
camera.lookAt(0, SIZE * 0.5, 0);
camera.updateMatrixWorld();
camera.updateProjectionMatrix();
{
  const p = new THREE.Vector3(0, 0, 0).project(camera);
  const d = FEET * CH - ((1 - p.y) / 2) * CH;
  camera.top += d;
  camera.bottom += d;
  camera.updateProjectionMatrix();
}

const tiltG = new THREE.Group();      // przechył i przysiad (oś w stopach)
const flipG = new THREE.Group();      // salto (oś w połowie wysokości)
const turnG = new THREE.Group();      // obrót w stronę ruchu
flipG.position.y = SIZE * 0.5;
turnG.position.y = -SIZE * 0.5;
scene.add(tiltG);
tiltG.add(flipG);
flipG.add(turnG);

const shadow = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.5)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.scale.set(SIZE * 0.62, SIZE * 0.36, 1);
  m.position.y = 0.5;
  m.renderOrder = -1;
  scene.add(m);
  return m;
})();

// ---------- model i animacje
const gltfLoader = new GLTFLoader();
const fbxLoader = new FBXLoader();
async function loadAny(url) {
  const ext = (url.split(/[?#]/)[0].split('.').pop() || '').toLowerCase();
  if (ext === 'fbx') {
    const o = await fbxLoader.loadAsync(url);
    return { root: o, clips: o.animations || [] };
  }
  const g = await gltfLoader.loadAsync(url);
  return { root: g.scene, clips: g.animations || [] };
}
const countVerts = (o) => {
  let n = 0;
  o.traverse((m) => { if (m.isMesh && m.geometry?.attributes?.position) n += m.geometry.attributes.position.count; });
  return n;
};

const loaded = [];
for (const f of info.modelFiles || []) {
  try {
    const r = await loadAny(f.url);
    loaded.push({ ...f, ...r, verts: countVerts(r.root) });
  } catch (err) {
    console.warn(`Nie wczytałem ${f.name}: ${err.message}`);
  }
}
const main = loaded.find((l) => l.name === M.plik && l.verts) || loaded.filter((l) => l.verts).sort((a, b) => b.verts - a.verts)[0];

let model = null;
let mixer = null;
let HW = SIZE * 0.3; // połowa szerokości do trafiania kursorem
const actions = {};
const joints = {}; // barki i biodra – rozłożenie rąk i nóg przy gwieździe
const ROLES = {
  chod: /walk|chod/i,
  bezczynnosc: /idle|breath|stand|bezczyn/i,
  taniec: /danc|shuffl|rave|taniec/i,
  salto: /flip|salto|somersault|jump/i,
  machanie: /wave|hello|greet|mach/i,
  mowienie: /talk|speak|yes|mowi/i,
  spadanie: /fall|spad/i,
  oparcie: /lean|opar/i,
  sluchawki: /headphone|sluchawk/i,
};

if (main) {
  model = main.root;
  model.rotation.y = (M.obrotY || 0) * DEG;
  model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const sz = box.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(SIZE / sz.y);
  model.updateMatrixWorld(true);
  box.setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x;
  model.position.z -= c.z;
  model.position.y -= box.min.y;
  HW = clamp((box.max.x - box.min.x) / 2, SIZE * 0.18, SIZE * 0.4);
  turnG.add(model);
  for (const n of ['shoulderL', 'shoulderR', 'legL', 'legR', 'elbowL', 'elbowR', 'handR', 'head', 'kneeL', 'kneeR', 'spine']) {
    const o = model.getObjectByName(n);
    if (o) joints[n] = { o, base: null };
  }
  mixer = new THREE.AnimationMixer(model);

  const generic = (n) => /^(mixamo\.com|take ?\d*|animation|default|)$/i.test(n || '');
  const all = loaded.flatMap((l) => l.clips.map((clip) => ({ clip, file: l.name, label: generic(clip.name) ? l.name : clip.name })));
  const findClip = (role) => {
    const ref = (M.animacje || {})[role];
    if (ref === '') return null;
    if (ref) {
      const [file, name] = ref.split('#');
      const inFile = all.filter((a) => a.file === file);
      if (inFile.length) return (name ? inFile.find((a) => a.clip.name === name) : inFile[0])?.clip || null;
      return (all.find((a) => a.clip.name === ref) || all.find((a) => a.label.toLowerCase().includes(ref.toLowerCase())))?.clip || null;
    }
    const c2 = all.filter((a) => ROLES[role].test(a.label)).sort((a, b) => a.label.length - b.label.length);
    return c2[0]?.clip || null;
  };
  // ruch korzenia (biodra) w poziomie usuwamy – postać przesuwa program, nie animacja
  const stripRoot = (clip) => {
    const cl = clip.clone();
    for (const t of cl.tracks) {
      if (!t.name.endsWith('.position')) continue;
      if (!/hips|root|pelvis/i.test(t.name.slice(0, -9))) continue;
      const v = t.values;
      for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
    }
    return cl;
  };
  for (const role of Object.keys(ROLES)) {
    const clip = findClip(role);
    if (!clip) continue;
    const a = mixer.clipAction(role === 'salto' && M.saltoProceduralne === false ? clip : stripRoot(clip));
    if (role === 'salto' || role === 'machanie' || role === 'sluchawki') {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions[role] = a;
  }
  console.log('Model:', main.name, 'animacje:', JSON.stringify(Object.fromEntries(Object.entries(actions).map(([k, a]) => [k, a.getClip().name]))));
}

let current = null;
function play(role, { fade = 0.3, ts = 1, restart = false } = {}) {
  const next = actions[role] || actions.bezczynnosc;
  if (!next) return null;
  next.setEffectiveTimeScale(ts);
  if (current === next && !restart) return next;
  next.reset();
  next.setEffectiveWeight(1);
  next.fadeIn(fade);
  next.play();
  if (current && current !== next) current.fadeOut(fade);
  current = next;
  return next;
}

// ---------- stan postaci
const S = {
  mode: 'walk', t: 0, dur: rand(4, 8),
  x: rand(SIZE, Math.max(SIZE + 1, window.innerWidth - SIZE)), dir: Math.random() < 0.5 ? -1 : 1,
  lift: 0, vy: 0, phase: 0, face: 0, leanDir: 1, danceX: 0, landT: -10, talkT: -10, dragRot: 0, waveUntil: 0,
};
function setMode(mode, dur = 0) {
  S.mode = mode;
  S.t = 0;
  S.dur = dur;
  if (mode === 'dance') {
    S.danceX = S.x;
    if (actions.sluchawki) play('sluchawki', { restart: true, fade: 0.25 });
  }
  if (mode === 'flip') play('salto', { restart: true, fade: 0.15 });
  if (mode !== 'zniknij' && mode !== 'pojaw' && portalMesh?.visible) closePortalNow();
  if (mode === 'odpoczynek') {
    S.atEdge = false;
    if (S.rest !== 'medytacja') S.leanDir = S.x > window.innerWidth / 2 ? 1 : -1;
  }
  if (mode === 'zniknij' || mode === 'pojaw') {
    closePortalNow();
    if (chatOpen) closeChat();
    if (menuOpen) closeMenu();
    if (mode === 'zniknij') {
      const room = window.innerWidth - S.x;
      if (S.x < SIZE * 1.2) S.dir = 1; else if (room < SIZE * 1.2) S.dir = -1;
      say('Znikam – do zobaczenia!', 1.6);
    }
  }
  if (mode === 'gwiazda') {
    // gwiazda w stronę, gdzie jest miejsce
    const room = window.innerWidth - S.x;
    if (S.x < SIZE * 1.6) S.dir = 1; else if (room < SIZE * 1.6) S.dir = -1;
  }
}
function pickNext() {
  if (chatOpen) return setMode('chat');
  if (S.resting) return setMode('odpoczynek');
  if (musicOn()) return setMode('dance');
  const r = Math.random();
  if (r < 0.08) return setMode('flip', 1.1);
  if (r < 0.14) return setMode('gwiazda', 1.5);
  if (r < 0.36) return setMode('idle', rand(2.5, 5));
  if (r < 0.46) {
    say(LINES[Math.floor(Math.random() * LINES.length)]);
    return setMode('idle', rand(2.5, 4));
  }
  if (Math.random() < 0.35) S.dir *= -1;
  return setMode('walk', rand(4, 9));
}

// ---------- rytm (filtr 150 Hz + obwiednia RMS)
const beat = { last: -10, interval: 60 / BPM, count: 0, metro: false, nextMetro: 0 };
function onBeat(t) {
  const d = t - beat.last;
  if (d > 0.25 && d < 0.8) beat.interval = beat.interval * 0.75 + d * 0.25;
  beat.last = t;
  beat.count += 1;
}
const musicOn = () => now() - beat.last < Math.max(1.6, beat.interval * 3);

class BeatDetector {
  constructor(ctx, source) {
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 150;
    this.an = ctx.createAnalyser();
    this.an.fftSize = 1024;
    source.connect(this.lp);
    this.lp.connect(this.an);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.an.connect(mute);
    mute.connect(ctx.destination);
    this.buf = new Float32Array(this.an.fftSize);
    this.hist = [];
    this.prevAbove = false;
    this.lastBeat = 0;
  }

  tick(t) {
    this.an.getFloatTimeDomainData(this.buf);
    let e = 0;
    for (let i = 0; i < this.buf.length; i += 1) e += this.buf[i] * this.buf[i];
    e = Math.sqrt(e / this.buf.length);
    this.hist.push(e);
    if (this.hist.length > 45) this.hist.shift();
    const avg = this.hist.reduce((a, b) => a + b, 0) / this.hist.length;
    const above = e > avg * 1.3 && e > 0.02;
    if (above && !this.prevAbove && t - this.lastBeat > 0.24) {
      this.lastBeat = t;
      onBeat(t);
    }
    this.prevAbove = above;
  }
}

let actx = null;
const audioCtx = () => {
  if (!actx) actx = new AudioContext();
  if (actx.state === 'suspended') actx.resume();
  return actx;
};
const detectors = { music: null, listen: null };
let musicEl = null;
let listenStream = null;

async function startMusic() {
  if (!info.musicUrl) { say('Wrzuć plik z muzyką do folderu „muzyka”.'); return false; }
  const c = audioCtx();
  if (!musicEl) {
    musicEl = new Audio(info.musicUrl);
    musicEl.loop = true;
    const src = c.createMediaElementSource(musicEl);
    const gain = c.createGain();
    gain.gain.value = cfg.muzyka?.glosnosc ?? 0.6;
    src.connect(gain);
    gain.connect(c.destination);
    detectors.music = new BeatDetector(c, src);
    const startAt = cfg.muzyka?.startOd || 0;
    if (startAt) {
      await new Promise((ok) => { if (musicEl.readyState >= 1) ok(); else musicEl.addEventListener('loadedmetadata', ok, { once: true }); });
      if (startAt < musicEl.duration) musicEl.currentTime = startAt;
    }
  }
  try {
    await musicEl.play();
    say(`Gramy: ${info.musicName || 'muzyka'}`);
    return true;
  } catch (err) {
    say(`Nie mogę odtworzyć muzyki: ${err.message}`);
    return false;
  }
}
function stopMusic() { if (musicEl) musicEl.pause(); }
async function startListen() {
  if (PREVIEW || listenStream) return false;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    stream.getVideoTracks().forEach((tr) => tr.stop());
    if (!stream.getAudioTracks().length) throw new Error('system nie udostępnia dźwięku');
    const c = audioCtx();
    detectors.listen = new BeatDetector(c, c.createMediaStreamSource(stream));
    listenStream = stream;
    return true;
  } catch (err) {
    console.warn('Nasłuch dźwięku z komputera niedostępny:', err.message);
    api?.setMenuState({ listen: false });
    return false;
  }
}
function stopListen() {
  if (listenStream) listenStream.getTracks().forEach((tr) => tr.stop());
  listenStream = null;
  detectors.listen = null;
}

// ---------- dymek
let sayUntil = 0;
function say(text, dur = 3) {
  if (chatOpen) return;
  sayEl.textContent = text;
  sayEl.classList.remove('hidden');
  sayUntil = now() + dur;
}

// ---------- pętla
let lastT = now();
function frame() {
  const t = now();
  const dt = Math.min(0.05, t - lastT);
  lastT = t;
  update(t, dt);
  requestAnimationFrame(frame);
}

function update(t, dt) {
  const vw = window.innerWidth;
  const gy = ground();
  if (beat.metro && t >= beat.nextMetro) { onBeat(t); beat.nextMetro = t + 60 / BPM; }
  if (detectors.music && musicEl && !musicEl.paused) detectors.music.tick(t);
  if (detectors.listen) detectors.listen.tick(t);

  S.t += dt;
  let tilt = 0; let flipX = 0; let rollZ = 0; let star = 0; let spin = 0; let phoneK = 0; let restK = 0; let offX = 0; let offY = 0; let gscale = 1; let sx = 1; let sy = 1; let faceT = 0;
  const minX = HW + 4;
  const maxX = vw - HW - 4;

  if (['walk', 'idle', 'lean'].includes(S.mode) && musicOn()) {
    setMode('dance');
    if (Math.random() < 0.5) say('Unc, unc, unc!', 1.8);
  }

  switch (S.mode) {
    case 'walk': {
      play('chod', { ts: clamp(SPEED / (M.predkoscChodu || 60), 0.5, 2) });
      faceT = S.dir * 65 * DEG;
      if (!actions.chod) {
        S.phase += dt * Math.PI * 2 * 1.1;
        tilt = 3 * Math.sin(S.phase);
        S.lift = (1 - Math.abs(Math.sin(S.phase))) * SIZE * 0.02;
      } else S.lift = 0;
      S.x += S.dir * SPEED * dt;
      if (S.x <= minX || S.x >= maxX) {
        S.x = clamp(S.x, minX, maxX);
        if (Math.random() < 0.6) { S.leanDir = S.x >= maxX ? 1 : -1; setMode('lean', rand(3, 6)); } else S.dir *= -1;
      } else if (S.t > S.dur) { S.lift = 0; pickNext(); }
      break;
    }
    case 'idle': {
      play(t < S.waveUntil && actions.machanie ? 'machanie' : 'bezczynnosc');
      tilt = 2.5 * Math.sin(S.t * Math.PI * 2 * 0.45); // buja się na boki
      S.lift = 0;
      if (S.t > S.dur) pickNext();
      break;
    }
    case 'lean': {
      play(actions.oparcie ? 'oparcie' : 'bezczynnosc');
      const k = ease(clamp(S.t / 0.5, 0, 1));
      const ang = 9;
      const reach = HW + Math.sin(ang * DEG) * SIZE * 0.55 + 2;
      const target = S.leanDir > 0 ? vw - reach : reach;
      S.x += (target - S.x) * Math.min(1, dt * 4);
      tilt = S.leanDir * ang * k;
      faceT = -S.leanDir * 25 * DEG * k;
      S.lift = 0;
      if (S.t > S.dur) { S.dir = -S.leanDir; setMode('walk', rand(4, 8)); }
      break;
    }
    case 'flip': {
      const crouch = 0.15;
      if (S.t < crouch) {
        const p = S.t / crouch;
        sy = 1 - 0.1 * p;
        sx = 1 + 0.05 * p;
        S.lift = 0;
      } else {
        const p = clamp((S.t - crouch) / (S.dur - crouch), 0, 1);
        if (M.saltoProceduralne !== false) {
          S.lift = 4 * SIZE * 0.85 * p * (1 - p);
          flipX = -Math.PI * 2 * ease(p);
        }
        S.x = clamp(S.x + S.dir * SPEED * 0.6 * dt, minX, maxX);
        if (p >= 1) { S.lift = 0; S.landT = t; pickNext(); }
      }
      break;
    }
    case 'zniknij': {
      // telefon → klik → czarna dziura obok → wskakuje do niej
      play('bezczynnosc');
      const T = ZNIKNIJ;
      const tt = S.t;
      S.lift = 0;
      faceT = 0;
      phoneK = tt < T.tel ? tt / T.tel : tt < T.chowaj ? 1 : Math.max(0, 1 - (tt - T.chowaj) / 0.3);
      if (tt > T.klik && !portal.dziura) openPortal('ziemia', S.dir * SIZE * 0.42, 0);
      if (tt > T.skok) {
        const p = clamp((tt - T.skok) / T.lot, 0, 1);
        offX = portal.x * ease(Math.min(1, p * 1.3));
        offY = SIZE * 0.45 * Math.sin(Math.PI * Math.min(p * 1.25, 1)) - (p > 0.6 ? SIZE * 1.1 * ((p - 0.6) / 0.4) ** 1.5 : 0);
        spin = S.dir * Math.PI * 1.5 * ease(p);
        gscale = 1 - 0.35 * p;
        clipBelow = p > 0.45;
        if (p >= 1 && !portal.zamykam) { portal.zamykam = tt; }
      }
      if (portal.zamykam && tt - portal.zamykam > 0.45) { closePortalNow(); setMode('ukryty'); if (api) api.menuAction('schowaj-teraz'); }
      break;
    }
    case 'ukryty': S.lift = 0; break;
    case 'odpoczynek': {
      if (S.rest === 'medytacja') {
        play('bezczynnosc');
        faceT = 0;
        restK = Math.min(1, S.t / 0.8);
        // siad po turecku: tułów w dół, potem lekkie unoszenie się i oddech
        const drop = SIZE * (S.dbgSiad ?? M.poza?.siad ?? 0.05);
        const fl = S.t > 1.2 ? SIZE * 0.04 * (1 + Math.sin((S.t - 1.2) * 1.3)) * Math.min(1, (S.t - 1.2) / 1.5) : 0;
        offY = -drop * ease(restK) + fl;
        sy = 1 + 0.012 * Math.sin(S.t * 1.3);
        S.lift = 0;
        if (S.t > 6 && Math.random() < dt * 0.04) say('Ommm…', 2.2);
      } else {
        const reach = HW + 2;
        const target = S.leanDir > 0 ? vw - reach : reach;
        if (Math.abs(S.x - target) > 3 && !S.atEdge) {
          // najpierw dochodzi do najbliższej krawędzi ekranu
          play('chod', { ts: clamp(SPEED / (M.predkoscChodu || 60), 0.5, 2) });
          S.dir = Math.sign(target - S.x) || 1;
          faceT = S.dir * 65 * DEG;
          S.x += S.dir * Math.min(SPEED * 1.3 * dt, Math.abs(target - S.x));
          S.t = 0;
        } else {
          S.atEdge = true;
          play('bezczynnosc');
          restK = Math.min(1, S.t / 0.6);
          const ang = 7;
          tilt = S.leanDir * ang * ease(restK);
          faceT = -S.leanDir * 20 * DEG * ease(restK);
          S.x = target - S.leanDir * Math.sin(ang * DEG) * SIZE * 0.5 * ease(restK);
          if (S.t > 8 && Math.random() < dt * 0.03) say(['Odpoczywam.', 'Nic mi się nie chce.', 'Daj znać, jak coś.'][Math.floor(Math.random() * 3)], 2.2);
        }
        S.lift = 0;
      }
      if (!S.resting) { S.lift = 0; pickNext(); }
      break;
    }
    case 'pojaw': {
      // nad ziemią otwiera się dziura i Mini-Agent z niej wypada
      play('spadanie' in actions ? 'spadanie' : 'bezczynnosc');
      const T = POJAW;
      const tt = S.t;
      S.lift = 0;
      if (!portal.dziura && !portal.zamknieta) openPortal('powietrze', 0, SIZE * 1.02);
      if (tt >= T.wypad) {
        const p = clamp((tt - T.wypad) / T.spad, 0, 1);
        offY = SIZE * 0.78 * (1 - p * p);
        gscale = 0.45 + 0.55 * Math.min(1, p * 1.6);
        flipX = -Math.PI * 2 * ease(Math.min(1, p * 1.1));
        if (p >= 1) {
          S.landT = t;
          portal.zamykam = portal.zamykam || tt;
          offY = 0;
          gscale = 1;
          flipX = 0;
        }
      }
      if (portal.zamykam && tt - portal.zamykam > 0.45) { closePortalNow(); portal.zamknieta = false; S.lift = 0; pickNext(); }
      break;
    }
    case 'gwiazda': {
      // gwiazda: przodem do ekranu, ręce i nogi rozłożone, obrót w płaszczyźnie ekranu w stronę ruchu
      play('bezczynnosc');
      const prep = 0.2;
      if (S.t < prep) {
        star = S.t / prep;
        S.lift = 0;
      } else {
        const p = clamp((S.t - prep) / (S.dur - prep), 0, 1);
        const a = Math.PI * 2 * ease(p);
        star = p < 0.85 ? 1 : 1 - (p - 0.85) / 0.15;
        rollZ = -S.dir * a;
        // oś obrotu w biodrach (0,5 wysokości) – w poziomie opuszczamy ją, żeby dłonie dotykały ziemi
        S.lift = -SIZE * 0.17 * Math.abs(Math.sin(a)) * (1 - Math.abs(Math.cos(a)) * 0.2);
        S.x = clamp(S.x + S.dir * SIZE * 1.1 * dt / (S.dur - prep), minX, maxX);
        if (p >= 1) { S.lift = 0; S.landT = t; star = 0; pickNext(); }
      }
      break;
    }
    case 'dance': {
      const bpmNow = 60 / beat.interval;
      // najpierw słuchawki z szyi na uszy, potem taniec
      if (actions.sluchawki && S.t < actions.sluchawki.getClip().duration - 0.25) play('sluchawki');
      else play('taniec', { ts: clamp(bpmNow / (M.bpmTanca || 120), 0.6, 1.8) });
      const p = clamp((t - beat.last) / beat.interval, 0, 1.25);
      const pp = Math.min(p, 1);
      const k = beat.count;
      const sq = Math.exp(-p * 7);
      sy = 1 - 0.06 * sq;
      sx = 1 + 0.04 * sq;
      S.lift = Math.sin(Math.PI * pp) * SIZE * 0.03;
      if (!actions.taniec) tilt = 7 * Math.sin(Math.PI * (k + pp));
      const bar = k % 16;
      if (bar >= 14) { // co 16 uderzeń obrót w rytm
        const q = ((bar - 14) + pp) / 2;
        spin = Math.PI * 2 * ease(q);
        S.lift = Math.sin(Math.PI * q) * SIZE * 0.25;
      }
      S.x = clamp(S.danceX + SIZE * 0.06 * Math.sin((Math.PI * (k + pp)) / 4), minX, maxX);
      if (!musicOn() && !beat.metro) { S.lift = 0; pickNext(); }
      break;
    }
    case 'chat': {
      if (t < S.waveUntil) play('machanie');
      else play(t - S.talkT < 0.4 && actions.mowienie ? 'mowienie' : 'bezczynnosc');
      tilt = 1.5 * Math.sin(S.t * Math.PI * 2 * 0.35);
      S.lift = 0;
      if (!chatOpen) pickNext();
      break;
    }
    case 'drag': {
      play(actions.spadanie ? 'spadanie' : 'bezczynnosc');
      tilt = S.dragRot;
      S.dragRot *= 0.9;
      break;
    }
    case 'fall': {
      play(actions.spadanie ? 'spadanie' : 'bezczynnosc');
      S.vy += 2600 * dt;
      S.lift -= S.vy * dt;
      tilt = S.dragRot;
      S.dragRot *= 0.92;
      if (S.lift <= 0) { S.lift = 0; S.vy = 0; S.landT = t; setMode(chatOpen ? 'chat' : 'idle', 1.2); }
      break;
    }
    default: pickNext();
  }

  const land = t - S.landT;
  if (land < 0.25) { const e = 1 - land / 0.25; sy *= 1 - 0.12 * e; sx *= 1 + 0.07 * e; }

  S.x = clamp(S.x, minX, maxX);
  S.face += (faceT - S.face) * Math.min(1, dt * 6);
  if (S.dbgFace != null) S.face = S.dbgFace; // tylko do podglądu póz w testach
  turnG.rotation.y = S.face + spin;
  flipG.rotation.x = flipX;
  flipG.rotation.z = rollZ;
  tiltG.rotation.z = -tilt * DEG;
  tiltG.scale.set(sx * gscale, sy * gscale, sx * gscale);
  tiltG.position.set(offX, offY, 0);
  if (model) model.visible = S.mode !== 'ukryty' && !(S.mode === 'pojaw' && S.t < POJAW.wypad);
  shadow.visible = !model || (model.visible && !clipBelow);
  shadow.position.y = 0.5 - S.lift;
  shadow.material.opacity = clamp(1 - S.lift / (SIZE * 0.9), 0.15, 1);
  restoreStar();
  if (mixer) mixer.update(dt);
  const pose = {};
  starPose(pose, S.mode === 'gwiazda' ? star : 0);
  if (phoneK > 0) {
    // telefon w prawej dłoni przed klatką: przedramię do góry, ramię lekko do przodu
    (pose.shoulderR = pose.shoulderR || []).push(['x', -(M.telefonBark ?? 25) * DEG * phoneK]);
    (pose.elbowR = pose.elbowR || []).push(['x', -(M.telefonLokiec ?? 95) * DEG * phoneK]);
  }
  if (restK > 0) restPose(pose, S.rest, restK, t);
  applyPose(pose);
  portalUpdate(t, phoneK);
  renderer.render(scene, camera);

  const feetY = gy - S.lift;
  canvas.style.transform = `translate(${S.x - CW / 2}px, ${feetY - CH * FEET}px)`;
  const headTop = feetY - SIZE * 1.02;
  if (!sayEl.classList.contains('hidden')) {
    if (t > sayUntil || chatOpen || menuOpen) sayEl.classList.add('hidden');
    const w = sayEl.offsetWidth;
    sayEl.style.left = `${clamp(S.x - w / 2, 6, vw - w - 6)}px`;
    sayEl.style.top = `${Math.max(6, headTop - sayEl.offsetHeight - 10)}px`;
  }
  if (chatOpen) placeChat(headTop, vw);
  if (menuOpen) placeEl(menuEl, headTop, vw);
  updateHover();
}

const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const addPose = (pose, n, ax, ang) => (pose[n] = pose[n] || []).push([ax, ang]);
function applyPose(pose) {
  // na wierzch animacji ze szkieletu; przed następnym mixer.update() stawy wracają (restoreStar)
  for (const [n, rots] of Object.entries(pose)) {
    const j = joints[n];
    if (!j || !rots.length) continue;
    if (!j.base) j.base = j.o.quaternion.clone();
    for (const [ax, ang] of rots) j.o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(AX[ax], ang));
  }
}
// odpoczynek: medytacja po turecku albo oparcie o krawędź z założonymi rękami (kąty do strojenia w model3d)
const P = (n, d) => (S.dbgPoza?.[n] ?? M.poza?.[n] ?? d) * DEG;
function restPose(pose, typ, k, t) {
  const e = ease(clamp(k, 0, 1));
  if (typ === 'medytacja') {
    for (const L of ['L', 'R']) {
      const sd = L === 'L' ? 1 : -1;
      addPose(pose, `leg${L}`, 'x', -P('udoX', 95) * e);
      addPose(pose, `leg${L}`, 'z', sd * P('udoZ', 40) * e);
      addPose(pose, `knee${L}`, 'x', P('kolanoX', 120) * e);
      addPose(pose, `knee${L}`, 'z', -sd * P('kolanoZ', 60) * e);
      addPose(pose, `shoulder${L}`, 'z', sd * P('barkZ', 14) * e);
      addPose(pose, `shoulder${L}`, 'x', -P('barkX', 18) * e);
      addPose(pose, `elbow${L}`, 'x', -P('lokiecX', 55) * e);
    }
    addPose(pose, 'head', 'x', P('glowaX', 8) * e * (0.8 + 0.2 * Math.sin(t * 0.9)));
  } else {
    // założone ręce: ramiona lekko do przodu, przedramiona zgięte i skrzyżowane przed klatką
    for (const L of ['L', 'R']) {
      const sd = L === 'L' ? 1 : -1;
      addPose(pose, `shoulder${L}`, 'x', -P('rekaX', 28) * e);
      addPose(pose, `shoulder${L}`, 'z', -sd * P('rekaZ', 10) * e);
      // kolejność: najpierw obrót wokół ramienia (y), potem zgięcie łokcia (x) – przedramię idzie do środka
      addPose(pose, `elbow${L}`, 'y', -sd * P('przedramieY', 70) * e);
      addPose(pose, `elbow${L}`, 'x', -P('przedramieX', 90) * e);
    }
    addPose(pose, 'legL', 'x', -P('nogaX', 6) * e);
  }
}
function starPose(pose, k) {
  // gwiazda: ręce w górę na boki (~150°), nogi w rozkrok (~35°)
  const e = ease(clamp(k, 0, 1));
  if (!e) return;
  for (const n of ['shoulderL', 'shoulderR', 'legL', 'legR']) {
    const side = n.endsWith('L') ? 1 : -1;
    (pose[n] = pose[n] || []).push(['z', (n.startsWith('shoulder') ? 150 : 35) * DEG * e * side * (M.gwiazdaStrona || 1)]);
  }
}
function restoreStar() {
  for (const j of Object.values(joints)) if (j.base) { j.o.quaternion.copy(j.base); j.base = null; }
}

// odpoczynek włącza się z menu i trwa, aż Marek kliknie „Wstań” (ten sam przycisk)
function toggleRest(typ) {
  if (S.resting && S.rest === typ) { S.resting = false; say('Wracam do roboty!', 1.6); pickNext(); return; }
  S.resting = true;
  S.rest = typ;
  setMode('odpoczynek');
  say(typ === 'medytacja' ? 'Chwila spokoju…' : 'Oprę się na chwilę.', 1.8);
}

// ---------- czarna dziura i telefon (chowanie / pojawianie się)
const ZNIKNIJ = { tel: 0.35, klik: 1.05, chowaj: 1.45, skok: 1.75, lot: 0.85 };
const POJAW = { wypad: 0.55, spad: 0.75 };
let clipBelow = false;
const groundClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
renderer.localClippingEnabled = true;
const portalMat = new THREE.ShaderMaterial({
  transparent: true,
  depthTest: false,
  uniforms: { uT: { value: 0 }, uOpen: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec2 vUv; uniform float uT; uniform float uOpen;
    void main(){
      vec2 p = vUv*2.-1.; float r = length(p);
      if (r > 1.) discard;
      float a = atan(p.y, p.x) + 5.*(1.-r) + uT*3.5;
      float smug = 0.5 + 0.5*sin(a*5. + r*9.);
      float rim = smoothstep(0.55, 0.92, r) * (1. - smoothstep(0.92, 1.0, r));
      vec3 col = mix(vec3(0.01,0.0,0.03), vec3(0.45,0.2,0.95), rim*(0.55+0.45*smug));
      col += vec3(0.25,0.6,1.0) * pow(rim, 3.) * 0.8;
      float alpha = smoothstep(1.0, 0.9, r) * uOpen;
      gl_FragColor = vec4(col, alpha);
    }`,
});
const portalMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48), portalMat);
portalMesh.renderOrder = -1;
portalMesh.visible = false;
scene.add(portalMesh);
const portal = { dziura: false, typ: '', x: 0, y: 0, start: 0, zamykam: 0, zamknieta: false };
function openPortal(typ, x, y) {
  Object.assign(portal, { dziura: true, typ, x, y, start: S.t, zamykam: 0 });
  portalMesh.visible = true;
}
function closePortalNow() {
  Object.assign(portal, { dziura: false, zamykam: 0 });
  portalMesh.visible = false;
  clipBelow = false;
}
const phone = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.BoxGeometry(SIZE * 0.06, SIZE * 0.115, SIZE * 0.009),
    new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.35, metalness: 0.6 }));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 0.052, SIZE * 0.1),
    new THREE.MeshBasicMaterial({ color: 0x48c8ff }));
  screen.position.z = SIZE * 0.0047;
  phone.add(body, screen);
  phone.userData.screen = screen;
}
phone.visible = false;
turnG.add(phone);
const tmpV = new THREE.Vector3();
function portalUpdate(t, phoneK) {
  // telefon trzymany w prawej dłoni, ekranem do twarzy (lekko do kamery); błysk ekranu przy kliknięciu
  phone.visible = phoneK > 0.05;
  if (phone.visible) {
    const hand = joints.handR?.o;
    if (hand) { hand.getWorldPosition(tmpV); turnG.worldToLocal(tmpV); phone.position.copy(tmpV); phone.position.y += SIZE * 0.03; }
    else phone.position.set(-SIZE * 0.1, SIZE * 0.55, SIZE * 0.14);
    phone.position.z += SIZE * 0.04;
    phone.rotation.set(-0.5, 0.35, 0);
    phone.scale.setScalar(Math.max(0.01, Math.min(1, phoneK * 1.5)));
    const flash = S.mode === 'zniknij' && Math.abs(S.t - ZNIKNIJ.klik) < 0.12;
    phone.userData.screen.material.color.setHex(flash ? 0xffffff : 0x48c8ff);
  }
  renderer.clippingPlanes = clipBelow ? [groundClip] : [];
  if (!portalMesh.visible) return;
  const open = clamp((S.t - portal.start) / 0.35, 0, 1);
  const close = portal.zamykam ? clamp((S.t - portal.zamykam) / 0.4, 0, 1) : 0;
  const k = ease(open) * (1 - ease(close));
  portalMat.uniforms.uT.value = t;
  portalMat.uniforms.uOpen.value = Math.min(1, k * 1.4);
  const R = SIZE * 0.28 * Math.max(0.001, k);
  if (portal.typ === 'ziemia') {
    // dziura w podłodze: płaska elipsa, lekko pochylona do kamery
    portalMesh.position.set(portal.x, SIZE * 0.07, SIZE * 0.05);
    portalMesh.rotation.set(-62 * DEG, 0, t * 0.8);
    portalMesh.scale.set(R, R, R);
  } else {
    // dziura w powietrzu: pionowa, przodem do kamery
    portalMesh.position.set(portal.x, portal.y, -SIZE * 0.2);
    portalMesh.rotation.set(0, 0, t * 0.8);
    portalMesh.scale.set(R * 0.95, R * 0.75, R);
  }
}

// ---------- mysz
const cursor = { x: -1, y: -1 };
let hover = null;
let dragging = false;
let down = null;
const inRect = (r, x, y, pad = 0) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
function overPet(x, y) {
  const feetY = ground() - S.lift;
  return inRect({ left: S.x - HW, right: S.x + HW, top: feetY - SIZE * 1.02, bottom: feetY + 4 }, x, y);
}
function updateHover() {
  const over = dragging || overPet(cursor.x, cursor.y)
    || (chatOpen && inRect(chatEl.getBoundingClientRect(), cursor.x, cursor.y, 4))
    || (menuOpen && inRect(menuEl.getBoundingClientRect(), cursor.x, cursor.y, 4));
  if (over !== hover) { hover = over; if (api) api.hover(over); }
  canvas.style.cursor = overPet(cursor.x, cursor.y) ? (dragging ? 'grabbing' : 'grab') : 'default';
}
if (api) api.onCursor((p) => { cursor.x = p.x; cursor.y = p.y; });
document.addEventListener('mousemove', (e) => { cursor.x = e.clientX; cursor.y = e.clientY; });

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !overPet(e.clientX, e.clientY) || ['zniknij', 'pojaw', 'ukryty'].includes(S.mode)) return;
  const feet = ground() - S.lift;
  down = { x: e.clientX, y: e.clientY, dx: S.x - e.clientX, dy: feet - e.clientY, lastX: e.clientX, lastT: now() };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!down) return;
  if (!dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { dragging = true; setMode('drag'); }
  if (dragging) {
    const t = now();
    const vx = (e.clientX - down.lastX) / Math.max(0.008, t - down.lastT);
    down.lastX = e.clientX;
    down.lastT = t;
    S.dragRot = clamp(S.dragRot * 0.6 + vx * 0.012, -35, 35);
    S.x = e.clientX + down.dx;
    S.lift = Math.max(0, ground() - (e.clientY + down.dy));
  }
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  canvas.releasePointerCapture(e.pointerId);
  if (dragging) { dragging = false; S.vy = 0; setMode('fall'); } else if (chatOpen) closeChat();
  else if (menuOpen) closeMenu(); else if (api) openMenu(); else openChat();
  down = null;
});
// prawy przycisk na figurce: to samo menu co w zasobniku (z „Zamknij”)
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (api && overPet(e.clientX, e.clientY)) api.showMenu();
});
canvas.addEventListener('dblclick', (e) => { if (overPet(e.clientX, e.clientY)) setMode('flip', 1.1); });

// ---------- menu w dymku (kliknięcie w postać)
const menuEl = $('menu');
let menuOpen = false;
function mBtn(label, onClick, cls = '', badge = 0) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `m ${cls}`.trim();
  b.textContent = label;
  if (badge) { const s = document.createElement('span'); s.className = 'badge'; s.textContent = badge; b.append(s); }
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}
function mGrid(items, four = false) {
  const g = document.createElement('div');
  g.className = four ? 'm-grid four' : 'm-grid';
  g.append(...items);
  return g;
}
function mLabel(t) { const d = document.createElement('div'); d.className = 'm-label'; d.textContent = t; return d; }
async function renderMenu() {
  const d = await api.menuData();
  const act = (a, arg, keep = false) => async () => { if (!keep) closeMenu(); await api.menuAction(a, arg); if (keep) renderMenu(); };
  const title = document.createElement('div');
  title.className = 'm-title';
  const tt = document.createElement('span');
  tt.textContent = 'Mini-Agent';
  const x = document.createElement('button');
  x.textContent = '×';
  x.title = 'Zamknij menu (Esc)';
  x.addEventListener('click', closeMenu);
  title.append(tt, x);
  menuEl.replaceChildren(
    title,
    mGrid([
      mBtn('💬 Pogadaj', () => { closeMenu(); openChat(); }, 'main'),
      mBtn('♪ Muzyka', act('muzyka'), 'main'),
    ]),
    ...(d.muzykaGra ? [mGrid([mBtn(`■ Zatrzymaj muzykę${d.teraz ? ` (${d.teraz})` : ''}`, act('stop-muzyka', null, true))])] : []),
    mLabel('Aplikacje'),
    mGrid([...d.kom.map((k) => mBtn(k.nazwa, act('kom', k.key), '', k.n)), mBtn('+ Połącz…', act('aplikacje'))], true),
    mLabel('Zabawa'),
    mGrid([
      mBtn('Tańcz', act('dance', null, true), d.dance ? 'on' : ''),
      mBtn('Fikołek', () => { closeMenu(); setMode('flip', 1.1); }),
      mBtn('Gwiazda', () => { closeMenu(); setMode('gwiazda', 1.5); }),
    ]),
    mGrid([
      mBtn(S.resting ? 'Wstań' : 'Odpocznij (medytacja)', () => { closeMenu(); toggleRest(S.resting ? S.rest : 'medytacja'); }, S.resting && S.rest === 'medytacja' ? 'on' : ''),
      mBtn('Oprzyj się o krawędź', () => { closeMenu(); toggleRest('oparcie'); }, S.resting && S.rest === 'oparcie' ? 'on' : ''),
    ]),
    mGrid([mBtn('Tańcz, gdy w komputerze gra muzyka', act('listen', null, true), d.listen ? 'on' : '')]),
    mLabel('Ustawienia'),
    mGrid([
      mBtn('Konfiguracja…', act('kreator')),
      mBtn('Klucze i linki…', act('klucze')),
      mBtn('Model 3D…', act('model')),
      mBtn('Folder ustawień', act('folder')),
      mBtn('Więcej opcji…', act('menu-systemowe')),
    ]),
    mGrid([
      mBtn('Schowaj', act('schowaj')),
      mBtn(`Zamknij (${d.zamknij})`, act('zamknij'), 'danger'),
    ]),
  );
  menuEl.querySelectorAll('.m-grid').forEach((g) => { if (g.children.length === 1) g.style.gridTemplateColumns = '1fr'; });
}
async function openMenu() {
  await renderMenu();
  menuOpen = true;
  menuEl.classList.remove('hidden');
  sayEl.classList.add('hidden');
  if (api) api.focus();
}
function closeMenu() { menuOpen = false; menuEl.classList.add('hidden'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuOpen) closeMenu(); });

// ---------- czat
const history = [];
let chatOpen = false;
let busy = false;
let reqId = 0;
let currentMsg = null;
function addMsg(cls, text) {
  const el = document.createElement('div');
  el.className = `msg ${cls}`;
  el.textContent = text;
  logEl.appendChild(el);
  logEl.scrollTop = logEl.scrollHeight;
  return el;
}
function placeChat(headTop, vw) { placeEl(chatEl, headTop, vw); }
function placeEl(el, headTop, vw) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  let left = clamp(S.x - w / 2, 8, vw - w - 8);
  let top = headTop - h - 12;
  if (top < 8) {
    top = 8;
    left = clamp(S.x + HW + w + 16 < vw ? S.x + HW + 12 : S.x - HW - w - 12, 8, vw - w - 8);
  }
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}
function openChat() {
  chatOpen = true;
  sayEl.classList.add('hidden');
  chatEl.classList.remove('hidden');
  if (!['drag', 'fall'].includes(S.mode)) setMode('chat');
  if (actions.machanie) {
    play('machanie', { restart: true, fade: 0.2 });
    S.waveUntil = now() + actions.machanie.getClip().duration * 0.9;
  }
  if (!logEl.children.length) addMsg('bot', cfg.powitanie || 'Siema! Tu Mini-Agent. O czym gadamy?');
  if (api) api.focus();
  setTimeout(() => inputEl.focus(), 50);
}
function closeChat() { chatOpen = false; chatEl.classList.add('hidden'); }
$('chatClose').addEventListener('click', closeChat);
$('chatMusic').addEventListener('click', () => api?.openMusic());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chatOpen) closeChat(); });

const onChunk = (d) => {
  if (d.id !== reqId || !currentMsg) return;
  currentMsg.textContent += d.text;
  S.talkT = now();
  logEl.scrollTop = logEl.scrollHeight;
};
if (api) api.onChunk(onChunk);
if (api && api.onSay) api.onSay((t) => say(t, 5));

formEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = inputEl.value.trim();
  if (!text || busy) return;
  inputEl.value = '';
  // link do playlisty wklejony w czacie: Mini-Agent go zapamiętuje i puszcza
  if (api && /^https?:\/\/\S*(soundcloud|youtu|mixcloud|spotify|bandcamp|music\.apple|tidal|deezer|music\.amazon)\S*$/i.test(text)) {
    addMsg('me', text);
    if (await api.setPlaylist(text)) addMsg('bot', 'Zapisane! Puszczam Twoją playlistę i zaraz tańczę.');
    return;
  }
  addMsg('me', text);
  history.push({ role: 'user', content: text });
  busy = true;
  reqId += 1;
  const id = reqId;
  currentMsg = addMsg('bot typing', '');
  const res = api ? await api.chat(id, history) : await previewChat(id, history, onChunk);
  const msgEl = currentMsg;
  currentMsg = null;
  msgEl.classList.remove('typing');
  const clean = (res.text || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (res.ok && clean) {
    msgEl.textContent = clean;
    history.push({ role: 'assistant', content: clean });
  } else {
    msgEl.remove();
    history.pop();
    addMsg('err', `Coś mi się poprzestawiało w głowie: ${res.error || 'pusta odpowiedź'}. Sprawdź sekcję „czat” w config.json.`);
  }
  busy = false;
});

// ---------- polecenia z menu
async function command(c) {
  switch (c) {
    case 'chat': if (chatOpen) closeChat(); else openChat(); break;
    case 'flip': setMode('flip', 1.1); break;
    case 'gwiazda': setMode('gwiazda', 1.5); break;
    case 'odpocznij': toggleRest(S.rest || 'medytacja'); break;
    case 'medytuj': toggleRest('medytacja'); break;
    case 'oprzyj': toggleRest('oparcie'); break;
    case 'zniknij': if (!['zniknij', 'ukryty'].includes(S.mode)) setMode('zniknij', 99); else if (api) api.menuAction('schowaj-teraz'); break;
    case 'pojaw': setMode('pojaw', 99); break;
    case 'wave': // nowa wiadomość w komunikatorze: staje i macha
      if (!chatOpen && !['drag', 'fall', 'flip', 'gwiazda', 'dance', 'zniknij', 'pojaw', 'ukryty'].includes(S.mode)) setMode('idle', 3);
      if (actions.machanie) { play('machanie', { restart: true, fade: 0.2 }); S.waveUntil = now() + actions.machanie.getClip().duration * 0.9; }
      break;
    case 'dance-on': beat.metro = true; beat.nextMetro = now(); break;
    case 'dance-off': beat.metro = false; break;
    case 'music-on': if (!(await startMusic())) api?.setMenuState({ music: false }); break;
    case 'music-off': stopMusic(); break;
    case 'listen-on': await startListen(); break;
    case 'listen-off': stopListen(); break;
    default: break;
  }
}
if (api) api.onCmd(command);
if (info.listen) startListen();
if (model) setMode('pojaw', 99); // na start wypada z czarnej dziury
if (!model) say('Nie mam modelu 3D. Wybierz go w menu: „Wybierz model 3D…”.', 30);

if (PREVIEW) {
  document.body.classList.add('preview');
  const bar = $('previewBar');
  bar.classList.remove('hidden');
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const c = b.dataset.cmd;
    if (c === 'dance-toggle') { b.classList.toggle('on'); await command(b.classList.contains('on') ? 'dance-on' : 'dance-off'); } else if (c === 'music-toggle') { b.classList.toggle('on'); await command(b.classList.contains('on') ? 'music-on' : 'music-off'); } else await command(c);
  });
  window.__pet = { S, beat, setMode, command, openChat, actions: Object.keys(actions), modelName: main?.name };
}
requestAnimationFrame(frame);

async function previewInfo() {
  const config = await fetch('../config.json').then((r) => r.json()).catch(() => ({}));
  const file = config.muzyka?.plik || 'muzyka/demo-150bpm.ogg';
  return {
    config, musicUrl: `../${file}`, musicName: file.split('/').pop(), listen: false,
    modelFiles: [{ name: new URLSearchParams(location.search).get('model') || 'marek.glb', url: `../model/${new URLSearchParams(location.search).get('model') || 'marek.glb'}` }],
  };
}
async function previewChat(id, msgs, chunk) {
  const last = msgs[msgs.length - 1]?.content || '';
  const reply = `To podgląd bez modelu AI. Napisałeś: „${last}”.`;
  for (const word of reply.split(/(?<= )/)) {
    await new Promise((ok) => setTimeout(ok, 35));
    chunk({ id, text: word });
  }
  return { ok: true, text: reply };
}
