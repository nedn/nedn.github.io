// World configuration, constants, seeded PRNG, review shots, and 60s fly-through spline.
export const SEED = 20260417;

export function createRng(seed = SEED) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sun direction (vector TOWARDS the sun): ~15 deg elevation from WNW
const sunRaw = [-0.91, 0.26, -0.33];
const sunLen = Math.hypot(sunRaw[0], sunRaw[1], sunRaw[2]);
export const SUN_DIR = new Float32Array([
  sunRaw[0] / sunLen,
  sunRaw[1] / sunLen,
  sunRaw[2] / sunLen,
]);

// World elevation constants (metres, +Y up, +Z south harbour, -Z north mountains)
export const SEA_Y = 0.0;
export const CANAL_Y = 6.5;
export const CANAL_FLOOR_Y = 2.8;
export const LAND_Y = 10.0;
export const PODIUM_TOP_Y = 38.0;
export const RING_POOL_Y = 38.3;
export const CRYSTAL_BASE_Y = 42.0;
export const CRYSTAL_TIP_Y = 145.0;

// Ring layout helper with gentle organic wobble + east lagoon widening for P3
export function getRingBounds(angle) {
  const w1 = 4.5 * Math.sin(3 * angle + 0.4) + 2.5 * Math.cos(5 * angle - 0.7);
  const w2 = 7.5 * Math.sin(2 * angle - 0.5) + 4.5 * Math.cos(4 * angle + 1.1);
  // East middle canal widens into a serene lagoon around angle ~ 0.22 rad
  const dLagoon = Math.atan2(Math.sin(angle - 0.22), Math.cos(angle - 0.22));
  const lagoon = 30.0 * Math.exp(-(dLagoon * dLagoon) / (2 * 0.28 * 0.28));

  return {
    podiumR: 89.0,
    innerMoatIn: 89.0,
    innerMoatOut: 126.0 + w1 * 0.6,
    civicOut: 214.0 + w1,
    midCanalOut: 250.0 + w1 + lagoon,
    gardenOut: 380.0 + w2,
    outerCanalOut: 416.0 + w2,
  };
}

export const SPOKE_ANGLES = [
  Math.PI * 0.5,       // Grand South spoke (+Z)
  Math.PI / 6,         // SE
  -Math.PI / 6,        // NE
  -Math.PI * 0.5,      // North (-Z)
  -Math.PI * 5 / 6,    // NW
  Math.PI * 5 / 6,     // SW
];

export const TOWER_ANGLES = [
  Math.PI / 3,         // 60 deg (ESE, right of south spoke in P2)
  Math.PI * 2 / 3,     // 120 deg (WSW, left of south spoke in P2)
  Math.PI,             // 180 deg (W)
  -Math.PI * 2 / 3,    // -120 deg (WNW)
  -Math.PI / 3,        // -60 deg (ENE)
  0.0,                 // 0 deg (E)
];

// Frozen review shots (keys 1-6), matched in framing, horizon, and sun-side to concept-art references.
export const REVIEW_SHOTS = [
  {
    id: 'P1',
    name: 'Hero Aerial',
    pos: [105, 195, 680],
    target: [0, 38, -60],
    fov: 56,
  },
  {
    id: 'P2',
    name: 'Axis Approach',
    pos: [0, 14.5, 250],
    target: [0, 48, 0],
    fov: 58,
  },
  {
    id: 'P3',
    name: 'Canal Level',
    pos: [228, 8.8, -88],
    target: [-20, 30, 35],
    fov: 56,
  },
  {
    id: 'P4',
    name: 'Crystal Close-up',
    pos: [0, 41.8, 65.0],
    target: [0, 72, 0],
    fov: 70,
  },
  {
    id: 'P5',
    name: 'Garden Quarter',
    pos: [215, 32, 215],
    target: [0, 54, -10],
    fov: 56,
  },
  {
    id: 'P6',
    name: 'West Quay',
    pos: [338, 15.0, 558],
    target: [-160, 30, -100],
    fov: 58,
  },
];

// Scripted 60-second fly-through spline keyframes
export const FLYTHROUGH_DURATION = 60.0;
export const FLYTHROUGH_KEYS = [
  { t: 0.0,  pos: [0, 8, 1280],      target: [0, 45, 0] },
  { t: 5.0,  pos: [18, 28, 990],     target: [0, 50, 0] },
  { t: 10.0, pos: [20, 58, 690],     target: [0, 55, 0] },
  { t: 16.0, pos: [4, 34, 460],      target: [0, 62, 0] },
  { t: 22.0, pos: [0, 18, 245],      target: [0, 66, 0] },
  { t: 25.0, pos: [28, 52, 85],      target: [0, 86, 0] },
  { t: 28.5, pos: [48, 86, 12],      target: [0, 94, 0] },
  { t: 32.0, pos: [14, 114, -46],    target: [0, 80, 0] },
  { t: 36.0, pos: [155, 42, -165],   target: [120, 22, -60] },
  { t: 40.0, pos: [242, 10, 45],     target: [110, 28, -25] },
  { t: 42.0, pos: [205, 18, 140],    target: [40, 45, -180] },
  { t: 46.5, pos: [260, 155, -520],  target: [80, 180, -1300] },
  { t: 51.0, pos: [440, 240, -240],  target: [0, 70, 20] },
  { t: 55.5, pos: [290, 265, 420],   target: [0, 52, 0] },
  { t: 60.0, pos: [85, 245, 740],    target: [0, 44, -40] },
];

export const MATERIAL_ID = {
  MARBLE: 0,
  GOLD: 1,
  PLASTER: 2,
  TERRAIN: 3,
  INTERIOR: 4,
  CRAFT: 5,
  BARK: 6,
  CANAL_FLOOR: 7,
  WATERFALL: 8,
};
