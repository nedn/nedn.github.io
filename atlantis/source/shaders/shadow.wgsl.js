// Depth-only shadow caster shader for Cascaded Shadow Maps (cached static pass!).

export const SHADOW_WGSL = /* wgsl */`
struct ShadowUniforms {
  lightViewProj: mat4x4<f32>,
};
@group(0) @binding(0) var<uniform> su: ShadowUniforms;

struct VSIn {
  @location(0) pos: vec3<f32>,
};

@vertex
fn vsMain(in: VSIn) -> @builtin(position) vec4<f32> {
  return su.lightViewProj * vec4<f32>(in.pos, 1.0);
}
`;
