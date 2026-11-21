// Procedural parametric geometry builder.
// Vertex layout (interleaved 10 floats = 40 bytes):
// [px, py, pz, nx, ny, nz, u, v, ao, matId]
// Every architectural edge is bevelled or smoothly turned so highlights catch cleanly.

export const VERTEX_FLOATS = 10;
export const VERTEX_STRIDE = VERTEX_FLOATS * 4;

export class MeshBuilder {
  constructor() {
    this.verts = [];
    this.indices = [];
  }

  get vertexCount() {
    return this.verts.length / VERTEX_FLOATS;
  }

  addVertex(px, py, pz, nx, ny, nz, u, v, ao = 1.0, matId = 0) {
    const idx = this.vertexCount;
    const nl = Math.hypot(nx, ny, nz) || 1;
    this.verts.push(px, py, pz, nx / nl, ny / nl, nz / nl, u, v, ao, matId);
    return idx;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  addQuad(a, b, c, d) {
    this.indices.push(a, b, c, a, c, d);
  }

  // Add a bevelled box centered at (cx, cy, cz) with size (sx, sy, sz), rotated around Y by rotY.
  // Bevel width `b` rounds/chamfers all 12 edges so highlights catch softly.
  addBevelBox(cx, cy, cz, sx, sy, sz, rotY = 0, bevel = 0.08, matId = 0, aoBot = 0.65, aoTop = 1.0) {
    const b = Math.min(bevel, sx * 0.22, sy * 0.22, sz * 0.22);
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const c = Math.cos(rotY), s = Math.sin(rotY);

    const pushV = (lx, ly, lz, nx, ny, nz, u, v, ao) => {
      const wx = cx + lx * c + lz * s;
      const wy = cy + ly;
      const wz = cz - lx * s + lz * c;
      const wnx = nx * c + nz * s;
      const wnz = -nx * s + nz * c;
      return this.addVertex(wx, wy, wz, wnx, ny, wnz, u, v, ao, matId);
    };

    // 4 vertical rings: bottom cap inner, bottom bevel, top bevel, top cap inner
    // Each horizontal ring has 8 bevelled corner points around the perimeter.
    const xs = [hx - b, hx, hx, hx - b, -(hx - b), -hx, -hx, -(hx - b)];
    const zs = [hz, hz - b, -(hz - b), -hz, -hz, -(hz - b), hz - b, hz];
    const nxs = [0.25, 0.96, 0.96, 0.25, -0.25, -0.96, -0.96, -0.25];
    const nzs = [0.96, 0.25, -0.25, -0.96, -0.96, -0.25, 0.25, 0.96];

    // 3-tier bevelled vertical side (bottom chamfer, main wall, top chamfer)
    const levels = [
      { y: -hy,     inset: b, ny: -0.7, nScale: 0.7, ao: aoBot },
      { y: -hy + b, inset: 0, ny: 0.0,  nScale: 1.0, ao: aoBot + (aoTop - aoBot) * 0.2 },
      { y:  hy - b, inset: 0, ny: 0.0,  nScale: 1.0, ao: aoTop },
      { y:  hy,     inset: b, ny: 0.7,  nScale: 0.7, ao: aoTop },
    ];

    const ringIdx = [];
    for (let li = 0; li < levels.length; li++) {
      const lv = levels[li];
      const r = [];
      for (let i = 0; i < 8; i++) {
        const px = xs[i] - Math.sign(xs[i]) * lv.inset * (Math.abs(xs[i]) > hx - b * 0.5 ? 1 : 0);
        const pz = zs[i] - Math.sign(zs[i]) * lv.inset * (Math.abs(zs[i]) > hz - b * 0.5 ? 1 : 0);
        // Actually clean shrink towards center for chamfer levels:
        const sx0 = lv.inset > 0 ? Math.sign(xs[i]) * Math.max(0, Math.abs(xs[i]) - lv.inset) : xs[i];
        const sz0 = lv.inset > 0 ? Math.sign(zs[i]) * Math.max(0, Math.abs(zs[i]) - lv.inset) : zs[i];
        const nx = nxs[i] * lv.nScale;
        const nz = nzs[i] * lv.nScale;
        r.push(pushV(sx0, lv.y, sz0, nx, lv.ny, nz, (i / 8) * (sx + sz), (lv.y + hy), lv.ao));
      }
      ringIdx.push(r);
    }

    for (let li = 0; li < levels.length - 1; li++) {
      const r0 = ringIdx[li], r1 = ringIdx[li + 1];
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) & 7;
        this.addQuad(r0[i], r0[j], r1[j], r1[i]);
      }
    }

    // Top flat cap
    const topCenter = pushV(0, hy, 0, 0, 1, 0, 0, 0, aoTop);
    const topRing = [];
    for (let i = 0; i < 8; i++) {
      const sx0 = Math.sign(xs[i]) * Math.max(0, Math.abs(xs[i]) - b);
      const sz0 = Math.sign(zs[i]) * Math.max(0, Math.abs(zs[i]) - b);
      topRing.push(pushV(sx0, hy, sz0, 0, 1, 0, sx0, sz0, aoTop));
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) & 7;
      this.addTri(topCenter, topRing[i], topRing[j]);
    }

    // Bottom flat cap
    const botCenter = pushV(0, -hy, 0, 0, -1, 0, 0, 0, aoBot);
    const botRing = [];
    for (let i = 0; i < 8; i++) {
      const sx0 = Math.sign(xs[i]) * Math.max(0, Math.abs(xs[i]) - b);
      const sz0 = Math.sign(zs[i]) * Math.max(0, Math.abs(zs[i]) - b);
      botRing.push(pushV(sx0, -hy, sz0, 0, -1, 0, sx0, sz0, aoBot));
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) & 7;
      this.addTri(botCenter, botRing[j], botRing[i]);
    }
  }

  // Revolved profile around Y axis centered at (cx, cy, cz).
  // profile = array of [r, y, ao] ordered bottom-to-top (normals point outward!).
  addLathe(cx, cy, cz, profile, segments = 32, matId = 0, startAngle = 0, sweepAngle = Math.PI * 2, flatFacets = false) {
    const nP = profile.length;
    const closed = Math.abs(sweepAngle - Math.PI * 2) < 1e-4;
    const segs = segments;

    if (flatFacets) {
      for (let s = 0; s < segs; s++) {
        const a0 = startAngle + (s / segs) * sweepAngle;
        const a1 = startAngle + ((s + 1) / segs) * sweepAngle;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        for (let p = 0; p < nP - 1; p++) {
          const [r0, y0, ao0 = 1] = profile[p];
          const [r1, y1, ao1 = 1] = profile[p + 1];
          const p00 = [cx + r0 * c0, cy + y0, cz + r0 * s0];
          const p10 = [cx + r0 * c1, cy + y0, cz + r0 * s1];
          const p11 = [cx + r1 * c1, cy + y1, cz + r1 * s1];
          const p01 = [cx + r1 * c0, cy + y1, cz + r1 * s0];
          // Face normal (outward: cross(p10 - p00, p01 - p00) or reversed depending on winding)
          // Note: as a increases from +X toward +Z (CW from above), tangent is (-sin a, 0, cos a).
          // Cross(up(0,1,0), tangent(-s,0,c)) = (c, 0, s) = outward!
          // Let's compute triangle (p00, p01, p11) => e1 = p01-p00 (up), e2 = p11-p00 (right-up) => cross(e1, e2) = outward!
          const e1x = p01[0] - p00[0], e1y = p01[1] - p00[1], e1z = p01[2] - p00[2];
          const e2x = p10[0] - p00[0], e2y = p10[1] - p00[1], e2z = p10[2] - p00[2];
          const nx = e1y * e2z - e1z * e2y;
          const ny = e1z * e2x - e1x * e2z;
          const nz = e1x * e2y - e1y * e2x;
          if (nx * nx + ny * ny + nz * nz < 1e-10) continue;
          const i00 = this.addVertex(p00[0], p00[1], p00[2], nx, ny, nz, s / segs, p / (nP - 1), ao0, matId);
          const i10 = this.addVertex(p10[0], p10[1], p10[2], nx, ny, nz, (s + 1) / segs, p / (nP - 1), ao0, matId);
          const i11 = this.addVertex(p11[0], p11[1], p11[2], nx, ny, nz, (s + 1) / segs, (p + 1) / (nP - 1), ao1, matId);
          const i01 = this.addVertex(p01[0], p01[1], p01[2], nx, ny, nz, s / segs, (p + 1) / (nP - 1), ao1, matId);
          this.addQuad(i00, i01, i11, i10);
        }
      }
      return;
    }

    // Smooth-shaded lathe (with sharp creases when two consecutive points share r,y)
    const rings = [];
    for (let p = 0; p < nP; p++) {
      const [r, y, ao = 1] = profile[p];
      // Compute profile normal (nr, ny)
      let dr = 0, dy = 1;
      if (p === 0) {
        dr = profile[1][0] - r; dy = profile[1][1] - y;
      } else if (p === nP - 1) {
        dr = r - profile[p - 1][0]; dy = y - profile[p - 1][1];
      } else {
        const drPrev = r - profile[p - 1][0], dyPrev = y - profile[p - 1][1];
        const drNext = profile[p + 1][0] - r, dyNext = profile[p + 1][1] - y;
        const lPrev = Math.hypot(drPrev, dyPrev);
        const lNext = Math.hypot(drNext, dyNext);
        if (lPrev < 1e-5) { dr = drNext; dy = dyNext; }
        else if (lNext < 1e-5) { dr = drPrev; dy = dyPrev; }
        else { dr = drPrev / lPrev + drNext / lNext; dy = dyPrev / lPrev + dyNext / lNext; }
      }
      // Outward normal for ascending y is (dy, -dr)
      let nr = dy, nny = -dr;
      const nl = Math.hypot(nr, nny) || 1;
      nr /= nl; nny /= nl;

      const ring = [];
      for (let s = 0; s <= segs; s++) {
        const a = startAngle + (s / segs) * sweepAngle;
        const ca = Math.cos(a), sa = Math.sin(a);
        const u = (s / segs) * Math.max(1, r * sweepAngle * 0.25);
        ring.push(this.addVertex(
          cx + r * ca, cy + y, cz + r * sa,
          nr * ca, nny, nr * sa,
          u, y * 0.25, ao, matId
        ));
      }
      rings.push(ring);
    }

    for (let p = 0; p < nP - 1; p++) {
      const r0 = profile[p], r1 = profile[p + 1];
      if (Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) < 1e-5) continue;
      for (let s = 0; s < segs; s++) {
        this.addQuad(rings[p][s], rings[p + 1][s], rings[p + 1][s + 1], rings[p][s + 1]);
      }
    }
  }

  // Swept tube along 3D polyline points [[x,y,z,radius], ...]
  addTube(points, radialSegs = 8, matId = 0, aoStart = 0.7, aoEnd = 1.0) {
    const n = points.length;
    if (n < 2) return;
    const rings = [];
    let prevT = [0, 1, 0];
    let normal = [1, 0, 0];

    for (let i = 0; i < n; i++) {
      const p = points[i];
      const pPrev = points[Math.max(0, i - 1)];
      const pNext = points[Math.min(n - 1, i + 1)];
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;

      // Robust perpendicular basis
      if (i === 0) {
        const up = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        let nx = up[1] * tz - up[2] * ty;
        let ny = up[2] * tx - up[0] * tz;
        let nz = up[0] * ty - up[1] * tx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        normal = [nx / nl, ny / nl, nz / nl];
      } else {
        // Gram-Schmidt orthogonalize previous normal against current tangent
        const dot = normal[0] * tx + normal[1] * ty + normal[2] * tz;
        let nx = normal[0] - dot * tx;
        let ny = normal[1] - dot * ty;
        let nz = normal[2] - dot * tz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        normal = [nx / nl, ny / nl, nz / nl];
      }

      const bx = ty * normal[2] - tz * normal[1];
      const by = tz * normal[0] - tx * normal[2];
      const bz = tx * normal[1] - ty * normal[0];

      const rad = p[3];
      const t = i / (n - 1);
      const ao = aoStart + (aoEnd - aoStart) * t;
      const ring = [];
      for (let s = 0; s <= radialSegs; s++) {
        const a = (s / radialSegs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const vx = normal[0] * ca + bx * sa;
        const vy = normal[1] * ca + by * sa;
        const vz = normal[2] * ca + bz * sa;
        ring.push(this.addVertex(
          p[0] + vx * rad, p[1] + vy * rad, p[2] + vz * rad,
          vx, vy, vz, s / radialSegs, t * 4.0, ao, matId
        ));
      }
      rings.push(ring);
      prevT = [tx, ty, tz];
    }

    for (let i = 0; i < n - 1; i++) {
      for (let s = 0; s < radialSegs; s++) {
        this.addQuad(rings[i][s], rings[i][s + 1], rings[i + 1][s + 1], rings[i + 1][s]);
      }
    }
  }

  // Faceted hexagonal crystal shaft (natural quartz obelisk with secondary crown facets & bevelled ridges)
  addCrystalShaft(cx, baseY, cz, radiusBottom, radiusTop, shaftHeight, tipHeight, rotY = 0, matId = 0) {
    const sides = 6;
    const y0 = baseY;
    const y1 = baseY + shaftHeight;
    const yTip = y1 + tipHeight;

    const ring0 = [], ring1 = [];
    for (let i = 0; i < sides; i++) {
      const a = rotY + (i / sides) * Math.PI * 2;
      ring0.push([cx + Math.cos(a) * radiusBottom, y0, cz + Math.sin(a) * radiusBottom]);
      ring1.push([cx + Math.cos(a) * radiusTop, y1, cz + Math.sin(a) * radiusTop]);
    }
    const tip = [cx, yTip, cz];

    const addFlatFace = (pts, uvs, aos) => {
      const e1x = pts[1][0] - pts[0][0], e1y = pts[1][1] - pts[0][1], e1z = pts[1][2] - pts[0][2];
      const e2x = pts[2][0] - pts[0][0], e2y = pts[2][1] - pts[0][1], e2z = pts[2][2] - pts[0][2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const idx = pts.map((p, k) => this.addVertex(p[0], p[1], p[2], nx, ny, nz, uvs[k][0], uvs[k][1], aos[k], matId));
      if (pts.length === 3) this.addTri(idx[0], idx[1], idx[2]);
      else this.addQuad(idx[0], idx[1], idx[2], idx[3]);
    };

    // Shaft facets (outward winding: p0, p1_up, p2_up, p2_bot -> check cross(p1_up-p0, p2_bot-p0))
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      addFlatFace([ring0[i], ring1[i], ring1[j], ring0[j]], [[0, 0], [0, 1], [1, 1], [1, 0]], [0.85, 1.0, 1.0, 0.85]);
      // Crown tip facet
      addFlatFace([ring1[i], tip, ring1[j]], [[0, 0], [0.5, 1], [1, 0]], [1.0, 1.0, 1.0]);
    }
  }

  // Faceted curved crystal lotus petal radiating from origin at angle `angle` and tilt `tiltRad`
  addLotusPetal(cx, baseY, cz, baseRadius, length, width, thickness, angle, tiltRad, matId = 0, rimBuilder = null, rimMatId = 1) {
    // Local petal coordinates: +L along length, +W across width, +T thickness (facing inward/upward)
    // Stations along petal length (t from 0 to 1): pointed gem-cut petal profile
    const stations = [
      { t: 0.00, w: 0.42, th: 0.85, curve: 0.00 },
      { t: 0.25, w: 0.88, th: 1.00, curve: 0.06 },
      { t: 0.55, w: 1.00, th: 0.85, curve: 0.16 },
      { t: 0.80, w: 0.62, th: 0.50, curve: 0.28 },
      { t: 1.00, w: 0.00, th: 0.05, curve: 0.36 },
    ];

    const ca = Math.cos(angle), sa = Math.sin(angle);
    const ct = Math.cos(tiltRad), st = Math.sin(tiltRad);

    // Map local (l, w, thick) -> world (x, y, z)
    // Outward horizontal radial dir = (ca, 0, sa), tangent dir = (-sa, 0, ca), up = (0, 1, 0)
    // Petal axis tilts outward by tiltRad from vertical: dirL = (ca*st, ct, sa*st), dirT (outward-down) = (ca*ct, -st, sa*ct)
    const toWorld = (l, w, th) => {
      const rx = baseRadius + l * st + th * ct;
      const ry = baseY + l * ct - th * st;
      return [
        cx + rx * ca - w * sa,
        ry,
        cz + rx * sa + w * ca,
      ];
    };

    // Build diamond-cross-section faceted rings: 4 points per station [left, front-ridge, right, back-ridge]
    const rings = stations.map(s => {
      const l = s.t * length;
      const hw = s.w * width * 0.5;
      const ht = s.th * thickness * 0.5;
      const bend = s.curve * length * 0.22;
      return [
        toWorld(l, -hw, bend),            // 0: left edge
        toWorld(l, 0, bend - ht),         // 1: inner/upper ridge
        toWorld(l,  hw, bend),            // 2: right edge
        toWorld(l, 0, bend + ht * 1.15),  // 3: outer/lower keel
      ];
    });

    const addFlat = (a, b, c, d) => {
      const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
      const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      if (nx * nx + ny * ny + nz * nz < 1e-10) return;
      const ia = this.addVertex(a[0], a[1], a[2], nx, ny, nz, 0, 0, 0.95, matId);
      const ib = this.addVertex(b[0], b[1], b[2], nx, ny, nz, 1, 0, 1.0, matId);
      const ic = this.addVertex(c[0], c[1], c[2], nx, ny, nz, 1, 1, 1.0, matId);
      if (d) {
        const id = this.addVertex(d[0], d[1], d[2], nx, ny, nz, 0, 1, 0.95, matId);
        this.addQuad(ia, ib, ic, id);
      } else {
        this.addTri(ia, ib, ic);
      }
    };

    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i], r1 = rings[i + 1];
      const isTip = i === rings.length - 2;
      for (let k = 0; k < 4; k++) {
        const kn = (k + 1) & 3;
        if (isTip) {
          addFlat(r0[k], r0[kn], r1[1]);
        } else {
          addFlat(r0[k], r0[kn], r1[kn], r1[k]);
        }
      }
    }

    // Delicate thin pale-gold rim around petal edges
    if (rimBuilder) {
      const leftPts = rings.map(r => [r[0][0], r[0][1], r[0][2], 0.085]);
      const rightPts = rings.map(r => [r[2][0], r[2][1], r[2][2], 0.085]);
      rimBuilder.addTube(leftPts, 5, rimMatId, 0.95, 1.0);
      rimBuilder.addTube(rightPts, 5, rimMatId, 0.95, 1.0);
    }
  }

  // Round-arched bay module (one arch opening in a wall/arcade) positioned in local X=[0..span], Y=[0..height], Z=[-depth/2..depth/2]
  // Transformed by origin (ox, oy, oz) and horizontal angle rotY.
  addArchBay(ox, oy, oz, rotY, span, height, depth, pierWidth, archSpringY, matId = 0, goldMatId = 1, interiorMatId = 4, withGlassFrame = true) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const toW = (lx, ly, lz) => [ox + lx * c + lz * s, oy + ly, oz - lx * s + lz * c];

    const openW = span - pierWidth * 2;
    const archR = openW * 0.5;
    const halfSpan = span * 0.5;

    // Left and right piers (bevelled)
    const pLeft = toW(-halfSpan + pierWidth * 0.5, height * 0.5, 0);
    const pRight = toW(halfSpan - pierWidth * 0.5, height * 0.5, 0);
    this.addBevelBox(pLeft[0], pLeft[1], pLeft[2], pierWidth, height, depth, rotY, 0.08, matId, 0.55, 0.95);
    this.addBevelBox(pRight[0], pRight[1], pRight[2], pierWidth, height, depth, rotY, 0.08, matId, 0.55, 0.95);

    // Arch spandrel (extruded arch curve from -openW/2 to +openW/2 between arch semicircle and top `height`)
    const segs = 10;
    const hz = depth * 0.5;
    const addQuadW = (a, b, cc, d, nx, ny, nz, aoA = 0.85, aoB = 0.85, aoC = 0.95, aoD = 0.95, m = matId) => {
      const wnx = nx * c + nz * s, wnz = -nx * s + nz * c;
      const wa = toW(a[0], a[1], a[2]), wb = toW(b[0], b[1], b[2]), wc = toW(cc[0], cc[1], cc[2]), wd = toW(d[0], d[1], d[2]);
      const ia = this.addVertex(wa[0], wa[1], wa[2], wnx, ny, wnz, a[0] * 0.25, a[1] * 0.25, aoA, m);
      const ib = this.addVertex(wb[0], wb[1], wb[2], wnx, ny, wnz, b[0] * 0.25, b[1] * 0.25, aoB, m);
      const ic = this.addVertex(wc[0], wc[1], wc[2], wnx, ny, wnz, cc[0] * 0.25, cc[1] * 0.25, aoC, m);
      const id = this.addVertex(wd[0], wd[1], wd[2], wnx, ny, wnz, d[0] * 0.25, d[1] * 0.25, aoD, m);
      this.addQuad(ia, ib, ic, id);
    };

    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI * (1 - i / segs);
      const a1 = Math.PI * (1 - (i + 1) / segs);
      const x0 = Math.cos(a0) * archR, y0 = archSpringY + Math.sin(a0) * archR;
      const x1 = Math.cos(a1) * archR, y1 = archSpringY + Math.sin(a1) * archR;
      // Front face (+Z)
      addQuadW([x0, y0, hz], [x1, y1, hz], [x1, height, hz], [x0, height, hz], 0, 0, 1, 0.8, 0.8, 0.95, 0.95);
      // Back face (-Z)
      addQuadW([x1, y1, -hz], [x0, y0, -hz], [x0, height, -hz], [x1, height, -hz], 0, 0, -1, 0.7, 0.7, 0.9, 0.9);
      // Top cap
      addQuadW([x0, height, hz], [x1, height, hz], [x1, height, -hz], [x0, height, -hz], 0, 1, 0, 0.95, 0.95, 0.95, 0.95);
      // Arch soffit (underside — strong ambient occlusion inside arch!)
      const am = (a0 + a1) * 0.5;
      addQuadW([x0, y0, -hz], [x1, y1, -hz], [x1, y1, hz], [x0, y0, hz], -Math.cos(am), -Math.sin(am), 0, 0.38, 0.38, 0.52, 0.52);
    }

    // Recessed gold window frame + dark reflective interior backing
    if (withGlassFrame) {
      // Recessed backing plane at z = -depth * 0.12
      const bz = -depth * 0.12;
      const pInt = toW(0, (archSpringY + archR * 0.5) * 0.5, bz);
      this.addBevelBox(pInt[0], pInt[1], pInt[2], openW * 0.96, archSpringY + archR * 0.85, 0.16, rotY, 0.02, interiorMatId, 0.45, 0.65);

      // Gold arch mullion rim
      const archPts = [];
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * (1 - i / 10);
        const w = toW(Math.cos(a) * (archR - 0.08), archSpringY + Math.sin(a) * (archR - 0.08), bz + 0.14);
        archPts.push([w[0], w[1], w[2], 0.09]);
      }
      this.addTube(archPts, 5, goldMatId, 0.85, 0.95);

      // Central vertical & horizontal gold mullions
      const vMid = toW(0, (archSpringY + archR * 0.9) * 0.5, bz + 0.14);
      this.addBevelBox(vMid[0], vMid[1], vMid[2], 0.11, archSpringY + archR * 0.9, 0.11, rotY, 0.02, goldMatId, 0.8, 0.95);
      const hMid = toW(0, archSpringY, bz + 0.14);
      this.addBevelBox(hMid[0], hMid[1], hMid[2], openW * 0.95, 0.11, 0.11, rotY, 0.02, goldMatId, 0.8, 0.95);
    }
  }

  build() {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint32Array(this.indices),
      vertexCount: this.vertexCount,
      indexCount: this.indices.length,
    };
  }
}
