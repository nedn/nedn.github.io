#!/usr/bin/env node
// Headless Chromium WebGPU screenshot & benchmark harness for Atlantis.
// Usage:
//   node tools/capture.mjs --out renders/m1 --width 1280 --height 720 --shots P1,P2,P3,P4,P5,P6
//   node tools/capture.mjs --out renders/final --width 2560 --height 1440 --shots P1,P2,P3,P4,P5,P6 --temporal

import fs from 'fs';
import path from 'path';
import http from 'http';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) {
    const k = process.argv[i].slice(2);
    const v = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : 'true';
    args[k] = v;
  }
}

const outDir = path.resolve(rootDir, args.out || 'renders/latest');
const width = parseInt(args.width || '1280', 10);
const height = parseInt(args.height || '720', 10);
const shots = (args.shots || 'P1,P2,P3,P4,P5,P6').split(',').filter(Boolean);
const pageFile = args.file || 'dev.html';
const doTemporal = args.temporal === 'true';
const doBench = args.bench === 'true';

fs.mkdirSync(outDir, { recursive: true });

// Minimal static HTTP server
const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];
  const filePath = path.join(rootDir, urlPath === '/' ? pageFile : urlPath);
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  const ct = ext === '.html' ? 'text/html' : ext === '.js' ? 'application/javascript' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': ct });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const chromePath = '/home/nednguyen_google_com/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome';
const debugPort = 9224 + Math.floor(Math.random() * 500);

const chromeProc = spawn(chromePath, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu-sandbox',
  '--enable-unsafe-webgpu',
  '--enable-unsafe-swiftshader',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--use-vulkan=swiftshader',
  '--enable-features=Vulkan',
  '--ignore-gpu-blocklist',
  `--window-size=${width},${height}`,
  `--remote-debugging-port=${debugPort}`,
  `http://127.0.0.1:${port}/${pageFile}?capture=1&w=${width}&h=${height}`,
], { stdio: ['ignore', 'pipe', 'pipe'] });

let stderrBuf = '';
chromeProc.stderr.on('data', d => { stderrBuf += d.toString(); });

async function waitForCDP() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await res.json();
      const target = list.find(t => t.url.includes(`127.0.0.1:${port}`));
      if (target) return target.webSocketDebuggerUrl;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for Chrome CDP. stderr:\n' + stderrBuf);
}

let ws;
try {
  const wsUrl = await waitForCDP();
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let msgId = 1;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map(a => a.value ?? a.description ?? '').join(' ');
      console.log(`[browser:${msg.params.type}] ${text}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      console.error('[browser:exception]', JSON.stringify(msg.params.exceptionDetails));
    }
  };

  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = msgId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });

  const evalJS = async (expression) => {
    const r = await cdp('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error('JS Error: ' + JSON.stringify(r.exceptionDetails));
    }
    return r.result.value;
  };

  // Wait for window.__ATLANTIS__ to initialize
  const ready = await evalJS(`new Promise((resolve, reject) => {
    const t0 = performance.now();
    const check = () => {
      if (window.__ATLANTIS_ERR__) return reject(new Error(window.__ATLANTIS_ERR__));
      if (window.__ATLANTIS__ && window.__ATLANTIS__.ready) return resolve(window.__ATLANTIS__.info());
      if (performance.now() - t0 > 60000) return reject(new Error('Init timeout'));
      setTimeout(check, 100);
    };
    check();
  })`);
  console.log('Atlantis initialized:', JSON.stringify(ready));

  // Capture requested review shots
  for (const shot of shots) {
    const t0 = Date.now();
    const stats = await evalJS(`window.__ATLANTIS__.renderShot(${JSON.stringify(shot)}, 2.5)`);
    const shotData = await cdp('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(outDir, `${shot}.png`);
    fs.writeFileSync(outPath, Buffer.from(shotData.data, 'base64'));
    console.log(`Captured ${shot}.png (${width}x${height}) in ${Date.now() - t0}ms | gpu=${stats?.gpuMs?.toFixed?.(2) ?? 'n/a'}ms`);
  }

  // Optional temporal frame pairs along the fly-through
  if (doTemporal) {
    const times = [14.0, 27.0, 39.0];
    for (const baseT of times) {
      for (let k = 0; k < 2; k++) {
        const t = baseT + k * (1 / 60);
        await evalJS(`window.__ATLANTIS__.renderFlythroughAt(${t})`);
        const shotData = await cdp('Page.captureScreenshot', { format: 'png' });
        const outPath = path.join(outDir, `fly_t${baseT}_f${k}.png`);
        fs.writeFileSync(outPath, Buffer.from(shotData.data, 'base64'));
        console.log(`Captured fly_t${baseT}_f${k}.png`);
      }
    }
  }

  if (doBench) {
    const report = await evalJS(`window.__ATLANTIS__.runQuickBench(12)`);
    fs.writeFileSync(path.join(outDir, 'bench.json'), JSON.stringify(report, null, 2));
    console.log('Bench report:', JSON.stringify(report));
  }
} finally {
  if (ws) ws.close();
  chromeProc.kill('SIGKILL');
  server.close();
}
