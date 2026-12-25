import * as THREE from './vendor/three/build/three.module.min.js';
import { OrbitControls } from './vendor/three/jsm/controls/OrbitControls.js';
import { EffectComposer } from './vendor/three/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/three/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/three/jsm/postprocessing/OutputPass.js';
import {
  FPS,
  SCENE_LENGTHS,
  SCENE_OFFSETS,
  SCENE_TITLES,
  SCENE_BUILDERS,
  TOTAL_FRAMES,
  loadAssets,
} from './scenes.js';

// Exact fades [inFrames, outFrames] from src/assemble.py
const FADES = [
  [20, 10],
  [8, 10],
  [8, 8],
  [10, 0],
  [0, 8],
  [5, 0],
  [0, 10],
  [10, 8],
  [8, 18],
];

// Exact captions from src/assemble.py
const CAPTIONS = (() => {
  const list = [];
  const cap = (s, a, b, text, style = 'cap', sub = null) => {
    const o = SCENE_OFFSETS[s - 1];
    list.push({
      start: o + a,
      end: o + b,
      text,
      sub,
      style,
      top: s === 2,
    });
  };
  cap(1, 158, 206, 'A short film about AI and work');
  cap(2, 20, 104, 'First, it learned to spot a pattern.');
  cap(2, 140, 224, 'Then it learned to win.');
  cap(2, 260, 344, 'Then, to see.');
  cap(2, 380, 462, 'Then, to speak.');
  cap(3, 52, 102, 'And once it could speak…');
  cap(3, 106, 147, '…it asked to play.');
  cap(4, 12, 108, 'Work was always a game of musical chairs.');
  cap(4, 114, 178, 'The music changed. People scrambled.');
  cap(4, 198, 264, 'But there was always another chair.');
  cap(5, 8, 70, 'Then someone new joined the game.');
  cap(5, 84, 160, 'Someone who never got tired.');
  cap(5, 186, 236, 'Someone already sitting down.');
  const RD = [60, 54, 48, 45, 42, 40, 41];
  const JOBS = ['DRIVERS', 'WRITERS', 'CODERS', 'ARTISTS', 'CHEFS', 'DOCTORS', 'BUILDERS'];
  let f = 0;
  for (let i = 0; i < RD.length; i++) {
    cap(6, f + RD[i] * 0.6, Math.min(f + RD[i] * 0.6 + 34, 329), JOBS[i], 'job');
    f += RD[i];
  }
  cap(7, 36, 98, 'And then the music stopped.');
  cap(7, 110, 172, 'Every chair was taken.');
  cap(8, 14, 90, 'But here is the thing about chairs.');
  cap(8, 108, 180, 'Somebody builds them.');
  cap(8, 200, 290, 'So we can build more.');
  cap(9, 22, 104, "Some old chairs won't come back.");
  cap(9, 112, 204, "New ones won't build themselves.");
  cap(9, 226, 322, 'AI will change every job.', 'end', 'Who gets a chair is still up to us.');
  return list;
})();

function formatTime(sec, roundUp = false) {
  const s = Math.max(0, roundUp ? Math.round(sec) : Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function getSceneIndex(globalFrame) {
  for (let i = SCENE_LENGTHS.length - 1; i >= 0; i--) {
    if (globalFrame >= SCENE_OFFSETS[i]) return i;
  }
  return 0;
}

export function mountMusicalChairs(container, options = {}) {
  const basePath = (options.basePath || './').replace(/\/?$/, '/');
  const posterUrl = options.poster || `${basePath}poster.jpg`;
  const assetsUrl = options.assets || `${basePath}assets.glb`;
  const audioUrl = options.audio || `${basePath}score.mp3`;

  container.classList.add('mc-stage');
  container.tabIndex = 0;
  container.innerHTML = `
    <div class="mc-viewport">
      <canvas class="mc-canvas"></canvas>
      <img class="mc-poster" src="${posterUrl}" alt="Musical Chairs — Real-time 3D film" />
      <div class="mc-vignette" aria-hidden="true"></div>
      <div class="mc-fade" aria-hidden="true"></div>
      <div class="mc-caption" aria-live="polite"></div>
      <div class="mc-badge">Live 3D &middot; Three.js + Blender</div>
      <div class="mc-orbit-hint">Drag to orbit &middot; Scroll to zoom &middot; Press Orbit to return</div>
      <div class="mc-center-overlay">
        <button type="button" class="mc-big-play" aria-label="Play Musical Chairs in real-time 3D">
          <span class="mc-big-play-circle">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>
          </span>
          <span class="mc-big-play-label">Watch in Real-Time 3D</span>
          <span class="mc-big-play-sub">Loading Blender 3D assets…</span>
        </button>
      </div>
      <div class="mc-controls">
        <div class="mc-progress-wrap" role="slider" aria-label="Timeline" aria-valuemin="0" aria-valuemax="${Math.round(TOTAL_FRAMES / FPS)}" aria-valuenow="0" tabindex="0">
          <div class="mc-progress-track">
            <div class="mc-progress-fill"></div>
            <div class="mc-chapter-ticks"></div>
          </div>
        </div>
        <div class="mc-bar">
          <div class="mc-bar-left">
            <button type="button" class="mc-btn mc-btn-play" aria-label="Play or pause" title="Play / Pause (Space)">
              <svg class="ic-play" viewBox="0 0 20 20" fill="currentColor"><path d="M6 4.5v11l9.5-5.5z"/></svg>
              <svg class="ic-pause" viewBox="0 0 20 20" fill="currentColor"><rect x="5" y="4.5" width="3.5" height="11" rx="1"/><rect x="11.5" y="4.5" width="3.5" height="11" rx="1"/></svg>
            </button>
            <button type="button" class="mc-btn mc-btn-mute" aria-label="Mute or unmute" title="Mute / Unmute (M)">
              <svg class="ic-vol" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8h3l4-3.5v11l-4-3.5h-3z"/><path d="M13.5 7.2a4 4 0 0 1 0 5.6"/><path d="M15.8 5a7 7 0 0 1 0 10"/></svg>
              <svg class="ic-mute" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8h3l4-3.5v11l-4-3.5h-3z"/><path d="M13.5 8l4 4m0-4l-4 4"/></svg>
            </button>
            <span class="mc-time">0:00 / ${formatTime(TOTAL_FRAMES / FPS, true)}</span>
            <span class="mc-scene-label">1. Title</span>
          </div>
          <div class="mc-bar-right">
            <button type="button" class="mc-pill mc-btn-orbit" aria-pressed="false" title="Toggle interactive 3D camera (O)">
              <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="6.5"/><ellipse cx="9" cy="9" rx="6.5" ry="2.6"/><path d="M9 2.5v13"/></svg>
              <span>3D Orbit</span>
            </button>
            <button type="button" class="mc-btn mc-btn-fs" aria-label="Fullscreen" title="Fullscreen (F)">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const viewport = container.querySelector('.mc-viewport');
  const canvas = container.querySelector('.mc-canvas');
  const posterEl = container.querySelector('.mc-poster');
  const fadeEl = container.querySelector('.mc-fade');
  const captionEl = container.querySelector('.mc-caption');
  const centerOverlay = container.querySelector('.mc-center-overlay');
  const bigPlayBtn = container.querySelector('.mc-big-play');
  const bigPlaySub = container.querySelector('.mc-big-play-sub');
  const controlsEl = container.querySelector('.mc-controls');
  const progressWrap = container.querySelector('.mc-progress-wrap');
  const progressFill = container.querySelector('.mc-progress-fill');
  const ticksEl = container.querySelector('.mc-chapter-ticks');
  const playBtn = container.querySelector('.mc-btn-play');
  const muteBtn = container.querySelector('.mc-btn-mute');
  const orbitBtn = container.querySelector('.mc-btn-orbit');
  const fsBtn = container.querySelector('.mc-btn-fs');
  const timeEl = container.querySelector('.mc-time');
  const sceneLabelEl = container.querySelector('.mc-scene-label');

  // Render chapter tick markers on progress bar
  for (let i = 1; i < SCENE_OFFSETS.length; i++) {
    const tick = document.createElement('span');
    tick.className = 'mc-tick';
    tick.style.left = `${(SCENE_OFFSETS[i] / TOTAL_FRAMES) * 100}%`;
    tick.title = `${i + 1}. ${SCENE_TITLES[i]}`;
    ticksEl.appendChild(tick);
  }

  // Audio element
  const audio = new Audio();
  audio.src = audioUrl;
  audio.preload = 'auto';
  audio.crossOrigin = 'anonymous';

  // Three.js renderer + postprocessing
  let renderer, composer, renderPass, bloomPass, outputPass, camera, orbit;
  let webglFailed = false;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.08, 220);
    camera.up.set(0, 0, 1);

    orbit = new OrbitControls(camera, canvas);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.enabled = false;
    orbit.minDistance = 1.4;
    orbit.maxDistance = 85;
  } catch (err) {
    webglFailed = true;
    bigPlaySub.textContent = 'WebGL is unavailable in this browser.';
    bigPlayBtn.disabled = true;
    console.error('Musical Chairs WebGL init failed:', err);
  }

  const dummyScene = new THREE.Scene();
  if (!webglFailed) {
    const rt = new THREE.WebGLRenderTarget(1280, 720, {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    composer = new EffectComposer(renderer, rt);
    renderPass = new RenderPass(dummyScene, camera);
    bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.30, 0.30, 1.18);
    outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
  }

  // State
  let assets = null;
  const builtScenes = new Array(SCENE_BUILDERS.length).fill(null);
  let activeSceneIdx = -1;
  let playing = false;
  let hasStarted = false;
  let muted = false;
  let orbitMode = false;
  let currentFrame = 175; // Start preview at crisp Title frame (Scene 1 frame 175)
  let lastPerf = performance.now();
  let hideTimer = null;
  let ready = false;
  let pendingAutoplay = false;

  function resize() {
    if (webglFailed) return;
    const rect = viewport.getBoundingClientRect();
    const w = Math.max(2, Math.floor(rect.width));
    const h = Math.max(2, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(w * dpr, h * dpr);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const ro = new ResizeObserver(resize);
  ro.observe(viewport);
  resize();

  function getOrBuildScene(idx) {
    if (!assets) return null;
    if (!builtScenes[idx]) {
      builtScenes[idx] = SCENE_BUILDERS[idx](assets);
    }
    return builtScenes[idx];
  }

  function updateCaption(gf) {
    let active = null;
    for (const c of CAPTIONS) {
      if (gf >= c.start && gf <= c.end) {
        active = c;
        break;
      }
    }
    if (!active) {
      captionEl.className = 'mc-caption';
      captionEl.innerHTML = '';
      return;
    }
    const localIn = gf - active.start;
    const localOut = active.end - gf;
    let alpha = 1;
    if (active.style === 'job') {
      alpha = Math.min(1, localIn / 1.5) * Math.min(1, localOut / 5);
    } else if (active.style === 'end') {
      alpha = Math.min(1, localIn / 14) * Math.min(1, localOut / 12);
    } else {
      alpha = Math.min(1, localIn / 8) * Math.min(1, localOut / 7);
    }
    const cls = ['mc-caption', 'is-visible', `mc-cap-${active.style}`];
    if (active.top) cls.push('is-top');
    captionEl.className = cls.join(' ');
    captionEl.style.opacity = String(Math.max(0, Math.min(1, alpha)));
    if (active.style === 'job') {
      const s = 1 + 0.35 * Math.max(0, 1 - localIn / 4);
      captionEl.style.transform = `translate(-50%, -50%) scale(${s.toFixed(3)})`;
    } else {
      captionEl.style.transform = '';
    }
    if (active.sub) {
      captionEl.innerHTML = `<div class="mc-end-main">${active.text}</div><div class="mc-end-sub">${active.sub}</div>`;
    } else {
      captionEl.textContent = active.text;
    }
  }

  function updateFade(sceneIdx, localF) {
    const [fadeIn, fadeOut] = FADES[sceneIdx];
    const len = SCENE_LENGTHS[sceneIdx];
    let blackout = 0;
    if (fadeIn > 0 && localF < fadeIn) {
      blackout = Math.max(blackout, 1 - localF / fadeIn);
    }
    if (fadeOut > 0 && localF > len - fadeOut) {
      blackout = Math.max(blackout, (localF - (len - fadeOut)) / fadeOut);
    }
    // Scene 9 subtle dim for the final end card (frames 205..245+)
    if (sceneIdx === 8 && localF > 205) {
      const dim = Math.min(1, (localF - 205) / 40) * 0.56;
      blackout = Math.max(blackout, dim);
    }
    fadeEl.style.opacity = String(Math.max(0, Math.min(1, blackout)));
  }

  function renderAtFrame(gf) {
    if (webglFailed || !ready) return;
    const clamped = Math.max(0, Math.min(TOTAL_FRAMES - 0.001, gf));
    const sIdx = getSceneIndex(clamped);
    const localF = clamped - SCENE_OFFSETS[sIdx];
    const sObj = getOrBuildScene(sIdx);
    if (!sObj) return;

    if (activeSceneIdx !== sIdx) {
      activeSceneIdx = sIdx;
      renderPass.scene = sObj.scene;
      // Crisp Blender-style bloom tuned per scene (high threshold keeps darks deep)
      bloomPass.strength = sIdx === 0 || sIdx === 1 ? 0.34 : sIdx === 8 ? 0.36 : 0.26;
      if (orbitMode && sObj.defaultTarget) {
        orbit.target.set(...sObj.defaultTarget);
      }
    }

    sObj.update(localF, camera, !orbitMode);
    if (orbitMode) orbit.update();

    composer.render();

    if (hasStarted) {
      updateCaption(clamped);
      updateFade(sIdx, localF);
    } else {
      fadeEl.style.opacity = '0';
      captionEl.className = 'mc-caption';
    }

    const sec = clamped / FPS;
    const totalSec = TOTAL_FRAMES / FPS;
    progressFill.style.width = `${(clamped / TOTAL_FRAMES) * 100}%`;
    progressWrap.setAttribute('aria-valuenow', String(Math.round(sec)));
    timeEl.textContent = `${formatTime(sec)} / ${formatTime(totalSec, true)}`;
    sceneLabelEl.textContent = `${sIdx + 1}. ${SCENE_TITLES[sIdx]}`;
  }

  function setPlaying(nextPlay) {
    if (webglFailed) return;
    if (!ready) {
      pendingAutoplay = nextPlay;
      return;
    }
    if (nextPlay && (!hasStarted || currentFrame >= TOTAL_FRAMES - 2)) {
      currentFrame = 0;
    }
    hasStarted = true;
    playing = nextPlay;
    container.classList.toggle('is-playing', playing);
    container.classList.add('has-started');
    centerOverlay.classList.toggle('is-hidden', playing || hasStarted);
    posterEl.classList.add('is-hidden');
    lastPerf = performance.now();

    if (playing) {
      audio.muted = muted;
      const targetSec = currentFrame / FPS;
      if (Math.abs((audio.currentTime || 0) - targetSec) > 0.25) {
        try {
          audio.currentTime = targetSec;
        } catch {}
      }
      audio.play().catch(() => {});
      scheduleHideControls();
    } else {
      audio.pause();
      showControls();
    }
  }

  function seekFrame(gf, showCaptions = true) {
    currentFrame = Math.max(0, Math.min(TOTAL_FRAMES - 0.01, gf));
    if (showCaptions) {
      hasStarted = true;
      container.classList.add('has-started');
      centerOverlay.classList.add('is-hidden');
      posterEl.classList.add('is-hidden');
    }
    if (audio.readyState >= 1) {
      try {
        audio.currentTime = currentFrame / FPS;
      } catch {}
    }
    renderAtFrame(currentFrame);
  }

  function setOrbitMode(nextOrbit) {
    orbitMode = nextOrbit;
    orbit.enabled = orbitMode;
    orbitBtn.setAttribute('aria-pressed', String(orbitMode));
    orbitBtn.classList.toggle('is-active', orbitMode);
    container.classList.toggle('is-orbit', orbitMode);
    if (orbitMode && activeSceneIdx >= 0 && builtScenes[activeSceneIdx]) {
      const t = builtScenes[activeSceneIdx].defaultTarget || [0, 0, 0.8];
      orbit.target.set(t[0], t[1], t[2]);
      orbit.update();
    }
  }

  function setMuted(nextMuted) {
    muted = nextMuted;
    audio.muted = muted;
    container.classList.toggle('is-muted', muted);
  }

  function showControls() {
    controlsEl.classList.remove('is-auto-hidden');
    clearTimeout(hideTimer);
    if (playing) scheduleHideControls();
  }

  function scheduleHideControls() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (playing && !orbitMode) controlsEl.classList.add('is-auto-hidden');
    }, 2600);
  }

  // Event listeners
  bigPlayBtn.addEventListener('click', () => setPlaying(true));
  playBtn.addEventListener('click', () => setPlaying(!playing));
  muteBtn.addEventListener('click', () => setMuted(!muted));
  orbitBtn.addEventListener('click', () => setOrbitMode(!orbitMode));
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement === container) {
      document.exitFullscreen().catch(() => {});
    } else if (container.requestFullscreen) {
      container.requestFullscreen().catch(() => {});
    }
  });

  canvas.addEventListener('click', () => {
    if (orbitMode) return;
    if (!hasStarted) setPlaying(true);
    else setPlaying(!playing);
  });

  viewport.addEventListener('pointermove', showControls);
  viewport.addEventListener('touchstart', showControls, { passive: true });

  // Scrubber drag/click
  let scrubbing = false;
  function seekFromPointer(ev) {
    const rect = progressWrap.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    seekFrame(ratio * TOTAL_FRAMES);
  }
  progressWrap.addEventListener('pointerdown', (ev) => {
    scrubbing = true;
    progressWrap.setPointerCapture(ev.pointerId);
    seekFromPointer(ev);
  });
  progressWrap.addEventListener('pointermove', (ev) => {
    if (scrubbing) seekFromPointer(ev);
  });
  progressWrap.addEventListener('pointerup', () => {
    scrubbing = false;
  });

  // Keyboard shortcuts
  container.addEventListener('keydown', (ev) => {
    if (ev.code === 'Space') {
      ev.preventDefault();
      setPlaying(!playing);
    } else if (ev.key === 'm' || ev.key === 'M') {
      setMuted(!muted);
    } else if (ev.key === 'o' || ev.key === 'O') {
      setOrbitMode(!orbitMode);
    } else if (ev.key === 'f' || ev.key === 'F') {
      fsBtn.click();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      seekFrame(currentFrame + 5 * FPS);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      seekFrame(currentFrame - 5 * FPS);
    } else if (ev.key >= '1' && ev.key <= '9') {
      const idx = Number(ev.key) - 1;
      seekFrame(SCENE_OFFSETS[idx] + 24);
    }
  });

  // Main animation loop
  let rafId = 0;
  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - lastPerf) / 1000);
    lastPerf = now;

    if (ready && !webglFailed) {
      if (playing && !scrubbing) {
        if (!audio.paused && !audio.ended && audio.readyState >= 2) {
          const audioFrame = audio.currentTime * FPS;
          if (Math.abs(audioFrame - currentFrame) > 3) {
            currentFrame = audioFrame;
          } else {
            currentFrame += dt * FPS + (audioFrame - currentFrame) * 0.15;
          }
        } else {
          currentFrame += dt * FPS;
        }
        if (currentFrame >= TOTAL_FRAMES) {
          currentFrame = TOTAL_FRAMES - 0.01;
          setPlaying(false);
          centerOverlay.classList.remove('is-hidden');
          bigPlayBtn.querySelector('.mc-big-play-label').textContent = 'Replay 3D Film';
          bigPlaySub.textContent = '1:44 · Real-time Three.js + Blender';
        }
        renderAtFrame(currentFrame);
      } else if (orbitMode) {
        renderAtFrame(currentFrame);
      } else if (!hasStarted) {
        // Gentle subtle live shimmer on the opening title chair before play
        renderAtFrame(175 + Math.sin(now * 0.0005) * 8);
      }
    }
  }
  rafId = requestAnimationFrame(tick);

  // Load Blender GLB assets
  if (!webglFailed) {
    loadAssets(assetsUrl, (p) => {
      bigPlaySub.textContent = `Loading Blender 3D assets… ${Math.round(p * 100)}%`;
    })
      .then((loaded) => {
        assets = loaded;
        ready = true;
        bigPlaySub.textContent = '1:44 · Sound on recommended · 3D Orbit available';
        posterEl.classList.add('is-hidden');

        // Support optional ?frame= or ?scene= query params
        const params = new URLSearchParams(window.location.search);
        if (params.has('frame')) {
          seekFrame(Number(params.get('frame')) || 0, true);
        } else if (params.has('scene')) {
          const s = Math.max(1, Math.min(9, Number(params.get('scene')) || 1));
          seekFrame(SCENE_OFFSETS[s - 1] + 40, true);
        } else {
          renderAtFrame(175);
        }

        if (pendingAutoplay) setPlaying(true);
      })
      .catch((err) => {
        console.error('Failed to load Blender GLB assets:', err);
        bigPlaySub.textContent = 'Could not load 3D assets. Please refresh.';
      });
  }

  const api = {
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    seekFrame,
    seekScene: (s1to9, localOffset = 30) => {
      const idx = Math.max(0, Math.min(8, s1to9 - 1));
      seekFrame(SCENE_OFFSETS[idx] + localOffset, true);
    },
    setOrbitMode,
    isReady: () => ready,
    getState: () => ({
      ready,
      playing,
      hasStarted,
      currentFrame,
      sceneIndex: activeSceneIdx,
      orbitMode,
    }),
    destroy: () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      audio.pause();
      if (renderer) renderer.dispose();
    },
  };

  window.__mcPlayer = api;
  return api;
}

export function mountMusicalChairsDual(rootEl, options = {}) {
  const basePath = (options.basePath || './').replace(/\/?$/, '/');
  const posterUrl = options.poster || `${basePath}poster.jpg`;
  const videoUrl = options.video || `${basePath}musical-chairs.mp4`;
  const params = new URLSearchParams(window.location.search);
  const initialMode =
    params.get('mode') === 'video' ? 'video' : options.defaultMode || '3d';

  rootEl.classList.add('mc-dual');
  rootEl.innerHTML = `
    <div class="mc-mode-bar">
      <div class="mc-mode-switch" role="tablist" aria-label="Playback version">
        <button
          type="button"
          class="mc-mode-btn"
          role="tab"
          data-mode="3d"
          aria-selected="true"
        >
          <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 2.2 15 5.6v6.8L9 15.8 3 12.4V5.6z" />
            <path d="M3 5.6 9 9l6-3.4M9 9v6.8" />
          </svg>
          <span>Live 3D</span>
        </button>
        <button
          type="button"
          class="mc-mode-btn"
          role="tab"
          data-mode="video"
          aria-selected="false"
        >
          <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="2.2" y="3.8" width="13.6" height="10.4" rx="2" />
            <path d="M7.5 6.8 11.8 9l-4.3 2.2z" fill="currentColor" stroke="none" />
          </svg>
          <span>Recorded Video</span>
        </button>
      </div>
      <span class="mc-mode-meta">Three.js &middot; Real-time Blender GLB</span>
    </div>
    <div class="mc-pane mc-pane-3d"></div>
    <div class="mc-pane mc-pane-video" hidden>
      <video
        class="film-video"
        controls
        playsinline
        preload="none"
        width="1920"
        height="1080"
        poster="${posterUrl}"
        aria-label="Musical Chairs recorded Blender video"
      >
        <source src="${videoUrl}" type="video/mp4">
        <a href="${videoUrl}">Download Musical Chairs MP4</a>
      </video>
    </div>
  `;

  const pane3d = rootEl.querySelector('.mc-pane-3d');
  const paneVideo = rootEl.querySelector('.mc-pane-video');
  const videoEl = paneVideo.querySelector('video');
  const metaEl = rootEl.querySelector('.mc-mode-meta');
  const modeBtns = Array.from(rootEl.querySelectorAll('.mc-mode-btn'));

  const player3d = mountMusicalChairs(pane3d, { ...options, basePath, poster: posterUrl });
  let mode = '3d';

  function setMode(nextMode, { syncTime = true } = {}) {
    if (nextMode !== '3d' && nextMode !== 'video') return;
    const prevMode = mode;
    mode = nextMode;

    modeBtns.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    if (mode === 'video') {
      const st = player3d.getState();
      player3d.pause();
      pane3d.hidden = true;
      paneVideo.hidden = false;
      metaEl.textContent = 'Blender EEVEE · Recorded 1080p MP4';
      if (syncTime && prevMode === '3d' && st.hasStarted) {
        const targetSec = st.currentFrame / FPS;
        const applySeek = () => {
          try {
            videoEl.currentTime = targetSec;
          } catch {}
        };
        if (videoEl.readyState >= 1) applySeek();
        else {
          videoEl.addEventListener('loadedmetadata', applySeek, { once: true });
          videoEl.load();
        }
      }
    } else {
      const videoSec = videoEl.currentTime || 0;
      const hadVideoProgress = prevMode === 'video' && videoSec > 0.25;
      videoEl.pause();
      paneVideo.hidden = true;
      pane3d.hidden = false;
      metaEl.textContent = 'Three.js · Real-time Blender GLB';
      if (syncTime && hadVideoProgress && player3d.isReady()) {
        player3d.seekFrame(videoSec * FPS, true);
      }
    }
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  setMode(initialMode, { syncTime: false });

  const dualApi = {
    setMode,
    getMode: () => mode,
    player3d,
    video: videoEl,
    seekScene: (s1to9, localOffset = 24) => {
      const idx = Math.max(0, Math.min(8, s1to9 - 1));
      if (mode === 'video') {
        const sec = SCENE_OFFSETS[idx] / FPS;
        const go = () => {
          try {
            videoEl.currentTime = sec;
          } catch {}
        };
        if (videoEl.readyState >= 1) go();
        else {
          videoEl.addEventListener('loadedmetadata', go, { once: true });
          videoEl.load();
        }
      } else {
        player3d.seekScene(s1to9, localOffset);
      }
    },
  };

  window.__mcDual = dualApi;
  return dualApi;
}
