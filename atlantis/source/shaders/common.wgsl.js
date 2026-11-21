// Shared WGSL structs, noise, PBR GGX, shadows, aerial perspective, energy pulse, and AgX tone mapping.

export const COMMON_WGSL = /* wgsl */`
const PI: f32 = 3.14159265359;
const INV_PI: f32 = 0.31830988618;

struct FrameUniforms {
  viewProj: mat4x4<f32>,
  invViewProj: mat4x4<f32>,
  view: mat4x4<f32>,
  proj: mat4x4<f32>,
  reflViewProj: mat4x4<f32>,
  csmViewProj0: mat4x4<f32>,
  csmViewProj1: mat4x4<f32>,
  csmViewProj2: mat4x4<f32>,
  camPos: vec4<f32>,         // xyz, w = time
  sunDir: vec4<f32>,         // xyz (towards sun), w = crystalBreath (0.85..1.15)
  sunColor: vec4<f32>,       // rgb HDR radiance, w = exposure
  resolution: vec4<f32>,     // w, h, 1/w, 1/h
  clipParams: vec4<f32>,     // near, far, clipPlaneY (for planar refl), clipSign (0=off, +1=above)
  csmSplits: vec4<f32>,      // split0, split1, split2, pulseRadius
};

fn hash12(p: vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash13(p3_in: vec3<f32>) -> f32 {
  var p3 = fract(p3_in * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash22(p: vec2<f32>) -> vec2<f32> {
  var p3 = fract(vec3<f32>(p.xyx) * vec3<f32>(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

fn noise2(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash12(i);
  let b = hash12(i + vec2<f32>(1.0, 0.0));
  let c = hash12(i + vec2<f32>(0.0, 1.0));
  let d = hash12(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn noise3(p: vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash13(i + vec3<f32>(0.0, 0.0, 0.0));
  let n100 = hash13(i + vec3<f32>(1.0, 0.0, 0.0));
  let n010 = hash13(i + vec3<f32>(0.0, 1.0, 0.0));
  let n110 = hash13(i + vec3<f32>(1.0, 1.0, 0.0));
  let n001 = hash13(i + vec3<f32>(0.0, 0.0, 1.0));
  let n101 = hash13(i + vec3<f32>(1.0, 0.0, 1.0));
  let n011 = hash13(i + vec3<f32>(0.0, 1.0, 1.0));
  let n111 = hash13(i + vec3<f32>(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

fn fbm2(p_in: vec2<f32>) -> f32 {
  var p = p_in;
  var v = 0.0;
  var a = 0.5;
  let m = mat2x2<f32>(0.8, 0.6, -0.6, 0.8);
  for (var i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = m * p * 2.03 + vec2<f32>(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

// Sharp Voronoi-cell cellular caustic web (realistic refracted sunlit water caustic filaments!)
fn voronoiCaustic(p: vec2<f32>, t: f32) -> f32 {
  let n = floor(p);
  let f = fract(p);
  var md1 = 8.0;
  var md2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2<f32>(f32(i), f32(j));
      let o = hash22(n + g);
      let anim = 0.5 + 0.42 * sin(t * 1.15 + 6.2831 * o);
      let r = g + anim - f;
      let d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  let edge = sqrt(md2) - sqrt(md1);
  return pow(clamp(1.0 - edge * 2.6, 0.0, 1.0), 3.2);
}

fn waterCaustics(p: vec2<f32>, t: f32) -> f32 {
  let c1 = voronoiCaustic(p * 0.42 + vec2<f32>(t * 0.08, -t * 0.06), t);
  let c2 = voronoiCaustic(p * 0.68 + vec2<f32>(-t * 0.07, t * 0.09) + vec2<f32>(4.3, 1.9), t * 1.25);
  return clamp(c1 * 1.25 + c2 * 0.65, 0.0, 2.0);
}

// 14-second signature Energy Pulse wave radiating outward from ring pool at ~60 m/s
fn evalEnergyPulse(worldPos: vec3<f32>, pulseRadius: f32) -> f32 {
  let r = length(worldPos.xz);
  if (pulseRadius < 15.0 || r < 22.0 || r > 580.0) { return 0.0; }
  let dist = abs(r - pulseRadius);
  let wave = exp(-(dist * dist) / (2.0 * 11.0 * 11.0));
  let fade = 1.0 - smoothstep(420.0, 560.0, r);
  return wave * fade;
}

// Physical GGX microfacet BRDF with energy conservation & specular AA
fn D_GGX(NoH: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let d = (NoH * a2 - NoH) * NoH + 1.0;
  return a2 / (PI * d * d + 1e-6);
}

fn V_SmithGGX(NoV: f32, NoL: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let ggxV = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
  let ggxL = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / (ggxV + ggxL + 1e-5);
}

fn F_Schlick(VoH: f32, f0: vec3<f32>) -> vec3<f32> {
  return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - VoH, 0.0, 1.0), 5.0);
}

fn F_SchlickRoughness(NoV: f32, f0: vec3<f32>, roughness: f32) -> vec3<f32> {
  return f0 + (max(vec3<f32>(1.0 - roughness), f0) - f0) * pow(clamp(1.0 - NoV, 0.0, 1.0), 5.0);
}

fn applySpecularAA(N: vec3<f32>, roughness: f32) -> f32 {
  let dndx = dpdx(N);
  let dndy = dpdy(N);
  let variance = dot(dndx, dndx) + dot(dndy, dndy);
  let kernelRough2 = min(2.0 * variance, 0.18);
  let r2 = roughness * roughness;
  return sqrt(clamp(r2 + kernelRough2, 0.0025, 1.0));
}

fn dirToSkyLutUV(dir: vec3<f32>, sunDir: vec3<f32>) -> vec2<f32> {
  let sunHoriz = normalize(vec2<f32>(sunDir.x, sunDir.z));
  let dirHorizLen = length(dir.xz);
  var cosAz = 1.0;
  if (dirHorizLen > 1e-4) {
    cosAz = clamp(dot(dir.xz / dirHorizLen, sunHoriz), -1.0, 1.0);
  }
  let u = acos(cosAz) * INV_PI;
  let sinElev = clamp(dir.y, -1.0, 1.0);
  let elev = asin(sinElev);
  let sgn = select(-1.0, 1.0, elev >= 0.0);
  let v = 0.5 + 0.5 * sgn * sqrt(abs(elev) / (PI * 0.5));
  return vec2<f32>(clamp(u, 0.002, 0.998), clamp(v, 0.004, 0.996));
}

// Crisp luminous Mediterranean aerial perspective: foreground & city stay razor-sharp,
// distant limestone mountains softly blue-shift and sea horizon dissolves gently into warm pearl!
fn applyAerialPerspective(color: vec3<f32>, worldPos: vec3<f32>, camPos: vec3<f32>, sunDir: vec3<f32>) -> vec3<f32> {
  let toFrag = worldPos - camPos;
  let dist = length(toFrag);
  let rayDir = toFrag / max(dist, 1e-4);

  let effectiveDist = max(0.0, dist - 160.0);
  let avgY = max(0.0, (camPos.y + worldPos.y) * 0.5);
  let heightDensity = exp(-avgY / 560.0);
  let opticalDepth = effectiveDist * 0.00024 * (0.40 + 0.60 * heightDensity);
  let transmittance = exp(-opticalDepth);

  let cosTheta = max(0.0, dot(rayDir, sunDir));
  let mie = pow(cosTheta, 4.0) * 0.55 + pow(cosTheta, 14.0) * 0.45;
  let coolHaze = vec3<f32>(0.34, 0.54, 0.78);
  let warmHaze = vec3<f32>(1.45, 1.12, 0.74);
  let inscatter = mix(coolHaze, warmHaze, clamp(mie * 0.85, 0.0, 1.0));

  // Smooth pearl horizon dissolution for very distant sea (> 2.5km)
  let seaHorizon = smoothstep(2200.0, 11000.0, dist) * smoothstep(35.0, -5.0, worldPos.y);
  let horizonCol = mix(vec3<f32>(0.68, 0.78, 0.88), vec3<f32>(1.48, 1.24, 0.90), clamp(pow(cosTheta, 3.0), 0.0, 1.0));
  let res = color * transmittance + inscatter * (1.0 - transmittance);
  return mix(res, horizonCol, seaHorizon * 0.82);
}

// Properly column-major ACES Filmic (Stephen Hill fit) — rich deep contrast, natural saturation, silky warm highlights!
fn acesToneMap(color_in: vec3<f32>) -> vec3<f32> {
  // Column-major sRGB -> ACEScg/RRT input matrix
  let m1 = mat3x3<f32>(
    vec3<f32>(0.59719, 0.07600, 0.02840),
    vec3<f32>(0.35458, 0.90834, 0.13383),
    vec3<f32>(0.04823, 0.01566, 0.83777)
  );
  // Column-major ODT output matrix -> linear sRGB
  let m2 = mat3x3<f32>(
    vec3<f32>( 1.60475, -0.10208, -0.00327),
    vec3<f32>(-0.53108,  1.10813, -0.07276),
    vec3<f32>(-0.07367, -0.00605,  1.07602)
  );
  var v = m1 * max(color_in, vec3<f32>(0.0));
  let a = v * (v + 0.0245786) - 0.000090537;
  let b = v * (0.983729 * v + 0.4329510) + 0.238081;
  v = m2 * (a / b);
  return clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linearToSRGB(c: vec3<f32>) -> vec3<f32> {
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3<f32>(0.0031308));
}

fn linearizeReversedZ(d: f32, near: f32, far: f32) -> f32 {
  return (near * far) / max(near + d * (far - near), 1e-5);
}

fn sampleCSM(
  worldPos: vec3<f32>,
  N: vec3<f32>,
  camPos: vec3<f32>,
  u: FrameUniforms,
  shadowTex: texture_depth_2d_array,
  shadowSamp: sampler_comparison
) -> f32 {
  let dist = length(worldPos - camPos);
  var layer = 2;
  var lightMat = u.csmViewProj2;
  var texelWorld = 0.85;
  if (dist < u.csmSplits.x) {
    layer = 0;
    lightMat = u.csmViewProj0;
    texelWorld = 0.16;
  } else if (dist < u.csmSplits.y) {
    layer = 1;
    lightMat = u.csmViewProj1;
    texelWorld = 0.40;
  } else if (dist > u.csmSplits.z) {
    return 1.0;
  }

  let NoL = max(dot(N, u.sunDir.xyz), 0.0);
  let normalOffset = N * (texelWorld * (1.1 + 1.6 * (1.0 - NoL)));
  let clip = lightMat * vec4<f32>(worldPos + normalOffset, 1.0);
  let ndc = clip.xyz / clip.w;
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let z = ndc.z - 0.0005;

  if (uv.x < 0.005 || uv.x > 0.995 || uv.y < 0.005 || uv.y > 0.995 || z <= 0.0 || z >= 1.0) {
    return 1.0;
  }

  let offsets = array<vec2<f32>, 9>(
    vec2<f32>( 0.000,  0.000),
    vec2<f32>(-0.707, -0.707),
    vec2<f32>( 0.707, -0.707),
    vec2<f32>(-0.707,  0.707),
    vec2<f32>( 0.707,  0.707),
    vec2<f32>( 1.000,  0.000),
    vec2<f32>(-1.000,  0.000),
    vec2<f32>( 0.000,  1.000),
    vec2<f32>( 0.000, -1.000)
  );
  let radius = 1.45 / 2048.0;
  var sum = 0.0;
  for (var i = 0; i < 9; i++) {
    sum += textureSampleCompareLevel(shadowTex, shadowSamp, uv + offsets[i] * radius, layer, z);
  }
  let fade = 1.0 - smoothstep(u.csmSplits.z * 0.85, u.csmSplits.z, dist);
  return mix(1.0, sum / 9.0, fade);
}
`;
