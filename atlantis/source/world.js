// Procedural Atlantis world generator (optimized geometry + high architectural & botanical fidelity):
// - Sanctuary Podium (3 stepped white marble tiers with OUTWARD-facing smooth royal-indigo cascades,
//   expanded inlaid top promenade + 12 framing crystal pylons, indigo ring pool, 16-petal lotus, 105m Master Crystal)
// - 6 Slender Spiral-Banded Crystal Towers in shallow reflecting pools
// - 8 Grand Ribbed Glass Conservatory Domes & Curved Arcaded Marble Halls (Civic Ring)
// - 6 Radial Arched Bridges/Causeways with gold inlay & crystal balustrades + smooth curved Harbour Quays
// - ~220 Varied Mediterranean Garden & Shelf Villas + Arched Garden Bridge (P5) + Coastal Stepped Quay (P6)
// - Dense Botanical Vegetation: 3D branching trunks + fine multi-leaf sprig cards
// - 12 Seamless Elongated Teardrop Hovering Craft + 3 Mountain Waterfalls + 22km Open Sea

import {
  CANAL_FLOOR_Y, CANAL_Y, CRYSTAL_BASE_Y, CRYSTAL_TIP_Y, LAND_Y, MATERIAL_ID,
  PODIUM_TOP_Y, RING_POOL_Y, SEA_Y, SEED, SPOKE_ANGLES, TOWER_ANGLES,
  createRng, getRingBounds,
} from './config.js';
import { MeshBuilder } from './geometry.js';
import { buildTerrainMesh, distToSpoke, sampleTerrainHeight, spokeHalfWidth } from './terrain.js';

export function generateWorld() {
  const rand = createRng(SEED);

  const opaque = new MeshBuilder();
  const crystal = new MeshBuilder();
  const glass = new MeshBuilder();
  const waterTurq = new MeshBuilder();
  const waterIndigo = new MeshBuilder();
  const waterSea = new MeshBuilder();
  const beam = new MeshBuilder();

  const foliage = [];
  const craftPaths = [];

  const addLeaf = (x, y, z, scale, rotY, species, tint, tilt = 0.0) => {
    foliage.push(x, y, z, scale, rotY, species + Math.min(0.99, Math.max(0, tint)), tilt, rand() * 6.28318);
  };

  // Botanical Mediterranean Tree (real 3D branching trunk + airy crown of crisp multi-leaf sprig cards)
  const addOliveOrPlaneTree = (x, baseY, z, height = 10.0, flowering = false, distant = false) => {
    const leanX = (rand() - 0.5) * 0.85;
    const leanZ = (rand() - 0.5) * 0.85;
    const trunkH = height * (0.34 + rand() * 0.12);
    const rBase = height * 0.046;
    const topX = x + leanX, topY = baseY + trunkH, topZ = z + leanZ;

    opaque.addTube([
      [x, baseY - 0.35, z, rBase * 1.35],
      [x + leanX * 0.45, baseY + trunkH * 0.5, z + leanZ * 0.45, rBase * 0.85],
      [topX, topY, topZ, rBase * 0.62],
    ], distant ? 4 : 5, MATERIAL_ID.BARK, 0.35, 0.68);

    const nBranches = distant ? 3 : (4 + Math.floor(rand() * 2));
    const crownSpread = height * (0.45 + rand() * 0.15);
    const leafSpecies = flowering ? 2 : 0;
    const baseTint = flowering ? (rand() * 0.92) : (rand() * 0.85);

    for (let b = 0; b < nBranches; b++) {
      const a = (b / nBranches) * Math.PI * 2 + (rand() - 0.5) * 0.55;
      const bLen = crownSpread * (0.68 + rand() * 0.40);
      const bRise = height * (0.32 + rand() * 0.24);
      const bx2 = topX + Math.cos(a) * bLen;
      const by2 = topY + bRise;
      const bz2 = topZ + Math.sin(a) * bLen;

      if (!distant) {
        opaque.addTube([
          [topX, topY - 0.1, topZ, rBase * 0.48],
          [topX + Math.cos(a) * bLen * 0.55, topY + bRise * 0.58, topZ + Math.sin(a) * bLen * 0.55, rBase * 0.28],
          [bx2, by2, bz2, rBase * 0.12],
        ], 4, MATERIAL_ID.BARK, 0.55, 0.85);
      }

      const clusters = distant ? 5 : (flowering ? 7 : 8);
      for (let k = 0; k < clusters; k++) {
        const t = 0.42 + rand() * 0.66;
        const ca = rand() * Math.PI * 2;
        const cr = (0.55 + rand() * 1.75) * (height / 10.0);
        const lx = topX + (bx2 - topX) * t + Math.cos(ca) * cr;
        const ly = topY + (by2 - topY) * t + (rand() - 0.35) * 1.9 * (height / 10.0);
        const lz = topZ + (bz2 - topZ) * t + Math.sin(ca) * cr;
        const sz = (1.45 + rand() * 1.25) * (height / 10.0);
        addLeaf(lx, ly, lz, sz, rand() * 6.283, leafSpecies, Math.min(0.99, baseTint + (rand() - 0.5) * 0.22), (rand() - 0.5) * 0.55);
      }
    }
    const topCards = distant ? 4 : 6;
    for (let k = 0; k < topCards; k++) {
      const ca = rand() * Math.PI * 2;
      const cr = rand() * crownSpread * 0.52;
      addLeaf(topX + Math.cos(ca) * cr, topY + height * (0.48 + rand() * 0.22), topZ + Math.sin(ca) * cr, (1.6 + rand() * 1.2) * (height / 10.0), rand() * 6.283, leafSpecies, Math.min(0.99, baseTint + 0.10), (rand() - 0.5) * 0.4);
    }
  };

  // Tall slender Italian Cypress grounded in a circular marble planter curb (NEVER bare pole in concrete!)
  const addCypress = (x, baseY, z, height = 15.0) => {
    const rBase = height * 0.022;
    opaque.addLathe(x, baseY, z, [
      [1.15, -0.2, 0.45], [1.10, 0.45, 0.92], [0.90, 0.45, 0.95], [0.85, 0.1, 0.55],
    ], 10, MATERIAL_ID.MARBLE);
    opaque.addTube([
      [x, baseY - 0.2, z, rBase * 1.15],
      [x, baseY + height * 0.85, z, rBase * 0.18],
    ], 4, MATERIAL_ID.BARK, 0.45, 0.78);

    const layers = 14;
    for (let i = 0; i < layers; i++) {
      const t = 0.06 + (i / (layers - 1)) * 0.92;
      const profile = Math.sin(Math.pow(t, 0.62) * Math.PI);
      const rad = height * 0.085 * (0.38 + 0.85 * profile);
      const cards = i === layers - 1 ? 2 : 4;
      for (let k = 0; k < cards; k++) {
        const a = (k / cards) * Math.PI * 2 + i * 1.3 + (rand() - 0.5) * 0.4;
        const sz = (1.35 + profile * 1.15) * (height / 14.0);
        addLeaf(x + Math.cos(a) * rad * 0.48, baseY + height * t, z + Math.sin(a) * rad * 0.48, sz, a + rand() * 0.5, 1, rand() * 0.85, (rand() - 0.5) * 0.2);
      }
    }
  };

  // Cascading planter / flower bed / trailing vine cluster (bougainvillea, hydrangea, emerald ivy)
  const addFlowerCluster = (x, y, z, radius = 2.0, trailingDrop = 0.0, species = 2) => {
    const count = Math.max(4, Math.round(radius * 3.2));
    const baseTint = rand();
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * radius;
      addLeaf(x + Math.cos(a) * r, y + (rand() - 0.2) * 0.85, z + Math.sin(a) * r, 0.9 + rand() * 0.8, rand() * 6.283, species, Math.min(0.99, baseTint + (rand() - 0.5) * 0.25), (rand() - 0.5) * 0.5);
    }
    if (trailingDrop > 0.4) {
      const vines = Math.max(3, Math.round(radius * 2.0));
      for (let v = 0; v < vines; v++) {
        const a = rand() * Math.PI * 2;
        const vx = x + Math.cos(a) * radius * 0.85;
        const vz = z + Math.sin(a) * radius * 0.85;
        const steps = 3 + Math.floor(rand() * 3);
        for (let s = 0; s < steps; s++) {
          const drop = (s + 0.5) / steps * trailingDrop;
          const sp = s < 2 && rand() < 0.55 ? species : 4;
          addLeaf(vx + (rand() - 0.5) * 0.35, y - drop, vz + (rand() - 0.5) * 0.35, 0.82 + rand() * 0.5, a, sp, rand(), 0.2);
        }
      }
    }
  };

  // -------------------------------------------------------------------------
  // 1. CONTINUOUS TERRAIN
  // -------------------------------------------------------------------------
  buildTerrainMesh(opaque);

  // -------------------------------------------------------------------------
  // 2. SANCTUARY PODIUM, SMOOTH INDIGO CASCADES, RING POOL, LOTUS & MASTER CRYSTAL
  // -------------------------------------------------------------------------
  const buildSanctuary = () => {
    // 3 monumental stepped white marble tiers (r=89 -> 77 -> 66m) with BOLD bright white marble horizontal coping ledges!
    // Wide inlaid top promenade r=46..66m so P4 stands squarely on veined marble with flush gold inlay + 2 pylons + full crystal!
    const podiumProfile = [
      [90.5, 2.0, 0.40],
      [89.2, 7.0, 0.62],
      [89.0, 15.8, 0.92],
      [89.8, 16.2, 1.0],
      [89.8, 17.6, 1.0],
      [87.6, 17.6, 1.0],
      [87.2, 16.5, 0.70],
      [78.2, 16.5, 0.65],
      [77.8, 17.6, 0.72],
      [77.4, 26.4, 0.94],
      [78.2, 26.8, 1.0],
      [78.2, 28.2, 1.0],
      [76.0, 28.2, 1.0],
      [75.6, 27.1, 0.70],
      [66.8, 27.1, 0.65],
      [66.4, 28.2, 0.75],
      [66.0, 36.6, 0.96],
      [66.8, 37.0, 1.0],
      [66.8, 38.0, 1.0],
      [46.2, 38.0, 1.0],  // Wide 20m polished inlaid marble promenade deck!
      [45.8, 37.5, 0.75],
      [45.5, 36.2, 0.58], // Indigo ring pool floor (r=25..45.5m)
      [25.2, 36.2, 0.58],
      [24.8, 38.0, 0.78], // Inner lotus drum tier A
      [24.4, 40.2, 0.96],
      [24.8, 40.7, 1.0],
      [20.4, 40.7, 1.0],
      [20.0, 42.5, 0.98], // Inner lotus drum tier B
      [20.3, 43.1, 1.0],
      [0.2,  43.1, 1.0],
    ];
    opaque.addLathe(0, 0, 0, podiumProfile, 96, MATERIAL_ID.MARBLE);

    const addGoldRing = (radius, y, width = 0.30, thick = 0.05, segs = 96) => {
      opaque.addLathe(0, y, 0, [
        [radius - width * 0.5, 0, 0.95],
        [radius - width * 0.5, thick, 1.0],
        [radius + width * 0.5, thick, 1.0],
        [radius + width * 0.5, 0, 0.95],
      ], segs, MATERIAL_ID.GOLD);
    };
    addGoldRing(47.2, 38.01, 0.36, 0.05);
    addGoldRing(52.0, 38.01, 0.42, 0.05);
    addGoldRing(57.2, 38.01, 0.42, 0.05);
    addGoldRing(62.2, 38.01, 0.36, 0.05);
    addGoldRing(24.5, 40.72, 0.34, 0.07, 72);
    addGoldRing(20.1, 43.12, 0.38, 0.08, 72);

    // 12 radial gold inlay lines + 12 faceted crystal pylons at ring pool rim (2 frame P4 left & right!)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
      const ca = Math.cos(a), sa = Math.sin(a);
      opaque.addBevelBox(ca * 56.0, 38.02, sa * 56.0, 18.8, 0.05, 0.34, -a, 0.02, MATERIAL_ID.GOLD, 0.95, 1.0);

      const pr = 47.6;
      const px = ca * pr, pz = sa * pr;
      opaque.addBevelBox(px, 39.25, pz, 2.6, 2.5, 2.6, -a, 0.10, MATERIAL_ID.MARBLE, 0.55, 0.98);
      opaque.addBevelBox(px, 40.52, pz, 2.75, 0.16, 2.75, -a, 0.04, MATERIAL_ID.GOLD, 0.9, 1.0);
      crystal.addCrystalShaft(px, 40.6, pz, 1.05, 0.72, 7.4, 2.8, a, 0);
    }

    const addIndigoCascade = (rTop, yTop, rBot, yBot, segs = 96) => {
      const prof = [];
      const steps = 6;
      for (let i = steps; i >= 0; i--) {
        const t = i / steps;
        const r = rTop + (rBot - rTop) * Math.pow(t, 0.65);
        const y = yTop + (yBot - yTop) * t;
        prof.push([r, y, 0.85 + 0.15 * (1 - t)]);
      }
      waterIndigo.addLathe(0, 0, 0, prof, segs, 1);
    };
    addIndigoCascade(89.22, 16.05, 89.75, 6.45);
    addIndigoCascade(77.62, 26.65, 78.10, 16.95);
    addIndigoCascade(66.22, 36.85, 66.70, 27.55);
    addIndigoCascade(24.65, 40.40, 25.10, 38.25, 72);
    addIndigoCascade(20.15, 42.80, 20.50, 40.65, 72);

    const addAnnulus = (builder, rIn, rOut, y, segs = 96, matId = 0) => {
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2;
        const a1 = ((s + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const i0 = builder.addVertex(rIn * c0, y, rIn * s0, 0, 1, 0, rIn * c0 * 0.05, rIn * s0 * 0.05, 1, matId);
        const i1 = builder.addVertex(rIn * c1, y, rIn * s1, 0, 1, 0, rIn * c1 * 0.05, rIn * s1 * 0.05, 1, matId);
        const o1 = builder.addVertex(rOut * c1, y, rOut * s1, 0, 1, 0, rOut * c1 * 0.05, rOut * s1 * 0.05, 1, matId);
        const o0 = builder.addVertex(rOut * c0, y, rOut * s0, 0, 1, 0, rOut * c0 * 0.05, rOut * s0 * 0.05, 1, matId);
        builder.addQuad(i0, i1, o1, o0);
      }
    };
    addAnnulus(waterIndigo, 24.5, 46.0, RING_POOL_Y, 96, 0);
    addAnnulus(waterIndigo, 77.5, 87.8, 17.0, 96, 0);
    addAnnulus(waterIndigo, 66.1, 76.2, 27.6, 96, 0);

    // Podium top perimeter crystal balustrade at r=65.8
    const balSegs = 68;
    for (let i = 0; i < balSegs; i++) {
      const a0 = (i / balSegs) * Math.PI * 2;
      const a1 = ((i + 1) / balSegs) * Math.PI * 2;
      const am = (a0 + a1) * 0.5;
      const rB = 65.8;
      const px = Math.cos(a0) * rB, pz = Math.sin(a0) * rB;
      opaque.addBevelBox(px, 38.85, pz, 0.65, 1.7, 0.65, -a0, 0.06, MATERIAL_ID.MARBLE, 0.62, 1.0);
      opaque.addBevelBox(px, 39.75, pz, 0.72, 0.14, 0.72, -a0, 0.03, MATERIAL_ID.GOLD, 0.9, 1.0);
      const mx = Math.cos(am) * rB, mz = Math.sin(am) * rB;
      const chord = 2 * rB * Math.sin(Math.PI / balSegs) - 0.55;
      crystal.addBevelBox(mx, 38.85, mz, 0.22, 1.15, chord, -am, 0.04, 2, 0.9, 1.0);
      opaque.addBevelBox(mx, 39.48, mz, 0.28, 0.10, chord + 0.1, -am, 0.02, MATERIAL_ID.GOLD, 0.9, 1.0);
      opaque.addBevelBox(mx, 38.22, mz, 0.28, 0.10, chord + 0.1, -am, 0.02, MATERIAL_ID.GOLD, 0.8, 0.95);
    }

    // Graceful curved lower arrival plaza at r=84..96 on each spoke (keeps the 3 tiered indigo cascades UNOBSTRUCTED in P2!)
    for (let si = 0; si < SPOKE_ANGLES.length; si++) {
      const a = SPOKE_ANGLES[si];
      const ca = Math.cos(a), sa = Math.sin(a);
      const tx = -sa, tz = ca;
      const landW = si === 0 ? 24.0 : 16.0;
      opaque.addBevelBox(ca * 93.5, 9.6, sa * 93.5, 11.0, 4.2, landW, -a, 0.12, MATERIAL_ID.MARBLE, 0.55, 0.98);
      for (let st = 0; st < 5; st++) {
        opaque.addBevelBox(ca * (89.5 + st * 1.1), 11.4 + (4 - st) * 0.45, sa * (89.5 + st * 1.1), 1.3, 0.6, landW * 0.82, -a, 0.04, MATERIAL_ID.MARBLE, 0.65, 1.0);
      }
      for (const side of [-1, 1]) {
        const fx = ca * 94.0 + tx * (landW * 0.48 * side);
        const fz = sa * 94.0 + tz * (landW * 0.48 * side);
        addFlowerCluster(fx, 12.0, fz, 2.4, 1.4, side > 0 ? 2 : 3);
      }
    }

    // HERO CRYSTAL LOTUS: 16 large faceted translucent crystal petals in 2 staggered coronas with pale-gold rims
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      crystal.addLotusPetal(0, 42.5, 0, 7.8, 29.0, 9.8, 3.0, a, 0.52, 1, opaque, MATERIAL_ID.GOLD);
      crystal.addLotusPetal(0, 41.8, 0, 9.4, 34.5, 11.6, 3.2, a + Math.PI / 8, 0.88, 1, opaque, MATERIAL_ID.GOLD);
    }

    // HERO MASTER CRYSTAL: 16m across, rising 105m from y=42 to tip y=145
    crystal.addCrystalShaft(0, CRYSTAL_BASE_Y, 0, 8.5, 6.2, 82.0, 21.0, Math.PI / 6, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      crystal.addCrystalShaft(Math.cos(a) * 6.8, 42.0, Math.sin(a) * 6.8, 2.3, 1.3, 16.0 + (i % 2) * 5.0, 6.5, a, 0);
    }

    // Faint vertical light beam rising from master crystal tip
    beam.addLathe(0, CRYSTAL_TIP_Y - 2.0, 0, [
      [1.0, 0.0, 1.0],
      [1.8, 80.0, 0.55],
      [4.2, 240.0, 0.2],
      [7.5, 420.0, 0.0],
    ], 16, 0);
  };
  buildSanctuary();

  // -------------------------------------------------------------------------
  // 3. SIX CRYSTAL TOWERS (exact count = 6, Civic Ring r=168m between spokes)
  // -------------------------------------------------------------------------
  const buildCrystalTowers = () => {
    for (let i = 0; i < TOWER_ANGLES.length; i++) {
      const a = TOWER_ANGLES[i];
      const r = 168.0;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      const baseY = LAND_Y;
      const shaftH = 68.0 + (i % 2) * 6.0;
      const tipH = 12.5;

      opaque.addLathe(cx, baseY, cz, [
        [15.2, -0.5, 0.45],
        [15.0, 0.65, 0.95],
        [14.2, 0.65, 0.98],
        [14.0, -0.4, 0.50],
        [6.8, -0.4, 0.50],
        [6.6, 1.4, 0.85],
        [6.2, 3.6, 0.96],
        [5.8, 4.0, 1.0],
        [0.1, 4.0, 1.0],
      ], 28, MATERIAL_ID.MARBLE);
      for (let s = 0; s < 24; s++) {
        const a0 = (s / 24) * Math.PI * 2, a1 = ((s + 1) / 24) * Math.PI * 2;
        const i0 = waterTurq.addVertex(cx + Math.cos(a0) * 6.5, baseY + 0.42, cz + Math.sin(a0) * 6.5, 0, 1, 0, 0, 0, 1, 0);
        const i1 = waterTurq.addVertex(cx + Math.cos(a1) * 6.5, baseY + 0.42, cz + Math.sin(a1) * 6.5, 0, 1, 0, 0, 0, 1, 0);
        const o1 = waterTurq.addVertex(cx + Math.cos(a1) * 14.3, baseY + 0.42, cz + Math.sin(a1) * 14.3, 0, 1, 0, 0, 0, 1, 0);
        const o0 = waterTurq.addVertex(cx + Math.cos(a0) * 14.3, baseY + 0.42, cz + Math.sin(a0) * 14.3, 0, 1, 0, 0, 0, 1, 0);
        waterTurq.addQuad(i0, i1, o1, o0);
      }

      opaque.addLathe(cx, baseY + 4.0, cz, [
        [4.2, 0, 0.9], [4.2, 0.35, 1.0], [3.6, 0.35, 1.0], [3.6, 0, 0.9],
      ], 20, MATERIAL_ID.GOLD);

      crystal.addCrystalShaft(cx, baseY + 4.1, cz, 3.3, 2.5, shaftH, tipH, a, 0);

      const spiralPts = [];
      const steps = 54;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const sa = a + t * Math.PI * 5.0;
        const sr = (3.48 - t * 0.85) * (t > 0.85 ? 1.0 - ((t - 0.85) / 0.15) * 0.85 : 1.0);
        const sy = baseY + 4.5 + t * (shaftH + tipH * 0.85);
        spiralPts.push([cx + Math.cos(sa) * sr, sy, cz + Math.sin(sa) * sr, 0.26]);
      }
      opaque.addTube(spiralPts, 5, MATERIAL_ID.GOLD, 0.92, 1.0);

      const cageBaseY = baseY + 4.1 + shaftH;
      for (let k = 0; k < 6; k++) {
        const ka = a + (k / 6) * Math.PI * 2;
        opaque.addTube([
          [cx + Math.cos(ka) * 2.6, cageBaseY, cz + Math.sin(ka) * 2.6, 0.11],
          [cx + Math.cos(ka) * 1.4, cageBaseY + tipH * 0.55, cz + Math.sin(ka) * 1.4, 0.09],
          [cx, cageBaseY + tipH + 0.6, cz, 0.08],
        ], 4, MATERIAL_ID.GOLD, 0.95, 1.0);
      }

      for (let t = 0; t < 4; t++) {
        const ta = a + (t - 1.5) * 0.65;
        const tx = cx + Math.cos(ta) * 19.0;
        const tz = cz + Math.sin(ta) * 19.0;
        if (distToSpoke(tx, tz).d > 11.0) addCypress(tx, baseY, tz, 15.0 + rand() * 5.0);
      }
    }
  };
  buildCrystalTowers();

  // -------------------------------------------------------------------------
  // 4. CONSERVATORY GLASS DOMES & CURVED ARCADED HALLS (Civic Ring)
  // -------------------------------------------------------------------------
  const addGlassDomeBuilding = (cx, baseY, cz, radius, drumH, domeH, isGrand = true) => {
    const nArches = isGrand ? 16 : 8;
    const span = (2 * Math.PI * radius) / nArches;
    const pierW = span * 0.26;
    const archSpring = drumH * 0.56;

    opaque.addLathe(cx, baseY, cz, [
      [radius + 1.3, -1.5, 0.40],
      [radius + 1.2, 0.8, 0.72],
      [radius + 0.4, 1.1, 0.96],
    ], isGrand ? 32 : 16, MATERIAL_ID.MARBLE);

    for (let i = 0; i < nArches; i++) {
      const a = (i / nArches) * Math.PI * 2;
      const bx = cx + Math.cos(a) * radius;
      const bz = cz + Math.sin(a) * radius;
      const rotY = Math.atan2(Math.cos(a), Math.sin(a));
      opaque.addArchBay(bx, baseY + 1.0, bz, rotY, span * 1.03, drumH, isGrand ? 1.6 : 0.85, pierW, archSpring, MATERIAL_ID.MARBLE, MATERIAL_ID.GOLD, MATERIAL_ID.INTERIOR, true);
    }

    const cornY = baseY + 1.0 + drumH;
    const cornOut = isGrand ? 1.25 : radius * 0.14;
    const paraH = isGrand ? 1.85 : radius * 0.18;
    opaque.addLathe(cx, cornY, cz, [
      [radius + cornOut * 0.4, -0.15, 0.72],
      [radius + cornOut, 0.25, 0.96],
      [radius + cornOut, 0.65, 1.0],
      [radius + cornOut * 0.55, paraH, 0.98],
      [radius - 0.08, paraH, 0.96],
      [radius - 0.15, 0.65, 0.72],
    ], isGrand ? 36 : 16, MATERIAL_ID.MARBLE);

    opaque.addLathe(cx, cornY + 0.9, cz, [
      [radius - 0.1, 0, 0.9], [radius - 0.1, 0.45, 1.0], [radius - 0.6, 0.45, 1.0], [radius - 0.6, 0, 0.9],
    ], isGrand ? 32 : 16, MATERIAL_ID.GOLD);

    const domeBaseY = cornY + 1.1;
    const domeR = radius - 0.35;
    const domeProf = [];
    const latSteps = isGrand ? 10 : 6;
    for (let i = 0; i <= latSteps; i++) {
      const phi = (i / latSteps) * (Math.PI * 0.5);
      domeProf.push([Math.cos(phi) * domeR, Math.sin(phi) * domeH, 0.95 + 0.05 * Math.sin(phi)]);
    }
    glass.addLathe(cx, domeBaseY, cz, domeProf, isGrand ? 28 : 16, 0);

    const nRibs = isGrand ? 16 : 8;
    const ribRad = isGrand ? 0.21 : 0.10;
    for (let r = 0; r < nRibs; r++) {
      const a = (r / nRibs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const pts = [];
      for (let i = 0; i <= latSteps; i++) {
        const phi = (i / latSteps) * (Math.PI * 0.5);
        pts.push([
          cx + ca * Math.cos(phi) * (domeR + 0.06),
          domeBaseY + Math.sin(phi) * (domeH + 0.06),
          cz + sa * Math.cos(phi) * (domeR + 0.06),
          ribRad,
        ]);
      }
      opaque.addTube(pts, 4, MATERIAL_ID.GOLD, 0.92, 1.0);
    }
    const ringCount = isGrand ? 4 : 2;
    for (let ri = 1; ri <= ringCount; ri++) {
      const phi = (ri / (ringCount + 1)) * (Math.PI * 0.5);
      const rr = Math.cos(phi) * (domeR + 0.06);
      const ry = domeBaseY + Math.sin(phi) * (domeH + 0.06);
      opaque.addLathe(cx, ry, cz, [
        [rr + ribRad, -ribRad * 0.8, 0.9],
        [rr + ribRad, ribRad * 0.8, 1.0],
        [rr - ribRad, ribRad * 0.8, 1.0],
        [rr - ribRad, -ribRad * 0.8, 0.9],
      ], isGrand ? 28 : 14, MATERIAL_ID.GOLD);
    }
    opaque.addLathe(cx, domeBaseY + domeH, cz, [
      [domeR * 0.14, -0.3, 0.9],
      [domeR * 0.09, 0.8, 1.0],
      [0.12, isGrand ? 3.2 : 1.5, 1.0],
    ], 8, MATERIAL_ID.GOLD);

    if (isGrand) {
      addOliveOrPlaneTree(cx, baseY + 1.0, cz, drumH + domeH * 0.55, false, true);
      addOliveOrPlaneTree(cx + radius * 0.35, baseY + 1.0, cz - radius * 0.25, drumH + domeH * 0.35, true, true);
      for (let f = 0; f < 10; f++) {
        const fa = (f / 10) * Math.PI * 2 + rand() * 0.4;
        addFlowerCluster(cx + Math.cos(fa) * (radius + 0.8), cornY + 1.5, cz + Math.sin(fa) * (radius + 0.8), 2.2, 3.8, f % 3 === 0 ? 3 : 2);
      }
    }
  };

  // 8 Grand Conservatory Domes (hero pair framed wide enough for mirror canal water on BOTH sides of P2,
  // and NE dome framing the left sunlit foreground of P3!)
  const grandDomes = [
    { a: Math.PI * 0.5 - 0.30, r: 186, rad: 22.0, drumH: 11.5, domeH: 15.8 },
    { a: Math.PI * 0.5 + 0.30, r: 186, rad: 22.0, drumH: 11.5, domeH: 15.8 },
    { a: -0.22,                r: 182, rad: 21.5, drumH: 11.2, domeH: 15.5 }, // Hero sunlit dome for P3 left!
    { a: 0.28,                 r: 176, rad: 19.5, drumH: 10.5, domeH: 14.0 },
    { a: -Math.PI * 0.5 - 0.22,r: 174, rad: 20.0, drumH: 10.5, domeH: 14.0 },
    { a: -Math.PI * 0.5 + 0.22,r: 174, rad: 20.0, drumH: 10.5, domeH: 14.0 },
    { a: Math.PI - 0.22,       r: 174, rad: 19.5, drumH: 10.5, domeH: 13.8 },
    { a: Math.PI + 0.22,       r: 174, rad: 20.5, drumH: 10.8, domeH: 14.5 },
  ];
  for (const d of grandDomes) {
    addGlassDomeBuilding(Math.cos(d.a) * d.r, LAND_Y, Math.sin(d.a) * d.r, d.rad, d.drumH, d.domeH, true);
  }

  // Curved arcaded halls along the Civic Ring
  const buildCurvedArcade = (rCenter, aStart, aEnd, height, depth) => {
    const arcLen = Math.abs(aEnd - aStart) * rCenter;
    const nBays = Math.max(3, Math.round(arcLen / 6.5));
    const da = (aEnd - aStart) / nBays;
    const baySpan = Math.abs(da) * rCenter;
    for (let i = 0; i < nBays; i++) {
      const a = aStart + (i + 0.5) * da;
      const bx = Math.cos(a) * rCenter;
      const bz = Math.sin(a) * rCenter;
      const rotY = Math.atan2(Math.cos(a), Math.sin(a));
      opaque.addArchBay(bx, LAND_Y, bz, rotY, baySpan * 1.03, height, depth, baySpan * 0.24, height * 0.56, MATERIAL_ID.MARBLE, MATERIAL_ID.GOLD, MATERIAL_ID.INTERIOR, true);
      opaque.addBevelBox(bx, LAND_Y + height + 0.55, bz, baySpan * 1.05, 1.1, depth + 0.8, rotY, 0.08, MATERIAL_ID.MARBLE, 0.82, 1.0);
      if (i % 2 === 0) {
        addFlowerCluster(bx + Math.cos(a) * (depth * 0.45), LAND_Y + height + 1.2, bz + Math.sin(a) * (depth * 0.45), 1.6, 2.5, i % 4 === 0 ? 3 : 2);
      }
    }
  };
  for (let s = 0; s < 6; s++) {
    const aBase = SPOKE_ANGLES[s];
    buildCurvedArcade(196, aBase + 0.14, aBase + 0.36, 9.5, 6.2);
    buildCurvedArcade(146, aBase + 0.15, aBase + 0.40, 8.8, 5.5);
    buildCurvedArcade(196, aBase - 0.36, aBase - 0.14, 9.5, 6.2);
  }

  // -------------------------------------------------------------------------
  // 5. CANAL QUAY WALLS, STEPPED LANDINGS, SMOOTH HARBOUR QUAYS & 6 SPOKES
  // -------------------------------------------------------------------------
  const buildCanalQuays = () => {
    const segs = 144;
    const addQuayRing = (getR, outwardSign) => {
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const am = (a0 + a1) * 0.5;
        const r0 = getR(a0), r1 = getR(a1), rm = (r0 + r1) * 0.5;
        const dSouth = Math.abs(Math.atan2(Math.sin(am - Math.PI * 0.5), Math.cos(am - Math.PI * 0.5)));
        if (rm > 395 && dSouth < 0.44) continue;

        const x0 = Math.cos(a0) * r0, z0 = Math.sin(a0) * r0;
        const x1 = Math.cos(a1) * r1, z1 = Math.sin(a1) * r1;
        const dx = x1 - x0, dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        const rotY = Math.atan2(dz, -dx);
        const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
        opaque.addBevelBox(mx, 6.3, mz, len + 0.45, 8.2, 1.9, rotY, 0.12, MATERIAL_ID.MARBLE, 0.46, 0.98);

        // Stepped marble water landings (lush terraced landings along P3 sunlit NE bank!)
        if (i % 12 === 2 || (rm > 205 && rm < 230 && am > -0.45 && am < 0.08 && i % 2 === 0)) {
          const inX = Math.cos(am) * outwardSign;
          const inZ = Math.sin(am) * outwardSign;
          for (let st = 0; st < 7; st++) {
            const sy = LAND_Y - 0.25 - st * 0.52;
            const offset = 1.0 + st * 0.62;
            opaque.addBevelBox(mx + inX * offset, sy - 0.3, mz + inZ * offset, Math.min(len * 0.85, 6.5), 0.65, 0.72, rotY, 0.04, MATERIAL_ID.MARBLE, 0.58, 0.98);
          }
        }
        if (i % 3 === 0 && distToSpoke(mx, mz).d > 9.5) {
          addFlowerCluster(mx, LAND_Y + 0.5, mz, 1.7, 2.8, (i % 6 === 0) ? 3 : 2);
        }
      }
    };
    addQuayRing(a => getRingBounds(a).innerMoatOut, -1);
    addQuayRing(a => getRingBounds(a).civicOut, 1);
    addQuayRing(a => getRingBounds(a).midCanalOut, -1);
    addQuayRing(a => getRingBounds(a).gardenOut, 1);
    addQuayRing(a => getRingBounds(a).outerCanalOut, -1);
  };
  buildCanalQuays();

  const buildSpokesAndHarbour = () => {
    for (let si = 0; si < SPOKE_ANGLES.length; si++) {
      const a = SPOKE_ANGLES[si];
      const ca = Math.cos(a), sa = Math.sin(a);
      const tx = -sa, tz = ca;
      const hw = spokeHalfWidth(si);
      const rb = getRingBounds(a);
      // Non-south spokes terminate gracefully at outer land terrace (NEVER jutting into open ocean as dead-end planks!)
      const rMax = si === 0 ? 505 : (Math.sin(a) > 0.2 ? rb.gardenOut - 2 : rb.outerCanalOut + 22);
      const segLen = 8.0;

      // Smooth continuous bridge deck elevation (zero awkward stair-step ledges in P2!)
      const deckAt = (rr) => {
        if (rr > rb.innerMoatIn && rr < rb.innerMoatOut) {
          const t = (rr - rb.innerMoatIn) / (rb.innerMoatOut - rb.innerMoatIn);
          return LAND_Y + 0.35 + Math.sin(t * Math.PI) * 1.15;
        }
        if (rr > rb.civicOut && rr < rb.midCanalOut) {
          const t = (rr - rb.civicOut) / (rb.midCanalOut - rb.civicOut);
          return LAND_Y + 0.35 + Math.sin(t * Math.PI) * 1.15;
        }
        if (rr > rb.gardenOut && rr < rb.outerCanalOut) {
          const t = (rr - rb.gardenOut) / (rb.outerCanalOut - rb.gardenOut);
          return LAND_Y + 0.35 + Math.sin(t * Math.PI) * 1.10;
        }
        if (si === 0 && rr >= rb.outerCanalOut) {
          return LAND_Y + 0.35 - Math.min(1, (rr - rb.outerCanalOut) / (rMax - rb.outerCanalOut)) * 3.8;
        }
        return LAND_Y + 0.35;
      };

      for (let r = 88; r < rMax; r += segLen) {
        const r0 = r, r1 = Math.min(rMax, r + segLen);
        const rm = (r0 + r1) * 0.5;
        const y0 = deckAt(r0), y1 = deckAt(r1), ym = (y0 + y1) * 0.5;
        const overMoat = rm > rb.innerMoatIn && rm < rb.innerMoatOut;
        const overMid = rm > rb.civicOut && rm < rb.midCanalOut;
        const overOut = rm > rb.gardenOut && rm < rb.outerCanalOut;
        const overHarbour = si === 0 && rm >= rb.outerCanalOut;
        const overWater = overMoat || overMid || overOut || overHarbour;

        // Smooth continuous sloped road quad deck (ZERO step seams!)
        const p0L = [ca * r0 - tx * hw, y0, sa * r0 - tz * hw];
        const p0R = [ca * r0 + tx * hw, y0, sa * r0 + tz * hw];
        const p1R = [ca * r1 + tx * hw, y1, sa * r1 + tz * hw];
        const p1L = [ca * r1 - tx * hw, y1, sa * r1 - tz * hw];
        const i0 = opaque.addVertex(p0L[0], p0L[1], p0L[2], 0, 1, 0, -hw * 0.25, r0 * 0.25, 1.0, MATERIAL_ID.MARBLE);
        const i1 = opaque.addVertex(p0R[0], p0R[1], p0R[2], 0, 1, 0,  hw * 0.25, r0 * 0.25, 1.0, MATERIAL_ID.MARBLE);
        const i2 = opaque.addVertex(p1R[0], p1R[1], p1R[2], 0, 1, 0,  hw * 0.25, r1 * 0.25, 1.0, MATERIAL_ID.MARBLE);
        const i3 = opaque.addVertex(p1L[0], p1L[1], p1L[2], 0, 1, 0, -hw * 0.25, r1 * 0.25, 1.0, MATERIAL_ID.MARBLE);
        opaque.addQuad(i0, i1, i2, i3);
        // Side stone fascias underneath deck
        const wx = ca * rm, wz = sa * rm;
        opaque.addBevelBox(wx, ym - 0.65, wz, (r1 - r0) + 0.2, 1.2, hw * 2.0, -a, 0.08, MATERIAL_ID.MARBLE, 0.58, 0.96);

        // Flush pale-gold double inlay rails following smooth deck slope!
        for (const side of [-1, 1]) {
          const lat = hw * 0.62 * side;
          const g0L = [ca * r0 + tx * (lat - 0.16), y0 + 0.025, sa * r0 + tz * (lat - 0.16)];
          const g0R = [ca * r0 + tx * (lat + 0.16), y0 + 0.025, sa * r0 + tz * (lat + 0.16)];
          const g1R = [ca * r1 + tx * (lat + 0.16), y1 + 0.025, sa * r1 + tz * (lat + 0.16)];
          const g1L = [ca * r1 + tx * (lat - 0.16), y1 + 0.025, sa * r1 + tz * (lat - 0.16)];
          const gi0 = opaque.addVertex(g0L[0], g0L[1], g0L[2], 0, 1, 0, 0, r0, 1.0, MATERIAL_ID.GOLD);
          const gi1 = opaque.addVertex(g0R[0], g0R[1], g0R[2], 0, 1, 0, 1, r0, 1.0, MATERIAL_ID.GOLD);
          const gi2 = opaque.addVertex(g1R[0], g1R[1], g1R[2], 0, 1, 0, 1, r1, 1.0, MATERIAL_ID.GOLD);
          const gi3 = opaque.addVertex(g1L[0], g1L[1], g1L[2], 0, 1, 0, 0, r1, 1.0, MATERIAL_ID.GOLD);
          opaque.addQuad(gi0, gi1, gi2, gi3);
        }

        if (overWater && Math.round(r / segLen) % 2 === 0) {
          opaque.addBevelBox(wx, ym - 4.8, wz, 2.2, 8.2, hw * 2.02, -a, 0.10, MATERIAL_ID.MARBLE, 0.40, 0.82);
        }

        if (overWater || (si === 0 && rm < 360)) {
          for (const side of [-1, 1]) {
            const bx = wx + tx * ((hw - 0.42) * side);
            const bz = wz + tz * ((hw - 0.42) * side);
            const px = ca * r0 + tx * ((hw - 0.42) * side);
            const pz = sa * r0 + tz * ((hw - 0.42) * side);
            opaque.addBevelBox(px, y0 + 0.85, pz, 0.72, 1.75, 0.72, -a, 0.06, MATERIAL_ID.MARBLE, 0.58, 1.0);
            opaque.addBevelBox(px, y0 + 1.76, pz, 0.80, 0.14, 0.80, -a, 0.03, MATERIAL_ID.GOLD, 0.92, 1.0);
            crystal.addBevelBox(bx, ym + 0.82, bz, (r1 - r0) - 0.70, 1.12, 0.20, -a, 0.04, 2, 0.9, 1.0);
            opaque.addBevelBox(bx, ym + 1.44, bz, (r1 - r0) - 0.55, 0.11, 0.28, -a, 0.02, MATERIAL_ID.GOLD, 0.94, 1.0);
            opaque.addBevelBox(bx, ym + 0.20, bz, (r1 - r0) - 0.55, 0.11, 0.28, -a, 0.02, MATERIAL_ID.GOLD, 0.82, 0.95);
          }
        }
      }

      // Grand stepped harbour pier landing at the end of the South Spoke (r=505)
      if (si === 0) {
        opaque.addLathe(0, 2.0, 508, [
          [22.0, -3.5, 0.4], [21.5, 4.2, 0.88], [21.0, 4.8, 1.0], [0.2, 4.8, 1.0],
        ], 32, MATERIAL_ID.MARBLE);
        addCypress(-14, 6.8, 505, 13.0);
        addCypress(14, 6.8, 505, 13.0);
      }

      // Cypress rhythm lining spokes (pushed cleanly back on south spoke!)
      for (let r = 140; r < 368; r += 28) {
        if ((r > rb.civicOut - 12 && r < rb.midCanalOut + 12) || r > rb.gardenOut - 10) continue;
        const latOff = si === 0 ? hw + 10.5 : hw + 4.5;
        for (const side of [-1, 1]) {
          const cx = ca * r + tx * (latOff * side);
          const cz = sa * r + tz * (latOff * side);
          addCypress(cx, sampleTerrainHeight(cx, cz), cz, 14.0 + rand() * 5.0);
        }
      }
    }

    // SMOOTH CONTINUOUS CURVED ARCADED SOUTH HARBOURFRONT (NO serrated bunker boxes!)
    const buildHarbourFront = () => {
      for (const side of [-1, 1]) {
        const nBays = 16;
        const a0 = Math.PI * 0.5 + side * 0.05;
        const a1 = Math.PI * 0.5 + side * 0.44;
        const da = (a1 - a0) / nBays;
        const rBase = 382.0;
        for (let i = 0; i < nBays; i++) {
          const a = a0 + (i + 0.5) * da;
          const baySpan = Math.abs(da) * rBase;
          const hx = Math.cos(a) * rBase, hz = Math.sin(a) * rBase;
          const rotY = Math.atan2(Math.cos(a), Math.sin(a));
          // Continuous curved marble quay promenade + stepped harbour landings
          opaque.addBevelBox(hx, 3.8, hz, baySpan + 1.2, 9.8, 12.0, rotY, 0.12, MATERIAL_ID.MARBLE, 0.48, 0.98);
          opaque.addBevelBox(hx + Math.cos(a) * 6.4, 2.2, hz + Math.sin(a) * 6.4, baySpan + 0.8, 4.4, 1.8, rotY, 0.06, MATERIAL_ID.MARBLE, 0.55, 0.96);
          // Graceful continuous arched marble colonnade gallery overlooking the harbour!
          opaque.addArchBay(hx, 8.7, hz, rotY, baySpan * 1.04, 6.8, 3.6, baySpan * 0.22, 3.9, MATERIAL_ID.MARBLE, MATERIAL_ID.GOLD, MATERIAL_ID.INTERIOR, true);
          opaque.addBevelBox(hx, 15.9, hz, baySpan * 1.08, 0.85, 4.2, rotY, 0.08, MATERIAL_ID.MARBLE, 0.85, 1.0);
          if (i % 2 === 0) {
            addFlowerCluster(hx + Math.cos(a) * 1.9, 16.5, hz + Math.sin(a) * 1.9, 2.0, 3.0, i % 4 === 0 ? 3 : 2);
            addCypress(hx - Math.cos(a) * 4.5, 9.0, hz - Math.sin(a) * 4.5, 14.5 + rand() * 4.0);
          }
        }
        // Clean curved marble weir sealing outer canal end
        const aWeir = Math.PI * 0.5 + side * 0.44;
        const rbW = getRingBounds(aWeir);
        const rMid = (rbW.gardenOut + rbW.outerCanalOut) * 0.5;
        opaque.addBevelBox(Math.cos(aWeir) * rMid, 4.2, Math.sin(aWeir) * rMid, rbW.outerCanalOut - rbW.gardenOut + 4.0, 8.8, 4.5, -aWeir, 0.12, MATERIAL_ID.MARBLE, 0.55, 0.98);
      }
    };
    buildHarbourFront();

    // Smooth Graceful Arched Marble Footbridge over the Middle Canal in lower-right foreground of P5!
    const buildGardenFootbridge = () => {
      const aBridge = 0.72;
      const rb = getRingBounds(aBridge);
      const r0 = rb.civicOut - 2, r1 = rb.midCanalOut + 2;
      const ca = Math.cos(aBridge), sa = Math.sin(aBridge);
      const tx = -sa, tz = ca;
      const segs = 16;
      const hw = 2.8;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs;
        const ra = r0 + (r1 - r0) * t0, rbb = r0 + (r1 - r0) * t1;
        const y0 = LAND_Y + 0.2 + Math.sin(t0 * Math.PI) * 4.2;
        const y1 = LAND_Y + 0.2 + Math.sin(t1 * Math.PI) * 4.2;
        const i0 = opaque.addVertex(ca * ra - tx * hw, y0, sa * ra - tz * hw, 0, 1, 0, 0, t0 * 6, 1, MATERIAL_ID.MARBLE);
        const i1 = opaque.addVertex(ca * ra + tx * hw, y0, sa * ra + tz * hw, 0, 1, 0, 1, t0 * 6, 1, MATERIAL_ID.MARBLE);
        const i2 = opaque.addVertex(ca * rbb + tx * hw, y1, sa * rbb + tz * hw, 0, 1, 0, 1, t1 * 6, 1, MATERIAL_ID.MARBLE);
        const i3 = opaque.addVertex(ca * rbb - tx * hw, y1, sa * rbb - tz * hw, 0, 1, 0, 0, t1 * 6, 1, MATERIAL_ID.MARBLE);
        opaque.addQuad(i0, i1, i2, i3);
        const rm = (ra + rbb) * 0.5, ym = (y0 + y1) * 0.5;
        for (const side of [-1, 1]) {
          // Graceful curved parapet side wall
          opaque.addBevelBox(ca * rm + tx * (hw * side), ym + 0.45, sa * rm + tz * (hw * side), (rbb - ra) + 0.2, 1.35, 0.34, -aBridge, 0.04, MATERIAL_ID.MARBLE, 0.65, 1.0);
        }
      }
    };
    buildGardenFootbridge();

    // HERO P6 COASTAL QUAY OVERLOOK (natural submerged coastal limestone seabed — ZERO faceted rock mushrooms!)
    const buildP6CoastalQuay = () => {
      const ox = 344, oz = 545;
      const rot = 0.74;
      const c = Math.cos(rot), s = Math.sin(rot);
      const toW = (lx, ly, lz) => [ox + lx * c + lz * s, ly, oz - lx * s + lz * c];

      for (let tier = 0; tier < 3; tier++) {
        const ty = 7.2 + tier * 2.5;
        const p = toW(tier * 6.0, ty - 5.2, -tier * 2.6);
        opaque.addBevelBox(p[0], p[1], p[2], 13.0, 10.6, 28.0, rot, 0.14, MATERIAL_ID.MARBLE, 0.48, 0.98);
        for (let st = 0; st < 8; st++) {
          const sp = toW(tier * 6.0 - 6.8 - st * 0.82, ty - st * 0.44, -tier * 2.6 + 1.5);
          opaque.addBevelBox(sp[0], sp[1], sp[2], 0.90, 0.48, 13.5, rot, 0.04, MATERIAL_ID.MARBLE, 0.58, 1.0);
        }
        for (let k = 0; k < 5; k++) {
          const pp = toW(tier * 6.0 - 4.8, ty + 1.05, -tier * 2.6 - 11.0 + k * 5.2);
          opaque.addBevelBox(pp[0], pp[1], pp[2], 0.92, 2.05, 0.92, rot, 0.06, MATERIAL_ID.MARBLE, 0.58, 1.0);
          opaque.addBevelBox(pp[0], pp[1] + 1.08, pp[2], 1.00, 0.15, 1.00, rot, 0.03, MATERIAL_ID.GOLD, 0.92, 1.0);
          if (k < 4) {
            const cp = toW(tier * 6.0 - 4.8, ty + 1.00, -tier * 2.6 - 8.4 + k * 5.2);
            crystal.addBevelBox(cp[0], cp[1], cp[2], 0.24, 1.28, 4.2, rot, 0.04, 2, 0.9, 1.0);
            opaque.addBevelBox(cp[0], cp[1] + 0.68, cp[2], 0.30, 0.12, 4.3, rot, 0.02, MATERIAL_ID.GOLD, 0.95, 1.0);
            opaque.addBevelBox(cp[0], cp[1] - 0.64, cp[2], 0.30, 0.12, 4.3, rot, 0.02, MATERIAL_ID.GOLD, 0.85, 0.95);
          }
        }
      }
      // Tall dark lush framing Italian cypress, overflowing magenta bougainvillea & hydrangea cascades on right of P6!
      const c1 = toW(7.5, 11.8, -14.0);
      const c2 = toW(11.5, 12.2, -9.0);
      const f1 = toW(4.5, 11.2, -11.5);
      const f2 = toW(2.2, 9.6, -5.5);
      const f3 = toW(6.2, 12.0, -7.5);
      addCypress(c1[0], c1[1], c1[2], 24.0);
      addCypress(c2[0], c2[1], c2[2], 20.0);
      addFlowerCluster(f1[0], f1[1], f1[2], 3.4, 4.8, 2);
      addFlowerCluster(f2[0], f2[1], f2[2], 3.0, 4.0, 3);
      addFlowerCluster(f3[0], f3[1], f3[2], 3.2, 4.4, 2);
      const vp = toW(14.5, 12.2, -16.0);
      opaque.addArchBay(vp[0], vp[1], vp[2], rot - Math.PI * 0.5, 5.2, 7.2, 1.4, 0.95, 4.2, MATERIAL_ID.MARBLE, MATERIAL_ID.GOLD, MATERIAL_ID.INTERIOR, true);
    };
    buildP6CoastalQuay();
  };
  buildSpokesAndHarbour();

  // -------------------------------------------------------------------------
  // 6. GARDEN QUARTER VILLAS (~185) & OUTER SHELF VILLAS (~55)
  // -------------------------------------------------------------------------
  const addVilla = (x, baseY, z, rotY, style) => {
    const w = 8.5 + rand() * 7.2;
    const d = 7.5 + rand() * 6.2;
    const h = 6.2 + rand() * 5.0;
    const mat = rand() < 0.65 ? MATERIAL_ID.PLASTER : MATERIAL_ID.MARBLE;

    opaque.addBevelBox(x, baseY + 0.2, z, w + 1.1, 1.4, d + 1.1, rotY, 0.08, MATERIAL_ID.MARBLE, 0.42, 0.90);
    opaque.addBevelBox(x, baseY + 0.8 + h * 0.5, z, w, h, d, rotY, 0.20, mat, 0.52, 0.98);
    const roofY = baseY + 0.8 + h;
    opaque.addBevelBox(x, roofY + 0.35, z, w + 0.65, 0.7, d + 0.65, rotY, 0.08, MATERIAL_ID.MARBLE, 0.82, 1.0);

    const c = Math.cos(rotY), s = Math.sin(rotY);
    const toW = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    const pF = toW(0, roofY + 0.95, d * 0.47);
    const pB = toW(0, roofY + 0.95, -d * 0.47);
    opaque.addBevelBox(pF[0], pF[1], pF[2], w + 0.2, 0.9, 0.42, rotY, 0.05, MATERIAL_ID.MARBLE, 0.78, 1.0);
    opaque.addBevelBox(pB[0], pB[1], pB[2], w + 0.2, 0.9, 0.42, rotY, 0.05, MATERIAL_ID.MARBLE, 0.78, 1.0);

    // Arched gold-framed recessed windows on primary facades
    const nWin = w > 12 ? 3 : 2;
    for (let wi = 0; wi < nWin; wi++) {
      const lx = ((wi + 0.5) / nWin - 0.5) * (w * 0.70);
      const wp = toW(lx, baseY + 1.4, d * 0.5 + 0.04);
      opaque.addArchBay(wp[0], wp[1], wp[2], rotY, 2.4, Math.min(4.2, h - 1.2), 0.5, 0.4, Math.min(2.5, h * 0.45), MATERIAL_ID.MARBLE, MATERIAL_ID.GOLD, MATERIAL_ID.INTERIOR, true);
    }

    if (style === 1) {
      const wingP = toW(w * 0.36, baseY + 0.8 + h * 0.38, d * 0.36);
      opaque.addBevelBox(wingP[0], wingP[1], wingP[2], w * 0.55, h * 0.76, d * 0.55, rotY, 0.16, mat, 0.52, 0.98);
    } else if (style === 2) {
      const cupR = Math.min(w, d) * 0.35;
      addGlassDomeBuilding(x, roofY - 0.4, z, cupR, 2.0, cupR * 0.80, false);
    }

    const f1 = toW((rand() - 0.5) * w * 0.5, roofY + 1.35, d * 0.48);
    const f2 = toW(-w * 0.48, roofY + 1.35, (rand() - 0.5) * d * 0.5);
    addFlowerCluster(f1[0], f1[1], f1[2], 1.8 + rand() * 0.7, 2.8, rand() < 0.7 ? 2 : 3);
    addFlowerCluster(f2[0], f2[1], f2[2], 1.6 + rand() * 0.7, 2.4, rand() < 0.5 ? 3 : 2);
  };

  const placedBuildings = [];
  const tryPlaceVilla = (rMax, targetCount, isShelf = false) => {
    let placed = 0;
    for (let attempt = 0; attempt < targetCount * 14 && placed < targetCount; attempt++) {
      const a = rand() * Math.PI * 2;
      const rb = getRingBounds(a);
      const r0 = isShelf ? rb.outerCanalOut + 20 : rb.midCanalOut + 14;
      const r1 = isShelf ? Math.min(840, rMax) : rb.gardenOut - 14;
      if (r1 <= r0 + 10) continue;
      const r = r0 + rand() * (r1 - r0);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;

      if (distToSpoke(x, z).d < 13.5) continue;
      const gy = sampleTerrainHeight(x, z);
      if (gy < LAND_Y - 1.2 || gy > 52.0) continue;
      const slope = Math.hypot(
        sampleTerrainHeight(x + 4, z) - sampleTerrainHeight(x - 4, z),
        sampleTerrainHeight(x, z + 4) - sampleTerrainHeight(x, z - 4)
      ) / 8.0;
      if (slope > 0.28) continue;

      let tooClose = false;
      const minDist = isShelf ? 23.0 : 17.5;
      for (let i = 0; i < placedBuildings.length; i++) {
        const b = placedBuildings[i];
        const dx = b[0] - x, dz = b[1] - z;
        if (dx * dx + dz * dz < minDist * minDist) { tooClose = true; break; }
      }
      if (tooClose) continue;

      placedBuildings.push([x, z]);
      const rotY = -a + (rand() - 0.5) * 0.7;
      const style = rand() < 0.34 ? 2 : (rand() < 0.68 ? 1 : 0);
      addVilla(x, gy, z, rotY, style);
      placed++;
    }
  };

  // Hero Garden Quarter foreground villas & lush botanical grove around P5 (215, 32, 215) looking NW
  addVilla(185, sampleTerrainHeight(185, 185), 185, 0.72, 2);
  addVilla(172, sampleTerrainHeight(172, 208), 208, 0.62, 2);
  addVilla(210, sampleTerrainHeight(210, 174), 174, 0.84, 1);
  addVilla(198, sampleTerrainHeight(198, 202), 202, 0.70, 0);
  addOliveOrPlaneTree(190, sampleTerrainHeight(190, 198), 198, 14.0, true);
  addOliveOrPlaneTree(218, sampleTerrainHeight(218, 188), 188, 14.5, false);
  addCypress(178, sampleTerrainHeight(178, 194), 194, 21.0);
  addCypress(202, sampleTerrainHeight(202, 184), 184, 19.0);
  // Refined Mediterranean olive bough framing upper-left corner of P5 (pulled gently outward so delicate leaves frame cleanly!)
  addOliveOrPlaneTree(184, sampleTerrainHeight(184, 212) + 12.0, 212, 13.5, false);

  tryPlaceVilla(375, 195, false);
  tryPlaceVilla(860, 72, true);

  // -------------------------------------------------------------------------
  // 7. DENSE BOTANICAL VEGETATION ACROSS ALL RINGS & COASTAL TERRACES
  // -------------------------------------------------------------------------
  for (let i = 0; i < 620; i++) {
    const a = rand() * Math.PI * 2;
    const rb = getRingBounds(a);
    const r = rb.midCanalOut + 5.0 + rand() * (rb.gardenOut - rb.midCanalOut - 10.0);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (distToSpoke(x, z).d < 7.0) continue;
    const gy = sampleTerrainHeight(x, z);
    if (gy < LAND_Y - 1.5) continue;
    let insideVilla = false;
    for (let k = 0; k < placedBuildings.length; k++) {
      const dx = placedBuildings[k][0] - x, dz = placedBuildings[k][1] - z;
      if (dx * dx + dz * dz < 56.0) { insideVilla = true; break; }
    }
    if (insideVilla) continue;

    const roll = rand();
    if (roll < 0.30) addCypress(x, gy, z, 13.5 + rand() * 7.5);
    else if (roll < 0.48) addOliveOrPlaneTree(x, gy, z, 9.5 + rand() * 5.0, true);
    else addOliveOrPlaneTree(x, gy, z, 10.0 + rand() * 5.5, false);
  }

  for (let i = 0; i < 150; i++) {
    const a = rand() * Math.PI * 2;
    const rb = getRingBounds(a);
    const r = rb.innerMoatOut + 6.0 + rand() * (rb.civicOut - rb.innerMoatOut - 12.0);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (distToSpoke(x, z).d < 11.0) continue;
    let nearHero = false;
    for (const d of grandDomes) {
      const dx = Math.cos(d.a) * d.r - x, dz = Math.sin(d.a) * d.r - z;
      if (dx * dx + dz * dz < (d.rad + 5) * (d.rad + 5)) { nearHero = true; break; }
    }
    for (const ta of TOWER_ANGLES) {
      const dx = Math.cos(ta) * 168 - x, dz = Math.sin(ta) * 168 - z;
      if (dx * dx + dz * dz < 19 * 19) { nearHero = true; break; }
    }
    if (nearHero) continue;

    const roll = rand();
    if (roll < 0.42) addCypress(x, LAND_Y, z, 14.0 + rand() * 6.5);
    else addOliveOrPlaneTree(x, LAND_Y, z, 9.0 + rand() * 4.5, roll > 0.78);
  }

  // Lush dense Mediterranean olive groves, orchards & cypress windbreaks on outer shelf & foothills!
  for (let i = 0; i < 1250; i++) {
    const a = rand() * Math.PI * 2;
    const rb = getRingBounds(a);
    const r = rb.outerCanalOut + 12.0 + rand() * 880.0;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (distToSpoke(x, z).d < 9.0) continue;
    const gy = sampleTerrainHeight(x, z);
    if (gy < 5.0 || gy > 210.0) continue;
    const roll = rand();
    if (roll < 0.35) addCypress(x, gy, z, 13.0 + rand() * 7.0);
    else addOliveOrPlaneTree(x, gy, z, 10.0 + rand() * 5.5, roll > 0.85, true);
  }

  // Hero sunlit foreground trees & lush flowers for P3 Canal Level (NE bank, camera at 228, 8.8, -88 looking SW!)
  addOliveOrPlaneTree(205, LAND_Y, -45, 13.0, false);
  addOliveOrPlaneTree(208, LAND_Y, -62, 11.5, true);
  addCypress(196, LAND_Y, -38, 21.0);
  addCypress(198, LAND_Y, -54, 19.0);
  addFlowerCluster(212, LAND_Y + 0.5, -52, 3.2, 3.6, 2);
  addFlowerCluster(210, LAND_Y + 0.5, -42, 3.0, 3.2, 3);
  addFlowerCluster(214, LAND_Y + 0.5, -66, 3.2, 3.8, 2);

  // -------------------------------------------------------------------------
  // 8. TERRAIN-HUGGING MOUNTAIN WATERFALLS (tapered misty ribbons following exact cliff height — NO floating slabs!)
  // -------------------------------------------------------------------------
  const waterfalls = [
    { x: 430,  zStart: -1240, zEnd: -1040, width: 22 },
    { x: 700,  zStart: -1350, zEnd: -1140, width: 18 },
    { x: -180, zStart: -1380, zEnd: -1190, width: 16 },
  ];
  for (const wf of waterfalls) {
    const steps = 14;
    const rings = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const z = wf.zStart + (wf.zEnd - wf.zStart) * t;
      const x = wf.x + Math.sin(t * Math.PI * 2.0) * 8.0;
      const y = sampleTerrainHeight(x, z) + 1.4;
      const hw = wf.width * (0.28 + 0.72 * Math.sin(t * Math.PI * 0.85));
      const v0 = opaque.addVertex(x - hw, y, z, 0, 0.45, 0.89, 0, t * 5.0, 1.0, MATERIAL_ID.WATERFALL);
      const v1 = opaque.addVertex(x + hw, y, z, 0, 0.45, 0.89, 1, t * 5.0, 1.0, MATERIAL_ID.WATERFALL);
      rings.push([v0, v1]);
    }
    for (let i = 0; i < steps; i++) {
      opaque.addQuad(rings[i][0], rings[i + 1][0], rings[i + 1][1], rings[i][1]);
    }
  }

  // -------------------------------------------------------------------------
  // 9. WATER SURFACES (Indigo Moat, Turquoise Canals & River, 22km Open Sea)
  // -------------------------------------------------------------------------
  const buildRingWater = (builder, getRIn, getROut, y, segs = 160, matId = 0, skipSouthHarbour = false) => {
    const radialSteps = 6;
    const grid = [];
    for (let ri = 0; ri <= radialSteps; ri++) {
      const t = ri / radialSteps;
      const row = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const r = getRIn(a) + (getROut(a) - getRIn(a)) * t;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        row.push(builder.addVertex(x, y, z, 0, 1, 0, x * 0.04, z * 0.04, 1.0, matId));
      }
      grid.push(row);
    }
    for (let ri = 0; ri < radialSteps; ri++) {
      for (let s = 0; s < segs; s++) {
        if (skipSouthHarbour) {
          const am = ((s + 0.5) / segs) * Math.PI * 2;
          const dSouth = Math.abs(Math.atan2(Math.sin(am - Math.PI * 0.5), Math.cos(am - Math.PI * 0.5)));
          if (dSouth < 0.44) continue;
        }
        builder.addQuad(grid[ri][s], grid[ri][s + 1], grid[ri + 1][s + 1], grid[ri + 1][s]);
      }
    }
  };

  buildRingWater(waterIndigo, a => getRingBounds(a).innerMoatIn - 0.5, a => getRingBounds(a).innerMoatOut + 0.5, CANAL_Y, 128, 0, false);
  buildRingWater(waterTurq, a => getRingBounds(a).civicOut - 0.5, a => getRingBounds(a).midCanalOut + 0.5, CANAL_Y, 160, 0, false);
  buildRingWater(waterTurq, a => getRingBounds(a).gardenOut - 0.5, a => getRingBounds(a).outerCanalOut + 0.5, CANAL_Y, 160, 0, true);

  for (let i = 0; i < 24; i++) {
    const z0 = -410 - i * 42;
    const z1 = -410 - (i + 1) * 42;
    const x0 = 160.0 * Math.sin((z0 + 400) * 0.0022) + 85.0;
    const x1 = 160.0 * Math.sin((z1 + 400) * 0.0022) + 85.0;
    const y0 = CANAL_Y + Math.max(0, (-z0 - 420) / 930) * 26.0;
    const y1 = CANAL_Y + Math.max(0, (-z1 - 420) / 930) * 26.0;
    const hw = 26.0;
    const i0 = waterTurq.addVertex(x0 - hw, y0, z0, 0, 1, 0, 0, i, 1, 0);
    const i1 = waterTurq.addVertex(x0 + hw, y0, z0, 0, 1, 0, 1, i, 1, 0);
    const i2 = waterTurq.addVertex(x1 + hw, y1, z1, 0, 1, 0, 1, i + 1, 1, 0);
    const i3 = waterTurq.addVertex(x1 - hw, y1, z1, 0, 1, 0, 0, i + 1, 1, 0);
    waterTurq.addQuad(i0, i1, i2, i3);
  }

  // Open sea & harbour surface (y = 0) extending seamlessly inside the harbour & out to 22 km horizon!
  const seaRadii = [280, 340, 410, 480, 560, 680, 860, 1150, 1600, 2400, 4000, 8000, 15000, 22000];
  const seaAngs = 144;
  const seaGrid = [];
  for (let ri = 0; ri < seaRadii.length; ri++) {
    const r = seaRadii[ri];
    const row = [];
    for (let s = 0; s <= seaAngs; s++) {
      const a = (s / seaAngs) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      row.push(waterSea.addVertex(x, SEA_Y, z, 0, 1, 0, x * 0.01, z * 0.01, 1.0, 0));
    }
    seaGrid.push(row);
  }
  for (let ri = 0; ri < seaRadii.length - 1; ri++) {
    for (let s = 0; s < seaAngs; s++) {
      waterSea.addQuad(seaGrid[ri][s], seaGrid[ri][s + 1], seaGrid[ri + 1][s + 1], seaGrid[ri + 1][s]);
    }
  }

  // -------------------------------------------------------------------------
  // 10. HOVERING CRAFT (12 seamless elongated silver-white teardrop pods)
  // -------------------------------------------------------------------------
  const craftMesh = new MeshBuilder();
  const tearProf = [
    [0.01, -2.5, 0.85],
    [0.28, -1.6, 0.88],
    [0.58, -0.5, 0.94],
    [0.82,  0.4, 0.98],
    [0.78,  1.2, 1.00],
    [0.50,  1.8, 0.98],
    [0.01,  2.1, 0.95],
  ];
  const tmpCraft = new MeshBuilder();
  tmpCraft.addLathe(0, 0, 0, tearProf, 20, MATERIAL_ID.CRAFT);
  for (let i = 0; i < tmpCraft.verts.length; i += 10) {
    const vx = tmpCraft.verts[i], vy = tmpCraft.verts[i + 1], vz = tmpCraft.verts[i + 2];
    const nx = tmpCraft.verts[i + 3], ny = tmpCraft.verts[i + 4], nz = tmpCraft.verts[i + 5];
    craftMesh.addVertex(vx, vz * 0.58, vy, nx, nz / 0.58, ny, tmpCraft.verts[i + 6], tmpCraft.verts[i + 7], tmpCraft.verts[i + 8], MATERIAL_ID.CRAFT);
  }
  for (let i = 0; i < tmpCraft.indices.length; i++) craftMesh.indices.push(tmpCraft.indices[i]);

  // 12 elongated seamless silver-white teardrop craft (hero craft gliding visibly in P3 upper-right + moored in P1 harbour!)
  craftPaths.push(
    [195, 22.0, -0.015, -0.58, 0, 0, 0, 0],  // Hero teardrop gliding cleanly in P3 upper-right sky!
    [234, 24.0, -0.028,  1.45, 0, 0, 0, 0],
    [230, 16.0,  0.025,  3.10, 0, 0, 0, 0],
    [396, 22.0, -0.022,  0.80, 0, 0, 0, 0],
    [398, 28.0,  0.020,  2.50, 0, 0, 0, 0],
    [395, 19.0,  0.024,  4.60, 0, 0, 0, 0],
    [108, 26.0,  0.040,  2.10, 0, 0, 0, 0],
    // 5 moored silver-white elongated teardrop craft bobbing gently in P1 south harbour!
    [0, 1.4, 0.0, 0.0, 1, -55, 445, 0.4],
    [0, 1.4, 0.0, 1.2, 1,  62, 452, -0.35],
    [0, 1.4, 0.0, 2.4, 1, -115, 485, 0.65],
    [0, 1.4, 0.0, 3.7, 1,  118, 492, -0.55],
    [0, 1.4, 0.0, 4.9, 1,   38, 535, -0.8],
  );

  return {
    opaque: opaque.build(),
    crystal: crystal.build(),
    glass: glass.build(),
    waterTurq: waterTurq.build(),
    waterIndigo: waterIndigo.build(),
    waterSea: waterSea.build(),
    beam: beam.build(),
    craftMesh: craftMesh.build(),
    craftPaths: new Float32Array(craftPaths.flat()),
    craftCount: craftPaths.length,
    foliageData: new Float32Array(foliage),
    foliageCount: foliage.length / 8,
  };
}
