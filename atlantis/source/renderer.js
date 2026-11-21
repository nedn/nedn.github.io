// WebGPU Renderer for Atlantis — Zero per-frame JS allocations, 4x MSAA HDR pipeline,
// precomputed Sky LUT & IBL cubemap, cached 3-cascade Shadow Map, half-res Planar Reflections,
// GTAO, Screen-Space God Rays, 5-Mip Bloom, AgX Filmic Tone Mapping, and GPU Timestamp Queries.

import { CANAL_Y, SUN_DIR } from './config.js';
import { VERTEX_STRIDE } from './geometry.js';
import { mat4Invert, mat4LookAt, mat4Mul, mat4OrthoZO, mat4PerspectiveReversedZ } from './math.js';
import { IBL_PREFILTER_COMPUTE_WGSL, SKY_LUT_COMPUTE_WGSL, SKY_PASS_WGSL } from './shaders/sky.wgsl.js';
import { SHADOW_WGSL } from './shaders/shadow.wgsl.js';
import { OPAQUE_WGSL } from './shaders/opaque.wgsl.js';
import { FOLIAGE_WGSL } from './shaders/foliage.wgsl.js';
import { WATER_WGSL } from './shaders/water.wgsl.js';
import { CRYSTAL_WGSL } from './shaders/crystal.wgsl.js';
import {
  BLOOM_DOWNSAMPLE_WGSL, BLOOM_UPSAMPLE_WGSL, COMPOSITE_WGSL,
  DEPTH_RESOLVE_WGSL, GODRAYS_WGSL, GTAO_WGSL,
} from './shaders/post.wgsl.js';

// FrameUniforms layout size = 8 mat4 (512 bytes) + 6 vec4 (96 bytes) = 608 bytes (152 floats)
const FRAME_UNIFORM_FLOATS = 152;
const FRAME_UNIFORM_BYTES = FRAME_UNIFORM_FLOATS * 4;

// Builds a 3D double-crossed curved botanical sprig quad mesh (2 intersecting curved quads = 4 triangles -> 3D volume from any angle!)
function createLeafSprigGeometry() {
  const verts = new Float32Array([
    // Quad A (XY plane, slight arch)
    -0.5, -0.5,  0.04,   0, 0.3, 0.95,   0, 1,
     0.5, -0.5,  0.04,   0, 0.3, 0.95,   1, 1,
     0.5,  0.5, -0.04,   0, 0.4, 0.92,   1, 0,
    -0.5,  0.5, -0.04,   0, 0.4, 0.92,   0, 0,
    // Quad B (ZY plane, rotated 90 deg)
     0.04, -0.5, -0.5,   0.95, 0.3, 0,   0, 1,
     0.04, -0.5,  0.5,   0.95, 0.3, 0,   1, 1,
    -0.04,  0.5,  0.5,   0.92, 0.4, 0,   1, 0,
    -0.04,  0.5, -0.5,   0.92, 0.4, 0,   0, 0,
    // Quad C (horizontal cap card angled 35 deg for aerial/top-down canopy fullness!)
    -0.48,  0.12, -0.42,  0, 0.96, 0.25,  0, 1,
     0.48,  0.12, -0.42,  0, 0.96, 0.25,  1, 1,
     0.48,  0.22,  0.42,  0, 0.96, 0.25,  1, 0,
    -0.48,  0.22,  0.42,  0, 0.96, 0.25,  0, 0,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
  ]);
  return { verts, indices, indexCount: indices.length };
}

export class AtlantisRenderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.world = world;
    this.width = 1;
    this.height = 1;

    // Preallocated scratch math & uniform typed arrays (ZERO per-frame JS allocations!)
    this.uMain = new Float32Array(FRAME_UNIFORM_FLOATS);
    this.uRefl = new Float32Array(FRAME_UNIFORM_FLOATS);
    this.matView = new Float32Array(16);
    this.matProj = new Float32Array(16);
    this.matVP = new Float32Array(16);
    this.matInvVP = new Float32Array(16);
    this.matReflView = new Float32Array(16);
    this.matReflVP = new Float32Array(16);
    this.matReflInvVP = new Float32Array(16);
    this.csmMats = [new Float32Array(16), new Float32Array(16), new Float32Array(16)];
    this.upVec = new Float32Array([0, 1, 0]);
    this.reflEye = new Float32Array(3);
    this.reflTarget = new Float32Array(3);

    // GPU timing stats
    this.hasTimestamps = false;
    this.gpuPassMs = { planar: 0, opaque: 0, water: 0, crystal: 0, post: 0, total: 0 };
    this.readbackBusy = false;
    this.adapterInfo = {};
  }

  async init() {
    if (!navigator.gpu) throw new Error('WebGPU is not supported in this browser.');
    let adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) adapter = await navigator.gpu.requestAdapter({ forceFallbackAdapter: true });
    if (!adapter) throw new Error('Failed to acquire a WebGPU adapter.');

    this.adapterInfo = {
      vendor: adapter.info?.vendor || 'unknown',
      architecture: adapter.info?.architecture || 'unknown',
      device: adapter.info?.device || '',
      description: adapter.info?.description || '',
      isFallback: !!adapter.isFallbackAdapter,
    };

    const requiredFeatures = [];
    if (adapter.features.has('timestamp-query')) {
      requiredFeatures.push('timestamp-query');
      this.hasTimestamps = true;
    }

    this.device = await adapter.requestDevice({ requiredFeatures });
    this.device.addEventListener('uncapturederror', (e) => {
      console.error('WebGPU uncaptured error:', e.error?.message || e.error);
    });
    this.device.lost.then(info => {
      console.error('WebGPU device lost:', info.message);
    });

    this.context = this.canvas.getContext('webgpu');
    this.swapFormat = navigator.gpu.getPreferredCanvasFormat();

    this.createSamplers();
    this.createUniformBuffers();
    this.uploadWorldGeometry();
    this.createShadowResources();
    this.createSkyAndIblResources();
    this.createPipelines();
    this.createTimestampResources();

    // Compute fixed-time-of-day LUTs, IBL cubemap & cached static Cascaded Shadow Map ONCE at load!
    this.precomputeSkyAndIBL();
    this.bakeStaticShadows();

    this.resize(this.canvas.width || 1280, this.canvas.height || 720);
  }

  createSamplers() {
    this.linSamp = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    this.nearestSamp = this.device.createSampler({
      magFilter: 'nearest', minFilter: 'nearest', mipmapFilter: 'nearest',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    this.shadowSamp = this.device.createSampler({
      compare: 'less-equal', magFilter: 'linear', minFilter: 'linear',
    });
  }

  createUniformBuffers() {
    const dev = this.device;
    this.mainUBuf = dev.createBuffer({ size: FRAME_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.reflUBuf = dev.createBuffer({ size: FRAME_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    // Static water/crystal mode uniform buffers
    const mkMode = (m) => {
      const b = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(b, 0, new Uint32Array([m, 0, 0, 0]));
      return b;
    };
    this.waterModeBufs = [mkMode(0), mkMode(1), mkMode(2)];
    this.crystalModeBufs = [mkMode(0), mkMode(1), mkMode(2)];
  }

  uploadMesh(mesh) {
    const dev = this.device;
    const vb = dev.createBuffer({
      size: Math.max(16, mesh.vertices.byteLength),
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    dev.queue.writeBuffer(vb, 0, mesh.vertices);

    const ib = dev.createBuffer({
      size: Math.max(16, mesh.indices.byteLength),
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    dev.queue.writeBuffer(ib, 0, mesh.indices);
    return { vb, ib, indexCount: mesh.indexCount, vertexCount: mesh.vertexCount };
  }

  uploadWorldGeometry() {
    const w = this.world;
    this.mOpaque = this.uploadMesh(w.opaque);
    this.mCrystal = this.uploadMesh(w.crystal);
    this.mGlass = this.uploadMesh(w.glass);
    this.mWaterTurq = this.uploadMesh(w.waterTurq);
    this.mWaterIndigo = this.uploadMesh(w.waterIndigo);
    this.mWaterSea = this.uploadMesh(w.waterSea);
    this.mBeam = this.uploadMesh(w.beam);
    this.mCraft = this.uploadMesh(w.craftMesh);

    const dev = this.device;
    this.craftPathBuf = dev.createBuffer({
      size: Math.max(32, w.craftPaths.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    dev.queue.writeBuffer(this.craftPathBuf, 0, w.craftPaths);
    this.craftCount = w.craftCount;

    // Foliage instanced sprig card mesh + GPU instance buffer
    const sprig = createLeafSprigGeometry();
    this.sprigVB = dev.createBuffer({ size: sprig.verts.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(this.sprigVB, 0, sprig.verts);
    this.sprigIB = dev.createBuffer({ size: sprig.indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(this.sprigIB, 0, sprig.indices);
    this.sprigIndexCount = sprig.indexCount;

    this.foliageBuf = dev.createBuffer({
      size: Math.max(32, w.foliageData.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    dev.queue.writeBuffer(this.foliageBuf, 0, w.foliageData);
    this.foliageCount = w.foliageCount;
  }

  createShadowResources() {
    const dev = this.device;
    this.shadowTex = dev.createTexture({
      size: [2048, 2048, 3],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.shadowArrayView = this.shadowTex.createView({ dimension: '2d-array' });
    this.shadowLayerViews = [0, 1, 2].map(i => this.shadowTex.createView({
      dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1,
    }));
    this.shadowUBufs = [0, 1, 2].map(() => dev.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
  }

  createSkyAndIblResources() {
    const dev = this.device;
    this.skyLutTex = dev.createTexture({
      size: [256, 128, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.skyLutView = this.skyLutTex.createView();

    // 6-mip specular IBL cubemap (64x64 down to 2x2)
    this.iblMipCount = 6;
    this.iblCubeTex = dev.createTexture({
      size: [64, 64, 6],
      mipLevelCount: this.iblMipCount,
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.iblCubeView = this.iblCubeTex.createView({ dimension: 'cube' });
  }

  createTimestampResources() {
    if (!this.hasTimestamps) return;
    const dev = this.device;
    // 10 timestamps = 5 passes (begin, end)
    this.tsCount = 10;
    this.tsQuerySet = dev.createQuerySet({ type: 'timestamp', count: this.tsCount });
    this.tsResolveBuf = dev.createBuffer({ size: this.tsCount * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.tsReadBuf = dev.createBuffer({ size: this.tsCount * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  createPipelines() {
    const dev = this.device;

    const stdVertexLayout = [{
      arrayStride: VERTEX_STRIDE,
      attributes: [
        { shaderLocation: 0, offset: 0,  format: 'float32x3' }, // pos
        { shaderLocation: 1, offset: 12, format: 'float32x3' }, // normal
        { shaderLocation: 2, offset: 24, format: 'float32x2' }, // uv
        { shaderLocation: 3, offset: 32, format: 'float32' },   // ao
        { shaderLocation: 4, offset: 36, format: 'float32' },   // matId
      ],
    }];

    const shadowVertexLayout = [{
      arrayStride: VERTEX_STRIDE,
      attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }],
    }];

    const foliageVertexLayout = [{
      arrayStride: 8 * 4,
      attributes: [
        { shaderLocation: 0, offset: 0,  format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
      ],
    }];

    // Shared group 0 layout for Opaque & Foliage (FrameUniforms + ShadowMap + IBL Cube)
    this.sceneBGL = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: 'cube' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });

    this.storageOnlyBGL = dev.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }],
    });

    // 1. Sky LUT & IBL Prefilter Compute Pipelines
    this.skyLutPipe = dev.createComputePipeline({
      layout: 'auto',
      compute: { module: dev.createShaderModule({ code: SKY_LUT_COMPUTE_WGSL }), entryPoint: 'csMain' },
    });
    this.iblPrefilterPipe = dev.createComputePipeline({
      layout: 'auto',
      compute: { module: dev.createShaderModule({ code: IBL_PREFILTER_COMPUTE_WGSL }), entryPoint: 'csMain' },
    });

    // 2. Shadow Pipeline (standard depth 0..1 less)
    this.shadowPipe = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: SHADOW_WGSL }), entryPoint: 'vsMain', buffers: shadowVertexLayout },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });

    // 3. Main Opaque, Craft, Foliage, Sky Pipelines (4x MSAA + 1x Planar Reflection variants!)
    const opaqueMod = dev.createShaderModule({ code: OPAQUE_WGSL });
    const foliageMod = dev.createShaderModule({ code: FOLIAGE_WGSL });
    const skyMod = dev.createShaderModule({ code: SKY_PASS_WGSL });

    const opaqueLayout = dev.createPipelineLayout({ bindGroupLayouts: [this.sceneBGL] });
    const instancedLayout = dev.createPipelineLayout({ bindGroupLayouts: [this.sceneBGL, this.storageOnlyBGL] });

    const mkOpaque = (samples, entry = 'vsMain', layout = opaqueLayout) => dev.createRenderPipeline({
      layout,
      vertex: { module: opaqueMod, entryPoint: entry, buffers: stdVertexLayout },
      fragment: { module: opaqueMod, entryPoint: 'fsMain', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater-equal' },
      multisample: { count: samples },
    });
    this.opaquePipe = mkOpaque(4, 'vsMain', opaqueLayout);
    this.opaqueReflPipe = mkOpaque(1, 'vsMain', opaqueLayout);
    this.craftPipe = mkOpaque(4, 'vsCraft', instancedLayout);
    this.craftReflPipe = mkOpaque(1, 'vsCraft', instancedLayout);

    const mkFoliage = (samples) => dev.createRenderPipeline({
      layout: instancedLayout,
      vertex: { module: foliageMod, entryPoint: 'vsMain', buffers: foliageVertexLayout },
      fragment: { module: foliageMod, entryPoint: 'fsMain', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater-equal' },
      multisample: { count: samples },
    });
    this.foliagePipe = mkFoliage(4);
    this.foliageReflPipe = mkFoliage(1);

    const mkSky = (samples) => dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: skyMod, entryPoint: 'vsMain' },
      fragment: { module: skyMod, entryPoint: 'fsMain', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'equal' },
      multisample: { count: samples },
    });
    this.skyPipe = mkSky(4);
    this.skyReflPipe = mkSky(1);

    // 4. Water Pipeline (4x MSAA)
    const waterMod = dev.createShaderModule({ code: WATER_WGSL });
    this.waterTexBGL = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 4, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.waterPipe = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [this.sceneBGL, this.waterTexBGL] }),
      vertex: { module: waterMod, entryPoint: 'vsMain', buffers: stdVertexLayout },
      fragment: { module: waterMod, entryPoint: 'fsMain', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater-equal' },
      multisample: { count: 4 },
    });

    // 5. Crystal, Glass & Beam Pipelines (4x MSAA + 1x Planar Reflection!)
    const crystalMod = dev.createShaderModule({ code: CRYSTAL_WGSL });
    this.crystalBGL = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: 'cube' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    const mkCrystal = (samples, additive = false) => dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [this.crystalBGL] }),
      vertex: { module: crystalMod, entryPoint: 'vsMain', buffers: stdVertexLayout },
      fragment: {
        module: crystalMod, entryPoint: 'fsMain',
        targets: [{
          format: 'rgba16float',
          blend: additive ? {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          } : undefined,
        }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: !additive, depthCompare: 'greater-equal' },
      multisample: { count: samples },
    });
    this.crystalPipe = mkCrystal(4, false);
    this.crystalReflPipe = mkCrystal(1, false);
    this.beamPipe = mkCrystal(4, true);

    // 6. Post-Processing Pipelines
    this.depthResolvePipe = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: DEPTH_RESOLVE_WGSL }), entryPoint: 'vsMain' },
      fragment: { module: dev.createShaderModule({ code: DEPTH_RESOLVE_WGSL }), entryPoint: 'fsMain', targets: [{ format: 'r32float' }] },
      primitive: { topology: 'triangle-list' },
    });

    const depthPostBGL = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.depthPostBGL = depthPostBGL;

    this.gtaoPipe = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [depthPostBGL] }),
      vertex: { module: dev.createShaderModule({ code: GTAO_WGSL }), entryPoint: 'vsMain' },
      fragment: { module: dev.createShaderModule({ code: GTAO_WGSL }), entryPoint: 'fsMain', targets: [{ format: 'r16float' }] },
      primitive: { topology: 'triangle-list' },
    });

    this.godRaysPipe = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [depthPostBGL] }),
      vertex: { module: dev.createShaderModule({ code: GODRAYS_WGSL }), entryPoint: 'vsMain' },
      fragment: { module: dev.createShaderModule({ code: GODRAYS_WGSL }), entryPoint: 'fsMain', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });

    this.bloomDownPipe = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: BLOOM_DOWNSAMPLE_WGSL }), entryPoint: 'vsMain' },
      fragment: { module: dev.createShaderModule({ code: BLOOM_DOWNSAMPLE_WGSL }), entryPoint: 'fsMain', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });

    this.bloomUpPipe = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: BLOOM_UPSAMPLE_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: BLOOM_UPSAMPLE_WGSL }), entryPoint: 'fsMain',
        targets: [{
          format: 'rgba16float',
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
    });

    this.compositeBGL = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });

    this.compositePipe = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [this.compositeBGL] }),
      vertex: { module: dev.createShaderModule({ code: COMPOSITE_WGSL }), entryPoint: 'vsMain' },
      fragment: { module: dev.createShaderModule({ code: COMPOSITE_WGSL }), entryPoint: 'fsMain', targets: [{ format: this.swapFormat }] },
      primitive: { topology: 'triangle-list' },
    });

    // Static bind groups (independent of screen size)
    this.mainSceneBG = dev.createBindGroup({
      layout: this.sceneBGL,
      entries: [
        { binding: 0, resource: { buffer: this.mainUBuf } },
        { binding: 1, resource: this.shadowArrayView },
        { binding: 2, resource: this.shadowSamp },
        { binding: 3, resource: this.iblCubeView },
        { binding: 4, resource: this.linSamp },
      ],
    });
    this.reflSceneBG = dev.createBindGroup({
      layout: this.sceneBGL,
      entries: [
        { binding: 0, resource: { buffer: this.reflUBuf } },
        { binding: 1, resource: this.shadowArrayView },
        { binding: 2, resource: this.shadowSamp },
        { binding: 3, resource: this.iblCubeView },
        { binding: 4, resource: this.linSamp },
      ],
    });
    this.foliageBG = dev.createBindGroup({
      layout: this.storageOnlyBGL,
      entries: [{ binding: 0, resource: { buffer: this.foliageBuf } }],
    });
    this.craftBG = dev.createBindGroup({
      layout: this.storageOnlyBGL,
      entries: [{ binding: 0, resource: { buffer: this.craftPathBuf } }],
    });
    this.skyMainBG = dev.createBindGroup({
      layout: this.skyPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.mainUBuf } },
        { binding: 1, resource: this.skyLutView },
        { binding: 2, resource: this.linSamp },
      ],
    });
    this.skyReflBG = dev.createBindGroup({
      layout: this.skyReflPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.reflUBuf } },
        { binding: 1, resource: this.skyLutView },
        { binding: 2, resource: this.linSamp },
      ],
    });
  }

  precomputeSkyAndIBL() {
    const dev = this.device;
    // Write sunDir into mainUBuf first so sky LUT uses exact sun vector
    this.uMain.fill(0);
    this.uMain[132] = SUN_DIR[0];
    this.uMain[133] = SUN_DIR[1];
    this.uMain[134] = SUN_DIR[2];
    this.uMain[135] = 1.0;
    dev.queue.writeBuffer(this.mainUBuf, 0, this.uMain);

    const enc = dev.createCommandEncoder();
    // 1. Sky-View LUT (256x128)
    const skyBG = dev.createBindGroup({
      layout: this.skyLutPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.mainUBuf } },
        { binding: 1, resource: this.skyLutView },
      ],
    });
    const cp1 = enc.beginComputePass();
    cp1.setPipeline(this.skyLutPipe);
    cp1.setBindGroup(0, skyBG);
    cp1.dispatchWorkgroups(256 / 8, 128 / 8, 1);
    cp1.end();

    // 2. Prefiltered Specular IBL Cubemap (6 mips: 64 -> 2)
    for (let mip = 0; mip < this.iblMipCount; mip++) {
      const size = Math.max(2, 64 >> mip);
      const rough = mip / (this.iblMipCount - 1);
      const pBuf = dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(pBuf, 0, new Float32Array([SUN_DIR[0], SUN_DIR[1], SUN_DIR[2], 0, rough, size, 0, 0]));
      const outView = this.iblCubeTex.createView({
        dimension: '2d-array', baseMipLevel: mip, mipLevelCount: 1, baseArrayLayer: 0, arrayLayerCount: 6,
      });
      const iblBG = dev.createBindGroup({
        layout: this.iblPrefilterPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: pBuf } },
          { binding: 1, resource: this.skyLutView },
          { binding: 2, resource: this.linSamp },
          { binding: 3, resource: outView },
        ],
      });
      const cp = enc.beginComputePass();
      cp.setPipeline(this.iblPrefilterPipe);
      cp.setBindGroup(0, iblBG);
      cp.dispatchWorkgroups(Math.ceil(size / 8), Math.ceil(size / 8), 6);
      cp.end();
    }
    dev.queue.submit([enc.finish()]);
  }

  bakeStaticShadows() {
    // Fixed sun & static world => bake 3-cascade world-centered shadow maps ONCE at load!
    // Cascade 0: r=220m (Sanctuary + Civic Ring hero crisp shadows)
    // Cascade 1: r=580m (Garden Quarter + Harbour + West Quay)
    // Cascade 2: r=1750m (Outer shelf + Limestone Mountains!)
    const radii = [220, 580, 1750];
    const lightEye = new Float32Array([SUN_DIR[0] * 1800, SUN_DIR[1] * 1800, SUN_DIR[2] * 1800]);
    const center = new Float32Array([0, 20, 0]);
    const lightView = new Float32Array(16);
    const lightProj = new Float32Array(16);
    mat4LookAt(lightView, lightEye, center, this.upVec);

    const enc = this.device.createCommandEncoder();
    for (let i = 0; i < 3; i++) {
      const r = radii[i];
      // Texel-snap orthographic bounds for rock-solid shadow stability
      const texel = (2 * r) / 2048;
      const snapped = Math.round(r / texel) * texel;
      mat4OrthoZO(lightProj, -snapped, snapped, -snapped, snapped, 50.0, 3800.0);
      mat4Mul(this.csmMats[i], lightProj, lightView);
      this.device.queue.writeBuffer(this.shadowUBufs[i], 0, this.csmMats[i]);

      const bg = this.device.createBindGroup({
        layout: this.shadowPipe.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: this.shadowUBufs[i] } }],
      });
      const rp = enc.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: {
          view: this.shadowLayerViews[i],
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      rp.setPipeline(this.shadowPipe);
      rp.setBindGroup(0, bg);
      rp.setVertexBuffer(0, this.mOpaque.vb);
      rp.setIndexBuffer(this.mOpaque.ib, 'uint32');
      rp.drawIndexed(this.mOpaque.indexCount);
      // Crystal & glass domes cast soft realistic structure shadows too
      rp.setVertexBuffer(0, this.mCrystal.vb);
      rp.setIndexBuffer(this.mCrystal.ib, 'uint32');
      rp.drawIndexed(this.mCrystal.indexCount);
      rp.end();
    }
    this.device.queue.submit([enc.finish()]);
  }

  resize(width, height) {
    width = Math.max(64, Math.floor(width));
    height = Math.max(64, Math.floor(height));
    if (this.width === width && this.height === height && this.hdrMsaaTex) return;
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;

    this.context.configure({
      device: this.device,
      format: this.swapFormat,
      alphaMode: 'opaque',
    });

    // Destroy old screen-size textures cleanly
    const oldTex = [
      this.hdrMsaaTex, this.hdrResolvedTex, this.sceneCopyTex,
      this.depthMsaaTex, this.depthSingleTex,
      this.planarReflTex, this.planarDepthTex,
      this.aoTex, this.godRayTex,
      ...(this.bloomTexs || []),
    ];
    for (const t of oldTex) if (t) t.destroy();

    const dev = this.device;
    const hw = Math.max(32, width >> 1);
    const hh = Math.max(32, height >> 1);
    const rw = Math.max(64, Math.floor(width * 0.75));
    const rh = Math.max(64, Math.floor(height * 0.75));
    const qw = Math.max(16, width >> 2);
    const qh = Math.max(16, height >> 2);

    this.hdrMsaaTex = dev.createTexture({
      size: [width, height], sampleCount: 4, format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.hdrMsaaView = this.hdrMsaaTex.createView();

    this.hdrResolvedTex = dev.createTexture({
      size: [width, height], format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.hdrResolvedView = this.hdrResolvedTex.createView();

    this.sceneCopyTex = dev.createTexture({
      size: [width, height], format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.sceneCopyView = this.sceneCopyTex.createView();

    this.depthMsaaTex = dev.createTexture({
      size: [width, height], sampleCount: 4, format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.depthMsaaView = this.depthMsaaTex.createView();

    this.depthSingleTex = dev.createTexture({
      size: [width, height], format: 'r32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.depthSingleView = this.depthSingleTex.createView();

    // 75%-res planar reflection target (crisp, silky, non-pixelated canal & harbour mirrors!)
    this.planarReflTex = dev.createTexture({
      size: [rw, rh], format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.planarReflView = this.planarReflTex.createView();
    this.planarDepthTex = dev.createTexture({
      size: [rw, rh], format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.planarDepthView = this.planarDepthTex.createView();
    this.reflW = rw;
    this.reflH = rh;

    // Half-res GTAO & Quarter-res God Rays
    this.aoTex = dev.createTexture({
      size: [hw, hh], format: 'r16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.aoView = this.aoTex.createView();

    this.godRayTex = dev.createTexture({
      size: [qw, qh], format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.godRayView = this.godRayTex.createView();

    // 5-Mip Energy-Conserving Bloom Chain
    this.bloomTexs = [];
    this.bloomViews = [];
    this.bloomDims = [];
    let bw = hw, bh = hh;
    for (let i = 0; i < 5; i++) {
      const tex = dev.createTexture({
        size: [bw, bh], format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.bloomTexs.push(tex);
      this.bloomViews.push(tex.createView());
      this.bloomDims.push([bw, bh]);
      bw = Math.max(8, bw >> 1);
      bh = Math.max(8, bh >> 1);
    }

    // Preallocate all screen-size-dependent bind groups ONCE on resize (zero per-frame allocs!)
    this.rebuildScreenBindGroups();
  }

  rebuildScreenBindGroups() {
    const dev = this.device;

    this.waterBGs = [0, 1, 2].map(m => dev.createBindGroup({
      layout: this.waterTexBGL,
      entries: [
        { binding: 0, resource: this.sceneCopyView },
        { binding: 1, resource: this.depthSingleView },
        { binding: 2, resource: this.planarReflView },
        { binding: 3, resource: this.linSamp },
        { binding: 4, resource: { buffer: this.waterModeBufs[m] } },
      ],
    }));

    this.crystalBGs = [0, 1, 2].map(m => dev.createBindGroup({
      layout: this.crystalBGL,
      entries: [
        { binding: 0, resource: { buffer: this.mainUBuf } },
        { binding: 1, resource: this.iblCubeView },
        { binding: 2, resource: this.linSamp },
        { binding: 3, resource: this.sceneCopyView },
        { binding: 4, resource: this.linSamp },
        { binding: 5, resource: { buffer: this.crystalModeBufs[m] } },
      ],
    }));

    // Planar reflection crystal/glass uses skyLutView/sceneCopyView safely (no read-write hazard!)
    this.crystalReflBGs = [0, 1].map(m => dev.createBindGroup({
      layout: this.crystalBGL,
      entries: [
        { binding: 0, resource: { buffer: this.reflUBuf } },
        { binding: 1, resource: this.iblCubeView },
        { binding: 2, resource: this.linSamp },
        { binding: 3, resource: this.skyLutView },
        { binding: 4, resource: this.linSamp },
        { binding: 5, resource: { buffer: this.crystalModeBufs[m] } },
      ],
    }));

    this.depthResolveBG = dev.createBindGroup({
      layout: this.depthResolvePipe.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: this.depthMsaaView }],
    });

    this.depthPostBG = dev.createBindGroup({
      layout: this.depthPostBGL,
      entries: [
        { binding: 0, resource: { buffer: this.mainUBuf } },
        { binding: 1, resource: this.depthSingleView },
      ],
    });

    // Bloom downsample & upsample uniform buffers + bind groups
    this.bloomDownBGs = [];
    for (let i = 0; i < 5; i++) {
      const srcView = i === 0 ? this.hdrResolvedView : this.bloomViews[i - 1];
      const sw = i === 0 ? this.width : this.bloomDims[i - 1][0];
      const sh = i === 0 ? this.height : this.bloomDims[i - 1][1];
      const buf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(buf, 0, new Float32Array([1 / sw, 1 / sh, 1.35, i === 0 ? 1.0 : 0.0]));
      this.bloomDownBGs.push(dev.createBindGroup({
        layout: this.bloomDownPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: buf } },
          { binding: 1, resource: srcView },
          { binding: 2, resource: this.linSamp },
        ],
      }));
    }

    this.bloomUpBGs = [];
    for (let i = 4; i > 0; i--) {
      const [sw, sh] = this.bloomDims[i];
      const buf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(buf, 0, new Float32Array([1 / sw, 1 / sh, 0, 0]));
      this.bloomUpBGs.push(dev.createBindGroup({
        layout: this.bloomUpPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: buf } },
          { binding: 1, resource: this.bloomViews[i] },
          { binding: 2, resource: this.linSamp },
        ],
      }));
    }

    this.compositeBG = dev.createBindGroup({
      layout: this.compositeBGL,
      entries: [
        { binding: 0, resource: { buffer: this.mainUBuf } },
        { binding: 1, resource: this.hdrResolvedView },
        { binding: 2, resource: this.aoView },
        { binding: 3, resource: this.bloomViews[0] },
        { binding: 4, resource: this.godRayView },
        { binding: 5, resource: this.depthSingleView },
        { binding: 6, resource: this.linSamp },
      ],
    });
  }

  writeFrameUniforms(arr, vp, invVP, view, proj, reflVP, camPos, timeSec, width, height, clipY, clipSign) {
    arr.set(vp, 0);
    arr.set(invVP, 16);
    arr.set(view, 32);
    arr.set(proj, 48);
    arr.set(reflVP, 64);
    arr.set(this.csmMats[0], 80);
    arr.set(this.csmMats[1], 96);
    arr.set(this.csmMats[2], 112);

    // camPos + time
    arr[128] = camPos[0]; arr[129] = camPos[1]; arr[130] = camPos[2]; arr[131] = timeSec;
    // sunDir + crystal breathing (10s period, ±15%)
    const breath = 1.0 + 0.15 * Math.sin(timeSec * (Math.PI * 2 / 10.0));
    arr[132] = SUN_DIR[0]; arr[133] = SUN_DIR[1]; arr[134] = SUN_DIR[2]; arr[135] = breath;
    // Strong warm golden-hour key light (#FFE6B8) vs cool azure sky ambient!
    arr[136] = 13.5; arr[137] = 9.8; arr[138] = 5.4; arr[139] = 0.72;
    // resolution
    arr[140] = width; arr[141] = height; arr[142] = 1 / width; arr[143] = 1 / height;
    // clipParams: near, far, clipPlaneY, clipSign
    arr[144] = 0.35; arr[145] = 24000.0; arr[146] = clipY; arr[147] = clipSign;
    // csmSplits + 14-second energy pulse wave (travels outward from ring pool at ~60 m/s)
    const pulseCycle = timeSec % 14.0;
    const pulseRadius = pulseCycle < 9.5 ? (24.0 + pulseCycle * 60.0) : -10.0;
    arr[148] = 190.0; arr[149] = 520.0; arr[150] = 1650.0; arr[151] = pulseRadius;
  }

  render(camPos, camTarget, fovDeg, timeSec) {
    const dev = this.device;
    const aspect = this.width / this.height;
    const fovRad = (fovDeg * Math.PI) / 180;

    // Main camera matrices (reversed-Z: near=0.35, far=24000)
    mat4PerspectiveReversedZ(this.matProj, fovRad, aspect, 0.35, 24000.0);
    mat4LookAt(this.matView, camPos, camTarget, this.upVec);
    mat4Mul(this.matVP, this.matProj, this.matView);
    mat4Invert(this.matInvVP, this.matVP);

    // Mirrored planar reflection camera across canal plane y = 6.5
    this.reflEye[0] = camPos[0];
    this.reflEye[1] = 2.0 * CANAL_Y - camPos[1];
    this.reflEye[2] = camPos[2];
    this.reflTarget[0] = camTarget[0];
    this.reflTarget[1] = 2.0 * CANAL_Y - camTarget[1];
    this.reflTarget[2] = camTarget[2];
    mat4LookAt(this.matReflView, this.reflEye, this.reflTarget, this.upVec);
    mat4Mul(this.matReflVP, this.matProj, this.matReflView);
    mat4Invert(this.matReflInvVP, this.matReflVP);

    this.writeFrameUniforms(
      this.uMain, this.matVP, this.matInvVP, this.matView, this.matProj, this.matReflVP,
      camPos, timeSec, this.width, this.height, CANAL_Y, 0.0
    );
    this.writeFrameUniforms(
      this.uRefl, this.matReflVP, this.matReflInvVP, this.matReflView, this.matProj, this.matReflVP,
      this.reflEye, timeSec, this.reflW || (this.width >> 1), this.reflH || (this.height >> 1), CANAL_Y, 1.0
    );
    dev.queue.writeBuffer(this.mainUBuf, 0, this.uMain);
    dev.queue.writeBuffer(this.reflUBuf, 0, this.uRefl);

    const enc = dev.createCommandEncoder();
    const ts = (idx) => this.hasTimestamps ? { querySet: this.tsQuerySet, beginningOfPassWriteIndex: idx * 2, endOfPassWriteIndex: idx * 2 + 1 } : undefined;

    // -----------------------------------------------------------------------
    // PASS 0: Half-Res Planar Reflection across y = 6.5 (crisp canal mirrors!)
    // -----------------------------------------------------------------------
    {
      const rp = enc.beginRenderPass({
        colorAttachments: [{
          view: this.planarReflView,
          clearValue: { r: 0.4, g: 0.6, b: 0.85, a: 1 },
          loadOp: 'clear', storeOp: 'store',
        }],
        depthStencilAttachment: {
          view: this.planarDepthView,
          depthClearValue: 0.0, // Reversed-Z far = 0!
          depthLoadOp: 'clear', depthStoreOp: 'store',
        },
        timestampWrites: ts(0),
      });
      rp.setPipeline(this.opaqueReflPipe);
      rp.setBindGroup(0, this.reflSceneBG);
      rp.setVertexBuffer(0, this.mOpaque.vb);
      rp.setIndexBuffer(this.mOpaque.ib, 'uint32');
      rp.drawIndexed(this.mOpaque.indexCount);

      rp.setPipeline(this.craftReflPipe);
      rp.setBindGroup(0, this.reflSceneBG);
      rp.setBindGroup(1, this.craftBG);
      rp.setVertexBuffer(0, this.mCraft.vb);
      rp.setIndexBuffer(this.mCraft.ib, 'uint32');
      rp.drawIndexed(this.mCraft.indexCount, this.craftCount);

      rp.setPipeline(this.foliageReflPipe);
      rp.setBindGroup(0, this.reflSceneBG);
      rp.setBindGroup(1, this.foliageBG);
      rp.setVertexBuffer(0, this.sprigVB);
      rp.setIndexBuffer(this.sprigIB, 'uint16');
      rp.drawIndexed(this.sprigIndexCount, this.foliageCount);

      // Reflect crystal, lotus, spiral towers & glass domes in canals!
      rp.setPipeline(this.crystalReflPipe);
      rp.setBindGroup(0, this.crystalReflBGs[0]);
      rp.setVertexBuffer(0, this.mCrystal.vb);
      rp.setIndexBuffer(this.mCrystal.ib, 'uint32');
      rp.drawIndexed(this.mCrystal.indexCount);

      rp.setBindGroup(0, this.crystalReflBGs[1]);
      rp.setVertexBuffer(0, this.mGlass.vb);
      rp.setIndexBuffer(this.mGlass.ib, 'uint32');
      rp.drawIndexed(this.mGlass.indexCount);

      // Reflected golden-hour sky & clouds
      rp.setPipeline(this.skyReflPipe);
      rp.setBindGroup(0, this.skyReflBG);
      rp.draw(3);
      rp.end();
    }

    // -----------------------------------------------------------------------
    // PASS 1: 4x MSAA Main Opaque + Hovering Craft + Botanical Foliage + Sky
    // -----------------------------------------------------------------------
    {
      const rp = enc.beginRenderPass({
        colorAttachments: [{
          view: this.hdrMsaaView,
          resolveTarget: this.hdrResolvedView,
          clearValue: { r: 0.35, g: 0.55, b: 0.80, a: 1 },
          loadOp: 'clear', storeOp: 'store',
        }],
        depthStencilAttachment: {
          view: this.depthMsaaView,
          depthClearValue: 0.0,
          depthLoadOp: 'clear', depthStoreOp: 'store',
        },
        timestampWrites: ts(1),
      });
      rp.setPipeline(this.opaquePipe);
      rp.setBindGroup(0, this.mainSceneBG);
      rp.setVertexBuffer(0, this.mOpaque.vb);
      rp.setIndexBuffer(this.mOpaque.ib, 'uint32');
      rp.drawIndexed(this.mOpaque.indexCount);

      rp.setPipeline(this.craftPipe);
      rp.setBindGroup(0, this.mainSceneBG);
      rp.setBindGroup(1, this.craftBG);
      rp.setVertexBuffer(0, this.mCraft.vb);
      rp.setIndexBuffer(this.mCraft.ib, 'uint32');
      rp.drawIndexed(this.mCraft.indexCount, this.craftCount);

      rp.setPipeline(this.foliagePipe);
      rp.setBindGroup(0, this.mainSceneBG);
      rp.setBindGroup(1, this.foliageBG);
      rp.setVertexBuffer(0, this.sprigVB);
      rp.setIndexBuffer(this.sprigIB, 'uint16');
      rp.drawIndexed(this.sprigIndexCount, this.foliageCount);

      rp.setPipeline(this.skyPipe);
      rp.setBindGroup(0, this.skyMainBG);
      rp.draw(3);
      rp.end();
    }

    // Resolve MSAA depth -> single-sampled r32float & snapshot opaque scene color for water refraction!
    {
      const rp = enc.beginRenderPass({
        colorAttachments: [{ view: this.depthSingleView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
      });
      rp.setPipeline(this.depthResolvePipe);
      rp.setBindGroup(0, this.depthResolveBG);
      rp.draw(3);
      rp.end();
      enc.copyTextureToTexture({ texture: this.hdrResolvedTex }, { texture: this.sceneCopyTex }, [this.width, this.height, 1]);
    }

    // -----------------------------------------------------------------------
    // PASS 2: 4x MSAA Hero Water (Clear Turquoise Canals + Indigo Light-Liquid + Open Sea)
    // -----------------------------------------------------------------------
    {
      const rp = enc.beginRenderPass({
        colorAttachments: [{
          view: this.hdrMsaaView,
          resolveTarget: this.hdrResolvedView,
          loadOp: 'load', storeOp: 'store',
        }],
        depthStencilAttachment: {
          view: this.depthMsaaView,
          depthLoadOp: 'load', depthStoreOp: 'store',
        },
        timestampWrites: ts(2),
      });
      rp.setPipeline(this.waterPipe);
      rp.setBindGroup(0, this.mainSceneBG);

      // Mode 0: Turquoise Canals & Pools
      rp.setBindGroup(1, this.waterBGs[0]);
      rp.setVertexBuffer(0, this.mWaterTurq.vb);
      rp.setIndexBuffer(this.mWaterTurq.ib, 'uint32');
      rp.drawIndexed(this.mWaterTurq.indexCount);

      // Mode 1: Indigo Light-Liquid (Inner Moat, Ring Pool, Podium Cascades)
      rp.setBindGroup(1, this.waterBGs[1]);
      rp.setVertexBuffer(0, this.mWaterIndigo.vb);
      rp.setIndexBuffer(this.mWaterIndigo.ib, 'uint32');
      rp.drawIndexed(this.mWaterIndigo.indexCount);

      // Mode 2: Open Sea & Harbour
      rp.setBindGroup(1, this.waterBGs[2]);
      rp.setVertexBuffer(0, this.mWaterSea.vb);
      rp.setIndexBuffer(this.mWaterSea.ib, 'uint32');
      rp.drawIndexed(this.mWaterSea.indexCount);
      rp.end();
    }

    // Snapshot opaque+water scene color for crystal & glass dome refraction!
    enc.copyTextureToTexture({ texture: this.hdrResolvedTex }, { texture: this.sceneCopyTex }, [this.width, this.height, 1]);

    // -----------------------------------------------------------------------
    // PASS 3: 4x MSAA Hero Crystal, Lotus, Towers, Balustrades, Glass Domes & Faint Tip Beam
    // -----------------------------------------------------------------------
    {
      const rp = enc.beginRenderPass({
        colorAttachments: [{
          view: this.hdrMsaaView,
          resolveTarget: this.hdrResolvedView,
          loadOp: 'load', storeOp: 'store',
        }],
        depthStencilAttachment: {
          view: this.depthMsaaView,
          depthLoadOp: 'load', depthStoreOp: 'store',
        },
        timestampWrites: ts(3),
      });
      rp.setPipeline(this.crystalPipe);
      rp.setBindGroup(0, this.crystalBGs[0]);
      rp.setVertexBuffer(0, this.mCrystal.vb);
      rp.setIndexBuffer(this.mCrystal.ib, 'uint32');
      rp.drawIndexed(this.mCrystal.indexCount);

      rp.setBindGroup(0, this.crystalBGs[1]);
      rp.setVertexBuffer(0, this.mGlass.vb);
      rp.setIndexBuffer(this.mGlass.ib, 'uint32');
      rp.drawIndexed(this.mGlass.indexCount);

      rp.setPipeline(this.beamPipe);
      rp.setBindGroup(0, this.crystalBGs[2]);
      rp.setVertexBuffer(0, this.mBeam.vb);
      rp.setIndexBuffer(this.mBeam.ib, 'uint32');
      rp.drawIndexed(this.mBeam.indexCount);
      rp.end();
    }

    // -----------------------------------------------------------------------
    // PASS 4: Post-Processing (GTAO, God Rays, 5-Mip Bloom, AgX Composite)
    // -----------------------------------------------------------------------
    {
      // GTAO (half-res, reads opaque depth)
      const rpAO = enc.beginRenderPass({
        colorAttachments: [{ view: this.aoView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 1, g: 1, b: 1, a: 1 } }],
      });
      rpAO.setPipeline(this.gtaoPipe);
      rpAO.setBindGroup(0, this.depthPostBG);
      rpAO.draw(3);
      rpAO.end();

      // God Rays (quarter-res)
      const rpGR = enc.beginRenderPass({
        colorAttachments: [{ view: this.godRayView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      });
      rpGR.setPipeline(this.godRaysPipe);
      rpGR.setBindGroup(0, this.depthPostBG);
      rpGR.draw(3);
      rpGR.end();

      // Bloom Downsample (5 mips)
      for (let i = 0; i < 5; i++) {
        const rpB = enc.beginRenderPass({
          colorAttachments: [{ view: this.bloomViews[i], loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
        });
        rpB.setPipeline(this.bloomDownPipe);
        rpB.setBindGroup(0, this.bloomDownBGs[i]);
        rpB.draw(3);
        rpB.end();
      }
      // Bloom Upsample (4 additive tent passes)
      for (let i = 0; i < 4; i++) {
        const dstIdx = 3 - i;
        const rpU = enc.beginRenderPass({
          colorAttachments: [{ view: this.bloomViews[dstIdx], loadOp: 'load', storeOp: 'store' }],
        });
        rpU.setPipeline(this.bloomUpPipe);
        rpU.setBindGroup(0, this.bloomUpBGs[i]);
        rpU.draw(3);
        rpU.end();
      }

      // Final AgX Composite to Swapchain
      const swapView = this.context.getCurrentTexture().createView();
      const rpFinal = enc.beginRenderPass({
        colorAttachments: [{ view: swapView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
        timestampWrites: ts(4),
      });
      rpFinal.setPipeline(this.compositePipe);
      rpFinal.setBindGroup(0, this.compositeBG);
      rpFinal.draw(3);
      rpFinal.end();
    }

    // Resolve GPU timestamps (non-blocking double-check readback)
    if (this.hasTimestamps && !this.readbackBusy) {
      enc.resolveQuerySet(this.tsQuerySet, 0, this.tsCount, this.tsResolveBuf, 0);
      enc.copyBufferToBuffer(this.tsResolveBuf, 0, this.tsReadBuf, 0, this.tsCount * 8);
    }

    dev.queue.submit([enc.finish()]);

    if (this.hasTimestamps && !this.readbackBusy) {
      this.readbackBusy = true;
      this.tsReadBuf.mapAsync(GPUMapMode.READ).then(() => {
        const times = new BigInt64Array(this.tsReadBuf.getMappedRange());
        const ms = (i) => Number(times[i * 2 + 1] - times[i * 2]) * 1e-6;
        this.gpuPassMs.planar = Math.max(0, ms(0));
        this.gpuPassMs.opaque = Math.max(0, ms(1));
        this.gpuPassMs.water = Math.max(0, ms(2));
        this.gpuPassMs.crystal = Math.max(0, ms(3));
        this.gpuPassMs.post = Math.max(0, ms(4));
        this.gpuPassMs.total = this.gpuPassMs.planar + this.gpuPassMs.opaque + this.gpuPassMs.water + this.gpuPassMs.crystal + this.gpuPassMs.post;
        this.tsReadBuf.unmap();
        this.readbackBusy = false;
      }).catch(() => { this.readbackBusy = false; });
    }
  }
}
