// Main Forward HDR Opaque Shader (4x MSAA) + Hovering Craft Instance Shader.
// True warm golden-hour sunlight (#F2E2C4 sunlit marble) vs luminous cool blue-aqua open shadows (#B9C9D2)
// and deep navy-teal crevices. Rich Carrara marble veining + 2m slab variation + travertine pores,
// glossy reflective arched windows (ZERO flat brown cutouts!), satin pale gold, craggy Dalmatian limestone.

import { COMMON_WGSL } from './common.wgsl.js';

export const OPAQUE_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var shadowTex: texture_depth_2d_array;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
@group(0) @binding(3) var iblCube: texture_cube<f32>;
@group(0) @binding(4) var iblSamp: sampler;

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

@group(1) @binding(0) var<storage, read> craftPaths: array<vec4<f32>>;

@vertex
fn vsCraft(in: VSIn, @builtin(instance_index) iid: u32) -> VSOut {
  let p0 = craftPaths[iid * 2u];
  let p1 = craftPaths[iid * 2u + 1u];
  let t = u.camPos.w;

  var cx = p1.y;
  var cz = p1.z;
  var cy = p0.y + sin(t * 1.1 + p0.w) * 0.35;
  var yaw = p1.w;

  if (p1.x < 0.5) {
    let ang = p0.w + t * p0.z;
    let r = p0.x + sin(ang * 2.0) * 6.0;
    cx = cos(ang) * r;
    cz = sin(ang) * r;
    cy = p0.y + sin(t * 0.55 + p0.w) * 1.4;
    let dirSign = select(-1.0, 1.0, p0.z >= 0.0);
    yaw = atan2(-sin(ang) * dirSign, cos(ang) * dirSign);
  }

  let cyaw = cos(yaw);
  let syaw = sin(yaw);
  let wp = vec3<f32>(
    cx + in.pos.x * cyaw + in.pos.z * syaw,
    cy + in.pos.y,
    cz - in.pos.x * syaw + in.pos.z * cyaw
  );
  let wn = normalize(vec3<f32>(
    in.normal.x * cyaw + in.normal.z * syaw,
    in.normal.y,
    -in.normal.x * syaw + in.normal.z * cyaw
  ));

  var o: VSOut;
  o.pos = u.viewProj * vec4<f32>(wp, 1.0);
  o.worldPos = wp;
  o.normal = wn;
  o.uv = in.uv;
  o.ao = in.ao;
  o.matId = in.matId;
  return o;
}

// Multi-scale Thassos/Carrara marble veining + subtle travertine pores + micro-relief gradient
fn marbleDetail(wp: vec3<f32>, dist: f32) -> vec3<f32> {
  let fade = 1.0 - smoothstep(35.0, 240.0, dist);
  if (fade <= 0.001) { return vec3<f32>(0.5, 0.0, 0.0); }
  let p = wp * 0.34;
  let w = fbm2(p.xz + p.y * 0.55);
  let vein1 = pow(1.0 - abs(sin((p.x * 1.4 + p.z * 0.95 + p.y * 0.85) + w * 4.8)), 6.0);
  let vein2 = pow(1.0 - abs(sin((p.x * 2.8 - p.z * 2.1 + p.y * 1.6) + w * 6.5)), 8.0);
  let vein = clamp(vein1 * 0.78 + vein2 * 0.45, 0.0, 1.0);
  let pores = noise2(wp.xz * 3.8 + wp.y * 2.6);
  let blockTone = hash12(floor(wp.xz * 0.5) + floor(wp.y * 0.5));
  return vec3<f32>(
    mix(0.5, 0.5 + (blockTone - 0.5) * 0.14 + (pores - 0.5) * 0.06, fade),
    vein * fade,
    (pores - 0.5) * fade
  );
}

fn pavingGrid(xz: vec2<f32>, fwIn: vec2<f32>, dist: f32) -> f32 {
  let fade = 1.0 - smoothstep(30.0, 175.0, dist);
  if (fade <= 0.001) { return 0.0; }
  let g = fract(xz * 0.5); // 2m marble paving slabs
  let fw = max(fwIn, vec2<f32>(0.003));
  let line = 1.0 - min(
    smoothstep(0.0, fw.x * 2.4, min(g.x, 1.0 - g.x)),
    smoothstep(0.0, fw.y * 2.4, min(g.y, 1.0 - g.y))
  );
  return line * fade * 0.22;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  let fwXZ = fwidth(in.worldPos.xz * 0.5);
  var N = normalize(in.normal);
  let dndx = dpdx(N);
  let dndy = dpdy(N);
  let normalVar = min(2.0 * (dot(dndx, dndx) + dot(dndy, dndy)), 0.18);

  if (u.clipParams.w > 0.5 && in.worldPos.y < u.clipParams.z - 0.15) {
    discard;
  }

  let wp = in.worldPos;
  let camPos = u.camPos.xyz;
  let toCam = camPos - wp;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-4);
  let L = normalize(u.sunDir.xyz);
  let t = u.camPos.w;
  let mat = i32(round(in.matId));

  var albedo = vec3<f32>(0.90, 0.87, 0.80);
  var roughness = 0.36;
  var metallic = 0.0;
  var emissive = vec3<f32>(0.0);
  var ao = clamp(in.ao, 0.22, 1.0);

  let pulse = evalEnergyPulse(wp, u.csmSplits.w);
  let rHoriz = length(wp.xz);

  if (mat == 0) {
    // CARRARA / THASSOS WHITE MARBLE: warm sunlit ivory, crisp veining, 2m polished paving vs honed satin walls!
    let isHoriz = smoothstep(0.55, 0.85, N.y);
    let md = marbleDetail(wp, dist);
    let seam = pavingGrid(wp.xz, fwXZ, dist) * isHoriz;
    let wallCourse = (1.0 - isHoriz) * smoothstep(0.94, 1.0, abs(sin(wp.y * 2.6))) * (1.0 - smoothstep(25.0, 120.0, dist)) * 0.14;

    albedo = mix(vec3<f32>(0.92, 0.89, 0.82), vec3<f32>(0.62, 0.60, 0.57), md.y * 0.55);
    albedo *= (0.93 + md.x * 0.14) * (1.0 - seam - wallCourse);
    // Subtle stone normal perturbation so marble never looks like flat CG clay!
    N = normalize(N + vec3<f32>(md.z * 0.10, 0.0, (md.y - 0.2) * 0.06));
    roughness = mix(0.36, 0.15, isHoriz) + md.y * 0.07 + seam * 0.35;

    // Grounded wet waterline darkening & lush Mediterranean moss strip along canal & sea quays
    let dCanal = wp.y - 6.5;
    let dSea = wp.y - 0.0;
    let wetCanal = smoothstep(1.15, -0.20, dCanal) * smoothstep(-3.8, -0.4, dCanal);
    let wetSea = smoothstep(1.3, -0.25, dSea) * smoothstep(-4.0, -0.4, dSea) * smoothstep(320.0, 410.0, rHoriz);
    let wet = max(wetCanal, wetSea);
    let mossNoise = smoothstep(0.32, 0.68, fbm2(wp.xz * 0.62 + vec2<f32>(wp.y * 1.1, 1.2)));
    let mossBand = smoothstep(0.75, 0.06, abs(dCanal - 0.18)) * (1.0 - isHoriz) * mossNoise * smoothstep(88.0, 125.0, rHoriz);
    albedo = mix(albedo, albedo * vec3<f32>(0.42, 0.48, 0.47), wet * 0.72);
    albedo = mix(albedo, vec3<f32>(0.08, 0.20, 0.07), mossBand * 0.86);
    roughness = mix(roughness, 0.09, wet * 0.72);
    ao *= mix(1.0, 0.68, wet * (1.0 - isHoriz) * 0.7); // strong grounding contact shadow at waterline!

    // Extra mirror-satin polish on podium promenade & bridge deck (M1 & P2!)
    if ((wp.y > 37.5 && wp.y < 38.5 && rHoriz > 42.0 && rHoriz < 67.0) || (isHoriz > 0.8 && abs(wp.x) < 10.0 && wp.z > 80.0)) {
      roughness = mix(0.10, 0.22, md.y) + seam * 0.3;
    }
  } else if (mat == 1) {
    // PALE SATIN GOLD (#E8C26A): gleams warmly in sun, never dull brown or grey!
    albedo = vec3<f32>(0.98, 0.81, 0.42);
    metallic = 0.88;
    roughness = 0.22;
    let isInlay = smoothstep(0.6, 0.9, N.y) + smoothstep(45.0, 20.0, wp.y) * 0.4;
    let pulseCol = mix(vec3<f32>(1.6, 1.3, 0.78), vec3<f32>(0.70, 0.38, 1.48), smoothstep(60.0, 260.0, rHoriz));
    emissive = pulseCol * pulse * clamp(isInlay, 0.0, 1.0) * 1.9 + vec3<f32>(0.12, 0.09, 0.03);
    if (rHoriz > 148.0 && rHoriz < 188.0 && wp.y > 14.0 && wp.y < 104.0) {
      emissive += vec3<f32>(1.05, 0.84, 0.42) * 0.26 * u.sunDir.w;
    }
  } else if (mat == 2) {
    // WARM VILLA PLASTER / TRAVERTINE (varied ivory, pearl, faint rose, faint aqua)
    let cell = floor(wp.xz * 0.045);
    let tintH = hash12(cell);
    var tint = vec3<f32>(0.92, 0.88, 0.80);
    if (tintH < 0.28) {
      tint = vec3<f32>(0.93, 0.84, 0.80);
    } else if (tintH < 0.52) {
      tint = vec3<f32>(0.84, 0.90, 0.87);
    }
    let grain = (noise2(wp.xz * 1.8 + wp.y * 1.8) - 0.5) * 0.07 * (1.0 - smoothstep(35.0, 190.0, dist));
    albedo = tint + grain;
    roughness = 0.56;
  } else if (mat == 3) {
    // CRAGGY DALMATIAN / LIGURIAN LIMESTONE MOUNTAINS & TERRACED COASTAL HILLS
    // Multi-octave rock crag normal detail (transforms smooth triangles into sharp layered limestone faces!)
    let f1 = 0.014;
    let f2 = 0.042;
    let r0 = fbm2(wp.xz * f1 + vec2<f32>(wp.y * 0.011, -wp.y * 0.009)) * 0.7 + fbm2(wp.xz * f2) * 0.3;
    let rx = fbm2((wp.xz + vec2<f32>(4.0, 0.0)) * f1 + vec2<f32>(wp.y * 0.011, -wp.y * 0.009)) * 0.7 + fbm2((wp.xz + vec2<f32>(4.0, 0.0)) * f2) * 0.3;
    let rz = fbm2((wp.xz + vec2<f32>(0.0, 4.0)) * f1 + vec2<f32>(wp.y * 0.011, -wp.y * 0.009)) * 0.7 + fbm2((wp.xz + vec2<f32>(0.0, 4.0)) * f2) * 0.3;
    let rockDetail = smoothstep(22.0, 110.0, wp.y) + smoothstep(0.14, 0.42, 1.0 - N.y);
    N = normalize(N + vec3<f32>((r0 - rx) * 3.4, 0.0, (r0 - rz) * 3.4) * clamp(rockDetail, 0.0, 1.0) * 0.78);

    let slope = clamp(1.0 - N.y, 0.0, 1.0);
    let nMacro = fbm2(wp.xz * 0.0040);
    let nMid = fbm2(wp.xz * 0.020 + vec2<f32>(3.1, -2.4));
    let nFine = fbm2(wp.xz * 0.065);

    // Pale weathered Dalmatian limestone cliffs (warm sunlit limestone cream-grey + sharp dark rock fractures)
    let crack = pow(1.0 - abs(noise2(wp.xz * 0.032 + wp.y * 0.018) * 2.0 - 1.0), 4.0);
    let cliffCol = mix(vec3<f32>(0.44, 0.43, 0.40), vec3<f32>(0.82, 0.78, 0.70), nMid * 0.55 + nFine * 0.45) * (1.0 - crack * 0.35);

    // Lush Mediterranean coastal pines, olive orchards & terraced contour fields
    let forestCol = mix(vec3<f32>(0.08, 0.18, 0.065), vec3<f32>(0.21, 0.29, 0.11), nMacro * 0.55 + nMid * 0.45);
    let onShelf = smoothstep(385.0, 450.0, rHoriz) * (1.0 - smoothstep(920.0, 1200.0, rHoriz)) * smoothstep(5.0, 12.0, wp.y);
    let tPhase = fract(wp.y * 0.36 + nMacro * 2.1);
    let terraceWall = smoothstep(0.11, 0.0, tPhase) * 0.78;
    let fieldTone = hash12(vec2<f32>(floor(wp.y * 0.36 + nMacro * 2.1), floor(atan2(wp.z, wp.x) * 8.0)));
    var terraceCol = mix(vec3<f32>(0.13, 0.24, 0.09), vec3<f32>(0.36, 0.40, 0.18), fieldTone);
    terraceCol = mix(terraceCol, vec3<f32>(0.78, 0.74, 0.64), terraceWall);
    var vegCol = mix(forestCol, terraceCol, onShelf * 0.85);

    // City garden lawns & worn warm travertine footpaths inside city rings
    let inCity = 1.0 - smoothstep(370.0, 415.0, rHoriz);
    let pathNoise = smoothstep(0.42, 0.62, nMid);
    let cityGround = mix(vec3<f32>(0.10, 0.22, 0.08), vec3<f32>(0.74, 0.70, 0.61), pathNoise);
    vegCol = mix(vegCol, cityGround, inCity);

    let rockMask = clamp(smoothstep(0.16, 0.40, slope) + smoothstep(145.0, 320.0, wp.y) * 0.90, 0.0, 1.0);
    albedo = mix(vegCol, cliffCol, rockMask);

    // Pale limestone coastal boulders & rocky turquoise seabed near sea level (P6!)
    let coastRock = smoothstep(6.0, -1.5, wp.y) * smoothstep(310.0, 420.0, rHoriz);
    albedo = mix(albedo, vec3<f32>(0.72, 0.68, 0.59) * (0.70 + 0.45 * nFine), coastRock * 0.88);
    let wetShore = smoothstep(1.3, -0.4, wp.y) * smoothstep(310.0, 420.0, rHoriz);
    albedo *= mix(1.0, 0.48, wetShore);
    roughness = mix(0.86, 0.20, wetShore);
    ao *= mix(1.0, 0.68 + 0.32 * nFine, rockMask * 0.65);
  } else if (mat == 4) {
    // LUMINOUS REFLECTIVE ARCHED CONSERVATORY WINDOW GLASS (sky Fresnel + warm interior depth, NEVER pitch-black holes!)
    let paneGrid = smoothstep(0.93, 1.0, max(abs(sin(wp.y * 4.5)), abs(sin((wp.x + wp.z) * 4.5))));
    albedo = mix(vec3<f32>(0.18, 0.30, 0.34), vec3<f32>(0.96, 0.80, 0.44), paneGrid * 0.72);
    roughness = mix(0.05, 0.24, paneGrid);
    metallic = mix(0.42, 0.88, paneGrid);
    // Warm sunlit conservatory stone & greenery glow visible through glass panes
    let interiorDepth = 0.5 + 0.5 * noise2(wp.xz * 0.75 + wp.y * 0.45);
    emissive = mix(vec3<f32>(0.10, 0.16, 0.16), vec3<f32>(0.24, 0.22, 0.15), interiorDepth) * (1.0 - paneGrid);
  } else if (mat == 5) {
    // HOVERING CRAFT SEAMLESS SILVER-WHITE ALLOY
    albedo = vec3<f32>(0.95, 0.97, 1.00);
    metallic = 0.88;
    roughness = 0.10;
    emissive = vec3<f32>(0.06, 0.08, 0.10);
  } else if (mat == 6) {
    // GNARLED MEDITERRANEAN OLIVE / CYPRESS BARK (warm silvery-brown textured wood, NEVER pitch-black sticks!)
    let barkRidge = sin((wp.x + wp.z) * 18.0 + noise2(vec2<f32>(wp.x * 4.0, wp.y * 2.5)) * 4.0) * 0.5 + 0.5;
    albedo = mix(vec3<f32>(0.24, 0.20, 0.16), vec3<f32>(0.42, 0.37, 0.30), barkRidge);
    roughness = 0.88;
  } else if (mat == 7) {
    // PALE LIMESTONE CANAL FLOOR (bright sunlit pale floor visible through crystal-clear turquoise water!)
    let slab = pavingGrid(wp.xz, fwXZ, dist);
    albedo = vec3<f32>(0.82, 0.80, 0.72) * (1.0 - slab * 1.4);
    roughness = 0.46;
  } else if (mat == 8) {
    // MOUNTAIN WATERFALL SOFT MISTY CASCADE (tapered soft frothy veil hugging cliff!)
    let edgeFade = smoothstep(0.0, 0.35, in.uv.x) * smoothstep(1.0, 0.65, in.uv.x);
    let flow = fbm2(vec2<f32>(in.uv.x * 6.0, in.uv.y * 5.0 - t * 2.4));
    let mist = smoothstep(0.25, 0.85, flow) * edgeFade;
    if (mist < 0.08) { discard; }
    albedo = vec3<f32>(0.92, 0.96, 1.0);
    roughness = 0.38;
    emissive = vec3<f32>(0.28, 0.34, 0.42) * mist;
  }

  roughness = sqrt(clamp(roughness * roughness + normalVar, 0.0025, 1.0));

  // Direct golden-hour sunlight + Cascaded Shadow Map
  let NoL = max(dot(N, L), 0.0);
  let NoV = max(dot(N, V), 0.001);
  let H = normalize(L + V);
  let NoH = max(dot(N, H), 0.0);
  let VoH = max(dot(V, H), 0.0);

  let shadow = sampleCSM(wp, N, camPos, u, shadowTex, shadowSamp);
  let f0 = mix(vec3<f32>(0.04), albedo, metallic);
  let alpha = roughness * roughness;
  let D = D_GGX(NoH, alpha);
  let Vis = V_SmithGGX(NoV, NoL, alpha);
  let F = F_Schlick(VoH, f0);
  let kD = (vec3<f32>(1.0) - F) * (1.0 - metallic);

  let directDiff = kD * albedo * INV_PI;
  let directSpec = D * Vis * F;
  let direct = (directDiff + directSpec) * u.sunColor.rgb * NoL * shadow;

  // Image-Based Lighting: cool azure-aqua open shadows contrasting richly with blazing golden sunlight!
  let R = reflect(-V, N);
  let mip = roughness * 5.0;
  let specIBL = textureSampleLevel(iblCube, iblSamp, R, mip).rgb;
  let diffIBL = textureSampleLevel(iblCube, iblSamp, N, 5.0).rgb;

  let skyHemisphere = mix(vec3<f32>(0.14, 0.28, 0.38), vec3<f32>(0.28, 0.44, 0.66), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
  let envDiff = diffIBL * 0.52 + skyHemisphere * 0.34;

  // Aqua water bounce on undersides & shadowed marble near canals
  let nearWater = smoothstep(20.0, 6.5, wp.y) * smoothstep(2.5, 6.5, wp.y);
  let underBounce = clamp(-N.y * 0.45 + 0.55, 0.0, 1.0) * nearWater;
  let aquaBounce = vec3<f32>(0.08, 0.32, 0.38) * underBounce * (1.0 - metallic) * albedo * 0.48;

  // SUBTLE dappled water caustics ONLY within 1.1m above waterline on quay walls (zero fake painted streaks!)
  var quayCaustic = vec3<f32>(0.0);
  if (mat == 0 && wp.y > 6.45 && wp.y < 7.65 && N.y < 0.35 && rHoriz > 120.0 && rHoriz < 430.0) {
    let cFade = smoothstep(7.65, 6.55, wp.y) * (1.0 - smoothstep(35.0, 110.0, dist));
    let cVal = waterCaustics(wp.xz * 1.4, t);
    quayCaustic = vec3<f32>(0.22, 0.68, 0.72) * cVal * cFade * 0.16 * (0.35 + 0.65 * shadow);
  }
  if (mat == 7) {
    let cVal = waterCaustics(wp.xz * 1.1, t);
    let boost = 1.0 + pulse * 1.3;
    quayCaustic = vec3<f32>(0.42, 0.92, 0.88) * cVal * boost * 0.90 * (0.35 + 0.65 * shadow);
  }

  // Grounding deep navy-teal crevice occlusion!
  let F_ibl = F_SchlickRoughness(NoV, f0, roughness);
  let kD_ibl = (vec3<f32>(1.0) - F_ibl) * (1.0 - metallic);
  let creviceTint = mix(vec3<f32>(0.24, 0.42, 0.58), vec3<f32>(1.0), ao);
  let indirect = (kD_ibl * albedo * envDiff + F_ibl * specIBL * 0.88) * (ao * ao * 0.45 + ao * 0.55) * creviceTint + aquaBounce;

  // Local crystal core spill on sanctuary podium stone only
  var crystalSpill = vec3<f32>(0.0);
  if (rHoriz < 86.0) {
    let dCrys = length(wp - vec3<f32>(0.0, 56.0, 0.0));
    let atten = 1.0 / (1.0 + dCrys * dCrys * 0.0020);
    crystalSpill = vec3<f32>(0.48, 0.66, 0.92) * albedo * (1.0 - metallic) * atten * 0.32 * u.sunDir.w;
  }

  var color = direct + indirect + quayCaustic + crystalSpill + emissive;
  color = applyAerialPerspective(color, wp, camPos, L);
  return vec4<f32>(color, 1.0);
}
`;
