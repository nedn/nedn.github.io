// Hero Crystal, Lotus Petals, Towers, Pylons, Diamond-Faceted Balustrades, Thin Conservatory Glass Domes & Gossamer Beam.
// GENUINE CLEAR HIGH-IOR OPTICAL QUARTZ: 70%+ crisp bent background refraction (sky/mountains visible right through!),
// high-contrast dark-vs-blazing-gold internal gem facets, sparkling cleavage planes, thin rainbow edge dispersion,
// ZERO opaque milky-white plastic wash!

import { COMMON_WGSL } from './common.wgsl.js';

export const CRYSTAL_WGSL = /* wgsl */`
${COMMON_WGSL}

struct CrystalMode {
  mode: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var iblCube: texture_cube<f32>;
@group(0) @binding(2) var iblSamp: sampler;
@group(0) @binding(3) var sceneColorTex: texture_2d<f32>;
@group(0) @binding(4) var linSamp: sampler;
@group(0) @binding(5) var<uniform> cm: CrystalMode;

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
  @location(3) ao: f32,
  @location(4) matId: f32,
};

@vertex
fn vsMain(in: VSIn) -> VSOut {
  var o: VSOut;
  o.pos = u.viewProj * vec4<f32>(in.pos, 1.0);
  o.worldPos = in.pos;
  o.normal = in.normal;
  o.uv = in.uv;
  o.ao = in.ao;
  o.matId = in.matId;
  return o;
}

// Sharp angular internal quartz cleavage shards & natural optical fracture planes (P4 realism!)
fn quartzFractureField(p: vec3<f32>) -> vec3<f32> {
  // Returns (fractureGlint, internalFacetTiltX, internalFacetTiltY)
  let cell = floor(p * 0.22);
  let f = fract(p * 0.22);
  // Angular diagonal cleavage planes inside the quartz specimen
  let p1 = abs(fract(dot(p, vec3<f32>(0.13, 0.06, -0.11)) + noise3(p * 0.18) * 0.35) - 0.5);
  let p2 = abs(fract(dot(p, vec3<f32>(-0.09, 0.11, 0.14)) + noise3(p * 0.24 + 3.1) * 0.30) - 0.5);
  let plane = smoothstep(0.032, 0.0, min(p1, p2)) * smoothstep(0.35, 0.78, noise3(p * 0.32));
  let h = hash13(cell + floor(f * 2.0));
  let tiltX = (h - 0.5) * 2.0;
  let tiltY = (hash13(cell + vec3<f32>(7.3, 2.1, 4.9)) - 0.5) * 2.0;
  return vec3<f32>(plane, tiltX, tiltY);
}

@fragment
fn fsMain(in: VSOut, @builtin(front_facing) isFront: bool) -> @location(0) vec4<f32> {
  let wp = in.worldPos;
  let camPos = u.camPos.xyz;
  let toCam = camPos - wp;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-4);
  var N = normalize(in.normal);
  if (!isFront) { N = -N; }
  let L = normalize(u.sunDir.xyz);
  let screenUV = in.pos.xy * u.resolution.zw;

  // =========================================================================
  // MODE 2: VERY FAINT GOSSAMER VERTICAL BEAM (visible ONLY faintly through distant aerial haze!)
  // =========================================================================
  if (cm.mode == 2u) {
    let NoV = abs(dot(N, V));
    let core = pow(NoV, 2.6) * in.ao;
    let distFade = smoothstep(420.0, 780.0, dist);
    let col = vec3<f32>(0.88, 0.94, 1.05) * core * 0.065 * distFade * u.sunDir.w;
    return vec4<f32>(col, core * 0.05 * distFade);
  }

  // =========================================================================
  // MODE 1: THIN CONSERVATORY GLASS DOMES & CUPOLAS (crystal clear face-on, golden-sky mirror at grazing!)
  // =========================================================================
  if (cm.mode == 1u) {
    let NoV = max(dot(N, V), 0.001);
    let fresnel = 0.04 + 0.96 * pow(1.0 - NoV, 3.6);

    let refrUV = clamp(screenUV + (N.xy * 0.008), vec2<f32>(0.002), vec2<f32>(0.998));
    let bg = textureSampleLevel(sceneColorTex, linSamp, refrUV, 0.0).rgb;

    let R = reflect(-V, N);
    let env = textureSampleLevel(iblCube, iblSamp, R, 0.06).rgb * 1.15;
    let H = normalize(L + V);
    let rough = applySpecularAA(N, 0.028);
    let spec = D_GGX(max(dot(N, H), 0.0), rough * rough) * V_SmithGGX(NoV, max(dot(N, L), 0.0), rough * rough) * 0.14;
    let sunSpec = u.sunColor.rgb * spec * max(dot(N, L), 0.0);

    let iridPhase = NoV * 8.0 + wp.y * 0.14;
    let irid = vec3<f32>(0.5 + 0.5 * sin(iridPhase), 0.5 + 0.5 * sin(iridPhase + 2.1), 0.5 + 0.5 * sin(iridPhase + 4.2));
    let glassTint = vec3<f32>(0.88, 0.96, 0.97);

    let refl = env * (1.0 + (irid - 0.5) * 0.06) + sunSpec;
    var col = mix(bg * glassTint, refl, clamp(fresnel * 0.85 + 0.08, 0.0, 0.94));
    col = applyAerialPerspective(col, wp, camPos, L);
    return vec4<f32>(col, 1.0);
  }

  // =========================================================================
  // MODE 0: GENUINE CLEAR OPTICAL QUARTZ CRYSTAL (Master, Lotus, Towers, Pylons, Balustrades!)
  // =========================================================================
  let subType = i32(round(in.matId)); // 0=spire/shaft, 1=lotus petal, 2=diamond-cut balustrade panel

  // Crisp procedural diamond-cut beveled facets for transparent crystal balustrades (M1, P2, P6!)
  if (subType == 2) {
    let pLocal = fract(vec2<f32>((wp.x + wp.z) * 0.95, wp.y * 0.95)) * 2.0 - 1.0;
    let dFacet = vec2<f32>(sign(pLocal.x), sign(pLocal.y)) * smoothstep(0.12, 0.82, abs(pLocal.x) + abs(pLocal.y));
    let up = vec3<f32>(0.0, 1.0, 0.0);
    let tang = normalize(cross(up, N + vec3<f32>(0.001, 0.0, 0.0)));
    N = normalize(N + tang * dFacet.x * 0.45 + up * dFacet.y * 0.38);
  }

  let NoV = max(dot(N, V), 0.001);
  // Quartz IOR = 1.55 => F0 = 0.047 (TRANSPARENT face-on, mirror-like at grazing edges!)
  let fresnel = 0.047 + 0.953 * pow(1.0 - NoV, 4.2);

  let qScale = select(0.85, 2.2, subType == 2);
  let qf = quartzFractureField(wp * qScale);
  let fractureGlint = qf.x;

  // Facet ridge edge detector -> razor-sharp gem highlight + thin spectral dispersion ONLY at edges!
  let uvEdge = smoothstep(0.06, 0.0, min(in.uv.x, 1.0 - in.uv.x));
  let edgeFactor = pow(1.0 - NoV, 2.8) + uvEdge * 0.65;

  // HIGH-CONTRAST OPTICAL REFRACTION: bends real sky, mountains & architecture cleanly behind crystal!
  let viewN = (u.view * vec4<f32>(N, 0.0)).xyz;
  let internalDistort = vec2<f32>(qf.y, qf.z) * 0.014;
  let refrBase = -viewN.xy * select(0.11, 0.065, subType == 2) + internalDistort;
  let dispSpread = 0.018 * clamp(edgeFactor, 0.0, 1.4);
  let uvR = clamp(screenUV + refrBase * (1.0 - dispSpread * 11.0), vec2<f32>(0.002), vec2<f32>(0.998));
  let uvG = clamp(screenUV + refrBase,                           vec2<f32>(0.002), vec2<f32>(0.998));
  let uvB = clamp(screenUV + refrBase * (1.0 + dispSpread * 11.0), vec2<f32>(0.002), vec2<f32>(0.998));
  let refrScene = vec3<f32>(
    textureSampleLevel(sceneColorTex, linSamp, uvR, 0.0).r,
    textureSampleLevel(sceneColorTex, linSamp, uvG, 0.0).g,
    textureSampleLevel(sceneColorTex, linSamp, uvB, 0.0).b
  );

  // Crisp internal total-internal-reflection off opposite back-facets (creates real dark-vs-gold gem depth!)
  let refrDir = refract(-V, N, 1.0 / 1.55);
  let backFacetN = normalize(vec3<f32>(-N.x * 0.86 - N.z * 0.5 + qf.y * 0.2, N.y * 0.3 + 0.45, N.x * 0.5 - N.z * 0.86 + qf.z * 0.2));
  let tirDir = reflect(refrDir, backFacetN);
  let internalEnv = textureSampleLevel(iblCube, iblSamp, tirDir, 0.04).rgb;

  // Blazing golden internal sun-caustic reflections on aligned internal facets (signature P4 quartz sparkle!)
  let sunFacing = max(dot(N, L), 0.0);
  let backSun = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0);
  let internalSunSparkle = pow(max(0.0, dot(tirDir, L)), 24.0) * 3.8;

  // Subtle clear optical quartz tint (pale aqua & lilac facets, NEVER opaque chalky white!)
  let facetHash = fract(dot(floor(N * 6.0), vec3<f32>(0.37, 0.19, 0.53)));
  let opticalTint = mix(vec3<f32>(0.88, 0.97, 1.01), vec3<f32>(0.95, 0.90, 1.03), facetHash);
  let depthMod = mix(0.68, 1.12, clamp(sunFacing * 0.55 + facetHash * 0.55, 0.0, 1.0));

  // Clear transparent body: 72% bent refracted scene + 28% crisp internal TIR + internal fracture sun glints!
  let tirMix = select(0.28 + fractureGlint * 0.30, 0.18, subType == 2);
  var body = mix(refrScene * opticalTint, internalEnv * opticalTint, tirMix) * depthMod;
  body += u.sunColor.rgb * (internalSunSparkle * 0.16 + fractureGlint * (0.14 + 0.32 * sunFacing + 0.45 * backSun));

  // Razor-thin spectral prismatic rainbow fringes ONLY at sharp backlit facet edges (matching P4!)
  let rainbow = vec3<f32>(
    0.5 + 0.5 * sin(edgeFactor * 7.8 + 0.0),
    0.5 + 0.5 * sin(edgeFactor * 7.8 + 2.1),
    0.5 + 0.5 * sin(edgeFactor * 7.8 + 4.2)
  );
  body += rainbow * pow(clamp(edgeFactor, 0.0, 1.0), 3.4) * (0.35 + 1.05 * backSun + 0.40 * sunFacing) * 0.85;

  // Very restrained breathing white-aqua core glow (strongest near base ONLY — never turns crystal milky!)
  var coreGlow = vec3<f32>(0.0);
  if (subType == 0) {
    let hNorm = clamp((wp.y - 42.0) / 100.0, 0.0, 1.0);
    let coreWeight = pow(NoV, 3.2) * exp(-hNorm * 2.8) * u.sunDir.w;
    coreGlow = vec3<f32>(0.95, 0.98, 1.05) * coreWeight * 0.22;
  } else if (subType == 1) {
    // Lotus petals catch warm golden backlit rim glow while remaining crystal clear!
    coreGlow = u.sunColor.rgb * (0.04 * sunFacing + 0.09 * backSun) * u.sunDir.w;
  }

  // Razor-sharp external quartz reflection & bright golden facet highlights
  let R = reflect(-V, N);
  let envRefl = textureSampleLevel(iblCube, iblSamp, R, 0.03).rgb;
  let H = normalize(L + V);
  let rough = applySpecularAA(N, 0.018);
  let spec = D_GGX(max(dot(N, H), 0.0), rough * rough) * V_SmithGGX(NoV, max(dot(N, L), 0.0), rough * rough) * 0.16;
  let sunSpec = u.sunColor.rgb * spec * max(dot(N, L), 0.0);
  let edgeBevel = u.sunColor.rgb * uvEdge * (0.14 + 0.42 * sunFacing) * 0.36;

  // Keep face-on Fresnel low so refracted sky/mountains stay CRYSTAL CLEAR!
  var col = mix(body + coreGlow, envRefl, clamp(fresnel * 0.82, 0.0, 0.92)) + sunSpec + edgeBevel;
  col = applyAerialPerspective(col, wp, camPos, L);
  return vec4<f32>(col, 1.0);
}
`;
