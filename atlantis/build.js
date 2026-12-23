#!/usr/bin/env node
// Build script: bundles source/ modules into:
//   1. atlantis/dev.html (unminified, dev features enabled: F fly-through, B benchmark, capture hooks)
//   2. atlantis/index.html (self-contained, minified single-file deliverable)

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(__dirname, 'source');

// Ordered module list (dependency order) — simple, deterministic zero-dep ES bundler
const MODULES = [
  'config.js',
  'math.js',
  'geometry.js',
  'terrain.js',
  'world.js',
  'shaders/common.wgsl.js',
  'shaders/sky.wgsl.js',
  'shaders/shadow.wgsl.js',
  'shaders/opaque.wgsl.js',
  'shaders/foliage.wgsl.js',
  'shaders/water.wgsl.js',
  'shaders/crystal.wgsl.js',
  'shaders/post.wgsl.js',
  'renderer.js',
  'main.js',
];

function stripImportsExports(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:const|let|var|function|async|class)\b)/gm, '');
}

function bundle(isDev) {
  const parts = [`const __DEV__ = ${isDev ? 'true' : 'false'};`];
  for (const mod of MODULES) {
    const filePath = path.join(srcDir, mod);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing source module: ${filePath}`);
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    parts.push(`// === ${mod} ===\n` + stripImportsExports(raw));
  }
  return `(function(){\n"use strict";\n${parts.join('\n')}\n})();`;
}

function makeHtml(jsCode, title) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="Real-time procedural Atlantis scene in WebGPU at golden hour with physically based sky, cascaded shadows, mirror canal reflections, and optical crystal refraction.">
<link rel="canonical" href="https://nedn.github.io/atlantis/">
<meta property="og:title" content="${title}">
<meta property="og:description" content="Real-time procedural Atlantis scene in WebGPU at golden hour with physically based sky, cascaded shadows, mirror canal reflections, and optical crystal refraction.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://nedn.github.io/atlantis/">
<meta property="og:image" content="https://nedn.github.io/atlantis/concept-art/P1_hero_aerial.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="Real-time procedural Atlantis scene in WebGPU at golden hour with physically based sky, cascaded shadows, mirror canal reflections, and optical crystal refraction.">
<meta name="twitter:image" content="https://nedn.github.io/atlantis/concept-art/P1_hero_aerial.png">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#0a1c2e;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#f4f1ea}
canvas{display:block;width:100%;height:100%;cursor:crosshair}
#hud{position:fixed;top:14px;left:14px;padding:10px 14px;background:rgba(6,24,42,.72);backdrop-filter:blur(8px);border:1px solid rgba(232,194,106,.35);border-radius:8px;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;pointer-events:none;white-space:pre;display:none}
#help{position:fixed;bottom:14px;left:14px;padding:8px 12px;background:rgba(6,24,42,.58);backdrop-filter:blur(6px);border:1px solid rgba(244,241,234,.18);border-radius:8px;font-size:12px;opacity:.88;pointer-events:none;transition:opacity .4s}
#err{position:fixed;inset:0;display:none;align-items:center;justify-content:center;padding:24px;background:#081828;text-align:center;font-size:15px;line-height:1.6}
</style>
</head>
<body>
<canvas id="c"></canvas>
<div id="hud"></div>
<div id="help">Click to look · WASD move · Q/E down/up · Shift fast · 1-6 shots · H stats</div>
<div id="err"></div>
<script>${jsCode}</script>
</body>
</html>`;
}

const devJs = bundle(true);
const devHtml = makeHtml(devJs, 'Atlantis — WebGPU (Dev)');
fs.writeFileSync(path.join(__dirname, 'dev.html'), devHtml, 'utf8');

const prodJsRaw = bundle(false);
// Minify WGSL template strings slightly (strip comments & collapse spaces) + Terser JS minification
const tmpPath = path.join(__dirname, '.tmp_bundle.js');
fs.writeFileSync(tmpPath, prodJsRaw, 'utf8');
let prodJsMin = prodJsRaw;
try {
  prodJsMin = execFileSync('terser', [tmpPath, '-c', 'passes=2,drop_console=false', '-m'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
} catch (err) {
  console.warn('Terser failed, falling back to unminified JS:', err.message);
} finally {
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
}

const prodHtml = makeHtml(prodJsMin, 'Atlantis — Real-Time WebGPU');
const prodPath = path.join(__dirname, 'index.html');
fs.writeFileSync(prodPath, prodHtml, 'utf8');

const devBytes = Buffer.byteLength(devHtml, 'utf8');
const prodBytes = Buffer.byteLength(prodHtml, 'utf8');
console.log(`Built dev.html: ${(devBytes / 1024).toFixed(1)} KB`);
console.log(`Built index.html: ${(prodBytes / 1024).toFixed(1)} KB (${prodBytes} bytes)`);
