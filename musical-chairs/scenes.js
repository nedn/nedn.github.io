import * as THREE from './vendor/three/build/three.module.min.js';
import { GLTFLoader } from './vendor/three/jsm/loaders/GLTFLoader.js';

export const FPS = 24;
export const SCENE_LENGTHS = [210, 480, 150, 270, 240, 330, 180, 300, 330];
export const SCENE_OFFSETS = [];
{
  let acc = 0;
  for (const len of SCENE_LENGTHS) {
    SCENE_OFFSETS.push(acc);
    acc += len;
  }
}
export const TOTAL_FRAMES = SCENE_LENGTHS.reduce((a, b) => a + b, 0);
export const SCENE_TITLES = [
  'Title',
  'Evolution of AI',
  'Awakening',
  'The Game',
  'New Player',
  'The Rounds',
  'Silence',
  'New Chairs',
  'Network',
];

// ---- Math helpers matching src/lib.py ----
const PI = Math.PI;
const R = (deg) => (deg * PI) / 180;
const cl = (x) => Math.max(0, Math.min(1, x));
const lin = (a, b, x) => cl((x - a) / (b - a));
const ss = (a, b, x) => {
  const t = cl((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const pop = (a, b, x) => {
  const t = cl((x - a) / (b - a));
  if (t <= 0) return 0;
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
const bump = (a, b, x) => Math.sin(PI * lin(a, b, x));
const polar = (a, r, z = 0) => [r * Math.cos(R(a)), r * Math.sin(R(a)), z];

function vl(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

// Deterministic PRNG (Mulberry32)
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// CRC32 matching Python zlib.crc32 for idle/blink phase
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}
function crc32(str) {
  let c = 0xffffffff;
  for (let i = 0; i < str.length; i++) {
    c = CRC_TABLE[(c ^ str.charCodeAt(i)) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const CREW = ['office', 'driver', 'writer', 'coder', 'artist', 'chef', 'doctor', 'builder'];
const CH = ['5D7FB5', 'E0705A', 'E9B949', '78A977', 'AB7BC4', 'F0EBDD', '7FC4CC', 'F59A3C'];
const HIP = 0.30;
const SEAT = 0.42;
const RS = 1.7;
const RM = 2.65;

function hexColor(hex) {
  return new THREE.Color('#' + hex);
}

// ---- Asset Loader ----
export async function loadAssets(url, onProgress) {
  const loader = new GLTFLoader();
  const gltf = await new Promise((resolve, reject) => {
    loader.load(
      url,
      resolve,
      (ev) => {
        if (onProgress && ev.total) onProgress(ev.loaded / ev.total);
      },
      reject
    );
  });

  const map = new Map();
  gltf.scene.traverse((obj) => {
    if (obj.parent === gltf.scene && obj.name) {
      map.set(obj.name, obj);
    }
  });
  // Normalize meshes: enable cast/receive shadows, record base emissiveIntensity
  gltf.scene.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && m.emissive && m.emissiveIntensity !== undefined) {
          m.userData.baseEmissive = m.emissiveIntensity;
        }
      }
    }
  });
  return map;
}

function cloneNode(assets, name, cloneMaterials = false) {
  const src = assets.get(name);
  if (!src) throw new Error(`Missing GLB asset: ${name}`);
  const copy = src.clone(true);
  copy.position.set(0, 0, 0);
  copy.rotation.set(0, 0, 0);
  copy.scale.set(1, 1, 1);
  if (cloneMaterials) {
    copy.traverse((o) => {
      if (o.isMesh && o.material) {
        if (Array.isArray(o.material)) {
          o.material = o.material.map((m) => {
            const cm = m.clone();
            cm.userData.baseEmissive = m.userData.baseEmissive ?? m.emissiveIntensity ?? 0;
            return cm;
          });
        } else {
          const orig = o.material;
          const cm = orig.clone();
          cm.userData.baseEmissive = orig.userData.baseEmissive ?? orig.emissiveIntensity ?? 0;
          o.material = cm;
        }
      }
    });
  }
  return copy;
}

function setGlow(obj, v) {
  if (!obj) return;
  obj.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.uniforms && m.uniforms.uAlpha) {
        m.uniforms.uAlpha.value = v;
      } else if (m.emissiveIntensity !== undefined) {
        const base = m.userData.baseEmissive ?? 1;
        m.emissiveIntensity = base * v;
      }
    }
  });
}

function makeGlowMat(hex, strength = 5) {
  const c = hexColor(hex);
  const m = new THREE.MeshStandardMaterial({
    color: c.clone().multiplyScalar(0.25),
    roughness: 0.4,
    metalness: 0,
    emissive: c,
    emissiveIntensity: strength,
  });
  m.userData.baseEmissive = strength;
  return m;
}

function makeStandardMat(hex, rough = 0.5, metal = 0, coat = 0) {
  if (coat > 0) {
    return new THREE.MeshPhysicalMaterial({
      color: hexColor(hex),
      roughness: rough,
      metalness: metal,
      clearcoat: coat,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: hexColor(hex),
    roughness: rough,
    metalness: metal,
  });
}

// Volumetric cone beam matching lib.py beam_mat
function makeBeam(scene, loc, r, h, hex, strength = 0.14) {
  // Cone frustum along Z from z=0 (radius r) to z=h (radius r*0.12)
  const geo = new THREE.CylinderGeometry(r * 0.12, r, h, 48, 1, true);
  geo.rotateX(PI / 2);
  geo.translate(0, 0, h / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: hexColor(hex) },
      uStrength: { value: strength * 1.45 },
      uAlpha: { value: 1.0 },
      uHeight: { value: h },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying float vZNorm;
      uniform float uHeight;
      void main() {
        vZNorm = clamp(position.z / uHeight, 0.0, 1.0);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying float vZNorm;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uAlpha;
      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float facing = abs(dot(n, v));
        float edge = pow(facing, 2.3);
        float vert = pow(vZNorm, 1.45);
        float a = edge * vert * uStrength * uAlpha;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(loc[0], loc[1], loc[2]);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  scene.add(mesh);
  return mesh;
}

// ---- Character wrapper matching lib.py Char ----
let charCounter = 0;
class Char {
  constructor(assets, k, parent) {
    this.k = k;
    this.id = `${k}_${charCounter++}`;
    this.root = new THREE.Group();
    this.root.name = this.id;
    this.root.rotation.order = 'ZYX';
    parent.add(this.root);

    this.body = cloneNode(assets, `char_${k}_body`, false);
    this.body.position.set(0, 0, HIP);
    this.body.rotation.order = 'ZYX';
    this.root.add(this.body);

    this.head = cloneNode(assets, `char_${k}_head`, false);
    this.head.position.set(0, 0, 0.51);
    this.head.rotation.order = 'ZYX';
    this.body.add(this.head);

    this.legs = [1, -1].map((y) => {
      const leg = cloneNode(assets, `char_${k}_leg`, false);
      leg.position.set(0, y * 0.09, HIP);
      leg.rotation.order = 'ZYX';
      this.root.add(leg);
      return leg;
    });

    this.arms = [1, -1].map((y) => {
      const arm = cloneNode(assets, `char_${k}_arm`, false);
      arm.position.set(0, y * 0.215, 0.4);
      arm.rotation.order = 'ZYX';
      this.body.add(arm);
      return arm;
    });

    this.eyes = null;
    this.lit = [];
    if (k === 'robot') {
      this.eyes = cloneNode(assets, 'char_robot_eyes', true);
      this.eyes.position.set(0.212, 0, 0.21);
      this.head.add(this.eyes);
      const core = cloneNode(assets, 'char_robot_core', true);
      this.body.add(core);
      const tip = cloneNode(assets, 'char_robot_tip', true);
      this.head.add(tip);
      this.lit = [this.eyes, core, tip];
    }
    this._crcK = crc32(k) % 7;
    this._crcName = crc32(this.id) % 50;
  }

  hide(h) {
    this.root.visible = !h;
  }

  pose({
    x = 0,
    y = 0,
    z = 0,
    head = 0,
    sit = 0,
    walk = null,
    yaw = 0,
    pitch = 0,
    tilt = 0,
    lean = 0,
    arms = 0,
    spread = 0,
    sq = 1,
    f = 0,
    energy = 1,
    wave = 0,
    blink = true,
  } = {}) {
    let sw = 0,
      bob = 0,
      roll = 0;
    if (walk !== null && walk !== undefined) {
      sw = Math.sin(PI * walk) * 32 * energy;
      bob = Math.abs(Math.sin(PI * walk)) * 0.07 * energy;
      roll = Math.cos(PI * walk) * 4 * energy;
    }
    const idle = Math.sin(f * 0.13 + this._crcK + x) * 0.008;
    this.root.position.set(x, y, z + bob + sit * (SEAT - HIP + 0.06));
    this.root.rotation.set(R(roll), 0, R(head));
    this.body.rotation.set(0, R(lean), 0);
    const invSq = 1 / Math.sqrt(Math.max(0.2, sq));
    this.body.scale.set(invSq, invSq, sq + idle);
    for (let i = 0; i < 2; i++) {
      const legAng = (i ? sw : -sw) * (1 - sit) - sit * 82;
      this.legs[i].rotation.set(0, R(legAng), 0);
    }
    for (let i = 0; i < 2; i++) {
      const sd = i === 0 ? 1 : -1;
      const up = arms * 165 + (i === 1 ? wave : 0) * 150;
      const rx = sd * (10 + spread * 30 + (i ? 38 * wave : 0)) + (i ? sd * Math.sin(f * 0.5) * 16 * wave : 0);
      const ry = -((i === 0 ? sw : -sw) * 0.8 * (1 - arms)) - up - sit * 30 * (1 - arms);
      this.arms[i].rotation.set(R(rx), R(ry), 0);
    }
    this.head.rotation.set(R(tilt), R(pitch), R(yaw));
    if (this.eyes) {
      const b = (Math.floor(f) + this._crcName) % 83;
      this.eyes.scale.set(1, 1, blink && b < 4 ? 0.08 : 1);
    }
  }
}

function ringpose(c, phi, sit, f, { walking = true, rm = RM, hop = 0.28, ...rest } = {}) {
  const r = lerp(rm, RS + 0.03, sit);
  const [x, y] = polar(phi, r);
  c.pose({
    x,
    y,
    z: hop * Math.sin(PI * sit),
    head: phi + 90 * (1 - sit),
    sit: ss(0.3, 1, sit),
    walk: walking && sit < 0.05 ? f / 10 : null,
    f,
    ...rest,
  });
}

// ---- Chair helper ----
function makeChair(assets, hex, isNew = false) {
  const ch = cloneNode(assets, 'prop_chair', true);
  const seatCol = hexColor(hex);
  const woodCol = hexColor(isNew ? 'F3C98B' : 'B98352');
  ch.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.name.startsWith('chair_seat')) {
        m.color.copy(seatCol);
      } else if (m.name.startsWith('chair_wood')) {
        m.color.copy(woodCol);
      }
    }
  });
  return ch;
}

function addChairs(scene, assets, cols = CH) {
  const list = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 45 - 90;
    const ch = makeChair(assets, cols[i], false);
    const [x, y, z] = polar(a, RS);
    ch.position.set(x, y, z);
    ch.rotation.set(0, 0, R(a));
    scene.add(ch);
    list.push(ch);
  }
  return list;
}

function addStageDisc(scene, col = 'C98B4E', r = 3.6) {
  const discGeo = new THREE.CylinderGeometry(r, r, 0.06, 72);
  discGeo.rotateX(PI / 2);
  const discMat = makeStandardMat('2A2F3D', 0.55, 0, 0.1);
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.set(0, 0, -0.015);
  disc.receiveShadow = true;
  scene.add(disc);

  const torusGeo = new THREE.TorusGeometry(r - 0.02, 0.022, 12, 96);
  const torusMat = makeGlowMat(col, 4.5);
  const torus = new THREE.Mesh(torusGeo, torusMat);
  torus.position.set(0, 0, 0.015);
  scene.add(torus);
  return torus;
}

// ---- Stage setup ----
function setupStage(floorHex = '14171F', worldHex = '05070D', rough = 0.32, wstr = 1.0) {
  const scene = new THREE.Scene();
  scene.background = hexColor(worldHex);

  // Subtle ambient / hemisphere fill matching Blender world background without washing out blacks
  const hemi = new THREE.HemisphereLight(hexColor(worldHex), hexColor(floorHex || worldHex), wstr * 0.55);
  hemi.position.set(0, 0, 1);
  scene.add(hemi);
  const amb = new THREE.AmbientLight(hexColor(worldHex), wstr * 0.18);
  scene.add(amb);

  if (floorHex) {
    const fGeo = new THREE.CylinderGeometry(90, 90, 0.2, 64);
    fGeo.rotateX(PI / 2);
    const fMat = new THREE.MeshStandardMaterial({
      color: hexColor(floorHex),
      roughness: rough,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(fGeo, fMat);
    floor.position.set(0, 0, -0.1);
    floor.receiveShadow = true;
    scene.add(floor);
  }
  return scene;
}

// Light factory calibrated to Blender EEVEE Watts -> Three.js candela
function addLight(scene, kind, loc, hex, energy, size = 1, to = null, spotDeg = 60, blend = 0.6, shadow = false) {
  const col = hexColor(hex);
  let light;
  if (kind === 'SPOT') {
    const scale = (1 / (4 * PI)) * 1.45;
    light = new THREE.SpotLight(col, energy * scale, 0, R(spotDeg) * 0.54, Math.min(1, blend), 2);
    light.position.set(loc[0], loc[1], loc[2]);
    if (to) light.target.position.set(to[0], to[1], to[2]);
    scene.add(light);
    scene.add(light.target);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.bias = -0.0005;
      light.shadow.normalBias = 0.02;
    }
    light.userData.energyScale = scale;
  } else if (kind === 'AREA') {
    const scale = (1 / (4 * PI)) * 1.75;
    if (to) {
      light = new THREE.SpotLight(col, energy * scale, 0, PI * 0.44, 0.85, 2);
      light.position.set(loc[0], loc[1], loc[2]);
      light.target.position.set(to[0], to[1], to[2]);
      scene.add(light);
      scene.add(light.target);
    } else {
      light = new THREE.PointLight(col, energy * scale, 0, 2);
      light.position.set(loc[0], loc[1], loc[2]);
      scene.add(light);
    }
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.02;
    }
    light.userData.energyScale = scale;
  } else if (kind === 'POINT') {
    const scale = (1 / (4 * PI)) * 1.65;
    light = new THREE.PointLight(col, energy * scale, 0, 2);
    light.position.set(loc[0], loc[1], loc[2]);
    scene.add(light);
    light.userData.energyScale = scale;
  } else if (kind === 'SUN') {
    const scale = 2.2;
    light = new THREE.DirectionalLight(col, energy * scale);
    light.position.set(loc[0], loc[1], loc[2]);
    if (to) light.target.position.set(to[0], to[1], to[2]);
    scene.add(light);
    scene.add(light.target);
    light.userData.energyScale = scale;
  }
  return light;
}

function setEnergy(light, e) {
  light.intensity = e * (light.userData.energyScale || 1);
}

// ---- Dust motes (InstancedMesh) ----
function makeDust(scene, n, box, col = 'FFE2B0', size = 0.015, seed = 1, st = 2.4) {
  const rng = makeRng(seed);
  const geo = new THREE.SphereGeometry(size, 6, 5);
  const mat = makeGlowMat(col, st);
  const inst = new THREE.InstancedMesh(geo, mat, n);
  inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(inst);
  const items = [];
  for (let i = 0; i < n; i++) {
    items.push({
      x: (rng() * 2 - 1) * box[0],
      y: (rng() * 2 - 1) * box[1],
      z: 0.2 + rng() * (box[2] - 0.2),
      a: rng() * 6,
    });
  }
  const dummy = new THREE.Object3D();
  return (f, k = 1.0) => {
    setGlow(inst, k);
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const tw = (0.45 + 0.55 * Math.sin(f * 0.05 + it.a * 5)) * Math.max(0.001, k);
      dummy.position.set(
        it.x + Math.sin(f * 0.012 + it.a) * 0.4,
        it.y + Math.cos(f * 0.01 + it.a * 2) * 0.4,
        it.z + Math.sin(f * 0.015 + it.a * 3) * 0.3
      );
      dummy.scale.setScalar(tw);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  };
}

// ---- Glowing Spark with comet trail ----
class Spark {
  constructor(scene, n = 14, r = 0.085, col = '5FE0FF') {
    const count = n * 3;
    const geo = new THREE.SphereGeometry(r, 12, 8);
    this.mat = makeGlowMat(col, 10);
    this.inst = new THREE.InstancedMesh(geo, this.mat, count);
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.inst);
    this.count = count;
    this.light = addLight(scene, 'POINT', [0, 0, 0], col, 90, 0.15);
    this._dummy = new THREE.Object3D();
  }
  at(pathFn, f, k = 1) {
    const head = pathFn(f);
    this.light.position.set(head[0], head[1], head[2]);
    setEnergy(this.light, 90 * k * (1 + 0.15 * Math.sin(f * 0.9)));
    const vis = k > 0.002;
    this.inst.visible = vis;
    if (!vis) return;
    setGlow(this.inst, Math.min(1, k * 1.1));
    for (let i = 0; i < this.count; i++) {
      const p = pathFn(f - i * 0.23);
      const q = Math.pow(1 - i / this.count, 1.6) * Math.max(k, 0.001);
      this._dummy.position.set(p[0], p[1], p[2]);
      this._dummy.scale.setScalar(q);
      this._dummy.updateMatrix();
      this.inst.setMatrixAt(i, this._dummy.matrix);
    }
    this.inst.instanceMatrix.needsUpdate = true;
  }
}

// ---- Camera helper matching lib.py look() ----
export function applyCamera(cam, p, t, lens = 40, f = 0, shake = 0.012, roll = 0) {
  const px = p[0] + Math.sin(f * 0.031) * shake;
  const py = p[1] + Math.cos(f * 0.023) * shake;
  const pz = p[2] + Math.sin(f * 0.027 + 1) * shake;
  cam.up.set(0, 0, 1);
  cam.position.set(px, py, pz);
  cam.lookAt(t[0], t[1], t[2]);
  if (roll) cam.rotateZ(R(roll));
  // Blender sensor_width = 36mm, 16:9 -> sensor_height = 20.25mm
  const vfov = (2 * Math.atan(10.125 / lens) * 180) / PI;
  if (Math.abs(cam.fov - vfov) > 0.01) {
    cam.fov = vfov;
    cam.updateProjectionMatrix();
  }
}

function addWarmStage(scene, e = 1.0) {
  addLight(scene, 'AREA', [-4.5, -5, 6.5], 'FFD9A8', 900 * e, 3, [0, 0, 0.3], 60, 0.6, true);
  addLight(scene, 'AREA', [5, -1, 4], 'FF9C5A', 260 * e, 3, [0, 0, 0.5]);
  addLight(scene, 'AREA', [1, 6.5, 4.5], 'FFC98A', 420 * e, 3, [0, 0, 0.6]);
}

function addBulbs(scene) {
  const geo = new THREE.SphereGeometry(0.07, 8, 6);
  const mat = makeGlowMat('FFC36B', 5.5);
  const total = 72 + 90;
  const inst = new THREE.InstancedMesh(geo, mat, total);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (const [r, z, n] of [
    [9, 2.7, 72],
    [12.5, 4.0, 90],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = (i * 360) / n;
      const t = (i % 9) / 9;
      const [x, y, zz] = polar(a, r, z - 1.0 * Math.sin(PI * t));
      dummy.position.set(x, y, zz);
      dummy.updateMatrix();
      inst.setMatrixAt(idx++, dummy.matrix);
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  scene.add(inst);
}

// ============================================================
// SCENE 1: Spark + Title
// ============================================================
function buildS1(assets) {
  const scene = setupStage('10131B', '05070D', 0.32, 0.8);
  const ch = makeChair(assets, 'F59A3C', false);
  ch.rotation.set(0, 0, R(-58));
  scene.add(ch);

  const d = makeDust(scene, 90, [5, 4, 4.5], 'FFD9A0', 0.016);
  const key = addLight(scene, 'SPOT', [0, -0.8, 7], 'FFD3A0', 0, 0.35, [0, 0, 0], 26, 0.5, true);
  const bm = makeBeam(scene, [0, 0, 0], 1.5, 7, 'FFCF95', 0.16);
  addLight(scene, 'AREA', [-3, 4, 3], '4AA8FF', 60, 3, [0, 0, 0.5]);

  const t1 = cloneNode(assets, 'txt_MUSICAL', true);
  t1.position.set(0, 3.2, 3.05);
  scene.add(t1);
  const t2 = cloneNode(assets, 'txt_CHAIRS', true);
  t2.position.set(0, 3.2, 1.72);
  scene.add(t2);

  const sp = new Spark(scene, 18, 0.06);

  function path(f) {
    const a = ss(0, 95, f);
    const q = f * 0.075;
    const damp = 1 - ss(95, 130, f);
    const p = [
      lerp(-6, 0, a) + Math.cos(q) * 1.15 * damp,
      lerp(-1, 0, a) + Math.sin(q) * 1.0 * damp,
      lerp(4.5, 1.1, a) + 0.3 * Math.sin(f * 0.09),
    ];
    return vl(p, [0, 0, 0.62], ss(100, 130, f));
  }

  return {
    scene,
    defaultTarget: [0, 0, 1.5],
    update(f, cam, controlCam) {
      d(f, ss(10, 60, f));
      const k = ss(118, 140, f);
      setEnergy(key, 2600 * k);
      setGlow(bm, k);
      const showText = f >= 126;
      t1.visible = showText;
      t2.visible = showText;
      setGlow(t1, ss(128, 160, f));
      setGlow(t2, ss(134, 166, f));
      sp.at(path, f, 1 - 0.75 * ss(130, 150, f));
      if (controlCam) {
        applyCamera(
          cam,
          vl([0.9, -6.6, 1.5], [0, -7.9, 1.35], ss(0, 210, f)),
          [0, 0, lerp(1.0, 1.78, ss(90, 170, f))],
          lerp(42, 38, ss(0, 210, f)),
          f
        );
      }
    },
  };
}

// ============================================================
// SCENE 2: Evolution of AI (1958, 1997, 2012, 2022)
// ============================================================
function buildS2(assets) {
  const scene = setupStage('0C0F17', '05070D', 0.22, 0.9);
  const sky = cloneNode(assets, 'prop_skyline_s2', false);
  scene.add(sky);

  const X = [0, 7, 14, 21];
  const yrs = ['1958', '1997', '2012', '2022'];
  const Y = [];
  const pl = [];
  const rg = [];
  const d = makeDust(scene, 130, [26, 4, 5], '7FD8FF', 0.016);

  const lnGeo = new THREE.BoxGeometry(2.7, 0.03, 0.03);
  for (let idx = 0; idx < 4; idx++) {
    const x = X[idx];
    const ped = cloneNode(assets, 'prop_pedestal', false);
    ped.position.set(x, 0, 0);
    scene.add(ped);

    const yt = cloneNode(assets, `txt_${yrs[idx]}`, true);
    yt.position.set(x, -1.12, 0.46);
    scene.add(yt);
    Y.push(yt);

    const ln = new THREE.Mesh(lnGeo, makeGlowMat('39D5FF', 5.5));
    ln.position.set(x, -1.1, 0.09);
    scene.add(ln);
    rg.push(ln);

    const l = addLight(scene, 'SPOT', [x - 1.2, -3.4, 5.2], 'DDF0FF', 0, 0.6, [x, 0, 1.4], 42, 0.7);
    pl.push(l);
    addLight(scene, 'AREA', [x + 2.2, 2.6, 3.2], '2E8BFF', 90, 1.6, [x, 0, 1.4]);
    addLight(scene, 'AREA', [x - 1.5, -5, 2.2], '7FA6D8', 55, 2, [x, 0, 0.8]);
  }

  // 1958 Perceptron
  const P = [
    [0, 1, 2, 3].map((i) => [-1, 0, 1.35 + 0.45 * i]),
    [0, 1, 2].map((i) => [0, 0, 1.45 + 0.55 * i]),
    [[1, 0, 2.0]],
  ];
  const nodes = [];
  const links = [];
  const nodeGeo = new THREE.SphereGeometry(0.13, 18, 12);
  for (let L = 0; L < P.length; L++) {
    for (const p of P[L]) {
      const m = new THREE.Mesh(nodeGeo, makeGlowMat('5FE0FF', 5.0));
      m.position.set(p[0], p[1], p[2]);
      scene.add(m);
      nodes.push([m, L]);
    }
  }
  let linkIdx = 0;
  for (const L of [0, 1]) {
    for (const a of P[L]) {
      for (const b of P[L + 1]) {
        const va = new THREE.Vector3(...a);
        const vb = new THREE.Vector3(...b);
        const dir = vb.clone().sub(va);
        const len = dir.length();
        const geo = new THREE.CylinderGeometry(0.013, 0.013, len, 8);
        const mesh = new THREE.Mesh(geo, makeGlowMat('FFC46B', 3.5));
        mesh.position.copy(va).add(vb).multiplyScalar(0.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        scene.add(mesh);
        links.push([mesh, L, linkIdx++]);
      }
    }
  }

  // 1997 Chess
  const cx = X[1];
  const board = cloneNode(assets, 'prop_chessboard', false);
  board.position.set(cx, 0, 0);
  scene.add(board);

  const whMat = makeStandardMat('F6EEDC', 0.25, 0, 0.6);
  const blMat = makeStandardMat('B4482C', 0.25, 0, 0.7);
  const qMat = makeGlowMat('39D5FF', 1.8);
  function placePiece(k, material, i, j) {
    const o = cloneNode(assets, `chess_${k}`, false);
    o.traverse((c) => {
      if (c.isMesh) c.material = material;
    });
    o.position.set(cx + (i - 3.5) * 0.23, (j - 3.5) * 0.23, 0.995);
    scene.add(o);
    return o;
  }
  for (const [k, i, j] of [
    ['p', 0, 1], ['p', 1, 1], ['p', 2, 2], ['r', 0, 0],
    ['b', 2, 1], ['k', 1, 0], ['p', 3, 1], ['p', 7, 1],
  ]) placePiece(k, whMat, i, j);
  for (const [k, i, j] of [
    ['p', 0, 6], ['p', 1, 5], ['r', 1, 7], ['b', 2, 6],
    ['p', 7, 6], ['r', 7, 7],
  ]) placePiece(k, blMat, i, j);
  const king = placePiece('k', blMat, 5, 6);
  const queen = placePiece('q', qMat, 5, 2);

  // 2012 Cat Vision Wall
  const vx = X[2];
  const cat = [
    '..............',
    '..#........#..',
    '.###......###.',
    '.############.',
    '.############.',
    '##############',
    '##WE######WE##',
    '##EE######EE##',
    '#####WPPW#####',
    '####WEWWEW####',
    '.####WEEW####.',
    '..##########..',
    '....######....',
    '..............',
  ];
  const pal = { '#': 'F2A25C', '.': '16324F', W: 'FFF6E6', E: '0E1B22', P: 'E8707A' };
  const tiles = [];
  for (let r = 0; r < cat.length; r++) {
    for (let c = 0; c < cat[r].length; c++) {
      const q = cat[r][c];
      const tile = cloneNode(assets, 'prop_cat_tile', false);
      const tMat = makeGlowMat(pal[q], 1.15);
      tile.traverse((m) => {
        if (m.isMesh) m.material = tMat;
      });
      tile.position.set(vx + (c - 6.5) * 0.15, 0, 1.06 + (13 - r) * 0.15);
      scene.add(tile);
      const rng = makeRng(r * 31 + c + 1);
      const dl = rng() * 14 + Math.abs(c - 6.5) + Math.abs(r - 6.5);
      tiles.push([tile, dl]);
    }
  }

  // 2022 Speech Bubbles
  const sx = X[3];
  const bubSpecs = [
    [-0.62, -0.35, 1.5],
    [0.62, -0.15, 1.98],
    [-0.5, 0.15, 2.5],
    [0.35, 0.4, 3.05],
  ];
  const bub = bubSpecs.map(([x, y, z], i) => {
    const g = new THREE.Group();
    g.rotation.order = 'ZYX';
    g.position.set(sx + x, y, z);
    const bg = cloneNode(assets, `bub_${i}_bg`, false);
    const tx = cloneNode(assets, `bub_${i}_txt`, false);
    tx.position.set(0, -0.07, 0);
    g.add(bg, tx);
    scene.add(g);
    return [g, z, i];
  });

  const sp = new Spark(scene, 20, 0.1);
  const tz = [2.0, 2.45, 2.75, 1.35];
  const tx = [1.32, -0.6, 1.45, 1.3];
  function path(f) {
    for (let k = 0; k < 4; k++) {
      const a = k * 120 - 14;
      const b = k * 120 + 18;
      if (f < b || k === 3) {
        const p0 = k ? [X[k - 1] + tx[k - 1], -0.5, tz[k - 1]] : [-7, -2, 4];
        const u = ss(a, b, f);
        const p = vl(p0, [X[k] + tx[k], -0.5, tz[k]], u);
        p[2] += 1.5 * Math.sin(PI * u);
        if (f >= 452) {
          const u2 = ss(452, 480, f);
          p[0] += 6 * u2 * u2;
          p[1] -= 1 * u2;
          p[2] += 3 * u2;
        }
        p[2] += 0.06 * Math.sin(f * 0.2);
        return p;
      }
    }
    return [21, 0, 2];
  }

  return {
    scene,
    defaultTarget: [7, 0, 1.7],
    update(f, cam, controlCam) {
      d(f);
      const u = ss(98, 146, f) + ss(218, 266, f) + ss(338, 386, f);
      const cxn = u * 7;
      const drift = (f % 120) / 120 - 0.5;
      if (controlCam) {
        applyCamera(
          cam,
          [cxn - 1.1 + drift * 0.9, -6.9 + 0.5 * Math.abs(Math.sin(PI * (u % 1))), 2.5],
          [cxn + drift * 0.3, 0, 1.72],
          36,
          f
        );
      }
      sp.at(path, f);
      for (let k = 0; k < 4; k++) {
        const on = k ? ss(k * 120 + 8, k * 120 + 30, f) : ss(12, 34, f);
        setEnergy(pl[k], 1500 * on);
        setGlow(Y[k], 0.08 + 0.92 * on);
        setGlow(rg[k], 0.1 + 0.9 * on);
      }
      for (const [o, L] of nodes) {
        setGlow(o, 0.06 + 0.94 * ss(20 + L * 16, 30 + L * 16, f) * (0.75 + 0.25 * Math.sin(f * 0.3 + L)));
      }
      for (const [o, L, idx] of links) {
        setGlow(o, 0.04 + ss(26 + L * 16, 36 + L * 16, f) * (0.35 + 0.65 * Math.max(0, Math.sin(f * 0.25 - L * 1.5 + idx))));
      }
      const g1 = f - 120;
      const q = ss(34, 52, g1);
      queen.position.set(cx + 1.5 * 0.23, (lerp(2, 5, q) - 3.5) * 0.23, 0.995 + 0.25 * Math.sin(PI * q));
      const h = Math.pow(lin(54, 72, g1), 2);
      king.rotation.set(0, -R(88) * h + R(9) * bump(72, 80, g1), 0);
      king.position.z = 0.995 + 0.07 * h;

      const g2 = f - 240;
      for (const [o, dl] of tiles) {
        const k = ss(22 + dl * 1.5, 34 + dl * 1.5, g2);
        o.rotation.set(0, 0, PI * (1 - k));
        setGlow(o, 0.03 + 0.97 * k);
      }

      const g3 = f - 360;
      for (const [e, z, i] of bub) {
        const k = pop(24 + i * 17, 38 + i * 17, g3);
        e.scale.setScalar(Math.max(k, 0.001));
        e.position.z = z + 0.04 * Math.sin(f * 0.08 + i * 2);
        e.rotation.set(0, R(2.5 * Math.sin(f * 0.06 + i)), R(-6 + 4 * i));
      }
    },
  };
}

// ============================================================
// SCENE 3: Robot Wakes
// ============================================================
function buildS3(assets) {
  const scene = setupStage('0C0F17', '05070D', 0.25, 0.9);
  scene.add(cloneNode(assets, 'prop_skyline_s3', false));
  const r = new Char(assets, 'robot', scene);
  const d = makeDust(scene, 60, [4, 3, 3.5], '7FD8FF', 0.015);
  const key = addLight(scene, 'AREA', [-2.4, -3.2, 3.2], 'FFE9D0', 0, 2.2, [0, 0, 0.8], 60, 0.6, true);
  addLight(scene, 'AREA', [2.5, 2.4, 2.6], '2E8BFF', 160, 1.5, [0, 0, 0.8]);
  addLight(scene, 'AREA', [-2.8, 1.8, 1.6], '7A5CFF', 60, 1.5, [0, 0, 0.8]);
  const sp = new Spark(scene, 18, 0.05);

  function path(f) {
    const base = vl([2.6, -1.4, 3.4], [0, 0, 1.45], ss(0, 30, f));
    base[0] += Math.sin(f * 0.2) * 0.5 * (1 - ss(0, 30, f));
    return base;
  }

  return {
    scene,
    defaultTarget: [0, 0, 0.95],
    update(f, cam, controlCam) {
      d(f);
      sp.at(path, f, 1 - ss(28, 36, f));
      const on = ss(36, 60, f);
      setEnergy(key, 230 * on);
      const w = ss(100, 110, f) * (1 - ss(138, 148, f));
      const yaw = 38 * ss(66, 74, f) - 72 * ss(82, 92, f) + 34 * ss(98, 106, f);
      r.pose({
        x: 0,
        y: 0,
        z: 0,
        head: -90,
        yaw,
        pitch: 22 * (1 - ss(38, 56, f)),
        tilt: 12 * ss(106, 114, f),
        f,
        arms: 0,
        wave: w,
        sq: 1 + 0.07 * bump(34, 46, f) - 0.04 * bump(46, 54, f),
        blink: f > 62,
      });
      const k = ss(40, 48, f);
      r.eyes.scale.set(1, 1, Math.max(0.06, k * r.eyes.scale.z));
      setGlow(r.lit[0], k);
      setGlow(r.lit[1], on);
      setGlow(r.lit[2], ss(28, 34, f) * (1 + 2 * bump(28, 44, f)));
      if (controlCam) {
        applyCamera(cam, vl([0.25, -2.9, 1.25], [-0.2, -3.7, 1.2], ss(0, 150, f)), [0, 0, 0.95], 48, f, 0.008);
      }
    },
  };
}

// ============================================================
// SCENE 4: The Game (Musical Chairs)
// ============================================================
function buildS4(assets) {
  const scene = setupStage('3A2A24', '3B241A', 0.3, 0.45);
  addChairs(scene, assets);
  addStageDisc(scene, 'FFB45A');
  const P = CREW.map((k) => new Char(assets, k, scene));
  addWarmStage(scene, 1.0);
  const d = makeDust(scene, 90, [5, 5, 4], 'FFD9A0', 0.015);
  addBulbs(scene);

  return {
    scene,
    defaultTarget: [0, 0, 0.55],
    update(f, cam, controlCam) {
      d(f);
      for (let i = 0; i < P.length; i++) {
        const c = P[i];
        const th = i * 45 - 90;
        const sd = ss(180 + (i % 3) * 2, 194 + (i % 3) * 2, f);
        const ph = th - (1 - lin(0, 180, f)) * 135;
        const ch = ss(204 + i * 2, 212 + i * 2, f) * (1 - ss(240, 254, f));
        ringpose(c, ph, sd, f, {
          walking: f < 180,
          energy: 1,
          arms: ch * (0.85 + 0.15 * Math.sin(f * 0.6 + i)),
          yaw: f < 180 ? 18 * Math.sin(f * 0.05 + i * 2) : 24 * Math.sin(f * 0.06 + i),
          sq: 1 - 0.09 * bump(192 + (i % 3) * 2, 202 + (i % 3) * 2, f),
        });
      }
      if (controlCam) {
        const a = lerp(-128, -78, ss(-40, 300, f));
        const r = lerp(7.6, 6.2, ss(0, 270, f));
        applyCamera(
          cam,
          [r * Math.cos(R(a)), r * Math.sin(R(a)), lerp(3.3, 2.1, ss(0, 260, f))],
          [0, 0, 0.55],
          35,
          f
        );
      }
    },
  };
}

// ============================================================
// SCENE 5: New Player (Robot joins & takes office worker's chair)
// ============================================================
function buildS5(assets) {
  const scene = setupStage('332722', '2E1F1C', 0.3, 0.4);
  addChairs(scene, assets);
  addStageDisc(scene, 'FFB45A');
  const P = CREW.map((k) => new Char(assets, k, scene));
  const r = new Char(assets, 'robot', scene);
  addWarmStage(scene, 0.9);
  addLight(scene, 'AREA', [-1, -9, 3], '46B8FF', 70, 2, [0, -5, 0.5]);
  addBulbs(scene);
  const d = makeDust(scene, 80, [5, 6, 4], 'FFD9A0', 0.015);

  return {
    scene,
    defaultTarget: [0, -1, 0.6],
    update(f, cam, controlCam) {
      d(f);
      if (f < 75) {
        const y = lerp(-8.2, -4.3, lin(0, 64, f));
        r.pose({ x: 0, y, z: 0, head: 90, walk: f < 64 ? f / 8 : null, yaw: 0, f, wave: ss(64, 70, f) });
        for (let i = 0; i < P.length; i++) {
          const th = i * 45 - 90;
          const [px, py] = polar(th, RS);
          let a = (Math.atan2(y - py, -px) * 180) / PI - th;
          a = ((a + 180) % 360 + 360) % 360 - 180;
          ringpose(P[i], th, 1, f, { yaw: Math.max(-75, Math.min(75, a)) * ss(16 + i * 2, 30 + i * 2, f) });
        }
        if (controlCam) {
          applyCamera(cam, vl([1.0, -9.9, 0.75], [0.75, -7.6, 1.0], ss(0, 75, f)), [0, -1, 0.75], 34, f);
        }
        return;
      }
      const g = f - 75;
      for (let i = 0; i < P.length; i++) {
        const c = P[i];
        const th = i * 45 - 90;
        const ph = th - (1 - lin(0, 90, g)) * 67.5;
        if (i === 0) {
          const go = ss(94, 103, g) * 0.55 * (1 - ss(104, 114, g));
          const sad = ss(118, 130, g);
          const w = lin(132, 166, g);
          let [x, yy] = polar(ph - 9 * (1 - 0.4 * go), lerp(RM, RS, go));
          let hd = ph + 90;
          if (g >= 90) {
            hd = lerp(th + 90, th + 180, ss(98, 112, g));
            hd = lerp(hd, th + 30, ss(126, 136, g));
          }
          x += w * 1.9;
          yy -= w * 1.5;
          c.pose({
            x,
            y: yy,
            z: 0.12 * bump(94, 114, g),
            head: hd,
            walk: g < 90 ? g / 10 : w > 0 ? g / 11 : null,
            energy: g < 90 ? 1 : 0.6,
            pitch: 24 * sad,
            lean: 8 * sad,
            arms: 0.35 * bump(100, 122, g),
            f,
          });
        } else {
          const sd = ss(90 + (i % 3) * 2, 102 + (i % 3) * 2, g);
          const a = (((-90 - th + 180) % 360) + 360) % 360 - 180;
          ringpose(c, ph, sd, f, {
            walking: g < 90,
            yaw: Math.max(-70, Math.min(70, a * 0.6)) * ss(108, 120, g) * (Math.abs(a) < 170 ? 1 : 0),
            sq: 1 - 0.08 * bump(101, 110, g),
          });
        }
      }
      const th = -90;
      const ph = th - (1 - lin(0, 90, g)) * 67.5 + 17 * (1 - ss(82, 90, g));
      const sd = ss(88, 96, g);
      ringpose(r, ph, sd, f, {
        walking: g < 88,
        yaw: 30 * ss(120, 128, g) * (1 - ss(150, 158, g)),
        tilt: 10 * ss(120, 128, g),
        sq: 1 - 0.1 * bump(95, 104, g),
        arms: 0,
      });
      if (controlCam) {
        const k = ss(80, 125, g);
        applyCamera(
          cam,
          vl([-3.6, -7.4, 3.0], [-1.0, -6.2, 1.25], k),
          vl([0, 0, 0.5], [0.35, -1.9, 0.62], k),
          lerp(34, 42, k),
          f
        );
      }
    },
  };
}

// ============================================================
// SCENE 6: Overhead Rounds (Jobs Displaced One by One)
// ============================================================
const RD = [60, 54, 48, 45, 42, 40, 41];
function buildS6(assets) {
  const scene = setupStage('2A2430', '1A1826', 0.35, 0.45);
  addChairs(scene, assets);
  const rg = addStageDisc(scene, 'FFB45A', 3.3);
  const rcGeo = new THREE.TorusGeometry(3.28, 0.024, 12, 96);
  const rc = new THREE.Mesh(rcGeo, makeGlowMat('39D5FF', 4.5));
  rc.position.set(0, 0, 0.016);
  scene.add(rc);

  const H = CREW.map((k) => new Char(assets, k, scene));
  const B = Array.from({ length: 8 }, () => new Char(assets, 'robot', scene));

  const ww = [
    addLight(scene, 'AREA', [-4, -4, 8], 'FFD2A0', 900, 3, [0, 0, 0]),
    addLight(scene, 'AREA', [4.5, 3, 7], 'FF9C5A', 450, 3, [0, 0, 0]),
  ];
  const cc = [
    addLight(scene, 'AREA', [-3, 4, 8], '5FB8FF', 0, 3, [0, 0, 0]),
    addLight(scene, 'AREA', [3, -5, 7], '3F7BFF', 0, 3, [0, 0, 0]),
  ];
  const st = [0];
  for (let i = 0; i < RD.length; i++) st.push(st[i] + RD[i]);
  const off = (j) => (j < 5 ? 22 : 67);

  return {
    scene,
    defaultTarget: [0, 0, 0],
    update(f, cam, controlCam) {
      let k = 0;
      for (let i = 0; i < 8; i++) if (f >= st[i]) k = i;
      k = Math.min(k, 6);
      const t = lin(0, RD[k], f - st[k]);
      const mv = ss(0.02, 0.12, t) - ss(0.58, 0.72, t);
      const spin = 45 * (k + lin(0.05, 0.6, t));
      const hue = lin(0, 300, f);

      setEnergy(ww[0], 2000 * (1 - 0.93 * hue));
      setEnergy(ww[1], 1300 * (1 - 0.93 * hue));
      setEnergy(cc[0], 1700 * hue);
      setEnergy(cc[1], 1700 * hue);

      const q = ss(0.3, 0.55, hue);
      setGlow(rg, 1 - q);
      setGlow(rc, q);
      rc.visible = hue > 0.3;
      rg.visible = hue < 0.55;

      const ring = (c, j, sit) => ringpose(c, j * 45 - 90 + spin, sit, f * 1.5, { walking: true, rm: 2.5, energy: 1.1 });
      for (let j = 0; j < 8; j++) {
        const h = H[j];
        const b = B[j];
        const kk = j - 1;
        if (j === 0) ring(b, 0, 1 - mv);
        if (j === 0 || k > kk) {
          let a = j ? j * 45 - 90 + 45 * (kk + 1) : -60;
          a += j ? off(j) : 37;
          const rr = j ? lerp(2.5, 3.62, ss(0, 26, f - st[Math.max(kk, 0)] - RD[Math.max(kk, 0)] * 0.62)) : 3.62;
          const [x, y] = polar(a, rr);
          h.pose({ x, y, z: 0, head: a + 180, pitch: 18, f, walk: rr < 3.55 ? f / 8 : null });
          if (j) ring(b, j, 1 - mv);
        } else if (k === kk) {
          if (t < 0.62) {
            ringpose(h, j * 45 - 90 + spin, 1 - ss(0.02, 0.12, t), f * 1.5, { walking: true, rm: 2.5 });
          } else {
            const a = j * 45 - 90 + 45 * (k + 1) + off(j) * ss(0.62, 0.8, t);
            const [x, y] = polar(a, lerp(2.5, 3.62, ss(0, 26, f - st[k] - RD[k] * 0.62)));
            h.pose({
              x,
              y,
              z: 0.25 * bump(0.62, 0.8, t),
              head: a + 180 + 360 * ss(0.62, 0.95, t),
              f,
              arms: 0.5 * bump(0.62, 0.95, t),
            });
          }
          const a = j * 45 - 90 + spin + 16 * (1 - ss(0.5, 0.6, t));
          const si = ss(0.56, 0.68, t);
          const rr = lerp(lerp(6.5, 2.9, ss(0.0, 0.5, t)), RS, si);
          const [x, y] = polar(a, rr);
          b.pose({
            x,
            y,
            z: 0.3 * bump(0.56, 0.68, t),
            head: a + 90 * (1 - si) + 80 * (1 - ss(0.2, 0.5, t)),
            sit: ss(0.3, 1, si),
            walk: si <= 0 ? f / 7 : null,
            f,
          });
        } else {
          ring(h, j, 1 - mv);
          b.pose({ x: 0, y: 0, z: -9 });
        }
        b.hide(j > 0 && k < kk);
      }
      if (controlCam) {
        applyCamera(cam, [0, -0.6, lerp(15.4, 14.6, ss(0, 330, f))], [0, 0, 0], 36, f, 0.012, lerp(-14, 16, f / 330));
      }
    },
  };
}

// ============================================================
// SCENE 7: Silence (Every Chair Taken)
// ============================================================
function buildS7(assets) {
  const scene = setupStage('10141F', '070A14', 0.22, 0.65);
  addChairs(scene, assets);
  addStageDisc(scene, '39D5FF');
  const B = Array.from({ length: 8 }, () => new Char(assets, 'robot', scene));
  const H = CREW.map((k) => new Char(assets, k, scene));
  const d = makeDust(scene, 70, [5, 6, 4], '9FDCFF', 0.015);

  addLight(scene, 'SPOT', [0, 0, 8.5], '9FD4FF', 2600, 0.6, [0, 0, 0], 50, 0.8, true);
  makeBeam(scene, [0, 0, 0], 3.4, 8.5, '6FBFFF', 0.11);
  addLight(scene, 'AREA', [0, 7, 3], '2E7BFF', 260, 4, [0, 0, 0.5]);
  addLight(scene, 'AREA', [-6, -8, 2.5], '7F9FD8', 420, 4, [0, -4, 0.6]);
  addLight(scene, 'AREA', [6, -9, 4], '5C7FD8', 260, 4, [0, -3, 0.6]);
  addLight(scene, 'AREA', [0, -3.6, 4.5], 'BFE0FF', 150, 2, [0, -1, 0.6]);

  const pos = [
    [-2.7, -5.1], [-1.75, -5.7], [-3.7, -4.4], [1.85, -5.6],
    [2.8, -5.0], [3.8, -4.3], [0.95, -6.1], [-0.75, -6.2],
  ];

  return {
    scene,
    defaultTarget: [0, 0, 0.8],
    update(f, cam, controlCam) {
      d(f);
      for (let i = 0; i < B.length; i++) {
        const th = i * 45 - 90;
        const a = (((-90 - th + 180) % 360) + 360) % 360 - 180;
        const lookFrac = ss(84, 92, f);
        const yaw = lerp(
          (i % 2 ? 22 : -22) * (ss(30, 38, f) - ss(56, 64, f)),
          Math.max(-85, Math.min(85, a)),
          lookFrac
        );
        ringpose(B[i], th, 1, f, { yaw, tilt: 14 * ss(120, 128, f) * (i === 0 ? 1 : 0), blink: true });
      }
      for (let i = 0; i < H.length; i++) {
        const [x, y] = pos[i];
        H[i].pose({
          x,
          y,
          z: 0,
          head: (Math.atan2(-y, -x) * 180) / PI,
          pitch: i !== 7 ? 14 : 10 * (1 - ss(130, 150, f)),
          yaw: 0,
          f,
        });
      }
      if (controlCam) {
        applyCamera(cam, vl([0.1, -10.0, 1.95], [0, -8.9, 1.7], ss(0, 180, f)), [0, 0, 0.8], 33, f, 0.008);
      }
    },
  };
}

// ============================================================
// SCENE 8: New Chairs (Humans build & bring chairs; Robot joins)
// ============================================================
function buildS8(assets) {
  const scene = setupStage('241F28', '141322', 0.28, 0.55);
  const innerChairs = addChairs(scene, assets);
  const orig = innerChairs[0];
  addStageDisc(scene, '39D5FF');
  const B = Array.from({ length: 8 }, () => new Char(assets, 'robot', scene));
  const H = {};
  for (const k of CREW) H[k] = new Char(assets, k, scene);
  const d = makeDust(scene, 90, [6, 6, 4], 'FFD9A0', 0.015);

  addLight(scene, 'SPOT', [0, 0, 8.5], '9FD4FF', 1100, 0.6, [0, 0, 0], 50, 0.8);
  const wk = addLight(scene, 'SPOT', [-1.8, -8.6, 3.0], 'FFCB8A', 0, 0.4, [0, -3.7, 0.6], 34, 0.8, true);
  const bm = makeBeam(scene, [0, -3.6, 0], 1.0, 7, 'FFC27A', 0.14);
  const wa = [
    addLight(scene, 'AREA', [-6, -6, 6], 'FFD2A0', 0, 4, [0, 0, 0]),
    addLight(scene, 'AREA', [6, -2, 5], 'FF9C5A', 0, 4, [0, 0, 0]),
    addLight(scene, 'AREA', [0, 8, 5], 'FFC98A', 0, 4, [0, 0, 0.5]),
  ];
  addLight(scene, 'AREA', [0, -10, 3], '86A4DC', 330, 4, [0, -4, 0.5]);

  const O = 3.75;
  const spots = [
    ['builder', -90, 0, 'F59A3C'],
    ['coder', -112, 175, '78A977'],
    ['artist', -46, 180, 'AB7BC4'],
    ['doctor', -134, 188, '7FC4CC'],
    ['writer', -24, 192, 'E9B949'],
    ['chef', -156, 198, 'F0EBDD'],
    ['driver', 0, 202, 'E0705A'],
    ['office', 180, 206, '5D7FB5'],
  ];
  const C = {};
  for (const [k, , , col] of spots) {
    C[k] = makeChair(assets, col, true);
    scene.add(C[k]);
  }

  function carry(c, chair, a, t0, f, dur) {
    const w = lin(t0, t0 + dur, f);
    const p = ss(t0 + dur, t0 + dur + 14, f);
    const s_ = ss(t0 + dur + 20, t0 + dur + 32, f);
    const r = lerp(7.4, O + 0.75, w);
    let [x, y] = polar(a, r);
    const [sx, sy] = polar(a, O);
    if (s_ > 0) {
      x = lerp(x, sx, s_);
      y = lerp(y, sy, s_);
    }
    c.pose({
      x,
      y,
      z: 0.25 * bump(0, 1, s_),
      head: a + 180 - 180 * ss(t0 + dur + 14, t0 + dur + 22, f),
      sit: ss(0.3, 1, s_),
      walk: w > 0 && w < 1 ? (f - t0) / 9 : null,
      arms: 0.98 * (1 - p),
      f,
      yaw: 0,
      energy: 0.9,
    });
    const cz = lerp(1.32 + 0.04 * Math.abs(Math.sin((PI * (f - t0)) / 9)), 0, p);
    const q = ss(0, 1, p);
    chair.position.set(p < 1 ? lerp(x, sx, q) : sx, p < 1 ? lerp(y, sy, q) : sy, cz);
    chair.rotation.set(0, 0, R(a));
  }

  return {
    scene,
    defaultTarget: [0, -2.2, 0.7],
    update(f, cam, controlCam) {
      d(f);
      const k = ss(98, 112, f);
      setEnergy(wk, 1900 * k);
      setGlow(bm, k);
      const all_ = ss(200, 290, f);
      const waE = [900, 450, 500];
      for (let i = 0; i < 3; i++) setEnergy(wa[i], waE[i] * all_);
      for (const [kk, a, t0] of spots) {
        carry(H[kk], C[kk], a, t0 || -8, f, kk === 'builder' ? 82 : 44);
      }
      for (let i = 0; i < B.length; i++) {
        const b = B[i];
        const th = i * 45 - 90;
        if (i === 0) {
          const up_ = ss(142, 150, f);
          const w = ss(158, 184, f);
          const pl = ss(184, 196, f);
          const s_ = ss(202, 212, f);
          const a = -68;
          const [ex, ey] = polar(a, O);
          const [mx, my] = [0.75, -2.5];
          const [sx, sy] = polar(-90, RS);
          let x = lerp(sx, mx, up_);
          let y = lerp(sy, my, up_);
          x = lerp(x, ex * 0.8, w);
          y = lerp(y, ey * 0.8, w);
          x = lerp(x, ex, s_);
          y = lerp(y, ey, s_);
          const hd = lerp(-90, -68, w);
          const st = f < 158 ? 1 - ss(0, 0.7, up_) : ss(0.3, 1, s_);
          b.pose({
            x,
            y,
            z: 0.25 * bump(142, 150, f) + 0.25 * bump(202, 212, f),
            head: hd,
            sit: st,
            walk: f > 158 && f < 184 ? f / 8 : null,
            arms: 0.98 * ss(148, 158, f) * (1 - pl),
            yaw: 0,
            tilt: 14 * ss(122, 130, f) * (1 - ss(138, 142, f)),
            pitch: 10 * ss(118, 126, f) * (1 - ss(138, 142, f)),
            f,
          });
          const g = ss(148, 160, f);
          let cx = lerp(sx, x, g);
          let cy = lerp(sy, y, g);
          let cz = lerp(0, 1.36, g);
          cx = lerp(cx, ex, pl);
          cy = lerp(cy, ey, pl);
          cz = lerp(cz, 0, pl);
          orig.position.set(cx, cy, cz);
          orig.rotation.set(0, 0, R(lerp(-90, -68, w)));
        } else {
          const a = (((-90 - th + 180) % 360) + 360) % 360 - 180;
          ringpose(b, th, 1, f, {
            yaw: Math.max(-80, Math.min(80, a)) * ss(112, 124, f) * (1 - ss(230, 250, f)),
            arms: 0.8 * ss(262, 270, f) * (0.85 + 0.15 * Math.sin(f * 0.6 + i)),
          });
        }
      }
      if (controlCam) {
        const ck = ss(150, 300, f);
        applyCamera(
          cam,
          vl(vl([2.6, -10.6, 1.5], [1.1, -7.7, 1.35], ss(0, 130, f)), [0, -10.4, 4.4], ck),
          vl([0, -3.6, 0.85], [0, -0.9, 0.3], ck),
          lerp(38, 34, ck),
          f
        );
      }
    },
  };
}

// ============================================================
// SCENE 9: Network of 61 Circles (GPU-Instanced for 60 FPS!)
// ============================================================
function buildS9(assets) {
  const scene = setupStage('1B1C2B', '10122A', 0.4, 0.85);
  const D = 9.2;
  const rings = [];
  for (let q = -4; q <= 4; q++) {
    for (let r = -4; r <= 4; r++) {
      if (Math.abs(q + r) <= 4) rings.push([D * (q + r / 2), D * r * 0.866]);
    }
  }
  rings.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]));
  const rng = makeRng(5);

  // Instanced floor discs (61)
  const discGeo = new THREE.CylinderGeometry(3.3, 3.3, 0.06, 48);
  discGeo.rotateX(PI / 2);
  const discMat = makeStandardMat('343A52', 0.45, 0, 0.2);
  const discInst = new THREE.InstancedMesh(discGeo, discMat, rings.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < rings.length; i++) {
    dummy.position.set(rings[i][0], rings[i][1], -0.015);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    discInst.setMatrixAt(i, dummy.matrix);
  }
  discInst.instanceMatrix.needsUpdate = true;
  scene.add(discInst);

  // Individual torus rings (61) so each glows outward with radial wave
  const torGeo = new THREE.TorusGeometry(3.28, 0.042, 8, 64);
  const E = [];

  // Instanced chairs (61 * 8 = 488): extract seat & wood submeshes from prop_chair
  const chairTemplate = assets.get('prop_chair');
  const chairMeshes = [];
  chairTemplate.traverse((o) => {
    if (o.isMesh) chairMeshes.push(o);
  });
  const chairSeatInsts = chairMeshes.map((cm) => {
    const isSeat = cm.material.name.startsWith('chair_seat');
    const mat = isSeat
      ? makeStandardMat('FFFFFF', 0.4, 0, 0.35)
      : makeStandardMat('F3C98B', 0.5, 0, 0.2);
    const inst = new THREE.InstancedMesh(cm.geometry, mat, rings.length * 8);
    scene.add(inst);
    return { inst, isSeat };
  });

  // Collect character placements grouped by kind & pose for GPU instancing
  // Each slot: { ringIdx, j, a, march, x0, y0, r }
  const slotsByKind = new Map();
  const allKinds = ['robot', ...CREW];
  for (const k of allKinds) slotsByKind.set(k, []);

  let chairIdx = 0;
  for (let i = 0; i < rings.length; i++) {
    const [x, y] = rings[i];
    const warm = i === 0 || rng() < 0.5;
    const tMesh = new THREE.Mesh(torGeo, makeGlowMat(warm ? 'FFB45A' : '39D5FF', 4.8));
    tMesh.position.set(x, y, 0.02);
    scene.add(tMesh);

    const march = i % 3 === 1;
    E.push({ x, y, march, tMesh, r: Math.hypot(x, y) });

    for (let j = 0; j < 8; j++) {
      const a = j * 45;
      const [cx, cy] = polar(a, 1.7);
      dummy.position.set(x + cx, y + cy, 0);
      dummy.rotation.set(0, 0, R(a));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const seatCol = hexColor(CH[(j + i) % 8]);
      for (const ci of chairSeatInsts) {
        ci.inst.setMatrixAt(chairIdx, dummy.matrix);
        if (ci.isSeat) ci.inst.setColorAt(chairIdx, seatCol);
      }
      chairIdx++;

      const kind = (j + i) % 2 ? 'robot' : CREW[(j * 3 + i) % 8];
      slotsByKind.get(kind).push({ ringIdx: i, j, a, march });
    }
  }
  for (const ci of chairSeatInsts) {
    ci.inst.instanceMatrix.needsUpdate = true;
    if (ci.inst.instanceColor) ci.inst.instanceColor.needsUpdate = true;
  }

  // Build instanced sub-parts for all 488 characters (just ~45 draw calls total!)
  // Precompute local matrices for standing (sit=0) and sitting (sit=1) poses
  const instGroups = [];
  const tmpCharScene = new THREE.Group();
  for (const kind of allKinds) {
    const slots = slotsByKind.get(kind);
    if (!slots.length) continue;

    // Sample local transforms of every mesh in a posed Char for sit=0 and sit=1
    const samplePose = (sitVal) => {
      const ch = new Char(assets, kind, tmpCharScene);
      ch.pose({ x: 0, y: 0, z: 0, head: 0, sit: sitVal, blink: false });
      tmpCharScene.updateMatrixWorld(true);
      const parts = [];
      ch.root.traverse((o) => {
        if (o.isMesh) {
          parts.push({
            geometry: o.geometry,
            material: o.material,
            localMatrix: o.matrixWorld.clone(),
          });
        }
      });
      tmpCharScene.remove(ch.root);
      return parts;
    };
    const standParts = samplePose(0);
    const sitParts = samplePose(1);

    const meshInsts = standParts.map((p, idx) => {
      const inst = new THREE.InstancedMesh(p.geometry, p.material, slots.length);
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(inst);
      return {
        inst,
        standMat: p.localMatrix,
        sitMat: sitParts[idx].localMatrix,
      };
    });
    instGroups.push({ slots, meshInsts });
  }

  // Links & travelling pulses between adjacent rings
  const LK = [];
  const pulseGeo = new THREE.SphereGeometry(0.22, 10, 6);
  const pulseMatBase = makeGlowMat('FFF1C9', 7.0);
  const upY = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < rings.length; i++) {
    const a = rings[i];
    for (let j = 0; j < i; j++) {
      const b = rings[j];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dist = Math.hypot(dx, dy);
      if (dist < D * 1.05) {
        const ux = (dx / dist) * 3.3;
        const uy = (dy / dist) * 3.3;
        const p0 = new THREE.Vector3(a[0] + ux, a[1] + uy, 0.05);
        const p1 = new THREE.Vector3(b[0] - ux, b[1] - uy, 0.05);
        const dir = p1.clone().sub(p0);
        const len = dir.length();
        const lGeo = new THREE.CylinderGeometry(0.05, 0.05, len, 6);
        const lMesh = new THREE.Mesh(lGeo, makeGlowMat('A9D8FF', 3.5));
        lMesh.position.copy(p0).add(p1).multiplyScalar(0.5);
        lMesh.quaternion.setFromUnitVectors(upY, dir.normalize());
        scene.add(lMesh);

        const pMesh = new THREE.Mesh(pulseGeo, pulseMatBase.clone());
        pMesh.material.userData.baseEmissive = 7.0;
        scene.add(pMesh);

        const dd = Math.max(Math.hypot(a[0], a[1]), Math.hypot(b[0], b[1]));
        LK.push({ lMesh, pMesh, p0, p1, dd, o: rng() });
      }
    }
  }

  // Lighting for Scene 9 (SUN + key warm/cool lights over central rings)
  addLight(scene, 'SUN', [12, -16, 30], '9FB6FF', 0.9, 8, [0, 0, 0]);
  addLight(scene, 'POINT', [0, 0, 6], 'FFC890', 2200, 1);
  addLight(scene, 'POINT', [9.2, 0, 6], 'BFE4FF', 1600, 1);
  addLight(scene, 'POINT', [-9.2, 0, 6], 'FFC890', 1600, 1);
  addLight(scene, 'POINT', [0, 8, 6], 'BFE4FF', 1600, 1);
  addLight(scene, 'POINT', [0, -8, 6], 'FFC890', 1600, 1);
  const d = makeDust(scene, 60, [10, 10, 6], 'FFD9A0', 0.02);

  const rootMat = new THREE.Matrix4();
  const finalMat = new THREE.Matrix4();
  const posV = new THREE.Vector3();
  const quatV = new THREE.Quaternion();
  const scaleV = new THREE.Vector3(1, 1, 1);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const tmpVec = new THREE.Vector3();

  return {
    scene,
    defaultTarget: [0, 0, 0.3],
    update(f, cam, controlCam) {
      d(f);
      const fr = lerp(0, 48, ss(60, 230, f));
      for (const ring of E) {
        setGlow(ring.tMesh, 0.15 + 0.85 * ss(ring.r - 4, ring.r + 4, fr + 4));
      }

      // Update all 488 instanced characters
      for (const grp of instGroups) {
        const { slots, meshInsts } = grp;
        for (let sIdx = 0; sIdx < slots.length; sIdx++) {
          const s = slots[sIdx];
          const ring = E[s.ringIdx];
          const pivDeg = s.march ? f * 0.75 : 0;
          const totalA = s.a + pivDeg;
          const rad = s.march ? 2.6 : 1.73;
          const [lx, ly] = polar(totalA, rad);
          const bounce = s.march ? Math.abs(Math.sin((PI * f) / 10)) * 0.08 : 0;
          posV.set(ring.x + lx, ring.y + ly, bounce);
          quatV.setFromAxisAngle(zAxis, R(totalA + (s.march ? 90 : 0)));
          rootMat.compose(posV, quatV, scaleV);
          for (const mi of meshInsts) {
            finalMat.multiplyMatrices(rootMat, s.march ? mi.standMat : mi.sitMat);
            mi.inst.setMatrixAt(sIdx, finalMat);
          }
        }
        for (const mi of meshInsts) mi.inst.instanceMatrix.needsUpdate = true;
      }

      for (const lk of LK) {
        const k = ss(lk.dd - 3, lk.dd + 3, fr);
        setGlow(lk.lMesh, k);
        lk.lMesh.visible = k > 0.01;
        const u = ((f / 46 + lk.o) % 1 + 1) % 1;
        tmpVec.lerpVectors(lk.p0, lk.p1, u);
        lk.pMesh.position.copy(tmpVec);
        lk.pMesh.visible = k >= 0.5;
        setGlow(lk.pMesh, k);
      }

      if (controlCam) {
        const k = ss(0, 270, f);
        const h = lerp(4.4, 58, Math.pow(k, 1.25));
        applyCamera(
          cam,
          [0, lerp(-10.2, -21, k), h],
          [0, lerp(-0.9, 0, k), 0.3],
          lerp(34, 38, k),
          f,
          0.012,
          lerp(0, 14, ss(60, 330, f))
        );
      }
    },
  };
}

export const SCENE_BUILDERS = [
  buildS1,
  buildS2,
  buildS3,
  buildS4,
  buildS5,
  buildS6,
  buildS7,
  buildS8,
  buildS9,
];
