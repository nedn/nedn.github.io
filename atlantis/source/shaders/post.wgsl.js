// Post-Processing Shaders:
//   1. MSAA 4x Depth Resolve (texture_depth_multisampled_2d -> r32float single-sampled depth)
//   2. Half-Res Screen-Space GTAO (Ground-Truth Ambient Occlusion for crisp dark contact shadows!)
//   3. Bilateral Depth-Aware GTAO Apply (multiplies indirect contact crevices before water/crystal or on final)
//   4. Low-Res Screen-Space God Rays (subtle golden shafts through trees, lotus petals & mountain ridges)
//   5. 5-Mip Energy-Conserving Bloom Chain (Karis downsample + tent upsample, zero sparkle stars!)
//   6. Final Composite: AgX Filmic Tone Mapping + Subtle Vignette + Interleaved Gradient Noise Dithering

import { COMMON_WGSL } from './common.wgsl.js';

export const DEPTH_RESOLVE_WGSL = /* wgsl */`
@group(0) @binding(0) var msaaDepth: texture_depth_multisampled_2d;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  return o;
}

@fragment
fn fsMain(@builtin(position) pos: vec4<f32>) -> @location(0) f32 {
  let coord = vec2<i32>(pos.xy);
  // In reversed-Z, max depth = closest surface sample
  let d0 = textureLoad(msaaDepth, coord, 0);
  let d1 = textureLoad(msaaDepth, coord, 1);
  let d2 = textureLoad(msaaDepth, coord, 2);
  let d3 = textureLoad(msaaDepth, coord, 3);
  return max(max(d0, d1), max(d2, d3));
}
`;

export const GTAO_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var depthTex: texture_2d<f32>;

fn loadDepthUV(uv: vec2<f32>) -> f32 {
  let dims = vec2<f32>(textureDimensions(depthTex));
  let c = clamp(vec2<i32>(uv * dims), vec2<i32>(0), vec2<i32>(dims) - vec2<i32>(1));
  return textureLoad(depthTex, c, 0).r;
}

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.uv = p[vid] * vec2<f32>(0.5, -0.5) + 0.5;
  return o;
}

fn reconstructViewPos(uv: vec2<f32>, depthRaw: f32) -> vec3<f32> {
  let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let wp = u.invViewProj * vec4<f32>(ndc, depthRaw, 1.0);
  let worldPos = wp.xyz / wp.w;
  return (u.view * vec4<f32>(worldPos, 1.0)).xyz;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) f32 {
  let dC = loadDepthUV(in.uv);
  if (dC <= 1e-5) { return 1.0; } // sky

  let pC = reconstructViewPos(in.uv, dC);
  let linZ = -pC.z;
  if (linZ > 900.0) { return 1.0; }

  // Reconstruct view-space normal from depth derivatives (closest neighbor finite diff)
  let px = u.resolution.zw * 2.0; // half-res texel step in full-res UV
  let dR = loadDepthUV(in.uv + vec2<f32>(px.x, 0.0));
  let dL = loadDepthUV(in.uv - vec2<f32>(px.x, 0.0));
  let dU = loadDepthUV(in.uv - vec2<f32>(0.0, px.y));
  let dD = loadDepthUV(in.uv + vec2<f32>(0.0, px.y));

  let pR = reconstructViewPos(in.uv + vec2<f32>(px.x, 0.0), dR);
  let pL = reconstructViewPos(in.uv - vec2<f32>(px.x, 0.0), dL);
  let pU = reconstructViewPos(in.uv - vec2<f32>(0.0, px.y), dU);
  let pD = reconstructViewPos(in.uv + vec2<f32>(0.0, px.y), dD);

  let dx = select(pC - pL, pR - pC, abs(pR.z - pC.z) < abs(pC.z - pL.z));
  let dy = select(pC - pU, pD - pC, abs(pD.z - pC.z) < abs(pC.z - pU.z));
  let N = normalize(cross(dy, dx));

  // World-space contact radius ~2.6m projected to screen UV
  let worldRadius = clamp(1.8 + linZ * 0.014, 1.8, 7.5);
  let screenRadius = clamp((worldRadius * u.proj[1][1]) / max(linZ, 0.5), 0.004, 0.055);
  let aspect = u.resolution.x * u.resolution.w;

  // Interleaved gradient noise angle rotation (stable, zero crawl!)
  let ign = fract(52.9829189 * fract(dot(in.pos.xy, vec2<f32>(0.06711056, 0.00583715))));
  let baseAngle = ign * PI;

  var occ = 0.0;
  let dirs = 4;
  let steps = 3;
  for (var d = 0; d < dirs; d++) {
    let ang = baseAngle + (f32(d) / f32(dirs)) * PI;
    let dir = vec2<f32>(cos(ang) / aspect, sin(ang));
    for (var s = 1; s <= steps; s++) {
      let rFrac = (f32(s) - 0.35) / f32(steps);
      for (var side = -1; side <= 1; side += 2) {
        let sUV = in.uv + dir * (screenRadius * rFrac * f32(side));
        if (sUV.x <= 0.002 || sUV.x >= 0.998 || sUV.y <= 0.002 || sUV.y >= 0.998) { continue; }
        let dS = loadDepthUV(sUV);
        if (dS <= 1e-5) { continue; }
        let pS = reconstructViewPos(sUV, dS);
        let v = pS - pC;
        let len = length(v);
        if (len > 0.05 && len < worldRadius * 1.45) {
          let cosH = dot(N, v / len);
          let rangeFalloff = 1.0 - smoothstep(worldRadius * 0.5, worldRadius * 1.45, len);
          occ += max(0.0, cosH - 0.14) * rangeFalloff;
        }
      }
    }
  }
  let ao = clamp(1.0 - (occ / f32(dirs * steps * 2)) * 1.55, 0.32, 1.0);
  let distFade = 1.0 - smoothstep(450.0, 900.0, linZ);
  return mix(1.0, ao, distFade);
}
`;

export const GODRAYS_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var depthTex: texture_2d<f32>;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.uv = p[vid] * vec2<f32>(0.5, -0.5) + 0.5;
  return o;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  // Project distant sun point into screen space
  let sunWorld = u.camPos.xyz + normalize(u.sunDir.xyz) * 4000.0;
  let sunClip = u.viewProj * vec4<f32>(sunWorld, 1.0);
  if (sunClip.w <= 0.0) { return vec4<f32>(0.0); } // sun behind camera

  let sunUV = vec2<f32>(sunClip.x / sunClip.w * 0.5 + 0.5, 0.5 - sunClip.y / sunClip.w * 0.5);
  let distSun = length(sunUV - vec2<f32>(0.5));
  let onScreenFade = 1.0 - smoothstep(0.65, 1.45, distSun);
  if (onScreenFade <= 0.001) { return vec4<f32>(0.0); }

  let dims = vec2<f32>(textureDimensions(depthTex));
  let maxC = vec2<i32>(dims) - vec2<i32>(1);
  let samples = 24;
  let delta = (sunUV - in.uv) / f32(samples) * 0.92;
  let ign = fract(52.9829189 * fract(dot(in.pos.xy, vec2<f32>(0.06711056, 0.00583715))));
  var curUV = in.uv + delta * ign;
  var acc = 0.0;
  var decay = 1.0;

  for (var i = 0; i < samples; i++) {
    if (curUV.x > 0.0 && curUV.x < 1.0 && curUV.y > 0.0 && curUV.y < 1.0) {
      let c = clamp(vec2<i32>(curUV * dims), vec2<i32>(0), maxC);
      let d = textureLoad(depthTex, c, 0).r;
      // Sky pixels (reversed-Z depth near 0) transmit golden sun shafts!
      let isSky = 1.0 - smoothstep(0.0, 0.00018, d);
      acc += isSky * decay;
    }
    curUV += delta;
    decay *= 0.935;
  }

  let radial = exp(-length((in.uv - sunUV) * vec2<f32>(1.6, 1.0)) * 2.1);
  let shaft = (acc / f32(samples)) * radial * onScreenFade;
  return vec4<f32>(vec3<f32>(1.15, 0.90, 0.58) * shaft * 0.30, 1.0);
}
`;

export const BLOOM_DOWNSAMPLE_WGSL = /* wgsl */`
struct BloomParams {
  texelSize: vec2<f32>,
  threshold: f32,
  isFirst: f32,
};

@group(0) @binding(0) var<uniform> bp: BloomParams;
@group(0) @binding(1) var srcTex: texture_2d<f32>;
@group(0) @binding(2) var linSamp: sampler;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.uv = p[vid] * vec2<f32>(0.5, -0.5) + 0.5;
  return o;
}

fn softThresh(c: vec3<f32>, th: f32) -> vec3<f32> {
  let br = max(c.r, max(c.g, c.b));
  let knee = 0.55;
  let soft = clamp(br - th + knee, 0.0, 2.0 * knee);
  let contrib = max(br - th, (soft * soft) / (4.0 * knee + 1e-5)) / max(br, 1e-5);
  return c * contrib;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  let d = bp.texelSize;
  let c0 = textureSampleLevel(srcTex, linSamp, in.uv, 0.0).rgb;
  let c1 = textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(-d.x, -d.y), 0.0).rgb;
  let c2 = textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>( d.x, -d.y), 0.0).rgb;
  let c3 = textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(-d.x,  d.y), 0.0).rgb;
  let c4 = textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>( d.x,  d.y), 0.0).rgb;
  var col = c0 * 0.5 + (c1 + c2 + c3 + c4) * 0.125;
  if (bp.isFirst > 0.5) {
    // Karis anti-firefly clamp + smooth bloom threshold (restrained bloom, zero sparkles!)
    col = min(col, vec3<f32>(12.0));
    col = softThresh(col, bp.threshold);
  }
  return vec4<f32>(col, 1.0);
}
`;

export const BLOOM_UPSAMPLE_WGSL = /* wgsl */`
struct BloomParams {
  texelSize: vec2<f32>,
  threshold: f32,
  isFirst: f32,
};

@group(0) @binding(0) var<uniform> bp: BloomParams;
@group(0) @binding(1) var srcTex: texture_2d<f32>;
@group(0) @binding(2) var linSamp: sampler;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.uv = p[vid] * vec2<f32>(0.5, -0.5) + 0.5;
  return o;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  let d = bp.texelSize * 1.4;
  var acc = textureSampleLevel(srcTex, linSamp, in.uv, 0.0).rgb * 4.0;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(-d.x, 0.0), 0.0).rgb * 2.0;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>( d.x, 0.0), 0.0).rgb * 2.0;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(0.0, -d.y), 0.0).rgb * 2.0;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(0.0,  d.y), 0.0).rgb * 2.0;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(-d.x, -d.y), 0.0).rgb;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>( d.x, -d.y), 0.0).rgb;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>(-d.x,  d.y), 0.0).rgb;
  acc += textureSampleLevel(srcTex, linSamp, in.uv + vec2<f32>( d.x,  d.y), 0.0).rgb;
  return vec4<f32>(acc / 16.0, 1.0);
}
`;

export const COMPOSITE_WGSL = /* wgsl */`
${COMMON_WGSL}

@group(0) @binding(0) var<uniform> u: FrameUniforms;
@group(0) @binding(1) var hdrSceneTex: texture_2d<f32>;
@group(0) @binding(2) var aoTex: texture_2d<f32>;
@group(0) @binding(3) var bloomTex: texture_2d<f32>;
@group(0) @binding(4) var godRayTex: texture_2d<f32>;
@group(0) @binding(5) var depthTex: texture_2d<f32>;
@group(0) @binding(6) var linSamp: sampler;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VSOut {
  let p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o: VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.uv = p[vid] * vec2<f32>(0.5, -0.5) + 0.5;
  return o;
}

@fragment
fn fsMain(in: VSOut) -> @location(0) vec4<f32> {
  var hdr = textureSampleLevel(hdrSceneTex, linSamp, in.uv, 0.0).rgb;
  let dDims = vec2<i32>(textureDimensions(depthTex));
  let dCoord = clamp(vec2<i32>(in.pos.xy), vec2<i32>(0), dDims - vec2<i32>(1));
  let depth = textureLoad(depthTex, dCoord, 0).r;

  // Apply bilateral-smoothed GTAO contact shadows ONLY in tight crevices (keeps open sunlit/shadowed stone luminous!)
  if (depth > 1e-5) {
    let px = u.resolution.zw * 2.0;
    let ao0 = textureSampleLevel(aoTex, linSamp, in.uv, 0.0).r;
    let ao1 = textureSampleLevel(aoTex, linSamp, in.uv + vec2<f32>( px.x,  px.y), 0.0).r;
    let ao2 = textureSampleLevel(aoTex, linSamp, in.uv + vec2<f32>(-px.x,  px.y), 0.0).r;
    let ao3 = textureSampleLevel(aoTex, linSamp, in.uv + vec2<f32>( px.x, -px.y), 0.0).r;
    let ao4 = textureSampleLevel(aoTex, linSamp, in.uv + vec2<f32>(-px.x, -px.y), 0.0).r;
    let ao = ao0 * 0.4 + (ao1 + ao2 + ao3 + ao4) * 0.15;
    let aoTint = mix(vec3<f32>(0.54, 0.70, 0.85), vec3<f32>(1.0), ao);
    hdr *= aoTint * mix(0.50, 1.0, ao);
  }

  // Add subtle golden god rays + restrained energy-conserving bloom (never blanket glow!)
  let rays = textureSampleLevel(godRayTex, linSamp, in.uv, 0.0).rgb;
  let bloom = textureSampleLevel(bloomTex, linSamp, in.uv, 0.0).rgb;
  hdr += rays * 0.85 + bloom * 0.055;

  // Fixed calibrated exposure + ACES Filmic tone mapping
  hdr *= u.sunColor.w;
  var mapped = acesToneMap(hdr);

  // Subtle natural lens vignette
  let vCoord = in.uv * 2.0 - 1.0;
  let vig = 1.0 - dot(vCoord, vCoord) * 0.065;
  mapped *= clamp(vig, 0.86, 1.0);

  // sRGB conversion + triangular-PDF Interleaved Gradient Noise dithering (eliminates 8-bit sky banding!)
  var srgb = linearToSRGB(mapped);
  let n1 = fract(52.9829189 * fract(dot(in.pos.xy, vec2<f32>(0.06711056, 0.00583715))));
  let n2 = fract(52.9829189 * fract(dot(in.pos.xy + vec2<f32>(17.0, 29.0), vec2<f32>(0.06711056, 0.00583715))));
  let dither = (n1 + n2 - 1.0) / 255.0;
  srgb = clamp(srgb + vec3<f32>(dither), vec3<f32>(0.0), vec3<f32>(1.0));

  return vec4<f32>(srgb, 1.0);
}
`;
