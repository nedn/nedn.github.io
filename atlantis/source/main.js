// Atlantis Main Entry: Free Camera (WASD/QE/Shift/Mouse Look), Review Shots 1-6,
// Stats Overlay (H), Dev Fly-through (F) & Benchmark (B), and Capture API.

import { FLYTHROUGH_DURATION, FLYTHROUGH_KEYS, REVIEW_SHOTS } from './config.js';
import { evalFlythrough } from './math.js';
import { generateWorld } from './world.js';
import { AtlantisRenderer } from './renderer.js';

(async function main() {
  const canvas = document.getElementById('c');
  const hud = document.getElementById('hud');
  const help = document.getElementById('help');
  const errEl = document.getElementById('err');

  const params = new URLSearchParams(location.search);
  const captureMode = params.get('capture') === '1';

  if (captureMode) {
    help.style.display = 'none';
    hud.style.display = 'none';
  } else if (__DEV__) {
    help.textContent += ' · F fly-through · B benchmark';
  }

  // Camera state (zero per-frame allocations)
  const camPos = new Float32Array(3);
  const camTarget = new Float32Array(3);
  let camYaw = 0;
  let camPitch = 0;
  let camFov = 56;

  function setShot(idx) {
    const s = REVIEW_SHOTS[idx] || REVIEW_SHOTS[0];
    camPos[0] = s.pos[0]; camPos[1] = s.pos[1]; camPos[2] = s.pos[2];
    const dx = s.target[0] - s.pos[0];
    const dy = s.target[1] - s.pos[1];
    const dz = s.target[2] - s.pos[2];
    const horiz = Math.hypot(dx, dz) || 1;
    camYaw = Math.atan2(dx, -dz);
    camPitch = Math.atan2(dy, horiz);
    camFov = s.fov || 58;
    updateTargetFromAngles();
  }

  function updateTargetFromAngles() {
    const cp = Math.cos(camPitch);
    camTarget[0] = camPos[0] + Math.sin(camYaw) * cp * 100.0;
    camTarget[1] = camPos[1] + Math.sin(camPitch) * 100.0;
    camTarget[2] = camPos[2] - Math.cos(camYaw) * cp * 100.0;
  }

  setShot(0); // Start on P1 Hero Aerial!

  let renderer;
  try {
    const tGen0 = performance.now();
    const world = generateWorld();
    const genMs = performance.now() - tGen0;

    renderer = new AtlantisRenderer(canvas, world);
    await renderer.init();

    const targetW = parseInt(params.get('w') || '0', 10);
    const targetH = parseInt(params.get('h') || '0', 10);
    const doResize = () => {
      const dpr = captureMode ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      const w = targetW || Math.floor(window.innerWidth * dpr);
      const h = targetH || Math.floor(window.innerHeight * dpr);
      renderer.resize(w, h);
    };
    doResize();
    if (!captureMode) window.addEventListener('resize', doResize);

    // Input handling
    const keys = Object.create(null);
    let showHud = false;
    let flyActive = false;
    let benchActive = false;
    let flyTime = 0;
    const benchSamples = [];

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      keys[code] = true;
      if (code >= 'Digit1' && code <= 'Digit6') {
        flyActive = false; benchActive = false;
        setShot(parseInt(code.slice(5), 10) - 1);
      } else if (code === 'KeyH') {
        showHud = !showHud;
        hud.style.display = showHud ? 'block' : 'none';
      } else if (__DEV__ && code === 'KeyF') {
        flyActive = !flyActive;
        benchActive = false;
        flyTime = 0;
      } else if (__DEV__ && code === 'KeyB') {
        flyActive = true;
        benchActive = true;
        flyTime = 0;
        benchSamples.length = 0;
        showHud = true;
        hud.style.display = 'block';
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    canvas.addEventListener('click', () => {
      if (!captureMode && document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.();
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      flyActive = false; benchActive = false;
      camYaw += e.movementX * 0.0022;
      camPitch = Math.max(-1.48, Math.min(1.48, camPitch - e.movementY * 0.0022));
      updateTargetFromAngles();
    });

    // Expose deterministic capture & benchmark API for verification harness
    window.__ATLANTIS__ = {
      ready: true,
      info: () => ({
        adapter: renderer.adapterInfo,
        genMs: Math.round(genMs),
        resolution: [renderer.width, renderer.height],
        opaqueTris: Math.round(world.opaque.indexCount / 3),
        crystalTris: Math.round(world.crystal.indexCount / 3),
        glassTris: Math.round(world.glass.indexCount / 3),
        foliageCards: world.foliageCount,
        hasTimestamps: renderer.hasTimestamps,
      }),
      renderShot: async (shotId, timeSec = 2.5) => {
        const idx = REVIEW_SHOTS.findIndex(s => s.id === shotId);
        if (idx >= 0) setShot(idx);
        renderer.render(camPos, camTarget, camFov, timeSec);
        await renderer.device.queue.onSubmittedWorkDone();
        // Second render pass ensures timestamp readback is populated
        await new Promise(r => setTimeout(r, 20));
        return { shot: shotId, gpuMs: renderer.gpuPassMs.total, passes: { ...renderer.gpuPassMs } };
      },
      renderFlythroughAt: async (t) => {
        evalFlythrough(FLYTHROUGH_KEYS, t, camPos, camTarget);
        renderer.render(camPos, camTarget, 58, t);
        await renderer.device.queue.onSubmittedWorkDone();
        return { t };
      },
      runQuickBench: async (steps = 12) => {
        const frameTimes = [];
        for (let i = 0; i < steps; i++) {
          const t = (i / Math.max(1, steps - 1)) * FLYTHROUGH_DURATION;
          evalFlythrough(FLYTHROUGH_KEYS, t, camPos, camTarget);
          const t0 = performance.now();
          renderer.render(camPos, camTarget, 58, t);
          await renderer.device.queue.onSubmittedWorkDone();
          frameTimes.push(performance.now() - t0);
        }
        frameTimes.sort((a, b) => a - b);
        const avg = frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length;
        const p99 = frameTimes[Math.min(frameTimes.length - 1, Math.floor(frameTimes.length * 0.99))];
        const max = frameTimes[frameTimes.length - 1];
        return {
          adapter: renderer.adapterInfo,
          resolution: [renderer.width, renderer.height],
          frames: steps,
          avgMs: +avg.toFixed(2),
          p99Ms: +p99.toFixed(2),
          maxMs: +max.toFixed(2),
          gpuPassesMs: { ...renderer.gpuPassMs },
        };
      },
    };

    if (captureMode) {
      // Do not spin rAF loop in headless capture mode — wait for explicit renderShot calls!
      return;
    }

    let lastT = performance.now();
    let simTime = 2.5;
    let smoothFrameMs = 16.6;
    let hudTimer = 0;

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) * 0.001));
      const frameMs = now - lastT;
      lastT = now;
      smoothFrameMs = smoothFrameMs * 0.9 + frameMs * 0.1;
      simTime += dt;

      if (flyActive) {
        flyTime += dt;
        if (flyTime >= FLYTHROUGH_DURATION) {
          if (benchActive) {
            benchActive = false;
            flyActive = false;
            benchSamples.sort((a, b) => a - b);
            const avg = benchSamples.reduce((s, v) => s + v, 0) / Math.max(1, benchSamples.length);
            const p99 = benchSamples[Math.min(benchSamples.length - 1, Math.floor(benchSamples.length * 0.99))] || 0;
            const max = benchSamples[benchSamples.length - 1] || 0;
            console.log(`BENCHMARK 60s DONE: avg=${avg.toFixed(2)}ms p99=${p99.toFixed(2)}ms max=${max.toFixed(2)}ms (${benchSamples.length} frames)`);
          } else {
            flyTime %= FLYTHROUGH_DURATION;
          }
        }
        evalFlythrough(FLYTHROUGH_KEYS, flyTime, camPos, camTarget);
        camFov = 58;
        if (benchActive) benchSamples.push(renderer.gpuPassMs.total || frameMs);
      } else {
        // Free camera movement (WASD + Q/E + Shift x4)
        const speed = (keys.ShiftLeft || keys.ShiftRight ? 100.0 : 25.0) * dt;
        const fx = Math.sin(camYaw) * Math.cos(camPitch);
        const fy = Math.sin(camPitch);
        const fz = -Math.cos(camYaw) * Math.cos(camPitch);
        const rx = Math.cos(camYaw);
        const rz = Math.sin(camYaw);

        if (keys.KeyW) { camPos[0] += fx * speed; camPos[1] += fy * speed; camPos[2] += fz * speed; }
        if (keys.KeyS) { camPos[0] -= fx * speed; camPos[1] -= fy * speed; camPos[2] -= fz * speed; }
        if (keys.KeyD) { camPos[0] += rx * speed; camPos[2] += rz * speed; }
        if (keys.KeyA) { camPos[0] -= rx * speed; camPos[2] -= rz * speed; }
        if (keys.KeyE) { camPos[1] += speed; }
        if (keys.KeyQ) { camPos[1] = Math.max(1.5, camPos[1] - speed); }
        updateTargetFromAngles();
      }

      renderer.render(camPos, camTarget, camFov, simTime);

      hudTimer += dt;
      if (showHud && hudTimer > 0.18) {
        hudTimer = 0;
        const g = renderer.gpuPassMs;
        hud.textContent =
          `ATLANTIS WebGPU | ${renderer.width}x${renderer.height}\n` +
          `GPU: ${renderer.adapterInfo.vendor} ${renderer.adapterInfo.architecture}\n` +
          `Frame: ${smoothFrameMs.toFixed(1)} ms (${(1000 / Math.max(smoothFrameMs, 0.1)).toFixed(0)} FPS)\n` +
          `GPU Total: ${g.total.toFixed(2)} ms (Refl ${g.planar.toFixed(2)} | Opq ${g.opaque.toFixed(2)} | Wtr ${g.water.toFixed(2)} | Cry ${g.crystal.toFixed(2)} | Post ${g.post.toFixed(2)})\n` +
          `Pos: (${camPos[0].toFixed(1)}, ${camPos[1].toFixed(1)}, ${camPos[2].toFixed(1)})` +
          (flyActive ? ` | Fly ${flyTime.toFixed(1)}s/${FLYTHROUGH_DURATION}s` : '');
      }
    }
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    window.__ATLANTIS_ERR__ = String(err.stack || err.message || err);
    errEl.style.display = 'flex';
    errEl.innerHTML = `<div><h2>WebGPU Error</h2><p>${String(err.message || err)}</p></div>`;
  }
})();
