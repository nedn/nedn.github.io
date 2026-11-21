// Botanical Foliage Shader (4x MSAA, 3D crossed sprig clusters, fine multi-leaf & blossom canopies).
// Natural Mediterranean olive/emerald/cypress greens & rich magenta/rose/hydrangea blossoms —
// NEVER flat neon lime or pitch-black cutouts!

import { COMMON_WGSL } from './common.wgsl.js';

export const FOLIAGE_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var shadowTex: texture_depth_2d_array;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
@group(0) @binding(3) var iblCube: texture_cube<f32>;
@group(0) @binding(4) var iblSamp: sampler;
@group(1) @binding(0) var<storage, read> instances: array<vec4<f32>>;

struct VSIn {
  @location(0) localPos: vec3<f32>,
  @location(1) localNormal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) speciesTint: vec2<f32>,
  @location(4) crownAo: f32,
};

@vertex
fn vsMain(in: VSIn, @builtin(instance_index) iid: u32) -> VSOut {
  let d0 = instances[iid * 2u];
  let d1 = instances[iid * 2u + 1u];

  let center = d0.xyz;
  let scale = d0.w;
  let rotY = d1.x;
  let species = floor(d1.y + 0.001);
  let tint = fract(d1.y);
  let tilt = d1.z;
  let phase = d1.w;
  let t = u.camPos.w;

  let windWave = sin(t * 1.15 + center.x * 0.045 + center.z * 0.035 + phase);
  let windFlutter = sin(t * 2.6 + phase * 2.1) * 0.22;
  let swayAmt = (0.10 + 0.09 * max(0.0, in.localPos.y + 0.5)) * scale * 0.14;

  let ct = cos(tilt); let st = sin(tilt);
  var lp = in.localPos * scale;
  if (species > 0.5 && species < 1.5) {
    lp.x *= 0.54;
    lp.z *= 0.54;
    lp.y *= 1.44;
  }
  let ty = lp.y * ct - lp.z * st;
  let tz = lp.y * st + lp.z * ct;
  lp.y = ty; lp.z = tz;

  let cy = cos(rotY); let sy = sin(rotY);
  var wp = vec3<f32>(
    center.x + lp.x * cy + lp.z * sy,
    center.y + lp.y,
    center.z - lp.x * sy + lp.z * cy
  );
  wp.x += (windWave + windFlutter) * swayAmt;
  wp.z += (windWave * 0.6 - windFlutter) * swayAmt;

  let rn = normalize(vec3<f32>(
    in.localNormal.x * cy + in.localNormal.z * sy,
    in.localNormal.y + 0.42,
    -in.localNormal.x * sy + in.localNormal.z * cy
  ));

  var o: VSOut;
  o.pos = u.viewProj * vec4<f32>(wp, 1.0);
  o.worldPos = wp;
  o.normal = rn;
  o.uv = in.uv;
  o.speciesTint = vec2<f32>(species, tint);
  o.crownAo = clamp(0.45 + (in.localPos.y + 0.5) * 0.55, 0.40, 1.0);
  return o;
}

// Fine botanical branchlet with 16 delicate individual leaves/florets & internal self-shading depth!
fn sprigMask(uv: vec2<f32>, species: i32, tint: f32) -> vec3<f32> {
  // Returns (alpha, leafVariation, radialDepth)
  let p = uv * 2.0 - 1.0;
  let r2 = dot(p, p);
  if (r2 > 1.04) { return vec3<f32>(0.0); }
  let rDepth = clamp(1.0 - sqrt(r2), 0.0, 1.0);

  if (species == 1) {
    // Italian Cypress dense dark tufted scale-foliage spire (organic feathery edges, never a flat strip!)
    let a = atan2(p.y, p.x);
    let tuft = sin(a * 15.0 + p.y * 10.0) * 0.14 + sin(p.y * 22.0 + p.x * 16.0) * 0.10;
    let d = length(vec2<f32>(p.x * 1.28, p.y * 0.88)) + tuft;
    let gap = noise2(uv * 16.0 + tint * 29.0);
    let alpha = smoothstep(0.92, 0.64, d) * smoothstep(0.18, 0.48, gap);
    return vec3<f32>(alpha, gap, rDepth);
  } else if (species == 2 || species == 3) {
    // Bougainvillea / Hydrangea / Jacaranda dense organic multi-floret clusters (NEVER flat paper stars!)
    var best = 0.0;
    var shade = 0.0;
    for (var i = 0; i < 18; i++) {
      let fi = f32(i);
      let ang = fi * 2.39996 + tint * 6.283;
      let rad = sqrt((fi + 0.3) / 18.0) * 0.82;
      let c = vec2<f32>(cos(ang), sin(ang)) * rad;
      let d = length(p - c);
      let organic = 1.0 + 0.28 * noise2(uv * 11.0 + vec2<f32>(fi, tint * 7.0));
      let m = smoothstep(0.19 * organic, 0.07 * organic, d);
      if (m > best) {
        best = m;
        shade = fract(fi * 0.37 + tint);
      }
    }
    return vec3<f32>(best, shade, rDepth);
  } else {
    // Olive / Plane / Stone-Pine / Trailing Ivy fine 22-leaf botanical branchlet (delicate slender pointed leaves!)
    var mask = 0.0;
    var leafId = 0.0;
    for (var i = 0; i < 22; i++) {
      let fi = f32(i);
      let ang = fi * 2.39996 + tint * 6.283;
      let rad = sqrt((fi + 0.25) / 22.0) * 0.82;
      let c = vec2<f32>(cos(ang), sin(ang)) * rad;
      let q = p - c;
      let ca = cos(-ang); let sa = sin(-ang);
      let rq = vec2<f32>(q.x * ca - q.y * sa, q.x * sa + q.y * ca);
      let ld = length(vec2<f32>(rq.x * 3.8, rq.y * 8.2));
      let m = smoothstep(0.84, 0.42, ld);
      if (m > mask) {
        mask = m;
        leafId = fract(fi * 0.43 + tint);
      }
    }
    return vec3<f32>(mask, leafId, rDepth);
  }
}

@fragment
fn fsMain(in: VSOut, @builtin(front_facing) isFront: bool) -> @location(0) vec4<f32> {
  if (u.clipParams.w > 0.5 && in.worldPos.y < u.clipParams.z - 0.15) {
    discard;
  }

  let species = i32(round(in.speciesTint.x));
  let tint = in.speciesTint.y;
  let sm = sprigMask(in.uv, species, tint);
  if (sm.x < 0.42) { discard; }

  let wp = in.worldPos;
  let camPos = u.camPos.xyz;
  let toCam = camPos - wp;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-4);
  var N = normalize(in.normal);
  if (!isFront) { N = -N; }
  // Perturb normal slightly per-leaf so each leaf in the sprig catches distinct sun/sky shading!
  let leafPerturb = vec3<f32>((sm.y - 0.5) * 0.55, 0.25, (fract(sm.y * 3.7) - 0.5) * 0.55);
  N = normalize(N + leafPerturb);

  let L = normalize(u.sunDir.xyz);
  let shadow = sampleCSM(wp, N, camPos, u, shadowTex, shadowSamp);

  // Authentic Mediterranean botanical linear colors (artstyle.md Section 9!)
  var albedo = vec3<f32>(0.08, 0.17, 0.06);
  var backlitCol = vec3<f32>(0.24, 0.34, 0.08);

  if (species == 0) {
    // Olive / Plane / Stone Pine: muted natural Mediterranean silvery-olive & deep forest green (NEVER lime!)
    let deepGreen = vec3<f32>(0.032, 0.092, 0.042);
    let olive = vec3<f32>(0.075, 0.112, 0.056);
    let silverSage = vec3<f32>(0.145, 0.172, 0.125);
    albedo = mix(mix(deepGreen, olive, tint), silverSage, sm.y * 0.48);
    backlitCol = vec3<f32>(0.18, 0.25, 0.08);
  } else if (species == 1) {
    // Italian Cypress: lush dark Mediterranean evergreen (#2F4A2A)
    albedo = mix(vec3<f32>(0.028, 0.068, 0.030), vec3<f32>(0.062, 0.108, 0.048), tint * 0.5 + sm.y * 0.5);
    backlitCol = vec3<f32>(0.09, 0.16, 0.05);
  } else if (species == 2) {
    // Bougainvillea / Flowering Trees: rich natural magenta, rose, lilac (NEVER black undersides!)
    let magenta = vec3<f32>(0.48, 0.065, 0.24);
    let rose = vec3<f32>(0.68, 0.26, 0.42);
    let lilac = vec3<f32>(0.32, 0.20, 0.56);
    albedo = select(mix(magenta, rose, tint * 2.0), mix(rose, lilac, (tint - 0.5) * 2.0), tint > 0.5);
    albedo = mix(vec3<f32>(0.06, 0.14, 0.06), albedo, smoothstep(0.20, 0.55, sm.y));
    backlitCol = albedo * 1.1;
  } else if (species == 3) {
    // Hydrangea Blue #6E7FD0, Lavender & White
    let hydBlue = vec3<f32>(0.16, 0.22, 0.56);
    let lav = vec3<f32>(0.32, 0.20, 0.54);
    let white = vec3<f32>(0.78, 0.80, 0.78);
    albedo = select(mix(hydBlue, lav, tint * 1.6), mix(lav, white, (tint - 0.6) * 2.5), tint > 0.6);
    albedo = mix(vec3<f32>(0.05, 0.14, 0.05), albedo, smoothstep(0.24, 0.60, sm.y));
    backlitCol = albedo * 1.1;
  } else {
    // Trailing emerald ivy
    albedo = mix(vec3<f32>(0.038, 0.12, 0.042), vec3<f32>(0.09, 0.20, 0.075), sm.y);
    backlitCol = vec3<f32>(0.20, 0.30, 0.07);
  }

  // Balanced natural leaf lighting: subtle golden rim translucency + luminous cool sky fill (ZERO pitch black, ZERO neon!)
  let NoL = max(dot(N, L), 0.0);
  let wrapNoL = max(0.0, (dot(N, L) + 0.30) / 1.30);
  let H = normalize(L + V);
  let spec = pow(max(dot(N, H), 0.0), 32.0) * 0.07 * NoL;

  let backDot = pow(clamp(dot(-V, L), 0.0, 1.0), 4.5);
  let edgeTrans = (1.0 - sm.z * 0.55); // outer tips glow gently when backlit, interior stays rich green!
  let sss = backlitCol * (0.12 * wrapNoL + 0.42 * backDot * edgeTrans) * (0.20 + 0.80 * shadow);

  let direct = (albedo * INV_PI * wrapNoL + vec3<f32>(spec) + sss * 0.38) * u.sunColor.rgb * (0.12 + 0.88 * shadow);
  let skyDiff = textureSampleLevel(iblCube, iblSamp, N, 5.0).rgb + vec3<f32>(0.12, 0.20, 0.28);
  let leafShade = mix(0.65, 1.15, sm.z * 0.5 + sm.y * 0.5);
  let indirect = albedo * skyDiff * 0.52 * in.crownAo * leafShade;

  var color = direct + indirect;
  color = applyAerialPerspective(color, wp, camPos, L);
  return vec4<f32>(color, 1.0);
}
`;
