// Hero Water Pass:
//   Mode 0: Clear Turquoise Canals, Lagoons, Pools & River (Ripple-Filtered Planar Mirror + Pale Stone Floor + Voronoi Caustics)
//   Mode 1: Deep Glossy Royal Indigo Light-Liquid (Dark Mirror Indigo #120A48..#2A1B8C + Flowing Violet/Rose Filaments + Golden Ripples — ZERO flat periwinkle!)
//   Mode 2: Open Mediterranean Sea & Harbour (Domain-Warped Non-Periodic Chop — ZERO moiré! — Silky Golden Sun-Glitter + Rocky Turquoise Shallows)

import { COMMON_WGSL } from './common.wgsl.js';

export const WATER_WGSL = /* wgsl */`
${COMMON_WGSL}

struct WaterMode {
  mode: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var shadowTex: texture_depth_2d_array;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
@group(0) @binding(3) var iblCube: texture_cube<f32>;
@group(0) @binding(4) var iblSamp: sampler;
@group(1) @binding(0) var sceneColorTex: texture_2d<f32>;
@group(1) @binding(1) var sceneDepthTex: texture_2d<f32>;
@group(1) @binding(2) var planarReflTex: texture_2d<f32>;
@group(1) @binding(3) var linSamp: sampler;
@group(1) @binding(4) var<uniform> wm: WaterMode;

struct VSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) ao: f32,
  @location(4) matId: f32,
};

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) matId: f32,
};

@vertex
fn vsMain(in: VSIn) -> VSOut {
  var o: VSOut;
  var wp = in.pos;
  if (wm.mode == 2u) {
    let t = u.camPos.w;
    let r = length(wp.xz);
    let swellMask = smoothstep(380.0, 620.0, r) * (1.0 - smoothstep(2200.0, 6000.0, r));
    let w1 = sin(wp.x * 0.028 + wp.z * 0.019 + t * 0.90);
    let w2 = cos(wp.x * 0.017 - wp.z * 0.036 + t * 0.70);
    wp.y += (w1 * 0.22 + w2 * 0.14) * swellMask;
  }
  o.pos = u.viewProj * vec4<f32>(wp, 1.0);
  o.worldPos = wp;
  o.normal = in.normal;
  o.uv = in.uv;
  o.matId = in.matId;
  return o;
}

// Organic domain-warped FBM wave normal (ZERO periodic parallel stripes / ZERO moiré in P6!)
fn waveNormal(p: vec2<f32>, t: f32, amp: f32, freq: f32, dist: f32) -> vec3<f32> {
  let fNear = 1.0 - smoothstep(45.0, 380.0, dist);
  let fMid  = 1.0 - smoothstep(180.0, 1800.0, dist);

  let q = p * freq;
  let eps = 0.22;
  // Layer 1: Broad organic wind swell (multi-angle rotated FBM, non-periodic!)
  let h0 = fbm2(q * 0.18 + vec2<f32>(t * 0.18, -t * 0.14));
  let hx = fbm2((q + vec2<f32>(eps, 0.0)) * 0.18 + vec2<f32>(t * 0.18, -t * 0.14));
  let hz = fbm2((q + vec2<f32>(0.0, eps)) * 0.18 + vec2<f32>(t * 0.18, -t * 0.14));
  var gx = (hx - h0) * (1.8 / eps) * amp;
  var gz = (hz - h0) * (1.8 / eps) * amp;

  // Layer 2: Cross-chop wavelets (faded cleanly with distance so zero moiré!)
  if (fMid > 0.01) {
    let e2 = 0.14;
    let m0 = fbm2(q * 0.52 + vec2<f32>(-t * 0.26, t * 0.22) + vec2<f32>(h0 * 1.4));
    let mx = fbm2((q + vec2<f32>(e2, 0.0)) * 0.52 + vec2<f32>(-t * 0.26, t * 0.22) + vec2<f32>(h0 * 1.4));
    let mz = fbm2((q + vec2<f32>(0.0, e2)) * 0.52 + vec2<f32>(-t * 0.26, t * 0.22) + vec2<f32>(h0 * 1.4));
    gx += (mx - m0) * (0.95 / e2) * amp * fMid;
    gz += (mz - m0) * (0.95 / e2) * amp * fMid;
  }

  // Layer 3: Crisp near-camera capillary ripples
  if (fNear > 0.01) {
    let e3 = 0.08;
    let n0 = noise2(q * 1.65 + vec2<f32>(t * 0.42, -t * 0.35));
    let nx = noise2((q + vec2<f32>(e3, 0.0)) * 1.65 + vec2<f32>(t * 0.42, -t * 0.35));
    let nz = noise2((q + vec2<f32>(0.0, e3)) * 1.65 + vec2<f32>(t * 0.42, -t * 0.35));
    gx += (nx - n0) * (0.35 / e3) * amp * fNear;
    gz += (nz - n0) * (0.35 / e3) * amp * fNear;
  }

  return normalize(vec3<f32>(-gx, 1.0, -gz));
}

fn sampleSmoothPlanar(rUV: vec2<f32>, rippleStrength: f32) -> vec3<f32> {
  let tx = vec2<f32>(1.6, 1.0) * u.resolution.zw * (1.2 + rippleStrength * 12.0);
  var c = textureSampleLevel(planarReflTex, linSamp, rUV, 0.0).rgb * 0.40;
  c += textureSampleLevel(planarReflTex, linSamp, clamp(rUV + vec2<f32>( tx.x, 0.0), vec2<f32>(0.002), vec2<f32>(0.998)), 0.0).rgb * 0.20;
  c += textureSampleLevel(planarReflTex, linSamp, clamp(rUV + vec2<f32>(-tx.x, 0.0), vec2<f32>(0.002), vec2<f32>(0.998)), 0.0).rgb * 0.20;
  c += textureSampleLevel(planarReflTex, linSamp, clamp(rUV + vec2<f32>(0.0,  tx.y), vec2<f32>(0.002), vec2<f32>(0.998)), 0.0).rgb * 0.10;
  c += textureSampleLevel(planarReflTex, linSamp, clamp(rUV + vec2<f32>(0.0, -tx.y), vec2<f32>(0.002), vec2<f32>(0.998)), 0.0).rgb * 0.10;
  return c;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  let wp = in.worldPos;
  let camPos = u.camPos.xyz;
  let toCam = camPos - wp;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-4);
  let L = normalize(u.sunDir.xyz);
  let t = u.camPos.w;
  let screenUV = in.pos.xy * u.resolution.zw;

  let dDims = vec2<i32>(textureDimensions(sceneDepthTex));
  let dCoord = clamp(vec2<i32>(in.pos.xy), vec2<i32>(0), dDims - vec2<i32>(1));
  let bgDepthRaw = textureLoad(sceneDepthTex, dCoord, 0).r;
  let waterDepthLin = linearizeReversedZ(in.pos.z, u.clipParams.x, u.clipParams.y);
  let bgDepthLin = linearizeReversedZ(bgDepthRaw, u.clipParams.x, u.clipParams.y);
  let waterThickness = max(0.0, bgDepthLin - waterDepthLin);
  let pulse = evalEnergyPulse(wp, u.csmSplits.w);
  let shadow = sampleCSM(wp, vec3<f32>(0.0, 1.0, 0.0), camPos, u, shadowTex, shadowSamp);

  // =========================================================================
  // MODE 1: DEEP GLOSSY ROYAL INDIGO LIGHT-LIQUID (Moat, Ring Pool & Smooth Cascades!)
  // =========================================================================
  if (wm.mode == 1u) {
    let isCascade = in.matId > 0.5;
    let ang = atan2(wp.z, wp.x);
    let r = length(wp.xz);

    var N = normalize(in.normal);
    if (isCascade) {
      let ribbon = sin(ang * 86.0 + sin(wp.y * 0.35 - t * 1.4) * 0.7) * 0.12
                 + sin(ang * 44.0 - wp.y * 0.45 + t * 2.1) * 0.06;
      let tangent = normalize(vec3<f32>(-N.z, 0.0, N.x));
      N = normalize(N + tangent * ribbon + vec3<f32>(0.0, 0.10, 0.0));
    } else {
      // Rich dark glossy liquid ripples for ring pool & inner moat (M1, P4!)
      N = waveNormal(wp.xz, t * 0.45, 0.14, 1.45, dist);
    }

    let NoV = max(dot(N, V), 0.001);
    let fresnel = 0.03 + 0.97 * pow(1.0 - NoV, 4.4);

    // VERY DEEP dark royal indigo liquid (#040218 .. #140B52 in linear — glossy obsidian-indigo, NEVER flat periwinkle!)
    let deepIndigo = vec3<f32>(0.003, 0.0015, 0.028);
    let midIndigo = vec3<f32>(0.016, 0.008, 0.125);

    var body = deepIndigo;
    if (isCascade) {
      let vFlow = fbm2(vec2<f32>(ang * 56.0, wp.y * 0.18 + t * 1.15));
      let vStreak = pow(smoothstep(0.48, 0.88, vFlow), 2.5);
      let vGlow = mix(vec3<f32>(0.24, 0.12, 0.78), vec3<f32>(0.72, 0.44, 0.96), vFlow);
      let lipMist = smoothstep(0.84, 0.99, fract((wp.y - 6.5) / 10.6)) * 0.32;
      body = mix(deepIndigo, midIndigo, vFlow * 0.55) + vGlow * vStreak * 0.38 + vec3<f32>(0.55, 0.48, 0.85) * lipMist;
    } else {
      // Subtle luminous violet (#8E5CF0) & rose flowing filaments inside dark glassy indigo liquid!
      let flowCoord = vec2<f32>(ang * 10.0 - t * 0.15, r * 0.36 + sin(ang * 3.0 + t * 0.22) * 0.5);
      let f1 = fbm2(flowCoord);
      let fil = pow(1.0 - abs(sin(flowCoord.y * 2.4 + f1 * 4.0)), 8.0);
      let filCol = mix(vec3<f32>(0.42, 0.16, 1.05), vec3<f32>(0.88, 0.28, 0.65), f1);
      let crystalProx = smoothstep(72.0, 24.0, r) * 1.0 * u.sunDir.w;
      body = mix(deepIndigo, midIndigo, clamp(f1 * 0.38 + crystalProx * 0.38, 0.0, 1.0));
      body += filCol * fil * (0.28 + crystalProx * 0.65 + pulse * 1.2);
      // Warm golden-white analytical shimmer reflected from the sunlit lotus & master crystal above the ring pool (P4!)
      if (wp.y > 35.0) {
        let radialAlign = exp(-abs(wp.x) * 0.055) * smoothstep(46.0, 25.0, r);
        let rippleSparkle = pow(clamp(1.0 - abs(N.x) * 3.0, 0.0, 1.0), 3.0) * smoothstep(0.01, 0.14, abs(N.z));
        body += vec3<f32>(1.4, 1.15, 0.88) * radialAlign * rippleSparkle * 0.65;
      }
    }

    let R = reflect(-V, N);
    var refl = textureSampleLevel(iblCube, iblSamp, R, 0.12).rgb;
    if (!isCascade && wp.y < 10.0) {
      let rClip = u.reflViewProj * vec4<f32>(wp, 1.0);
      let rUV = vec2<f32>(rClip.x / rClip.w * 0.5 + 0.5, 0.5 - rClip.y / rClip.w * 0.5) + N.xz * 0.025;
      if (rUV.x > 0.01 && rUV.x < 0.99 && rUV.y > 0.01 && rUV.y < 0.99) {
        refl = sampleSmoothPlanar(rUV, length(N.xz));
      }
    }
    // Deep violet-indigo reflection tint (preserves deep rich indigo look, NEVER flat periwinkle!)
    refl *= vec3<f32>(0.45, 0.38, 0.92);

    let H = normalize(L + V);
    let rough = applySpecularAA(N, select(0.042, 0.072, isCascade));
    let spec = D_GGX(max(dot(N, H), 0.0), rough * rough) * V_SmithGGX(NoV, max(dot(N, L), 0.0), rough * rough) * 0.12;
    let sunSpec = u.sunColor.rgb * spec * max(dot(N, L), 0.0) * (0.28 + 0.72 * shadow);

    let reflWeight = select(clamp(fresnel * 0.72 + 0.06, 0.0, 0.82), clamp(fresnel * 0.42 + 0.06, 0.0, 0.55), isCascade);
    var col = mix(body, refl, reflWeight) + sunSpec;
    col = applyAerialPerspective(col, wp, camPos, L);
    return vec4<f32>(col, 1.0);
  }

  // =========================================================================
  // MODE 0: CLEAR TURQUOISE CANALS, LAGOONS, POOLS & RIVER (P2, P3, P5!)
  // =========================================================================
  if (wm.mode == 0u) {
    let rippleAmp = 0.095 + pulse * 0.06;
    var N = waveNormal(wp.xz, t * 0.65, rippleAmp, 1.35, dist);
    if (pulse > 0.02) {
      let r = length(wp.xz);
      let radialDir = wp.xz / max(r, 1.0);
      let ringRipple = cos((r - u.csmSplits.w) * 1.4) * pulse * 0.09;
      N = normalize(N + vec3<f32>(radialDir.x * ringRipple, 0.0, radialDir.y * ringRipple));
    }

    let NoV = max(dot(N, V), 0.001);
    let fresnel = 0.025 + 0.975 * pow(1.0 - NoV, 4.0);

    let refrOffset = N.xz * clamp(0.028 / (1.0 + dist * 0.014), 0.002, 0.028) * smoothstep(0.0, 1.0, waterThickness);
    let refrUV = clamp(screenUV + refrOffset, vec2<f32>(0.002), vec2<f32>(0.998));
    let bgCol = textureSampleLevel(sceneColorTex, linSamp, refrUV, 0.0).rgb;

    let absorb = exp(-waterThickness * vec3<f32>(0.28, 0.078, 0.065));
    let deepTeal = vec3<f32>(0.010, 0.18, 0.24);
    let shallowTurq = vec3<f32>(0.048, 0.46, 0.46);
    let waterBody = mix(shallowTurq, deepTeal, clamp(waterThickness * 0.14, 0.0, 1.0));
    var refrCol = mix(waterBody, bgCol * absorb, clamp(absorb.g * 0.86 + 0.12, 0.0, 1.0));

    // Crisp sunlit Voronoi caustics dancing on shallow pale stone floor (suppressed at zero-thickness seams!)
    let caustFade = smoothstep(0.25, 1.1, waterThickness) * (1.0 - smoothstep(120.0, 340.0, dist)) * exp(-waterThickness * 0.14);
    let caust = waterCaustics(wp.xz * 0.88, t) * caustFade * (1.0 + pulse * 1.4);
    refrCol += vec3<f32>(0.26, 0.84, 0.80) * caust * 0.72 * (0.35 + 0.65 * shadow);

    let rClip = u.reflViewProj * vec4<f32>(wp, 1.0);
    let baseRUV = vec2<f32>(rClip.x / rClip.w * 0.5 + 0.5, 0.5 - rClip.y / rClip.w * 0.5);
    let reflDistort = N.xz * vec2<f32>(0.052, 0.088);
    let rUV = baseRUV + reflDistort;
    let R = reflect(-V, N);
    var reflCol = textureSampleLevel(iblCube, iblSamp, R, 0.18).rgb;
    if (abs(wp.y - 6.5) < 1.2 && rUV.x > 0.005 && rUV.x < 0.995 && rUV.y > 0.005 && rUV.y < 0.995) {
      let edgeFade = smoothstep(0.005, 0.04, rUV.x) * smoothstep(0.995, 0.96, rUV.x) *
                     smoothstep(0.005, 0.04, rUV.y) * smoothstep(0.995, 0.96, rUV.y);
      let planar = sampleSmoothPlanar(rUV, length(N.xz));
      reflCol = mix(reflCol, planar, edgeFade);
    }

    let H = normalize(L + V);
    let rough = applySpecularAA(N, 0.042);
    let spec = D_GGX(max(dot(N, H), 0.0), rough * rough) * V_SmithGGX(NoV, max(dot(N, L), 0.0), rough * rough) * 0.07;
    let sunSpec = u.sunColor.rgb * spec * max(dot(N, L), 0.0) * shadow;

    var col = mix(refrCol, reflCol, clamp(fresnel * 0.84 + 0.14, 0.0, 0.94)) + sunSpec;
    col = applyAerialPerspective(col, wp, camPos, L);
    return vec4<f32>(col, 1.0);
  }

  // =========================================================================
  // MODE 2: OPEN MEDITERRANEAN SEA & HARBOUR (Non-Periodic Chop — ZERO Moiré! — Golden Glitter + Turquoise Shallows!)
  // =========================================================================
  let N = waveNormal(wp.xz, t * 0.72, 0.24, 0.78, dist);
  let NoV = max(dot(N, V), 0.001);
  let fresnel = 0.028 + 0.972 * pow(1.0 - NoV, 4.6);

  let refrOffset = N.xz * clamp(0.022 / (1.0 + dist * 0.01), 0.001, 0.022) * smoothstep(0.0, 2.0, waterThickness);
  let refrUV = clamp(screenUV + refrOffset, vec2<f32>(0.002), vec2<f32>(0.998));
  let bgCol = textureSampleLevel(sceneColorTex, linSamp, refrUV, 0.0).rgb;

  let shallowT = exp(-waterThickness * 0.15);
  let deepNavy = vec3<f32>(0.004, 0.032, 0.092);
  let midTeal = vec3<f32>(0.012, 0.15, 0.22);
  let shallowTurq = vec3<f32>(0.048, 0.45, 0.44);
  var seaBody = mix(deepNavy, midTeal, clamp(exp(-waterThickness * 0.042), 0.0, 1.0));
  seaBody = mix(seaBody, shallowTurq, shallowT * 0.80);
  let absorbSea = exp(-waterThickness * vec3<f32>(0.34, 0.09, 0.075));
  seaBody = mix(seaBody, bgCol * absorbSea, shallowT * 0.86);

  // Subtle sunlit caustics in clear coastal shallows (damped cleanly at distance & wall seams!)
  let seaCaustFade = shallowT * smoothstep(0.25, 1.0, waterThickness) * (1.0 - smoothstep(90.0, 260.0, dist));
  if (seaCaustFade > 0.02) {
    let cSea = waterCaustics(wp.xz * 0.78, t);
    seaBody += vec3<f32>(0.24, 0.76, 0.70) * cSea * seaCaustFade * 0.65;
  }

  let distRough = clamp(0.038 + smoothstep(80.0, 3200.0, dist) * 0.12, 0.038, 0.18);
  let rough = applySpecularAA(N, distRough);
  let R = reflect(-V, N);
  var envRefl = textureSampleLevel(iblCube, iblSamp, vec3<f32>(R.x, max(R.y, 0.015), R.z), rough * 3.0).rgb;

  let nearHarbour = smoothstep(760.0, 420.0, length(wp.xz));
  if (nearHarbour > 0.02) {
    let rClip = u.reflViewProj * vec4<f32>(wp, 1.0);
    let rUV = vec2<f32>(rClip.x / rClip.w * 0.5 + 0.5, 0.5 - rClip.y / rClip.w * 0.5) + N.xz * vec2<f32>(0.042, 0.075);
    if (rUV.x > 0.01 && rUV.x < 0.99 && rUV.y > 0.01 && rUV.y < 0.99) {
      let harbRefl = sampleSmoothPlanar(rUV, length(N.xz) * 1.8);
      envRefl = mix(envRefl, harbRefl, nearHarbour * 0.58);
    }
  }

  // Crisp choppy golden wave-crest sun-glitter path across P6 Mediterranean sea!
  let H = normalize(L + V);
  let NoH = max(dot(N, H), 0.0);
  let NoL = max(dot(N, L), 0.0);
  let specTight = D_GGX(NoH, rough * rough) * V_SmithGGX(NoV, NoL, rough * rough) * 0.16;
  let rBroad = min(rough * 2.1, 0.34);
  let specBroad = D_GGX(NoH, rBroad * rBroad) * V_SmithGGX(NoV, NoL, rBroad * rBroad) * 0.05;
  let sunGlitter = u.sunColor.rgb * (specTight + specBroad) * NoL * (0.25 + 0.75 * shadow);

  let foamNoise = fbm2(wp.xz * 0.34 + vec2<f32>(t * 0.18, -t * 0.12));
  let shoreFoam = smoothstep(1.2, 0.12, waterThickness) * smoothstep(0.46, 0.76, foamNoise) * (1.0 - smoothstep(320.0, 1100.0, dist));
  let foamCol = vec3<f32>(0.92, 0.94, 0.96) * (0.40 + 0.60 * shadow);

  var col = mix(seaBody, envRefl, clamp(fresnel * 0.85 + 0.05, 0.0, 0.92)) + sunGlitter;
  col = mix(col, foamCol, shoreFoam * 0.48);
  col = applyAerialPerspective(col, wp, camPos, L);
  return vec4<f32>(col, 1.0);
}
`;
