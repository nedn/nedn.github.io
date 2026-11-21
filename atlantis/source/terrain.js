// Continuous coastal terrain, carved ring canals, harbour bay, limestone mountains, river & distant islands.
import { CANAL_FLOOR_Y, CANAL_Y, LAND_Y, MATERIAL_ID, SEA_Y, SPOKE_ANGLES, getRingBounds } from './config.js';
import { MeshBuilder } from './geometry.js';
import { fbm2, mix, ridged2, smoothstep } from './math.js';

export function spokeHalfWidth(angleIdx) {
  return angleIdx === 0 ? 8.2 : 6.2;
}

export function distToSpoke(x, z) {
  let minD = 1e9;
  let bestIdx = -1;
  for (let i = 0; i < SPOKE_ANGLES.length; i++) {
    const a = SPOKE_ANGLES[i];
    const dx = Math.cos(a), dz = Math.sin(a);
    const proj = x * dx + z * dz;
    if (proj < 40) continue;
    const perp = Math.abs(-x * dz + z * dx);
    const hw = spokeHalfWidth(i);
    if (perp - hw < minD) {
      minD = perp - hw;
      bestIdx = i;
    }
  }
  return { d: minD, idx: bestIdx };
}

export function sampleTerrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const rb = getRingBounds(angle);

  // Harbour bay opens south (+Z) & slightly southwest so P1 and P6 both look over open sunlit sea!
  const dSouth = Math.atan2(Math.sin(angle - Math.PI * 0.5), Math.cos(angle - Math.PI * 0.5));
  const harbourOpening = Math.exp(-(dSouth * dSouth) / (2 * 0.44 * 0.44));

  if (r < rb.innerMoatIn) return LAND_Y;

  if (r < rb.innerMoatOut) {
    const edge = Math.min(r - rb.innerMoatIn, rb.innerMoatOut - r);
    return mix(LAND_Y - 0.8, CANAL_FLOOR_Y, smoothstep(0.0, 1.0, edge));
  }

  if (r < rb.civicOut - 2.5) {
    return LAND_Y + (fbm2(x * 0.015, z * 0.015, 3) - 0.5) * 0.35;
  }

  // Pull bank sharply inside marble quay walls so ZERO brown dirt ever pokes in front of canal walls!
  if (r < rb.midCanalOut + 2.0) {
    if (r < rb.civicOut) return mix(LAND_Y - 0.4, CANAL_FLOOR_Y, smoothstep(rb.civicOut - 2.5, rb.civicOut - 0.4, r));
    if (r > rb.midCanalOut) return mix(CANAL_FLOOR_Y, LAND_Y - 0.4, smoothstep(rb.midCanalOut + 0.4, rb.midCanalOut + 2.0, r));
    return CANAL_FLOOR_Y;
  }

  if (r < rb.gardenOut - 2.5) {
    const edgeIn = smoothstep(0, 12, r - rb.midCanalOut);
    const edgeOut = smoothstep(0, 12, rb.gardenOut - r);
    const n = fbm2(x * 0.008 + 3.1, z * 0.008 - 1.7, 3);
    const southDip = harbourOpening * smoothstep(320, 380, r) * 1.5;
    return LAND_Y + edgeIn * edgeOut * (n * 3.6 - 0.5) - southDip;
  }

  if (r < rb.outerCanalOut + 2.0) {
    const floorY = mix(CANAL_FLOOR_Y, -4.5, harbourOpening);
    if (r < rb.gardenOut) return mix(LAND_Y - 0.6, floorY, smoothstep(rb.gardenOut - 2.5, rb.gardenOut - 0.4, r));
    if (r > rb.outerCanalOut && harbourOpening < 0.35) return mix(floorY, LAND_Y - 0.6, smoothstep(rb.outerCanalOut + 0.4, rb.outerCanalOut + 2.0, r));
    return floorY;
  }

  // Coastal peninsula geometry:
  // - South, Southwest & Southeast-bay open directly into sparkling Mediterranean sea!
  // - North (-Z): sweeping terraced coastal plain rising into craggy Dalmatian limestone mountains!
  const northness = smoothstep(0.05, -0.58, Math.sin(angle));
  const southSeaBay = smoothstep(-0.08, 0.42, Math.sin(angle)); // wide open southern & coastal sea!
  const coastNoise = (fbm2(x * 0.0024, z * 0.0024, 4) - 0.5) * 110.0;
  let coastR = 525.0 + coastNoise
    - southSeaBay * 135.0
    - harbourOpening * 120.0
    + northness * 2750.0;

  // Gentle winding mountain river valley (broad organic valley, NOT a harsh synthetic V-notch!)
  const riverCenterX = 185.0 * Math.sin((z + 400) * 0.0020) + 120.0;
  const riverDist = Math.abs(x - riverCenterX);
  const inNorth = smoothstep(-360, -520, z) * (1.0 - smoothstep(-1050, -1450, z));
  const riverMask = inNorth * Math.exp(-(riverDist * riverDist) / (2 * 58.0 * 58.0));

  const shelfFbm = fbm2(x * 0.0030 + 11.4, z * 0.0030 - 4.2, 4);
  let h = LAND_Y + (r - rb.outerCanalOut) * 0.032 * (0.35 + 0.85 * northness) + shelfFbm * 15.0;

  // Agricultural contour terraces on outer shelf
  const terraceZone = smoothstep(425, 495, r) * (1.0 - smoothstep(780, 1020, r)) * smoothstep(-100, 120, -z + 250);
  if (terraceZone > 0.01) {
    const stepH = 2.8;
    const q = Math.floor(h / stepH) * stepH + smoothstep(0.0, 0.35, (h % stepH) / stepH) * stepH;
    h = mix(h, q, terraceZone * 0.55);
  }

  // Rocky limestone coastal drop into clear turquoise sea shallows
  const seaDrop = smoothstep(coastR - 55.0, coastR + 40.0, r);
  const seabed = -3.4 - smoothstep(coastR + 15, coastR + 300, r) * 28.0 + (fbm2(x * 0.014, z * 0.014, 3) - 0.5) * 3.0;
  h = mix(h, seabed, seaDrop);

  // Dramatic craggy Dalmatian/Ligurian limestone mountains north of the city (6-octave multi-scale crags!)
  const mtnStart = -660.0 + Math.abs(x) * 0.11 + (fbm2(x * 0.0014, z * 0.0014, 3) - 0.5) * 180.0;
  const mtnFactor = smoothstep(mtnStart, mtnStart - 660.0, z) * (1.0 - smoothstep(2800, 3800, r));
  if (mtnFactor > 0.001) {
    const ridge1 = ridged2(x * 0.00125 + 2.3, z * 0.00125 - 1.1, 6);
    const ridge2 = ridged2(x * 0.0032 - 5.7, z * 0.0032 + 3.4, 5);
    const crags = ridged2(x * 0.0078 + 1.2, z * 0.0078 + 4.8, 4);
    const peakEnvelope = 0.72 + 0.44 * Math.exp(-Math.pow((x - 420) / 850, 2)) + 0.32 * Math.exp(-Math.pow((x + 650) / 900, 2));
    const mtnH = mtnFactor * peakEnvelope * (110.0 + ridge1 * 470.0 + ridge2 * 145.0 + crags * 55.0);
    h = Math.max(h, LAND_Y + mtnH);
  }

  // Picturesque distant coastal islands on the WNW sea horizon (visible in P1 & P6!)
  const islands = [
    { cx: -2150, cz: -380, rx: 290, rz: 165, peak: 115 },
    { cx: -2850, cz:  180, rx: 340, rz: 200, peak: 82 },
    { cx: -1750, cz: -1020, rx: 420, rz: 230, peak: 168 },
    { cx:  2650, cz:  260, rx: 320, rz: 200, peak: 98 },
  ];
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const dx = (x - isl.cx) / isl.rx;
    const dz = (z - isl.cz) / isl.rz;
    const d2 = dx * dx + dz * dz;
    if (d2 < 1.8) {
      const falloff = Math.max(0, 1.0 - d2);
      const rNoise = 0.55 + 0.45 * ridged2(x * 0.0045, z * 0.0045, 3);
      h = Math.max(h, -5.0 + Math.pow(falloff, 1.45) * isl.peak * rNoise);
    }
  }

  if (riverMask > 0.01) {
    const riverBedY = CANAL_FLOOR_Y + smoothstep(-420, -1100, z) * 22.0;
    h = mix(h, Math.min(h, riverBedY), riverMask * 0.72);
  }

  // Sculpt small rocky limestone promontory under the P6 stepped quay (355..410, 535..585),
  // sloping organically into clear rocky turquoise shallows (no sharp circular disc!).
  const dSeQuay = Math.hypot((x - 372) / 40, (z - 562) / 40);
  if (dSeQuay < 1.8) {
    const f = 1.0 - smoothstep(0.55, 1.8, dSeQuay);
    const coastRocks = (fbm2(x * 0.045, z * 0.045, 3) - 0.5) * 2.8;
    h = mix(h, Math.max(h, 8.0 * f - 2.6 * (1.0 - f) + coastRocks * 0.6), f);
  }

  return h;
}

export function buildTerrainMesh(builder) {
  const radii = [];
  const pushRange = (r0, r1, steps) => {
    for (let i = 0; i < steps; i++) radii.push(r0 + (r1 - r0) * (i / steps));
  };
  pushRange(76, 130, 14);
  pushRange(130, 212, 12);
  pushRange(212, 285, 18);
  pushRange(285, 376, 12);
  pushRange(376, 430, 14);
  pushRange(430, 920, 28);
  pushRange(920, 2350, 56);
  pushRange(2350, 4200, 20);
  radii.push(4200);

  const angSegs = 256;
  const nR = radii.length;
  const grid = new Array(nR);

  const eps = 2.0;
  for (let ri = 0; ri < nR; ri++) {
    const r = radii[ri];
    const row = new Int32Array(angSegs + 1);
    for (let ai = 0; ai <= angSegs; ai++) {
      const a = (ai / angSegs) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = sampleTerrainHeight(x, z);
      const hx = sampleTerrainHeight(x + eps, z) - sampleTerrainHeight(x - eps, z);
      const hz = sampleTerrainHeight(x, z + eps) - sampleTerrainHeight(x, z - eps);
      const nx = -hx;
      const ny = 2.0 * eps;
      const nz = -hz;

      const rb = getRingBounds(a);
      const inCanal =
        (r > rb.innerMoatIn + 1.2 && r < rb.innerMoatOut - 1.2) ||
        (r > rb.civicOut + 1.2 && r < rb.midCanalOut - 1.2) ||
        (r > rb.gardenOut + 1.2 && r < rb.outerCanalOut - 1.2);
      const mat = inCanal ? MATERIAL_ID.CANAL_FLOOR : MATERIAL_ID.TERRAIN;
      const ao = y < CANAL_Y - 0.5 && inCanal ? 0.78 : (y < 1.2 ? 0.80 : 1.0);
      row[ai] = builder.addVertex(x, y, z, nx, ny, nz, x * 0.02, z * 0.02, ao, mat);
    }
    grid[ri] = row;
  }

  for (let ri = 0; ri < nR - 1; ri++) {
    const r0 = grid[ri], r1 = grid[ri + 1];
    for (let ai = 0; ai < angSegs; ai++) {
      builder.addQuad(r0[ai], r0[ai + 1], r1[ai + 1], r1[ai]);
    }
  }
}
