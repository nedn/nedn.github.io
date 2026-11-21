// Physically-based Golden-Hour Atmosphere LUT generator, IBL Prefilter Cubemap compute, and Sky+Clouds pass.
// Calibrated to artstyle.md Section 9: medium-blue zenith (#4A7DB4), pale blue mid (#9CC0DA),
// warm golden-cream horizon near sun (#F6E2BE), scattered sunlit fair-weather cumulus clouds.
import { COMMON_WGSL } from './common.wgsl.js';

export const SKY_LUT_COMPUTE_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var outSkyLut: texture_storage_2d<rgba16float, write>;

const R_EARTH: f32 = 6360e3;
const R_ATMO: f32 = 6460e3;
const BETA_R: vec3<f32> = vec3<f32>(5.8e-6, 13.5e-6, 33.1e-6);
const BETA_OZONE: vec3<f32> = vec3<f32>(0.65e-6, 1.881e-6, 0.085e-6);
const BETA_M: f32 = 6.5e-6; // clean coastal Mediterranean clarity (not smoggy!)

fn raySphere(ro: vec3<f32>, rd: vec3<f32>, rad: f32) -> vec2<f32> {
  let b = dot(ro, rd);
  let c = dot(ro, ro) - rad * rad;
  let d = b * b - c;
  if (d < 0.0) { return vec2<f32>(-1.0); }
  let sq = sqrt(d);
  return vec2<f32>(-b - sq, -b + sq);
}

fn opticalDepthToTop(pos: vec3<f32>, dir: vec3<f32>) -> vec3<f32> {
  let hit = raySphere(pos, dir, R_ATMO);
  if (hit.y <= 0.0) { return vec3<f32>(0.0); }
  let steps = 8;
  let ds = hit.y / f32(steps);
  var od = vec3<f32>(0.0);
  for (var i = 0; i < steps; i++) {
    let p = pos + dir * ((f32(i) + 0.5) * ds);
    let h = max(0.0, length(p) - R_EARTH);
    let dR = exp(-h / 8000.0);
    let dM = exp(-h / 1200.0);
    let dO = max(0.0, 1.0 - abs(h - 25000.0) / 15000.0);
    od += (BETA_R * dR + vec3<f32>(BETA_M * 1.11) * dM + BETA_OZONE * dO) * ds;
  }
  return od;
}

@compute @workgroup_size(8, 8, 1)
fn csMain(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = textureDimensions(outSkyLut);
  if (gid.x >= dims.x || gid.y >= dims.y) { return; }

  let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);
  let az = uv.x * PI;
  let vSigned = uv.y * 2.0 - 1.0;
  let elev = select(-1.0, 1.0, vSigned >= 0.0) * (vSigned * vSigned) * (PI * 0.5);

  let sunDir = normalize(u.sunDir.xyz);
  let sunH = normalize(vec3<f32>(sunDir.x, 0.0, sunDir.z));
  let sideH = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), sunH));
  let cosE = cos(elev);
  let rd = normalize(sunH * (cos(az) * cosE) + sideH * (sin(az) * cosE) + vec3<f32>(0.0, sin(elev), 0.0));

  let ro = vec3<f32>(0.0, R_EARTH + 120.0, 0.0);
  var col = vec3<f32>(0.0);

  if (rd.y < -0.02) {
    // Lower hemisphere: rich Mediterranean sea-teal & shadowed stone bounce
    let depthT = clamp(-rd.y * 2.4, 0.0, 1.0);
    let seaBounce = mix(vec3<f32>(0.18, 0.34, 0.44), vec3<f32>(0.025, 0.11, 0.18), depthT);
    let warmBounce = vec3<f32>(0.45, 0.36, 0.25) * pow(max(0.0, dot(vec3<f32>(rd.x, 0.0, rd.z), sunH)), 3.0) * (1.0 - depthT) * 0.35;
    col = seaBounce + warmBounce;
  } else {
    let rdClamped = normalize(vec3<f32>(rd.x, max(rd.y, 0.002), rd.z));
    let hit = raySphere(ro, rdClamped, R_ATMO);
    let steps = 20;
    let ds = hit.y / f32(steps);

    let cosTheta = dot(rdClamped, sunDir);
    let phaseR = (3.0 / (16.0 * PI)) * (1.0 + cosTheta * cosTheta);
    let g = 0.82;
    let g2 = g * g;
    let phaseM = (3.0 / (8.0 * PI)) * ((1.0 - g2) * (1.0 + cosTheta * cosTheta)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5));

    var viewOd = vec3<f32>(0.0);
    var sumR = vec3<f32>(0.0);
    var sumM = vec3<f32>(0.0);
    for (var i = 0; i < steps; i++) {
      let p = ro + rdClamped * ((f32(i) + 0.5) * ds);
      let h = max(0.0, length(p) - R_EARTH);
      let dR = exp(-h / 8000.0);
      let dM = exp(-h / 1200.0);
      let dO = max(0.0, 1.0 - abs(h - 25000.0) / 15000.0);
      viewOd += (BETA_R * dR + vec3<f32>(BETA_M * 1.11) * dM + BETA_OZONE * dO) * ds;

      let sunOd = opticalDepthToTop(p, sunDir);
      let atten = exp(-(viewOd + sunOd));
      sumR += atten * dR * ds;
      sumM += atten * dM * ds;
    }

    // Crisp Mediterranean sky: rich #4A7DB4 zenith -> #9CC0DA mid -> #F6E2BE warm cream near sun!
    let sunIrr = vec3<f32>(15.5, 14.2, 13.8);
    col = sunIrr * (sumR * BETA_R * phaseR + sumM * BETA_M * phaseM);

    // Subtle horizon warmth near sun azimuth + deep clear azure zenith
    let horiz = pow(1.0 - clamp(rdClamped.y, 0.0, 1.0), 4.0);
    let sunAz = pow(max(0.0, cosTheta * 0.5 + 0.5), 3.0);
    let warmGlow = vec3<f32>(0.82, 0.58, 0.30) * horiz * sunAz * 0.52;
    let azureFill = vec3<f32>(0.06, 0.16, 0.34) * (1.0 - horiz * 0.6);
    col += warmGlow + azureFill;
  }

  textureStore(outSkyLut, gid.xy, vec4<f32>(col, 1.0));
}
`;

export const IBL_PREFILTER_COMPUTE_WGSL = /* wgsl */`
${COMMON_WGSL}

struct IblParams {
  sunDir: vec4<f32>,
  roughness: f32,
  faceSize: f32,
  _p0: f32,
  _p1: f32,
};

@group(0) @binding(0) var<uniform> params: IblParams;
@group(0) @binding(1) var skyLut: texture_2d<f32>;
@group(0) @binding(2) var skySamp: sampler;
@group(0) @binding(3) var outCube: texture_storage_2d_array<rgba16float, write>;

fn cubeFaceDir(face: u32, uv: vec2<f32>) -> vec3<f32> {
  let p = uv * 2.0 - 1.0;
  switch (face) {
    case 0u: { return normalize(vec3<f32>( 1.0, -p.y, -p.x)); }
    case 1u: { return normalize(vec3<f32>(-1.0, -p.y,  p.x)); }
    case 2u: { return normalize(vec3<f32>( p.x,  1.0,  p.y)); }
    case 3u: { return normalize(vec3<f32>( p.x, -1.0, -p.y)); }
    case 4u: { return normalize(vec3<f32>( p.x, -p.y,  1.0)); }
    default: { return normalize(vec3<f32>(-p.x, -p.y, -1.0)); }
  }
}

fn radicalInverseVdC(bits_in: u32) -> f32 {
  var bits = bits_in;
  bits = (bits << 16u) | (bits >> 16u);
  bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
  bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
  bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
  bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
  return f32(bits) * 2.3283064365386963e-10;
}

fn importanceSampleGGX(xi: vec2<f32>, N: vec3<f32>, rough: f32) -> vec3<f32> {
  let a = max(rough * rough, 0.02);
  let phi = 2.0 * PI * xi.x;
  let cosTheta = sqrt((1.0 - xi.y) / (1.0 + (a * a - 1.0) * xi.y));
  let sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
  let H = vec3<f32>(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);
  let up = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.z) < 0.999);
  let T = normalize(cross(up, N));
  let B = cross(N, T);
  return normalize(T * H.x + B * H.y + N * H.z);
}

fn evalEnv(dir: vec3<f32>) -> vec3<f32> {
  let uv = dirToSkyLutUV(dir, params.sunDir.xyz);
  var c = textureSampleLevel(skyLut, skySamp, uv, 0.0).rgb;
  // Soft sunlit marble & turquoise water reflection band near horizon for glass & crystal reflections
  if (dir.y < 0.06 && dir.y > -0.30) {
    let band = smoothstep(0.06, -0.02, dir.y) * smoothstep(-0.30, -0.06, dir.y);
    let cityWarm = vec3<f32>(0.68, 0.62, 0.52);
    let waterAqua = vec3<f32>(0.06, 0.32, 0.38);
    let mixFac = 0.5 + 0.5 * sin(atan2(dir.z, dir.x) * 6.0);
    c = mix(c, mix(waterAqua, cityWarm, mixFac * 0.5), band * 0.55);
  }
  let cosS = max(0.0, dot(dir, params.sunDir.xyz));
  c += vec3<f32>(6.0, 4.6, 2.8) * pow(cosS, 110.0);
  return c;
}

@compute @workgroup_size(8, 8, 1)
fn csMain(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = u32(params.faceSize);
  if (gid.x >= size || gid.y >= size || gid.z >= 6u) { return; }
  let uv = (vec2<f32>(gid.xy) + 0.5) / params.faceSize;
  let N = cubeFaceDir(gid.z, uv);

  let sampleCount = 32u;
  var acc = vec3<f32>(0.0);
  var wSum = 0.0;
  for (var i = 0u; i < sampleCount; i++) {
    let xi = vec2<f32>(f32(i) / f32(sampleCount), radicalInverseVdC(i));
    let H = importanceSampleGGX(xi, N, params.roughness);
    let L = normalize(2.0 * dot(N, H) * H - N);
    let NoL = max(dot(N, L), 0.0);
    if (NoL > 0.0) {
      acc += evalEnv(L) * NoL;
      wSum += NoL;
    }
  }
  let res = acc / max(wSum, 1e-4);
  textureStore(outCube, gid.xy, gid.z, vec4<f32>(res, 1.0));
}
`;

export const SKY_PASS_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var skyLut: texture_2d<f32>;
@group(0) @binding(2) var skySamp: sampler;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.uv = p[vid] * vec2<f32>(0.5, -0.5) + 0.5;
  return o;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  let ndc = vec2<f32>(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
  let pFar = u.invViewProj * vec4<f32>(ndc, 0.0001, 1.0);
  let worldFar = pFar.xyz / pFar.w;
  let rd = normalize(worldFar - u.camPos.xyz);

  let sunDir = normalize(u.sunDir.xyz);
  let uv = dirToSkyLutUV(rd, sunDir);
  var col = textureSampleLevel(skyLut, skySamp, uv, 0.0).rgb;

  // Soft physical solar aureole + warm Mie forward-scattering golden glow (NEVER a hard flat white circle!)
  let cosS = dot(rd, sunDir);
  let sunAngle = acos(clamp(cosS, -1.0, 1.0));
  let sunCore = exp(-sunAngle * sunAngle / (0.0095 * 0.0095));
  let sunCorona = exp(-sunAngle / 0.045) * 1.85;
  let sunHalo = pow(max(0.0, cosS), 7.0) * 0.52;
  let aboveHorizon = smoothstep(-0.02, 0.03, rd.y);
  col += vec3<f32>(26.0, 19.5, 11.5) * sunCore * aboveHorizon;
  col += vec3<f32>(2.4, 1.65, 0.88) * sunCorona * aboveHorizon;
  col += vec3<f32>(1.4, 0.96, 0.52) * sunHalo * aboveHorizon;

  // Crisp scattered fair-weather cumulus clouds with bright sunlit golden rims & cool lavender-blue shadows
  if (rd.y > 0.035) {
    let t = u.camPos.w;
    let cloudPlane = (2400.0 / max(rd.y, 0.08)) * rd.xz;
    let cUV = cloudPlane * 0.00028 + vec2<f32>(t * 0.0018, -t * 0.0007);
    let n1 = fbm2(cUV * 1.1);
    let n2 = fbm2(cUV * 2.9 + vec2<f32>(3.4, 7.1));
    let n3 = noise2(cUV * 6.8 - vec2<f32>(1.2, 4.5));
    let shape = n1 * 0.62 + n2 * 0.28 + n3 * 0.14;
    let rawDensity = smoothstep(0.58, 0.76, shape);
    let horizonFade = smoothstep(0.035, 0.14, rd.y) * smoothstep(0.70, 0.24, rd.y);
    let density = rawDensity * horizonFade * 0.92;

    if (density > 0.005) {
      let sunOff = normalize(sunDir.xz) * 0.065;
      let shapeSun = fbm2((cUV + sunOff) * 1.1) * 0.62 + fbm2((cUV + sunOff) * 2.9 + vec2<f32>(3.4, 7.1)) * 0.28 + noise2((cUV + sunOff) * 6.8 - vec2<f32>(1.2, 4.5)) * 0.14;
      let rim = clamp((rawDensity - smoothstep(0.58, 0.76, shapeSun)) * 4.2 + 0.42, 0.0, 1.0);
      let forwardGlow = pow(max(0.0, cosS), 4.0) * 1.35;
      let cloudShadow = vec3<f32>(0.38, 0.49, 0.66);
      let cloudLit = vec3<f32>(2.15, 1.82, 1.38) + vec3<f32>(1.4, 0.88, 0.38) * forwardGlow;
      let cloudCol = mix(cloudShadow, cloudLit, rim);
      col = mix(col, cloudCol, density);
    }
  }

  return vec4<f32>(col, 1.0);
}
`;
