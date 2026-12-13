// Model Mini-Agenta z gotowej, oteksturowanej bryły (postac_przygotuj.py → pc_*.bin, pc_tekstura.jpg):
// tekstura z generatora 3D bez zmian, szkielet i animacje te same co w model_hy.js.
// Uruchamia: GENERATOR=pc node narzedzia/marek3d/generuj.js → model/marek.glb.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const D = await fetch('hy_dane.json').then((r) => r.json());
const bin = async (n, T) => new T(await (await fetch(`pc_${n}.bin`)).arrayBuffer());
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(await bin('pozycje', Float32Array), 3));
geo.setAttribute('normal', new THREE.BufferAttribute(await bin('normalne', Float32Array), 3));
geo.setAttribute('uv', new THREE.BufferAttribute(await bin('uv', Float32Array), 2));
geo.setIndex(new THREE.BufferAttribute(await bin('indeksy', Uint32Array), 1));
geo.setAttribute('skinIndex', new THREE.BufferAttribute(await bin('kosci', Uint16Array), 4));
geo.setAttribute('skinWeight', new THREE.BufferAttribute(await bin('wagi', Float32Array), 4));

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
  const o = old.scene.getObjectByName('sluchawki');
  bones.sluchawki.position.copy(o.position);
  bones.sluchawki.quaternion.copy(o.quaternion);
  bones.sluchawki.scale.copy(o.scale);
}
const map = await new THREE.TextureLoader().loadAsync('pc_tekstura.jpg');
map.colorSpace = THREE.SRGBColorSpace;
map.userData.mimeType = 'image/jpeg'; // GLTFExporter: JPEG zamiast wielkiego PNG
const mat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, map, emissiveMap: map,
  emissive: new THREE.Color(0xffffff), emissiveIntensity: +(new URLSearchParams(location.search).get('emisja') ?? 0.22) });
const m = new THREE.SkinnedMesh(geo, mat);
m.name = 'postac';
m.frustumCulled = false;
root.add(m);
root.updateMatrixWorld(true);
m.bind(new THREE.Skeleton(D.kosci.map((n) => bones[n])));

const clips = old.animations;
window.__model = { root, clips };
window.__stats = { postac: 1 };
window.exportGLB = () => new Promise((ok, err) => {
  new GLTFExporter().parse(root, (buf) => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    ok(btoa(s));
  }, err, { binary: true, animations: clips });
});
window.__ready = true;
