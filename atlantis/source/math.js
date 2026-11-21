// Zero-allocation math utilities (reversed-Z projection, view, TRS, Catmull-Rom spline).

export function mat4Identity(out) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

export function mat4Mul(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

// Reversed-Z infinite/far perspective projection for WebGPU depth range [0, 1] (near -> 1, far -> 0)
export function mat4PerspectiveReversedZ(out, fovYRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  // Standard RH view (-Z forward): z_ndc = (near * far) / (far - near) / (-z) - near / (far - near)
  // Wait: z_clip = A * z_view + B, w_clip = -z_view
  // At z_view = -near: (-A*near + B)/near = 1 => -A + B/near = 1
  // At z_view = -far:  (-A*far + B)/far  = 0 => B = A * far
  // => A * (far/near - 1) = 1 => A = near / (far - near), B = (near * far) / (far - near)
  const invRange = 1.0 / (far - near);
  out[10] = near * invRange;
  out[11] = -1.0;
  out[14] = (near * far) * invRange;
  return out;
}

export function mat4LookAt(out, eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[4] = xy; out[8]  = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[1] = yx; out[5] = yy; out[9]  = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
  return out;
}

// Orthographic projection for shadow maps (WebGPU depth [0, 1], RH view -Z forward)
export function mat4OrthoZO(out, left, right, bottom, top, near, far) {
  const lr = 1.0 / (right - left);
  const bt = 1.0 / (top - bottom);
  const nf = 1.0 / (far - near);
  out.fill(0);
  out[0] = 2 * lr;
  out[5] = 2 * bt;
  out[10] = -nf;
  out[12] = -(right + left) * lr;
  out[13] = -(top + bottom) * bt;
  out[14] = -near * nf;
  out[15] = 1;
  return out;
}

export function mat4Invert(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return out;
  det = 1.0 / det;

  out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

// Smooth Catmull-Rom interpolation across non-uniform time keyframes (zero allocations)
export function evalFlythrough(keys, t, outPos, outTarget) {
  const n = keys.length;
  const duration = keys[n - 1].t;
  const clamped = Math.max(0, Math.min(duration, t));
  let i = 0;
  while (i < n - 2 && keys[i + 1].t <= clamped) i++;

  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[Math.min(n - 1, i + 1)];
  const k3 = keys[Math.min(n - 1, i + 2)];

  const dt = Math.max(1e-4, k2.t - k1.t);
  const u = (clamped - k1.t) / dt;
  const u2 = u * u;
  const u3 = u2 * u;

  for (let c = 0; c < 3; c++) {
    const p0 = k0.pos[c], p1 = k1.pos[c], p2 = k2.pos[c], p3 = k3.pos[c];
    outPos[c] = 0.5 * (
      (2 * p1) +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3
    );
    const t0 = k0.target[c], t1 = k1.target[c], t2 = k2.target[c], t3 = k3.target[c];
    outTarget[c] = 0.5 * (
      (2 * t1) +
      (-t0 + t2) * u +
      (2 * t0 - 5 * t1 + 4 * t2 - t3) * u2 +
      (-t0 + 3 * t1 - 3 * t2 + t3) * u3
    );
  }
}

// Deterministic 2D value noise + FBM on CPU for terrain & building placement
export function hash2(x, y) {
  let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm2(x, y, octaves = 5) {
  let v = 0, amp = 0.5, freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2(x * freq, y * freq);
    // slight rotation per octave to eliminate grid alignment
    const nx = x * 0.8 - y * 0.6;
    const ny = x * 0.6 + y * 0.8;
    x = nx; y = ny;
    freq *= 2.02;
    amp *= 0.5;
  }
  return v;
}

export function ridged2(x, y, octaves = 5) {
  let v = 0, amp = 0.5, freq = 1.0, weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(noise2(x * freq, y * freq) * 2.0 - 1.0);
    n = n * n * weight;
    weight = Math.max(0.15, Math.min(1.0, n * 1.6));
    v += n * amp;
    const nx = x * 0.8 - y * 0.6;
    const ny = x * 0.6 + y * 0.8;
    x = nx; y = ny;
    freq *= 2.05;
    amp *= 0.5;
  }
  return v;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function mix(a, b, t) {
  return a + (b - a) * t;
}
