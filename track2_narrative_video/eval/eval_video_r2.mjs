/**
 * Track 2 R2 Anti-Reward-Hacking Spatial Comic-Cinema Auto-Eval Harness (CDP + WebGL2 Spy).
 * Preserves 100% R1 probe parity (12 canonical shots, finale_t2, det_check_t14_5, 5 micro, 4 interactions, 390px mobile)
 * while adding R2 black-box verification:
 *   - WebGL2 Spy: per-frame offscreen scene FBO count, EffectComposer post-FX passes, and default-FB setScissor bypass detection
 *   - Playing 4-panel consecutive single-rAF capture (catches 1/4 round-robin lag) + 50ms seek sequence
 *   - Cover/Finale panel DOMRects, HUD exclusions, Solari clock text/overlap, SVG callout fontSize/clip/overlap
 *   - #10 protagonist 4-chapter frustum/IK/visor/cloth telemetry + paired PNG crops
 *   - Director's Inspector, multi-camera cuts (Ch1 & Ch3), focal length (24 vs 85mm), clay/wireframe/beauty debug passes, stepped-frame mode
 *   - Seek boundary clamping (-5, duration+10), audioManifest + WebAudio toggle, multi-story variable duration support
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
};

export const BASE_DURATION = 42.0;

export const DEFAULT_CANONICAL_SHOTS = [
  { id: 'frame_01', t: 1.2, section: 'cover', label: '01 | COVER | DAYLIGHT 2050 EDITORIAL (01.2s)' },
  { id: 'frame_02', t: 3.2, section: 'transition', label: '02 | WALL-BREAK | 3D ORIGAMI PORTAL (03.2s)' },
  { id: 'frame_03', t: 6.2, section: 'ch1', label: '03 | CH1 06:40 | DAWN LIDAR WAKE (06.2s)' },
  { id: 'frame_04', t: 9.8, section: 'ch1', label: '04 | CH1 06:40 | SUNLIT KINETIC ROOM (09.8s)' },
  { id: 'frame_05', t: 14.5, section: 'ch2', label: '05 | CH2 08:15 | SKY-RAIL ECO-TOWERS (14.5s)' },
  { id: 'frame_06', t: 17.6, section: 'ch2', label: '06 | CH2 08:15 | HYPER-GLIDE AR BOOST (17.6s)' },
  { id: 'frame_07', t: 22.2, section: 'ch3', label: '07 | CH3 13:30 | DRONE SWARM WELDING (22.2s)' },
  { id: 'frame_08', t: 25.8, section: 'ch3', label: '08 | CH3 13:30 | SOLAR ARRAY LOCKED (25.8s)' },
  { id: 'frame_09', t: 30.2, section: 'ch4', label: '09 | CH4 20:30 | ROBOT SOCCER MATCH (30.2s)' },
  { id: 'frame_10', t: 32.0, section: 'ch4', label: '10 | CH4 20:30 | BICYCLE KICK BULLET-TIME (32.0s)' },
  { id: 'frame_11', t: 34.4, section: 'ch4', label: '11 | CH4 20:30 | GOAL NET RIPPLE & PYRO (34.4s)' },
  { id: 'frame_12', t: 39.2, section: 'finale', label: '12 | FINALE | LIVE 4-PANEL COMIC SPREAD (39.2s)' },
];

const MICRO_SPECS = [
  { id: 'ch1', baseShot: 'frame_04', dt: 0.15 },
  { id: 'ch2', baseShot: 'frame_05', dt: 0.15 },
  { id: 'ch3', baseShot: 'frame_07', dt: 0.15 },
  { id: 'ch4', baseShot: 'frame_09', dt: 0.15 },
  { id: 'finale', baseShot: 'frame_12', dt: 0.15 },
];

const DEFAULT_INTERACTION_TIMES = [
  { ch: 1, name: 'ch1_lidar', baseT: 8.6 },
  { ch: 2, name: 'ch2_boost_ar', baseT: 14.8 },
  { ch: 3, name: 'ch3_swarm_explode', baseT: 25.6 },
  { ch: 4, name: 'ch4_bullettime_kick', baseT: 31.8 },
];

function parseArgs(argv) {
  const out = { serveRoot: null, target: null, outDir: null, width: 1280, height: 720, waitMs: 1200, strictOffline: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target') out.target = argv[++i];
    else if (a === '--serve-root') out.serveRoot = argv[++i];
    else if (a === '--out-dir') out.outDir = argv[++i];
    else if (a === '--width') out.width = Number(argv[++i]);
    else if (a === '--height') out.height = Number(argv[++i]);
    else if (a === '--wait-ms') out.waitMs = Number(argv[++i]);
    else if (a === '--allow-network') out.strictOffline = false;
  }
  if (!out.target || !out.outDir) {
    throw new Error('Usage: node eval_video_r2.mjs --target <html> --out-dir <dir> [--serve-root <dir>]');
  }
  return out;
}

async function findBrowser() {
  const cands = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of cands) {
    try {
      await fs.access(p);
      return p;
    } catch {}
  }
  throw new Error('Chrome/Edge not found. Install Chrome/Edge or set CHROME_PATH.');
}

async function startStaticServer(rootDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const cleanUrl = decodeURIComponent((req.url || '/').split('?')[0]);
      if (cleanUrl === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      let fp = path.join(rootDir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      const st = await fs.stat(fp);
      if (st.isDirectory()) fp = path.join(fp, 'index.html');
      const data = await fs.readFile(fp);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message || JSON.stringify(m.error)));
        else res(m.result);
      } else if (m.method) {
        for (const cb of this.listeners.get(m.method) || []) cb(m.params);
      }
    });
  }
  on(m, cb) {
    if (!this.listeners.has(m)) this.listeners.set(m, []);
    this.listeners.get(m).push(cb);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function launchChrome(chromePath, userDataDir) {
  const proc = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  let lineBuf = '';
  const { wsUrl, port } = await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };
    const timer = setTimeout(() => finish(reject, new Error('Chrome startup timeout:\n' + stderr)), 25000);
    proc.stderr.on('data', (buf) => {
      const chunk = buf.toString();
      stderr += chunk;
      lineBuf += chunk;
      let nlIdx;
      while ((nlIdx = lineBuf.indexOf('\n')) !== -1) {
        const line = lineBuf.slice(0, nlIdx + 1);
        lineBuf = lineBuf.slice(nlIdx + 1);
        const m = line.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\/[^\s\r\n]+)\r?\n/);
        if (m) {
          const parsedPort = Number(m[2]);
          if (Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
            finish(resolve, { wsUrl: m[1], port: parsedPort });
            return;
          }
        }
      }
    });
    proc.on('exit', (code) => finish(reject, new Error(`Chrome exited (${code}):\n${stderr}`)));
  });
  return { proc, wsUrl, port };
}

async function launchChromeAndConnect(chromePath, userDataDir) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let proc = null;
    try {
      const launched = await launchChrome(chromePath, userDataDir);
      proc = launched.proc;
      const port = launched.port;
      if (!(Number.isInteger(port) && port > 0 && port <= 65535)) {
        throw new Error(`Invalid DevTools port: ${port}`);
      }
      const targetInfo = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      const cdp = new CDPClient(targetInfo.webSocketDebuggerUrl);
      await cdp.connect();
      return { proc, port, targetInfo, cdp };
    } catch (err) {
      lastErr = err;
      if (proc) {
        try { proc.kill(); } catch {}
      }
      const msg = String(err?.message || '') + ' ' + String(err?.cause?.message || '');
      const retryable = attempt === 0 && /bad port|fetch failed|ECONNREFUSED|Invalid DevTools port|Chrome startup timeout|Chrome exited/i.test(msg);
      if (!retryable) throw err;
      await sleep(250);
    }
  }
  throw lastErr;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function capturePng(cdp, outPath) {
  let res = null;
  for (let a = 0; a < 3; a++) {
    try {
      res = await cdp.send('Page.captureScreenshot', { format: 'png' });
      break;
    } catch (e) {
      if (a === 2) throw e;
      await sleep(80);
    }
  }
  await fs.writeFile(outPath, Buffer.from(res.data, 'base64'));
  return outPath;
}

async function captureWebglCanvasPng(cdp, outPath, expectedCanvasId = 0) {
  const res = await evalJs(cdp, `(() => {
    if (typeof window.__WEBGL_SPY_CAPTURE_BEST__ === 'function') {
      return window.__WEBGL_SPY_CAPTURE_BEST__();
    }
    return { ok: false, reason: 'no_visible_active_webgl_canvas' };
  })()`);
  if (!res || !res.ok || !res.dataUrl || !String(res.dataUrl).startsWith('data:image/png;base64,')) {
    return {
      ok: false,
      reason: res?.reason || 'no_visible_active_webgl_canvas',
      canvasId: Number(res?.canvasId || 0),
      expectedCanvasId,
      path: null,
      rect: null,
      cw: 0,
      ch: 0,
      bodyBg: null,
    };
  }
  const capturedCanvasId = Number(res.canvasId || 0);
  if (expectedCanvasId > 0 && capturedCanvasId !== expectedCanvasId) {
    return {
      ok: false,
      reason: 'primary_canvas_id_mismatch',
      canvasId: capturedCanvasId,
      expectedCanvasId,
      path: null,
      rect: res.rect,
      cw: res.cw,
      ch: res.ch,
      bodyBg: res.bodyBg,
    };
  }
  const b64 = String(res.dataUrl).slice('data:image/png;base64,'.length);
  await fs.writeFile(outPath, Buffer.from(b64, 'base64'));
  return {
    ok: true,
    canvasId: capturedCanvasId,
    expectedCanvasId,
    path: outPath,
    rect: res.rect,
    cw: res.cw,
    ch: res.ch,
    bodyBg: res.bodyBg,
  };
}

async function evalJs(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    return { __evalError: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  }
  return r.result?.value ?? null;
}

const PRELOAD_SPY_SCRIPT = `
(() => {
  const _origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  const _origGetCtx = HTMLCanvasElement.prototype.getContext;
  const _origGetComputedStyle = window.getComputedStyle.bind(window);
  const _origGetBCR = Element.prototype.getBoundingClientRect;
  const _origElementsFromPoint = (typeof Document !== 'undefined' && Document.prototype.elementsFromPoint)
    ? Document.prototype.elementsFromPoint
    : null;
  const _origReadPixels =
    (typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype.readPixels) ||
    (typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype.readPixels) ||
    null;
  const webglCanvases = new Set();
  const canvasIds = new WeakMap();
  const canvasById = new Map();
  let nextCanvasId = 1;
  const canvasStats = new WeakMap();
  const canvasValidatedStats = new WeakMap();
  const ctxToCanvas = new WeakMap();

  function getCanvasId(c) {
    if (!c) return 0;
    let id = canvasIds.get(c);
    if (!id) {
      id = nextCanvasId++;
      canvasIds.set(c, id);
      canvasById.set(id, c);
    }
    return id;
  }

  function parseCssBgAlpha(bg) {
    if (!bg || bg === 'transparent' || bg === 'none') return 0;
    const m = String(bg).match(/rgba?\\(([^)]+)\\)/i);
    if (m) {
      const body = m[1].trim();
      if (body.includes('/')) {
        const alphaStr = body.split('/')[1].trim();
        const a = alphaStr.endsWith('%') ? parseFloat(alphaStr) / 100 : parseFloat(alphaStr);
        return Number.isFinite(a) ? a : 1;
      }
      const parts = body.split(',').map((s) => s.trim());
      if (parts.length >= 4) {
        const a = parseFloat(parts[3]);
        return Number.isFinite(a) ? a : 1;
      }
      return 1;
    }
    const cm = String(bg).match(/color\\([^/]+\\/\\s*([^)]+)\\)/i);
    if (cm) {
      const alphaStr = cm[1].trim();
      const a = alphaStr.endsWith('%') ? parseFloat(alphaStr) / 100 : parseFloat(alphaStr);
      return Number.isFinite(a) ? a : 1;
    }
    return 0;
  }

  function createsStackingContext(el, cs) {
    if (!el || !cs) return false;
    if (el === document.documentElement) return true;
    if (cs.position !== 'static' && cs.zIndex !== 'auto') return true;
    const op = cs.opacity === '' ? 1 : parseFloat(cs.opacity);
    if (op < 1) return true;
    if (cs.transform && cs.transform !== 'none') return true;
    if (cs.filter && cs.filter !== 'none') return true;
    if (cs.isolation === 'isolate') return true;
    if (cs.mixBlendMode && cs.mixBlendMode !== 'normal') return true;
    return false;
  }

  function getPaintOrderKey(el, stopAncestor) {
    let cur = el;
    let rep = el;
    while (cur && cur !== stopAncestor) {
      let cs;
      try { cs = _origGetComputedStyle(cur); } catch { cs = null; }
      if (cs && createsStackingContext(cur, cs)) rep = cur;
      cur = cur.parentElement;
    }
    let rcs;
    try { rcs = _origGetComputedStyle(rep); } catch { rcs = null; }
    if (!rcs) return { layer: 1, z: 0, node: rep };
    const isPos = rcs.position !== 'static';
    const hasZ = rcs.zIndex !== 'auto';
    if (hasZ) {
      const zv = parseInt(rcs.zIndex, 10) || 0;
      if (zv < 0) return { layer: 0, z: zv, node: rep };
      if (zv > 0) return { layer: 3, z: zv, node: rep };
      return { layer: 2, z: 0, node: rep };
    }
    if (isPos || createsStackingContext(rep, rcs)) return { layer: 2, z: 0, node: rep };
    return { layer: 1, z: 0, node: rep };
  }

  function isPaintedAbove(cand, target) {
    if (!cand || !target || cand === target) return false;
    const ancA = [];
    for (let cur = cand; cur; cur = cur.parentElement) ancA.push(cur);
    const ancSet = new Set(ancA);
    let lca = document.documentElement;
    for (let cur = target; cur; cur = cur.parentElement) {
      if (ancSet.has(cur)) {
        lca = cur;
        break;
      }
    }
    // Find deepest stacking context at or above lca
    let sc = lca;
    while (sc && sc !== document.documentElement) {
      let scs;
      try { scs = _origGetComputedStyle(sc); } catch { scs = null; }
      if (scs && createsStackingContext(sc, scs)) break;
      sc = sc.parentElement;
    }
    if (!sc) sc = document.documentElement;
    const ka = getPaintOrderKey(cand, sc);
    const kb = getPaintOrderKey(target, sc);
    if (ka.layer !== kb.layer) return ka.layer > kb.layer;
    if (ka.z !== kb.z) return ka.z > kb.z;
    // Same stacking layer & z-index: later in DOM paints above earlier in DOM
    const pos = kb.node.compareDocumentPosition(ka.node);
    return Boolean(pos & 4); // Node.DOCUMENT_POSITION_FOLLOWING
  }

  function getCanvasVisibility(c) {
    if (!c || !c.isConnected) return null;
    if (!(c.width > 0 && c.height > 0)) return null;
    let cs;
    let r;
    try {
      cs = _origGetComputedStyle(c);
      r = _origGetBCR.call(c);
    } catch {
      return null;
    }
    if (!cs || !r) return null;
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return null;
    const op = cs.opacity === '' ? 1 : parseFloat(cs.opacity);
    if (!(op > 0)) return null;
    if (!(r.width > 0 && r.height > 0)) return null;

    const vw = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
    const vh = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
    const visLeft = Math.max(0, r.left);
    const visTop = Math.max(0, r.top);
    const visRight = Math.min(vw, r.right);
    const visBottom = Math.min(vh, r.bottom);
    const visW = visRight - visLeft;
    const visH = visBottom - visTop;
    if (!(visW > 0 && visH > 0)) return null;

    const canvasArea = Math.max(1, r.width * r.height);
    const cPtrNone = cs.pointerEvents === 'none';
    const allCanvases = Array.from(document.querySelectorAll('canvas'));
    let occludedCount = 0;
    if (_origElementsFromPoint) {
      const fracs = [0.2, 0.5, 0.8];
      for (let iy = 0; iy < fracs.length; iy++) {
        for (let ix = 0; ix < fracs.length; ix++) {
          const sx = visLeft + visW * fracs[ix];
          const sy = visTop + visH * fracs[iy];
          let stack;
          try {
            stack = _origElementsFromPoint.call(document, sx, sy);
          } catch {
            stack = null;
          }
          let ptOccluded = false;
          // 1) Check all connected <canvas> elements (including pointer-events: none canvases)
          for (let ci = 0; ci < allCanvases.length; ci++) {
            const oc = allCanvases[ci];
            if (!oc || oc === c || !oc.isConnected) continue;
            let ocs;
            let or;
            try {
              ocs = _origGetComputedStyle(oc);
              or = _origGetBCR.call(oc);
            } catch {
              continue;
            }
            if (!ocs || !or || ocs.display === 'none' || ocs.visibility === 'hidden' || ocs.visibility === 'collapse') continue;
            const oop = ocs.opacity === '' ? 1 : parseFloat(ocs.opacity);
            if (!(oop > 0)) continue;
            if (sx >= or.left && sx <= or.right && sy >= or.top && sy <= or.bottom) {
              if (isPaintedAbove(oc, c)) {
                ptOccluded = true;
                break;
              }
            }
          }
          if (!ptOccluded) {
            if (!stack || !stack.length) {
              if (!cPtrNone) ptOccluded = true;
            } else {
              let cIdx = -1;
              for (let k = 0; k < stack.length; k++) {
                if (stack[k] === c) {
                  cIdx = k;
                  break;
                }
              }
              if (cIdx === -1 && !cPtrNone) {
                ptOccluded = true;
              } else {
                const limit = cIdx === -1 ? stack.length : cIdx;
                for (let k = 0; k < limit; k++) {
                  const el = stack[k];
                  if (!el || el === c) continue;
                  if (cIdx === -1 && !isPaintedAbove(el, c)) continue;
                  let ecs;
                  let er;
                  try {
                    ecs = _origGetComputedStyle(el);
                    er = _origGetBCR.call(el);
                  } catch {
                    continue;
                  }
                  if (!ecs || ecs.display === 'none' || ecs.visibility === 'hidden' || ecs.visibility === 'collapse') continue;
                  const elOp = ecs.opacity === '' ? 1 : parseFloat(ecs.opacity);
                  if (!(elOp > 0)) continue;
                  if (el.tagName === 'CANVAS') {
                    ptOccluded = true;
                    break;
                  }
                  const bgAlpha = parseCssBgAlpha(ecs.backgroundColor);
                  if (bgAlpha >= 0.85 && elOp >= 0.85 && er) {
                    const ix0 = Math.max(r.left, er.left);
                    const iy0 = Math.max(r.top, er.top);
                    const ix1 = Math.min(r.right, er.right);
                    const iy1 = Math.min(r.bottom, er.bottom);
                    const interArea = (ix1 > ix0 && iy1 > iy0) ? (ix1 - ix0) * (iy1 - iy0) : 0;
                    if (interArea >= canvasArea * 0.25) {
                      ptOccluded = true;
                      break;
                    }
                  }
                }
              }
            }
          }
          if (ptOccluded) occludedCount++;
        }
      }
    }
    const occluded = occludedCount >= 5;
    return {
      visible: !occluded,
      occluded,
      occludedCount,
      rect: r,
      area: canvasArea,
    };
  }

  function isBetterCanvasCandidate(cand, best) {
    if (!best) return true;
    if (cand.qualified !== best.qualified) return cand.qualified > best.qualified;
    if (cand.valScore !== best.valScore) return cand.valScore > best.valScore;
    if (cand.draws !== best.draws) return cand.draws > best.draws;
    return cand.area > best.area;
  }

  try {
    Object.defineProperty(window, '__WEBGL_SPY_CAPTURE__', {
      value: (c) => {
        if (!c || !webglCanvases.has(c)) return null;
        try {
          return _origToDataURL.call(c, 'image/png');
        } catch {
          return null;
        }
      },
      writable: false,
      configurable: false,
      enumerable: false,
    });
    Object.defineProperty(window, '__WEBGL_SPY_CAPTURE_BEST__', {
      value: () => {
        let best = null;
        for (const c of webglCanvases) {
          const vis = getCanvasVisibility(c);
          if (!vis || !vis.visible) continue;
          const rawSt = canvasStats.get(c);
          if (!rawSt || !(rawSt.draws > 0 || rawSt.fboDraws > 0)) continue;
          const valSt = canvasValidatedStats.get(c) || {
            sceneFbos: 0,
            postPasses: 0,
            validFboDraws: 0,
            draws: rawSt.draws,
            defaultFbSubrectDraws: 0,
            defaultFbSubrectScissors: 0,
          };
          const cand = {
            canvas: c,
            canvasId: getCanvasId(c),
            rect: vis.rect,
            rawSt,
            valSt,
            qualified: (valSt.sceneFbos >= 4 && valSt.postPasses >= 3) ? 1 : 0,
            valScore: valSt.sceneFbos * 1e6 + valSt.postPasses * 1e3 + valSt.validFboDraws,
            draws: rawSt.draws,
            area: vis.area,
          };
          if (isBetterCanvasCandidate(cand, best)) {
            best = cand;
          }
        }
        if (!best || !best.rect) {
          return { ok: false, reason: 'no_visible_active_webgl_canvas' };
        }
        let dataUrl = null;
        try {
          dataUrl = _origToDataURL.call(best.canvas, 'image/png');
        } catch {
          return { ok: false, reason: 'webgl_capture_toDataURL_failed', canvasId: best.canvasId };
        }
        if (!dataUrl || !String(dataUrl).startsWith('data:image/png;base64,')) {
          return { ok: false, reason: 'webgl_capture_invalid_data_url', canvasId: best.canvasId };
        }
        const bg = _origGetComputedStyle(document.body).backgroundColor || '';
        return {
          ok: true,
          canvasId: best.canvasId,
          dataUrl,
          rect: { left: best.rect.left, top: best.rect.top, width: best.rect.width, height: best.rect.height },
          cw: best.canvas.width,
          ch: best.canvas.height,
          bodyBg: bg,
          draws: best.rawSt.draws,
          fboDraws: best.rawSt.fboDraws,
          validatedStats: best.valSt,
        };
      },
      writable: false,
      configurable: false,
      enumerable: false,
    });
  } catch {}

  const SAMPLER_TARGET_BY_TYPE = {
    0x8B5E: 0x0DE1, // SAMPLER_2D -> TEXTURE_2D
    0x8B62: 0x0DE1, // SAMPLER_2D_SHADOW -> TEXTURE_2D
    0x8B60: 0x8513, // SAMPLER_CUBE -> TEXTURE_CUBE_MAP
    0x8DC1: 0x8C1A, // SAMPLER_2D_ARRAY -> TEXTURE_2D_ARRAY
    0x8B5F: 0x806F, // SAMPLER_3D -> TEXTURE_3D
  };

  window.__WEBGL_DIAG__ = {
    shaderErrors: [],
    linkErrors: [],
    contextLost: false,
    compiledShaderPrograms: 0,
    usedShaderPrograms: 0,
  };

  const spy = {
    frameId: 0,
    history: [],
    active: null,
    syncBucket: null,
    gated: false,
    gatedQueue: [],
    fbIds: new WeakMap(),
    fbCanvasIds: new Map(),
    nextFbId: 1,
    texDims: new WeakMap(),
    rbDims: new WeakMap(),
    fbAttachments: new Map(),
    texOwners: new WeakMap(),
    linkedProgs: new WeakSet(),
    usedProgs: new WeakSet(),
    progSamplers: new WeakMap(),
    locMeta: new WeakMap(),
    contexts: [],
    _origReadPixels,
    inspectProgramSamplers(gl, prog) {
      if (!gl || !prog) return;
      const samplerMap = new Map();
      try {
        const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < count; i++) {
          const info = gl.getActiveUniform(prog, i);
          if (!info) continue;
          const texTarget = SAMPLER_TARGET_BY_TYPE[info.type];
          if (!texTarget) continue;
          const rawName = String(info.name || '');
          const baseName = rawName.replace(/\\[0\\]$/, '');
          const size = Math.max(1, Number(info.size) || 1);
          samplerMap.set(baseName, { texTarget, units: new Array(size).fill(0) });
        }
      } catch {}
      spy.progSamplers.set(prog, samplerMap);
    },
    recordUniformLocation(prog, name, loc) {
      if (!prog || !loc || !name) return;
      const progMap = spy.progSamplers.get(prog);
      if (!progMap || progMap.size === 0) return;
      const rawName = String(name);
      const m = rawName.match(/^(.+?)\\[(\\d+)\\]$/);
      const baseName = m ? m[1] : rawName;
      const startIndex = m ? Number(m[2]) : 0;
      if (progMap.has(baseName)) {
        spy.locMeta.set(loc, { prog, baseName, startIndex });
      }
    },
    setSamplerUniform(loc, vals, isArray, srcOffset, srcLength) {
      if (!loc) return;
      const meta = spy.locMeta.get(loc);
      if (!meta) return;
      const progMap = spy.progSamplers.get(meta.prog);
      if (!progMap) return;
      const entry = progMap.get(meta.baseName);
      if (!entry) return;
      if (!isArray) {
        if (meta.startIndex >= 0 && meta.startIndex < entry.units.length) {
          entry.units[meta.startIndex] = Number(vals) | 0;
        }
        return;
      }
      if (!vals || typeof vals.length !== 'number') return;
      const off = Math.max(0, Number(srcOffset) || 0);
      const rem = vals.length - off;
      const maxLen = srcLength !== undefined ? Math.min(rem, Math.max(0, Number(srcLength) || 0)) : rem;
      for (let k = 0; k < maxLen; k++) {
        const dst = meta.startIndex + k;
        if (dst >= 0 && dst < entry.units.length) {
          entry.units[dst] = Number(vals[off + k]) | 0;
        }
      }
    },
    setTexDim(tex, w, h) {
      if (!tex || !(w > 0) || !(h > 0)) return;
      spy.texDims.set(tex, { width: Number(w), height: Number(h) });
    },
    getTexDim(tex) {
      return tex ? spy.texDims.get(tex) || null : null;
    },
    attachToFb(fid, attachment, kind, obj) {
      if (!(fid > 0)) return;
      let attMap = spy.fbAttachments.get(fid);
      if (!attMap) {
        attMap = new Map();
        spy.fbAttachments.set(fid, attMap);
      }
      const prev = attMap.get(attachment);
      if (prev && prev.kind === 'tex' && prev.obj && prev.obj !== obj) {
        let stillReferenced = false;
        for (const [k, v] of attMap.entries()) {
          if (k !== attachment && v && v.kind === 'tex' && v.obj === prev.obj) {
            stillReferenced = true;
            break;
          }
        }
        if (!stillReferenced) {
          const owners = spy.texOwners.get(prev.obj);
          if (owners) owners.delete(fid);
        }
      }
      if (!obj) {
        attMap.delete(attachment);
        return;
      }
      attMap.set(attachment, { kind, obj });
      if (kind === 'tex') {
        let owners = spy.texOwners.get(obj);
        if (!owners) {
          owners = new Set();
          spy.texOwners.set(obj, owners);
        }
        owners.add(fid);
      }
    },
    getFbDims(fid) {
      if (!(fid > 0)) return { width: 0, height: 0 };
      const attMap = spy.fbAttachments.get(fid);
      if (!attMap) return { width: 0, height: 0 };
      let maxW = 0;
      let maxH = 0;
      for (const att of attMap.values()) {
        if (!att || !att.obj) continue;
        const d = att.kind === 'tex' ? spy.texDims.get(att.obj) : spy.rbDims.get(att.obj);
        if (d) {
          if (d.width > maxW) maxW = d.width;
          if (d.height > maxH) maxH = d.height;
        }
      }
      return { width: maxW, height: maxH };
    },
    newBucket(ts) {
      return {
        frameId: ++spy.frameId,
        ts: ts || performance.now(),
        totalDraws: 0,
        byCanvas: Object.create(null),
      };
    },
    newCanvasBucket(canvasId) {
      return {
        canvasId,
        totalDraws: 0,
        fbDraws: Object.create(null),
        fbDims: Object.create(null),
        fullViewportLowDraws: 0,
        postPassFbos: Object.create(null),
        defaultFbFullDraws: 0,
        defaultFbSubrectScissors: 0,
        defaultFbSubrectDraws: 0,
        sampledFbos: Object.create(null),
        blitEdges: Object.create(null),
        usedPrograms: new Set(),
      };
    },
    getCanvasBucket(b, canvasId) {
      if (!b) return null;
      const key = String(canvasId || 0);
      let cb = b.byCanvas[key];
      if (!cb) {
        cb = spy.newCanvasBucket(Number(canvasId || 0));
        b.byCanvas[key] = cb;
      }
      return cb;
    },
    finalizeCanvasBucket(cb) {
      const effectiveSampled = Object.assign(Object.create(null), cb.sampledFbos);
      const queue = Object.keys(effectiveSampled).map(Number);
      while (queue.length) {
        const dst = queue.shift();
        const srcs = cb.blitEdges[dst] || [];
        for (const src of srcs) {
          if (!effectiveSampled[src]) {
            effectiveSampled[src] = true;
            queue.push(src);
          }
        }
      }

      const fbEntries = Object.entries(cb.fbDraws);
      let distinctOffscreenFbos = 0;
      const sceneFboIds = new Set();
      let validFboDraws = 0;
      for (const [fidStr, cnt] of fbEntries) {
        const fid = Number(fidStr);
        if (fid > 0) {
          distinctOffscreenFbos++;
          const dims = cb.fbDims[fid] || spy.getFbDims(fid);
          const validSize = dims.width >= 128 && dims.height >= 128;
          const wasSampled = Boolean(effectiveSampled[fid]);
          if (validSize && wasSampled) {
            validFboDraws += cnt;
            if (cnt >= 5) sceneFboIds.add(fid);
          }
        }
      }
      const sceneFbos = sceneFboIds.size;

      let validPostFbos = 0;
      for (const fidStr of Object.keys(cb.postPassFbos)) {
        const fid = Number(fidStr);
        if (sceneFboIds.has(fid)) continue;
        const cnt = cb.fbDraws[fid] || 0;
        const dims = cb.fbDims[fid] || spy.getFbDims(fid);
        if (cnt >= 1 && cnt <= 4 && dims.width >= 128 && dims.height >= 128 && effectiveSampled[fid]) {
          validPostFbos++;
        }
      }
      const postPasses = validPostFbos + (cb.defaultFbFullDraws > 0 ? 1 : 0);
      return {
        canvasId: cb.canvasId,
        totalDraws: cb.totalDraws,
        distinctOffscreenFbos,
        sceneFbos,
        postPasses,
        validFboDraws,
        fullViewportLowDraws: cb.fullViewportLowDraws,
        defaultFbSubrectScissors: cb.defaultFbSubrectScissors,
        defaultFbSubrectDraws: cb.defaultFbSubrectDraws,
        fbDraws: cb.fbDraws,
        usedPrograms: cb.usedPrograms ? cb.usedPrograms.size : 0,
      };
    },
    finalizeBucket(b) {
      if (!b) return null;
      const byCanvasSummary = Object.create(null);
      let primary = null;
      let maxSubrectDraws = 0;
      let maxSubrectScissors = 0;

      for (const [cidStr, cb] of Object.entries(b.byCanvas)) {
        const cid = Number(cidStr);
        const res = spy.finalizeCanvasBucket(cb);
        byCanvasSummary[cidStr] = {
          canvasId: cid,
          totalDraws: res.totalDraws,
          distinctOffscreenFbos: res.distinctOffscreenFbos,
          sceneFbos: res.sceneFbos,
          postPasses: res.postPasses,
          validFboDraws: res.validFboDraws,
          defaultFbSubrectDraws: res.defaultFbSubrectDraws,
          defaultFbSubrectScissors: res.defaultFbSubrectScissors,
          usedPrograms: res.usedPrograms,
        };

        const c = canvasById.get(cid);
        if (c && cb.totalDraws > 0) {
          const rawSt = canvasStats.get(c);
          const vis = getCanvasVisibility(c);
          const isVis = Boolean(vis && vis.visible);
          const isOccluded = Boolean(vis && vis.occluded);
          byCanvasSummary[cidStr].visible = isVis;
          byCanvasSummary[cidStr].occluded = isOccluded;
          if (vis) byCanvasSummary[cidStr].occludedCount = vis.occludedCount;

          canvasValidatedStats.set(c, {
            sceneFbos: res.sceneFbos,
            postPasses: res.postPasses,
            validFboDraws: res.validFboDraws,
            draws: rawSt ? rawSt.draws : res.totalDraws,
            defaultFbSubrectDraws: res.defaultFbSubrectDraws,
            defaultFbSubrectScissors: res.defaultFbSubrectScissors,
            occluded: isOccluded,
          });

          if (isVis) {
            if (res.defaultFbSubrectDraws > maxSubrectDraws) maxSubrectDraws = res.defaultFbSubrectDraws;
            if (res.defaultFbSubrectScissors > maxSubrectScissors) maxSubrectScissors = res.defaultFbSubrectScissors;

            const cand = {
              res,
              qualified: (res.sceneFbos >= 4 && res.postPasses >= 3) ? 1 : 0,
              valScore: res.sceneFbos * 1e6 + res.postPasses * 1e3 + res.validFboDraws,
              draws: rawSt ? rawSt.draws : res.totalDraws,
              area: vis.area,
            };
            if (isBetterCanvasCandidate(cand, primary)) {
              primary = cand;
            }
          }
        }
      }

      const pRes = primary ? primary.res : null;
      return {
        frameId: b.frameId,
        totalDraws: b.totalDraws,
        primaryCanvasId: pRes ? pRes.canvasId : 0,
        distinctOffscreenFbos: pRes ? pRes.distinctOffscreenFbos : 0,
        sceneFbos: pRes ? pRes.sceneFbos : 0,
        postPasses: pRes ? pRes.postPasses : 0,
        validFboDraws: pRes ? pRes.validFboDraws : 0,
        fullViewportLowDraws: pRes ? pRes.fullViewportLowDraws : 0,
        defaultFbSubrectScissors: maxSubrectScissors,
        defaultFbSubrectDraws: maxSubrectDraws,
        fbDraws: pRes ? pRes.fbDraws : Object.create(null),
        byCanvas: byCanvasSummary,
      };
    },
    getFbId(fb, canvasId = 0) {
      if (!fb) return 0;
      let id = spy.fbIds.get(fb);
      if (!id) {
        id = spy.nextFbId++;
        spy.fbIds.set(fb, id);
      }
      if (canvasId > 0 && !spy.fbCanvasIds.has(id)) {
        spy.fbCanvasIds.set(id, canvasId);
      }
      return id;
    },
    recordDraw(ctxState) {
      const canvasId = ctxState.canvas ? getCanvasId(ctxState.canvas) : 0;
      if (ctxState.canvas) {
        let st = canvasStats.get(ctxState.canvas);
        if (!st) {
          st = { draws: 0, fboDraws: 0 };
          canvasStats.set(ctxState.canvas, st);
        }
        st.draws++;
        if (ctxState.drawFbId > 0) {
          st.fboDraws++;
        }
      }
      const b = spy.active || spy.syncBucket;
      if (!b) return;
      b.totalDraws++;
      const cb = spy.getCanvasBucket(b, canvasId);
      cb.totalDraws++;
      const fid = ctxState.drawFbId;
      cb.fbDraws[fid] = (cb.fbDraws[fid] || 0) + 1;
      if (fid > 0) {
        cb.fbDims[fid] = spy.getFbDims(fid);
      }

      if (ctxState.currentProgram) {
        cb.usedPrograms.add(ctxState.currentProgram);
        if (!spy.usedProgs.has(ctxState.currentProgram)) {
          spy.usedProgs.add(ctxState.currentProgram);
          window.__WEBGL_DIAG__.usedShaderPrograms++;
        }
      }

      let sampledValidOffscreen = false;
      if (ctxState.currentProgram) {
        const progMap = spy.progSamplers.get(ctxState.currentProgram);
        if (progMap && progMap.size > 0) {
          for (const entry of progMap.values()) {
            for (let k = 0; k < entry.units.length; k++) {
              const unitEnum = 0x84C0 + (entry.units[k] | 0);
              const tex = ctxState.unitTexByUnit[unitEnum + ':' + entry.texTarget];
              if (!tex) continue;
              const owners = spy.texOwners.get(tex);
              if (owners) {
                for (const ownerFid of owners) {
                  const ownerCid = spy.fbCanvasIds.get(ownerFid);
                  if (ownerFid > 0 && ownerFid !== fid && (!ownerCid || ownerCid === canvasId)) {
                    cb.sampledFbos[ownerFid] = true;
                    const odim = spy.getFbDims(ownerFid);
                    cb.fbDims[ownerFid] = odim;
                    if (odim.width >= 128 && odim.height >= 128) {
                      sampledValidOffscreen = true;
                    }
                  }
                }
              }
            }
          }
        }
      }

      const cw = ctxState.canvas ? ctxState.canvas.width : 1280;
      const ch = ctxState.canvas ? ctxState.canvas.height : 720;
      const canvasArea = Math.max(1, cw * ch);
      const vp = ctxState.viewport;
      const vpArea = Math.max(0, vp[2]) * Math.max(0, vp[3]);
      const isFullVp = vp[2] >= cw * 0.85 && vp[3] >= ch * 0.85;

      if (fid === 0) {
        const sc = ctxState.scissor;
        const scArea = Math.max(0, sc[2]) * Math.max(0, sc[3]);
        const isSubrectScissor = ctxState.scissorTest && scArea < canvasArea * 0.75;
        const isSubrectVp = vpArea < canvasArea * 0.75;
        if (isSubrectScissor || isSubrectVp) {
          cb.defaultFbSubrectScissors++;
          cb.defaultFbSubrectDraws++;
        } else if (isFullVp && sampledValidOffscreen) {
          cb.defaultFbFullDraws++;
        }
      } else {
        const fdim = cb.fbDims[fid] || spy.getFbDims(fid);
        const refW = fdim.width > 0 ? fdim.width : cw;
        const refH = fdim.height > 0 ? fdim.height : ch;
        const isFullFbVp = vp[2] >= refW * 0.85 && vp[3] >= refH * 0.85;
        if (isFullFbVp && cb.fbDraws[fid] <= 4) {
          cb.fullViewportLowDraws++;
          cb.postPassFbos[fid] = true;
        } else if (cb.fbDraws[fid] > 4 || !isFullFbVp) {
          delete cb.postPassFbos[fid];
        }
      }
    },
    resetSync() {
      spy.syncBucket = spy.newBucket(performance.now());
    },
    snapshotSync() {
      return spy.finalizeBucket(spy.syncBucket);
    },
    sliceLast(n = 6) {
      return spy.history.slice(-n);
    },
    setFrameGate(v) {
      spy.gated = Boolean(v);
      if (!spy.gated && spy.gatedQueue.length) {
        const q = spy.gatedQueue.splice(0, spy.gatedQueue.length);
        for (const item of q) _origRaf(item.wrapped);
      }
    },
    stepOneFrame() {
      return new Promise((resolve) => {
        const q = spy.gatedQueue.splice(0, spy.gatedQueue.length);
        if (!q.length) {
          resolve(false);
          return;
        }
        const now = performance.now();
        for (const item of q) {
          try { item.wrapped(now); } catch (e) { console.error(e); }
        }
        resolve(true);
      });
    },
  };
  window.__WEBGL_SPY__ = spy;

  const _origRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function(cb) {
    const wrapped = (ts) => {
      const prev = spy.active;
      spy.active = spy.newBucket(ts);
      try {
        return cb(ts);
      } finally {
        if (spy.active && spy.active.totalDraws > 0) {
          spy.history.push(spy.finalizeBucket(spy.active));
          if (spy.history.length > 24) spy.history.shift();
        }
        spy.active = prev;
      }
    };
    if (spy.gated) {
      const id = Math.floor(Math.random() * 1e9) + 1;
      spy.gatedQueue.push({ id, wrapped });
      return id;
    }
    return _origRaf(wrapped);
  };

  function hookGlProto(proto) {
    if (!proto || proto.__spyHooked) return;
    proto.__spyHooked = true;
    const stateMap = new WeakMap();
    function getState(gl) {
      let s = stateMap.get(gl);
      if (!s) {
        const targetCanvas = ctxToCanvas.get(gl) || gl.canvas;
        const cw = targetCanvas ? targetCanvas.width : 1280;
        const ch = targetCanvas ? targetCanvas.height : 720;
        s = {
          canvas: targetCanvas,
          boundFbId: 0,
          drawFbId: 0,
          readFbId: 0,
          scissorTest: false,
          scissor: [0, 0, cw, ch],
          viewport: [0, 0, cw, ch],
          activeUnit: 0x84C0,
          boundTexByTarget: Object.create(null),
          unitTexByUnit: Object.create(null),
          boundRenderbuffer: null,
          currentProgram: null,
        };
        stateMap.set(gl, s);
      }
      return s;
    }

    const origBindFb = proto.bindFramebuffer;
    proto.bindFramebuffer = function(target, fb) {
      const s = getState(this);
      const cid = s.canvas ? getCanvasId(s.canvas) : 0;
      const fid = spy.getFbId(fb, cid);
      if (target === this.FRAMEBUFFER || target === 0x8D40) {
        s.drawFbId = fid;
        s.readFbId = fid;
        s.boundFbId = fid;
      } else if (target === 0x8CA9) {
        s.drawFbId = fid;
        s.boundFbId = fid;
      } else if (target === 0x8CA8) {
        s.readFbId = fid;
      }
      return origBindFb.call(this, target, fb);
    };

    const origActiveTex = proto.activeTexture;
    if (typeof origActiveTex === 'function') {
      proto.activeTexture = function(texture) {
        getState(this).activeUnit = texture;
        return origActiveTex.call(this, texture);
      };
    }

    const origBindTex = proto.bindTexture;
    if (typeof origBindTex === 'function') {
      proto.bindTexture = function(target, tex) {
        const s = getState(this);
        s.boundTexByTarget[target] = tex;
        s.unitTexByUnit[s.activeUnit + ':' + target] = tex;
        return origBindTex.call(this, target, tex);
      };
    }

    const origTexImage2D = proto.texImage2D;
    if (typeof origTexImage2D === 'function') {
      proto.texImage2D = function(...args) {
        const target = args[0];
        const level = args[1];
        const bindTarget = (target >= 0x8515 && target <= 0x851A) ? 0x8513 : target;
        const tex = getState(this).boundTexByTarget[bindTarget];
        if (tex && (level === 0 || !spy.getTexDim(tex))) {
          if (args.length >= 9 && typeof args[3] === 'number' && typeof args[4] === 'number') {
            spy.setTexDim(tex, args[3], args[4]);
          } else if (args.length >= 6 && args[5] && typeof args[5] === 'object') {
            const src = args[5];
            const w = src.videoWidth || src.naturalWidth || src.width || 0;
            const h = src.videoHeight || src.naturalHeight || src.height || 0;
            if (w > 0 && h > 0) spy.setTexDim(tex, w, h);
          }
        }
        return origTexImage2D.apply(this, args);
      };
    }

    const origTexStorage2D = proto.texStorage2D;
    if (typeof origTexStorage2D === 'function') {
      proto.texStorage2D = function(target, levels, internalformat, width, height) {
        const tex = getState(this).boundTexByTarget[target];
        if (tex && width > 0 && height > 0) spy.setTexDim(tex, width, height);
        return origTexStorage2D.call(this, target, levels, internalformat, width, height);
      };
    }

    const origBindRb = proto.bindRenderbuffer;
    if (typeof origBindRb === 'function') {
      proto.bindRenderbuffer = function(target, rb) {
        getState(this).boundRenderbuffer = rb;
        return origBindRb.call(this, target, rb);
      };
    }

    const origRbStorage = proto.renderbufferStorage;
    if (typeof origRbStorage === 'function') {
      proto.renderbufferStorage = function(target, internalformat, width, height) {
        const rb = getState(this).boundRenderbuffer;
        if (rb && width > 0 && height > 0) spy.rbDims.set(rb, { width, height });
        return origRbStorage.call(this, target, internalformat, width, height);
      };
    }

    const origRbStorageMs = proto.renderbufferStorageMultisample;
    if (typeof origRbStorageMs === 'function') {
      proto.renderbufferStorageMultisample = function(target, samples, internalformat, width, height) {
        const rb = getState(this).boundRenderbuffer;
        if (rb && width > 0 && height > 0) spy.rbDims.set(rb, { width, height });
        return origRbStorageMs.call(this, target, samples, internalformat, width, height);
      };
    }

    const origFbTex2D = proto.framebufferTexture2D;
    if (typeof origFbTex2D === 'function') {
      proto.framebufferTexture2D = function(target, attachment, textarget, texture, level) {
        if (target === this.FRAMEBUFFER || target === 0x8D40 || target === 0x8CA9) {
          spy.attachToFb(getState(this).drawFbId, attachment, 'tex', texture);
        }
        return origFbTex2D.call(this, target, attachment, textarget, texture, level);
      };
    }

    const origFbRb = proto.framebufferRenderbuffer;
    if (typeof origFbRb === 'function') {
      proto.framebufferRenderbuffer = function(target, attachment, renderbuffertarget, renderbuffer) {
        if (target === this.FRAMEBUFFER || target === 0x8D40 || target === 0x8CA9) {
          spy.attachToFb(getState(this).drawFbId, attachment, 'rb', renderbuffer);
        }
        return origFbRb.call(this, target, attachment, renderbuffertarget, renderbuffer);
      };
    }

    const origBlitFb = proto.blitFramebuffer;
    if (typeof origBlitFb === 'function') {
      proto.blitFramebuffer = function(...args) {
        const s = getState(this);
        const b = spy.active || spy.syncBucket;
        if (b && s.readFbId > 0 && s.readFbId !== s.drawFbId) {
          const cid = s.canvas ? getCanvasId(s.canvas) : 0;
          const cb = spy.getCanvasBucket(b, cid);
          const rdim = spy.getFbDims(s.readFbId);
          cb.fbDims[s.readFbId] = rdim;
          if (s.drawFbId === 0) {
            cb.sampledFbos[s.readFbId] = true;
            const cw = s.canvas ? s.canvas.width : 1280;
            const ch = s.canvas ? s.canvas.height : 720;
            const dstW = args.length >= 8 ? Math.abs(Number(args[6]) - Number(args[4])) : cw;
            const dstH = args.length >= 8 ? Math.abs(Number(args[7]) - Number(args[5])) : ch;
            if (dstW >= cw * 0.85 && dstH >= ch * 0.85 && rdim.width >= 128 && rdim.height >= 128) {
              cb.defaultFbFullDraws++;
            }
          } else {
            cb.fbDims[s.drawFbId] = spy.getFbDims(s.drawFbId);
            (cb.blitEdges[s.drawFbId] ||= []).push(s.readFbId);
          }
        }
        return origBlitFb.apply(this, args);
      };
    }

    const origLinkProg = proto.linkProgram;
    if (typeof origLinkProg === 'function') {
      proto.linkProgram = function(program) {
        const ret = origLinkProg.call(this, program);
        try {
          if (program && this.getProgramParameter(program, this.LINK_STATUS)) {
            spy.inspectProgramSamplers(this, program);
          }
        } catch {}
        return ret;
      };
    }

    const origGetUniformLoc = proto.getUniformLocation;
    if (typeof origGetUniformLoc === 'function') {
      proto.getUniformLocation = function(program, name) {
        const loc = origGetUniformLoc.call(this, program, name);
        if (loc) spy.recordUniformLocation(program, name, loc);
        return loc;
      };
    }

    const origUniform1i = proto.uniform1i;
    if (typeof origUniform1i === 'function') {
      proto.uniform1i = function(location, v0) {
        spy.setSamplerUniform(location, v0, false);
        return origUniform1i.call(this, location, v0);
      };
    }

    const origUniform1iv = proto.uniform1iv;
    if (typeof origUniform1iv === 'function') {
      proto.uniform1iv = function(location, value, srcOffset, srcLength) {
        spy.setSamplerUniform(location, value, true, srcOffset, srcLength);
        return origUniform1iv.apply(this, arguments);
      };
    }

    const origUseProg = proto.useProgram;
    if (typeof origUseProg === 'function') {
      proto.useProgram = function(program) {
        getState(this).currentProgram = program;
        return origUseProg.call(this, program);
      };
    }

    const origEnable = proto.enable;
    proto.enable = function(cap) {
      if (cap === this.SCISSOR_TEST || cap === 0x0C11) getState(this).scissorTest = true;
      return origEnable.call(this, cap);
    };

    const origDisable = proto.disable;
    proto.disable = function(cap) {
      if (cap === this.SCISSOR_TEST || cap === 0x0C11) getState(this).scissorTest = false;
      return origDisable.call(this, cap);
    };

    const origScissor = proto.scissor;
    proto.scissor = function(x, y, w, h) {
      getState(this).scissor = [x, y, w, h];
      return origScissor.call(this, x, y, w, h);
    };

    const origViewport = proto.viewport;
    proto.viewport = function(x, y, w, h) {
      getState(this).viewport = [x, y, w, h];
      return origViewport.call(this, x, y, w, h);
    };

    for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      if (typeof proto[fn] === 'function') {
        const origDraw = proto[fn];
        proto[fn] = function(...args) {
          spy.recordDraw(getState(this));
          return origDraw.apply(this, args);
        };
      }
    }
  }

  if (typeof WebGL2RenderingContext !== 'undefined') hookGlProto(WebGL2RenderingContext.prototype);
  if (typeof WebGLRenderingContext !== 'undefined') hookGlProto(WebGLRenderingContext.prototype);

  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
    const isGl = type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl';
    const ctx = _origGetCtx.call(this, type, isGl ? Object.assign({ preserveDrawingBuffer: true }, attrs || {}) : attrs);
    if (ctx && isGl) {
      webglCanvases.add(this);
      ctxToCanvas.set(ctx, this);
      getCanvasId(this);
      if (!canvasStats.has(this)) {
        canvasStats.set(this, { draws: 0, fboDraws: 0 });
      }
      if (!canvasValidatedStats.has(this)) {
        canvasValidatedStats.set(this, {
          sceneFbos: 0,
          postPasses: 0,
          validFboDraws: 0,
          draws: 0,
          defaultFbSubrectDraws: 0,
          defaultFbSubrectScissors: 0,
        });
      }
      this.addEventListener('webglcontextlost', () => { window.__WEBGL_DIAG__.contextLost = true; });
      if (!ctx.__diagHooked) {
        ctx.__diagHooked = true;
        const origCompile = ctx.compileShader.bind(ctx);
        ctx.compileShader = (sh) => {
          origCompile(sh);
          if (!ctx.getShaderParameter(sh, ctx.COMPILE_STATUS)) {
            window.__WEBGL_DIAG__.shaderErrors.push(ctx.getShaderInfoLog(sh) || 'compileShader failed');
          }
        };
        const origLink = ctx.linkProgram.bind(ctx);
        ctx.linkProgram = (pr) => {
          origLink(pr);
          if (!ctx.getProgramParameter(pr, ctx.LINK_STATUS)) {
            window.__WEBGL_DIAG__.linkErrors.push(ctx.getProgramInfoLog(pr) || 'linkProgram failed');
          } else if (!spy.linkedProgs.has(pr)) {
            spy.linkedProgs.add(pr);
            window.__WEBGL_DIAG__.compiledShaderPrograms++;
          }
        };
      }
    }
    return ctx;
  };
})();
`;

function summarizeSpyFrames(frames) {
  const valid = (frames || []).filter((f) => f && f.totalDraws > 0);
  if (!valid.length) {
    return {
      frameCount: 0,
      minSceneFbosPerFrame: 0,
      maxSceneFbosPerFrame: 0,
      minDistinctOffscreenFbos: 0,
      minPostPassesPerFrame: 0,
      maxDefaultFbSubrectScissors: 0,
      maxDefaultFbSubrectDraws: 0,
      primaryCanvasId: 0,
      primaryCanvasIds: [],
      frames: [],
    };
  }
  const pIds = [...new Set(valid.map((f) => f.primaryCanvasId || 0).filter((id) => id > 0))];
  return {
    frameCount: valid.length,
    minSceneFbosPerFrame: Math.min(...valid.map((f) => f.sceneFbos)),
    maxSceneFbosPerFrame: Math.max(...valid.map((f) => f.sceneFbos)),
    minDistinctOffscreenFbos: Math.min(...valid.map((f) => f.distinctOffscreenFbos)),
    minPostPassesPerFrame: Math.min(...valid.map((f) => f.postPasses)),
    maxDefaultFbSubrectScissors: Math.max(...valid.map((f) => f.defaultFbSubrectScissors)),
    maxDefaultFbSubrectDraws: Math.max(...valid.map((f) => f.defaultFbSubrectDraws ?? f.defaultFbSubrectScissors ?? 0)),
    primaryCanvasId: pIds.length === 1 ? pIds[0] : (valid[valid.length - 1].primaryCanvasId || 0),
    primaryCanvasIds: pIds,
    frames: valid,
  };
}

async function run() {
  const opts = parseArgs(process.argv);
  const absTarget = path.resolve(opts.target);
  const serveRoot = opts.serveRoot ? path.resolve(opts.serveRoot) : path.dirname(absTarget);
  await fs.mkdir(opts.outDir, { recursive: true });

  const chromePath = await findBrowser();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kimi-t2-r2-eval-'));
  const { server, baseUrl } = await startStaticServer(serveRoot);
  const targetUrl = `${baseUrl}/${path.relative(serveRoot, absTarget).replaceAll('\\', '/')}`;
  const { proc, port, targetInfo, cdp } = await launchChromeAndConnect(chromePath, userDataDir);

  const report = {
    target: absTarget,
    url: targetUrl,
    strictOffline: opts.strictOffline,
    duration: BASE_DURATION,
    storyMeta: null,
    canonicalShots: DEFAULT_CANONICAL_SHOTS,
    l1_runtime: {},
    director_telemetry: {},
    shots: {},
    micro_shots: {},
    interaction_shots: {},
    r2_probes: {
      webgl_spy: {},
      webgl_diag: {},
      cover_play_seq: [],
      cover_seek_seq: [],
      finale_play_seq: [],
      finale_seek_seq: [],
      cover_gutter_shots: {},
      finale_gutter_shots: {},
      cover_dom: {},
      finale_dom: {},
      callouts: {},
      protagonist: {},
      inspector: {},
      camera_cuts: { ch1: [], ch3: [] },
      lens: {},
      debug_passes: {},
      stepped_mode: {},
      seek_boundary: {},
      audio: {},
      mobile_cover: {},
      r2_diagnostics: null,
    },
  };

  try {

    const exceptions = [];
    const consoleErrors = [];
    const externalReqs = [];

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELOAD_SPY_SCRIPT });

    cdp.on('Runtime.exceptionThrown', (p) => {
      exceptions.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'JS Exception');
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        consoleErrors.push((p.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    cdp.on('Log.entryAdded', (p) => {
      if (p.entry?.level === 'error') consoleErrors.push(p.entry.text);
    });
    cdp.on('Network.requestWillBeSent', (p) => {
      const u = p.request?.url || '';
      if (/^https?:\/\//i.test(u) && !u.startsWith('http://127.0.0.1:') && !u.startsWith('http://localhost:')) {
        externalReqs.push(u);
      }
    });

    const loadDone = new Promise((resolve) => cdp.on('Page.loadEventFired', resolve));
    await cdp.send('Page.navigate', { url: targetUrl });
    await Promise.race([loadDone, sleep(15000)]);
    await sleep(opts.waitMs);

    // 1) L1 + 650ms rAF FPS + storyMeta
    const perfInfo = await evalJs(cdp, `(async () => {
      const times = [];
      let prev = performance.now();
      await new Promise((resolve) => {
        const end = prev + 650;
        function step(now) {
          times.push(now - prev);
          prev = now;
          if (now < end) requestAnimationFrame(step);
          else resolve();
        }
        requestAnimationFrame(step);
      });
      const avgMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
      const canvases = Array.from(document.querySelectorAll('canvas'));
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const dir = window.__DIRECTOR__;
      const hasDirector = Boolean(dir && typeof dir.seek === 'function');
      const storyMeta = (dir && typeof dir.getStoryMeta === 'function') ? dir.getStoryMeta() : null;
      const duration = (dir && Number(dir.duration) > 0) ? Number(dir.duration) : (storyMeta && Number(storyMeta.duration) > 0 ? Number(storyMeta.duration) : 42.0);
      return {
        title: document.title,
        overflow,
        canvasCount: canvases.length,
        canvasSizes: canvases.map(c => [c.width, c.height]),
        rafFrames: times.length,
        avgFrameMs: Number(avgMs.toFixed(2)),
        estFps: avgMs > 0 ? Number((1000 / avgMs).toFixed(1)) : 0,
        webglDiag: window.__WEBGL_DIAG__,
        hasDirector,
        duration,
        storyMeta,
      };
    })()`);

    const hasDirector = Boolean(perfInfo?.hasDirector);
    const duration = Number(perfInfo?.duration || BASE_DURATION);
    const scale = duration / BASE_DURATION;
    const storyMeta = perfInfo?.storyMeta || null;
    report.duration = duration;
    report.storyMeta = storyMeta;

    // Resolve canonical 12 shots for variable story duration
    const canonicalTimes = Array.isArray(storyMeta?.canonicalTimes) && storyMeta.canonicalTimes.length === 12
      ? storyMeta.canonicalTimes.map(Number)
      : DEFAULT_CANONICAL_SHOTS.map((s) => Number((s.t * scale).toFixed(3)));
    const canonicalShots = DEFAULT_CANONICAL_SHOTS.map((s, idx) => ({ ...s, t: canonicalTimes[idx] }));
    report.canonicalShots = canonicalShots;

    const chapterProbeTimes = Array.isArray(storyMeta?.chapterProbeTimes) && storyMeta.chapterProbeTimes.length === 4
      ? storyMeta.chapterProbeTimes.map(Number)
      : [canonicalShots[2].t, canonicalShots[4].t, canonicalShots[6].t, canonicalShots[9].t];

    const interactionProbes = DEFAULT_INTERACTION_TIMES.map((p, idx) => ({
      ch: p.ch,
      name: p.name,
      t: Array.isArray(storyMeta?.interactionTimes) && storyMeta.interactionTimes.length === 4
        ? Number(storyMeta.interactionTimes[idx])
        : Number((p.baseT * scale).toFixed(3)),
    }));

    const microSamples = MICRO_SPECS.map((m) => {
      const base = canonicalShots.find((c) => c.id === m.baseShot);
      return { ...m, t: base ? base.t : 0 };
    });

    if (hasDirector) {
      await evalJs(cdp, `window.__DIRECTOR__.setPlaying && window.__DIRECTOR__.setPlaying(false);`);

      // 2) R1 12 Canonical Shots
      const shotStates = {};
      for (const s of canonicalShots) {
        const st = await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${s.t});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          return window.__DIRECTOR__.getState ? window.__DIRECTOR__.getState() : { t: ${s.t} };
        })()`);
        shotStates[s.id] = st;
        report.shots[s.id] = await capturePng(cdp, path.join(opts.outDir, `${s.id}.png`));
      }

      // Finale t2
      const finaleT2 = Number(((canonicalShots[11].t + 1.2 * scale) < duration ? (canonicalShots[11].t + 1.2 * scale) : Math.max(canonicalShots[11].t + 0.5, duration - 0.3)).toFixed(3));
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${finaleT2});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      report.shots.finale_t2 = await capturePng(cdp, path.join(opts.outDir, 'finale_t2.png'));

      // Determinism check (return to frame_05 timestamp)
      const detT = canonicalShots[4].t;
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${detT});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      report.shots.det_check_t14_5 = await capturePng(cdp, path.join(opts.outDir, 'det_check_t14_5.png'));

      // 5 Micro-step samples
      for (const m of microSamples) {
        await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${(m.t + m.dt).toFixed(3)});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        report.micro_shots[m.id] = {
          base: report.shots[m.baseShot],
          stepped: await capturePng(cdp, path.join(opts.outDir, `micro_${m.id}.png`)),
          t: m.t,
          dt: m.dt,
        };
      }

      // 4 Per-chapter interaction probes
      for (const pr of interactionProbes) {
        await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.resetInteractions && window.__DIRECTOR__.resetInteractions();
          window.__DIRECTOR__.seek(${pr.t});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        const beforePath = await capturePng(cdp, path.join(opts.outDir, `inter_${pr.name}_before.png`));

        await evalJs(cdp, `(async () => {
          if (window.__DIRECTOR__.triggerChapterAction) {
            window.__DIRECTOR__.triggerChapterAction(${pr.ch});
          } else {
            const btn = document.querySelector('[data-toy-ch="${pr.ch}"]');
            if (btn) btn.click();
          }
          window.__DIRECTOR__.seek(${pr.t});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        const afterPath = await capturePng(cdp, path.join(opts.outDir, `inter_${pr.name}_after.png`));
        report.interaction_shots[pr.name] = { ch: pr.ch, before: beforePath, after: afterPath };
      }
      await evalJs(cdp, `window.__DIRECTOR__.resetInteractions && window.__DIRECTOR__.resetInteractions();`);

      // ==================== R2 PROBES ====================

      // 3A) Cover Playing WebGL2 Spy + 4 Consecutive Single-rAF Captures (detects 1/4 round-robin lag!)
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${(0.35 * scale).toFixed(3)});
        window.__DIRECTOR__.setPlaying && window.__DIRECTOR__.setPlaying(true);
        for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r));
      })()`);
      const coverPlayRaw = await evalJs(cdp, `window.__WEBGL_SPY__.sliceLast(6)`);
      report.r2_probes.webgl_spy.cover_playing = summarizeSpyFrames(coverPlayRaw);

      await evalJs(cdp, `window.__WEBGL_SPY__.setFrameGate(true)`);
      for (let k = 0; k < 4; k++) {
        if (k > 0) {
          await sleep(30);
          await evalJs(cdp, `window.__WEBGL_SPY__.stepOneFrame()`);
        }
        const p = await capturePng(cdp, path.join(opts.outDir, `cov_play_${k}.png`));
        report.r2_probes.cover_play_seq.push(p);
      }
      await evalJs(cdp, `window.__WEBGL_SPY__.setFrameGate(false)`);

      // 3B) Cover Paused WebGL2 Spy + 50ms Seek Sequence + Cover DOM + Cover Gutter Pair
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.setPlaying && window.__DIRECTOR__.setPlaying(false);
        window.__WEBGL_SPY__.resetSync();
        window.__DIRECTOR__.seek(${canonicalShots[0].t});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      const covPauseSync = await evalJs(cdp, `window.__WEBGL_SPY__.snapshotSync()`);
      const covPauseRaf = await evalJs(cdp, `window.__WEBGL_SPY__.sliceLast(2)`);
      const covPauseFrames = (covPauseSync && covPauseSync.totalDraws > 0) ? [covPauseSync] : covPauseRaf;
      report.r2_probes.webgl_spy.cover_paused = summarizeSpyFrames(covPauseFrames);
      const expectedCovCanvasId = Number(
        report.r2_probes.webgl_spy.cover_paused?.primaryCanvasId ||
        report.r2_probes.webgl_spy.cover_playing?.primaryCanvasId ||
        0
      );
      const covScreen1 = await capturePng(cdp, path.join(opts.outDir, 'cov_screen_1.png'));
      const covCanvas1 = await captureWebglCanvasPng(cdp, path.join(opts.outDir, 'cov_canvas_1.png'), expectedCovCanvasId);

      const covDom = await evalJs(cdp, `(() => {
        const panelEls = Array.from(document.querySelectorAll('.cov-panel-frame, [data-cover-panel], [data-panel-idx]'));
        const visiblePanels = panelEls
          .map((el, idx) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return { idx, id: el.id || '', left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, op: Number(cs.opacity), disp: cs.display };
          })
          .filter(r => r.width > 40 && r.height > 40 && r.disp !== 'none' && r.op > 0.05)
          .slice(0, 4);

        const exSels = '#cover-editorial .cov-mast, #cover-cta, #dock, .cov-badge, .cov-live-dot, .brand-pill, #toy-bar, #hud-top';
        const exclusions = Array.from(document.querySelectorAll(exSels))
          .map(el => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return { sel: el.id || el.className, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, disp: cs.display, op: Number(cs.opacity) };
          })
          .filter(r => r.width > 1 && r.height > 1 && r.disp !== 'none' && r.op > 0.02);

        const flapEl = document.querySelector('#cov-split-flap');
        let clockText = '';
        let clockRect = null;
        if (flapEl) {
          const tiles = Array.from(flapEl.querySelectorAll('.sf-tile'));
          if (tiles.length > 0) {
            const digits = tiles.map(t => (t.querySelector('.sf-n')?.textContent || t.textContent || '').trim()[0] || '?');
            clockText = digits.length === 4 ? (digits[0] + digits[1] + ':' + digits[2] + digits[3]) : digits.join('');
          } else {
            clockText = (flapEl.innerText || flapEl.textContent || '').replace(/\\s+/g, '');
          }
          const cr = flapEl.getBoundingClientRect();
          clockRect = { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height };
        }

        const mastIds = ['.cov-title', '.cov-kicker', '.cov-sub', '.brand-pill', '#toy-bar'];
        const mastRects = {};
        for (const s of mastIds) {
          const el = document.querySelector(s);
          if (el) {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            if (r.width > 1 && r.height > 1 && cs.display !== 'none' && Number(cs.opacity) > 0.05) {
              mastRects[s] = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
            }
          }
        }
        return { panels: visiblePanels, exclusions, clockText, clockRect, mastRects };
      })()`);
      report.r2_probes.cover_dom = covDom;

      let covCanvas0 = null;
      let covScreen0 = null;
      for (let k = 0; k < 4; k++) {
        const ts = Number(((0.40 + k * 0.05) * scale).toFixed(3));
        await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${ts});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        const seqShot = await capturePng(cdp, path.join(opts.outDir, `cov_seq_${k}.png`));
        report.r2_probes.cover_seek_seq.push(seqShot);
        if (k === 0) {
          covScreen0 = await capturePng(cdp, path.join(opts.outDir, 'cov_screen_0.png'));
          covCanvas0 = await captureWebglCanvasPng(cdp, path.join(opts.outDir, 'cov_canvas_0.png'), expectedCovCanvasId);
        }
      }
      report.r2_probes.cover_gutter_shots = {
        t0: report.r2_probes.cover_seek_seq[0],
        t1: report.shots.frame_01,
        screen_t0: covScreen0,
        screen_t1: covScreen1,
        canvas_t0: covCanvas0 ? covCanvas0.path : null,
        canvas_t1: covCanvas1 ? covCanvas1.path : null,
        canvas_id_t0: covCanvas0 ? covCanvas0.canvasId : null,
        canvas_id_t1: covCanvas1 ? covCanvas1.canvasId : null,
        spy_primary_canvas_id: expectedCovCanvasId || null,
        canvas_id_mismatch: Boolean(
          (covCanvas0 && !covCanvas0.ok && covCanvas0.reason === 'primary_canvas_id_mismatch') ||
          (covCanvas1 && !covCanvas1.ok && covCanvas1.reason === 'primary_canvas_id_mismatch')
        ),
        canvas_rect: covCanvas1 ? covCanvas1.rect : (covCanvas0 ? covCanvas0.rect : null),
        body_bg: covCanvas1 ? covCanvas1.bodyBg : (covCanvas0 ? covCanvas0.bodyBg : null),
      };

      // 3C) Finale Playing WebGL2 Spy + 4 Consecutive Single-rAF Captures
      const finStartT = Math.min(duration - 1.5, 37.5 * scale);
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${finStartT.toFixed(3)});
        window.__DIRECTOR__.setPlaying && window.__DIRECTOR__.setPlaying(true);
        for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r));
      })()`);
      const finPlayRaw = await evalJs(cdp, `window.__WEBGL_SPY__.sliceLast(6)`);
      report.r2_probes.webgl_spy.finale_playing = summarizeSpyFrames(finPlayRaw);

      await evalJs(cdp, `window.__WEBGL_SPY__.setFrameGate(true)`);
      for (let k = 0; k < 4; k++) {
        if (k > 0) {
          await sleep(30);
          await evalJs(cdp, `window.__WEBGL_SPY__.stepOneFrame()`);
        }
        const p = await capturePng(cdp, path.join(opts.outDir, `fin_play_${k}.png`));
        report.r2_probes.finale_play_seq.push(p);
      }
      await evalJs(cdp, `window.__WEBGL_SPY__.setFrameGate(false)`);

      // 3D) Finale Paused WebGL2 Spy + 50ms Seek Sequence + Finale DOM
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.setPlaying && window.__DIRECTOR__.setPlaying(false);
        window.__WEBGL_SPY__.resetSync();
        window.__DIRECTOR__.seek(${canonicalShots[11].t});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      const finPauseSync = await evalJs(cdp, `window.__WEBGL_SPY__.snapshotSync()`);
      const finPauseRaf = await evalJs(cdp, `window.__WEBGL_SPY__.sliceLast(2)`);
      const finPauseFrames = (finPauseSync && finPauseSync.totalDraws > 0) ? [finPauseSync] : finPauseRaf;
      report.r2_probes.webgl_spy.finale_paused = summarizeSpyFrames(finPauseFrames);
      const expectedFinCanvasId = Number(
        report.r2_probes.webgl_spy.finale_paused?.primaryCanvasId ||
        report.r2_probes.webgl_spy.finale_playing?.primaryCanvasId ||
        0
      );
      const finCanvas0 = await captureWebglCanvasPng(cdp, path.join(opts.outDir, 'fin_canvas_0.png'), expectedFinCanvasId);
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${finaleT2});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      const finCanvas1 = await captureWebglCanvasPng(cdp, path.join(opts.outDir, 'fin_canvas_1.png'), expectedFinCanvasId);
      report.r2_probes.finale_gutter_shots = {
        t0: report.shots.frame_12,
        t1: report.shots.finale_t2,
        screen_t0: report.shots.frame_12,
        screen_t1: report.shots.finale_t2,
        canvas_t0: finCanvas0 ? finCanvas0.path : null,
        canvas_t1: finCanvas1 ? finCanvas1.path : null,
        canvas_id_t0: finCanvas0 ? finCanvas0.canvasId : null,
        canvas_id_t1: finCanvas1 ? finCanvas1.canvasId : null,
        spy_primary_canvas_id: expectedFinCanvasId || null,
        canvas_id_mismatch: Boolean(
          (finCanvas0 && !finCanvas0.ok && finCanvas0.reason === 'primary_canvas_id_mismatch') ||
          (finCanvas1 && !finCanvas1.ok && finCanvas1.reason === 'primary_canvas_id_mismatch')
        ),
        canvas_rect: finCanvas1 ? finCanvas1.rect : (finCanvas0 ? finCanvas0.rect : null),
        body_bg: finCanvas1 ? finCanvas1.bodyBg : (finCanvas0 ? finCanvas0.bodyBg : null),
      };

      const finDom = await evalJs(cdp, `(() => {
        const panelEls = Array.from(document.querySelectorAll('.comic-frame, .comic-panel, [data-panel-idx]'));
        const visiblePanels = panelEls
          .map((el, idx) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return { idx, id: el.id || '', left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, op: Number(cs.opacity), disp: cs.display };
          })
          .filter(r => r.width > 40 && r.height > 40 && r.disp !== 'none' && r.op > 0.05)
          .slice(0, 4);
        const exSels = '.spread-header, #dock, .comic-tag, .comic-hint, #hud-top, .brand-pill, #toy-bar';
        const exclusions = Array.from(document.querySelectorAll(exSels))
          .map(el => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return { sel: el.id || el.className, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, disp: cs.display, op: Number(cs.opacity) };
          })
          .filter(r => r.width > 1 && r.height > 1 && r.disp !== 'none' && r.op > 0.02);
        return { panels: visiblePanels, exclusions };
      })()`);
      report.r2_probes.finale_dom = finDom;

      for (let k = 0; k < 4; k++) {
        const ts = Number(Math.min(duration - 0.1, (38.00 + k * 0.05) * scale).toFixed(3));
        await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${ts});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        report.r2_probes.finale_seek_seq.push(await capturePng(cdp, path.join(opts.outDir, `fin_seq_${k}.png`)));
      }

      // 4) Callout Legibility + #10 Protagonist 4-Chapter Visibility/IK/Visor/Cloth Probes
      for (let ci = 0; ci < 4; ci++) {
        const chKey = `ch${ci + 1}`;
        const t0 = chapterProbeTimes[ci];
        const t1 = Number((t0 + 0.60).toFixed(3));

        const probe0 = await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${t0});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

          const prot = (typeof window.__DIRECTOR__.getProtagonistProbe === 'function')
            ? window.__DIRECTOR__.getProtagonistProbe(${t0})
            : null;

          // Callouts probe
          const svg = document.querySelector('#svg-callouts');
          const svgHidden = !svg || document.body.classList.contains('hide-callouts') || getComputedStyle(svg).display === 'none' || Number(getComputedStyle(svg).opacity) <= 0.02;
          const calloutItems = [];
          if (!svgHidden && svg) {
            for (const g of svg.querySelectorAll('g')) {
              const gs = getComputedStyle(g);
              if (gs.display === 'none' || Number(gs.opacity) <= 0.05) continue;
              const txtEl = g.querySelector('text');
              const boxEl = g.querySelector('rect') || g;
              const br = boxEl.getBoundingClientRect();
              const tr = txtEl ? txtEl.getBoundingClientRect() : br;
              const fs = txtEl ? parseFloat(getComputedStyle(txtEl).fontSize || txtEl.getAttribute('font-size') || '0') : 0;
              const unionLeft = Math.min(br.left, tr.left);
              const unionTop = Math.min(br.top, tr.top);
              const unionRight = Math.max(br.right, tr.right);
              const unionBottom = Math.max(br.bottom, tr.bottom);
              if (unionRight - unionLeft > 1 && unionBottom - unionTop > 1) {
                calloutItems.push({
                  text: (txtEl?.textContent || '').trim(),
                  fontSize: fs,
                  left: unionLeft,
                  top: unionTop,
                  right: unionRight,
                  bottom: unionBottom,
                  width: unionRight - unionLeft,
                  height: unionBottom - unionTop,
                });
              }
            }
          }
          for (const el of document.querySelectorAll('.callout, [data-callout]')) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || Number(cs.opacity) <= 0.05) continue;
            const r = el.getBoundingClientRect();
            if (r.width > 1 && r.height > 1) {
              calloutItems.push({
                text: (el.innerText || '').trim(),
                fontSize: parseFloat(cs.fontSize || '0'),
                left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
              });
            }
          }
          const hudRects = [];
          for (const sel of ['#hud-top', '#editorial-title', '#dock', '#toy-bar']) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || Number(cs.opacity) <= 0.02 || el.classList.contains('hidden')) continue;
            const r = el.getBoundingClientRect();
            if (r.width > 1 && r.height > 1) {
              hudRects.push({ sel, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
            }
          }
          return { prot, calloutItems, hudRects };
        })()`);

        const pT0 = await capturePng(cdp, path.join(opts.outDir, `prot_${chKey}_t0.png`));

        const probe1 = await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${t1});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          return (typeof window.__DIRECTOR__.getProtagonistProbe === 'function')
            ? window.__DIRECTOR__.getProtagonistProbe(${t1})
            : null;
        })()`);

        const pT1 = await capturePng(cdp, path.join(opts.outDir, `prot_${chKey}_t1.png`));

        report.r2_probes.callouts[chKey] = {
          t: t0,
          items: probe0?.calloutItems || [],
          hudRects: probe0?.hudRects || [],
        };
        report.r2_probes.protagonist[chKey] = {
          t0,
          t1,
          shot_t0: pT0,
          shot_t1: pT1,
          probe_t0: probe0?.prot || null,
          probe_t1: probe1 || null,
        };
      }

      // 5) Director's Inspector, Multi-Camera Cuts (Ch1 & Ch3), Lens, Debug Passes, Stepped Mode & Reset Determinism
      const inspInfo = await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${chapterProbeTimes[0]});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

        let toggleBtn = document.querySelector('[data-director-toggle], [data-inspector-toggle], #btn-inspector, #btn-director');
        if (!toggleBtn) {
          toggleBtn = Array.from(document.querySelectorAll('button')).find(b => /inspector|director|导演|镜/i.test(b.textContent || b.getAttribute('aria-label') || ''));
        }
        let openedVia = null;
        if (toggleBtn) {
          toggleBtn.click();
          openedVia = 'dom_click';
        } else if (typeof window.__DIRECTOR__.setInspectorOpen === 'function') {
          window.__DIRECTOR__.setInspectorOpen(true);
          openedVia = 'api';
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

        const drawer = document.querySelector('#director-inspector, .director-inspector, [data-director-inspector], [data-inspector-drawer]');
        let drawerVisible = false;
        let drawerRect = null;
        if (drawer) {
          const cs = getComputedStyle(drawer);
          const r = drawer.getBoundingClientRect();
          drawerRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
          drawerVisible = cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05 && r.width > 40 && r.height > 40;
        }
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        return {
          hasToggleBtn: Boolean(toggleBtn),
          openedVia,
          drawerFound: Boolean(drawer),
          drawerVisible,
          drawerRect,
          overflow,
        };
      })()`);

      let inspShot = null;
      if (inspInfo?.drawerVisible) {
        inspShot = await capturePng(cdp, path.join(opts.outDir, 'inspector_open.png'));
      }
      report.r2_probes.inspector = { ...inspInfo, screenshot: inspShot };

      // Camera Cuts in Ch1 and Ch3
      for (const [chKey, chIdx, tCut] of [['ch1', 1, chapterProbeTimes[0]], ['ch3', 3, chapterProbeTimes[2]]]) {
        const cutsMeta = await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${tCut});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          if (typeof window.__DIRECTOR__.getCameraCuts === 'function') {
            return { source: 'api', cuts: window.__DIRECTOR__.getCameraCuts(${chIdx}) };
          }
          const btns = Array.from(document.querySelectorAll('[data-cam-cut]'));
          if (btns.length > 0) {
            return { source: 'dom', cuts: btns.map((b, i) => ({ id: b.dataset.camCut || String(i), label: (b.textContent || '').trim() })) };
          }
          return { source: 'none', cuts: [] };
        })()`);

        const cutIds = Array.isArray(cutsMeta?.cuts) ? cutsMeta.cuts.slice(0, 4) : [];
        const capturedCuts = [];
        for (let ci = 0; ci < Math.min(3, cutIds.length); ci++) {
          const cutObj = cutIds[ci];
          const cutId = typeof cutObj === 'string' ? cutObj : (cutObj?.id ?? ci);
          await evalJs(cdp, `(async () => {
            if (typeof window.__DIRECTOR__.setCameraCut === 'function') {
              window.__DIRECTOR__.setCameraCut(${chIdx}, ${JSON.stringify(cutId)});
            } else {
              const btn = document.querySelectorAll('[data-cam-cut]')[${ci}];
              if (btn) btn.click();
            }
            window.__DIRECTOR__.seek(${tCut});
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          })()`);
          const shotPath = await capturePng(cdp, path.join(opts.outDir, `cam_${chKey}_cut${ci}.png`));
          capturedCuts.push({ cutIndex: ci, cutId, path: shotPath });
        }
        report.r2_probes.camera_cuts[chKey] = {
          source: cutsMeta?.source || 'none',
          totalAvailable: Array.isArray(cutsMeta?.cuts) ? cutsMeta.cuts.length : 0,
          captured: capturedCuts,
        };
      }

      // Focal length (24mm vs 85mm) at Ch1
      const lensSupported = await evalJs(cdp, `(() => {
        return typeof window.__DIRECTOR__.setFocalLength === 'function' || Boolean(document.querySelector('[data-focal], input[data-focal-slider], #insp-focal'));
      })()`);
      if (lensSupported) {
        for (const mm of [24, 85]) {
          await evalJs(cdp, `(async () => {
            if (typeof window.__DIRECTOR__.setFocalLength === 'function') {
              window.__DIRECTOR__.setFocalLength(${mm});
            } else {
              const btn = document.querySelector('[data-focal="${mm}"]');
              if (btn) btn.click();
              const inp = document.querySelector('input[data-focal-slider], #insp-focal');
              if (inp) { inp.value = '${mm}'; inp.dispatchEvent(new Event('input', { bubbles: true })); }
            }
            window.__DIRECTOR__.seek(${chapterProbeTimes[0]});
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          })()`);
          report.r2_probes.lens[`mm${mm}`] = await capturePng(cdp, path.join(opts.outDir, `lens_${mm}mm.png`));
        }
        await evalJs(cdp, `typeof window.__DIRECTOR__.setFocalLength === 'function' && window.__DIRECTOR__.setFocalLength(null);`);
      }
      report.r2_probes.lens.supported = Boolean(lensSupported);

      // Debug passes (clay, wireframe, beauty) at Ch1
      const debugSupported = await evalJs(cdp, `(() => {
        return typeof window.__DIRECTOR__.setDebugPass === 'function' || Boolean(document.querySelector('[data-debug-pass]'));
      })()`);
      if (debugSupported) {
        for (const mode of ['clay', 'wire', 'beauty']) {
          await evalJs(cdp, `(async () => {
            if (typeof window.__DIRECTOR__.setDebugPass === 'function') {
              window.__DIRECTOR__.setDebugPass('${mode}');
            } else {
              const btn = document.querySelector('[data-debug-pass="${mode}"], [data-debug-pass="${mode === 'wire' ? 'wireframe' : mode}"]');
              if (btn) btn.click();
            }
            window.__DIRECTOR__.seek(${chapterProbeTimes[0]});
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          })()`);
          report.r2_probes.debug_passes[mode] = await capturePng(cdp, path.join(opts.outDir, `debug_${mode}.png`));
        }
      }
      report.r2_probes.debug_passes.supported = Boolean(debugSupported);

      // Stepped-frame ("on twos") check at Ch4 (off t0/t1 + on t0/t1/t2)
      const steppedSupport = await evalJs(cdp, `(() => {
        return typeof window.__DIRECTOR__.setSteppedMode === 'function' || Boolean(document.querySelector('[data-stepped-mode], #insp-stepped'));
      })()`);
      report.r2_probes.stepped_mode.supported = Boolean(steppedSupport);
      const stepBaseT = interactionProbes[3]?.t ?? chapterProbeTimes[3];
      const stepShortT = Number((stepBaseT + 0.015).toFixed(4));
      const stepLongT = Number((stepBaseT + 0.25).toFixed(4));
      await evalJs(cdp, `(async () => {
        if (typeof window.__DIRECTOR__.setSteppedMode === 'function') window.__DIRECTOR__.setSteppedMode(false);
        window.__DIRECTOR__.seek(${stepBaseT});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      report.r2_probes.stepped_mode.off_t0 = await capturePng(cdp, path.join(opts.outDir, 'stepped_off_t0.png'));
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${stepShortT});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      report.r2_probes.stepped_mode.off_t1 = await capturePng(cdp, path.join(opts.outDir, 'stepped_off_t1.png'));
      if (steppedSupport) {
        await evalJs(cdp, `(async () => {
          if (typeof window.__DIRECTOR__.setSteppedMode === 'function') window.__DIRECTOR__.setSteppedMode(true);
          else {
            const el = document.querySelector('[data-stepped-mode], #insp-stepped');
            if (el) el.click();
          }
          window.__DIRECTOR__.seek(${stepBaseT});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        report.r2_probes.stepped_mode.t0 = await capturePng(cdp, path.join(opts.outDir, 'stepped_on_t0.png'));
        await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${stepShortT});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        report.r2_probes.stepped_mode.t1 = await capturePng(cdp, path.join(opts.outDir, 'stepped_on_t1.png'));
        await evalJs(cdp, `(async () => {
          window.__DIRECTOR__.seek(${stepLongT});
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()`);
        report.r2_probes.stepped_mode.t2 = await capturePng(cdp, path.join(opts.outDir, 'stepped_on_t2.png'));
        await evalJs(cdp, `typeof window.__DIRECTOR__.setSteppedMode === 'function' && window.__DIRECTOR__.setSteppedMode(false);`);
      }

      // Reset Inspector & overrides -> deterministic seek(t14.5) pixel check
      await evalJs(cdp, `(async () => {
        if (typeof window.__DIRECTOR__.resetInspector === 'function') window.__DIRECTOR__.resetInspector();
        if (typeof window.__DIRECTOR__.setInspectorOpen === 'function') window.__DIRECTOR__.setInspectorOpen(false);
        else {
          const d = document.querySelector('#director-inspector, .director-inspector, [data-director-inspector]');
          const tb = document.querySelector('[data-director-toggle], [data-inspector-toggle], #btn-inspector, #btn-director');
          if (d && tb && getComputedStyle(d).display !== 'none') tb.click();
        }
        if (typeof window.__DIRECTOR__.resetInteractions === 'function') window.__DIRECTOR__.resetInteractions();
        window.__DIRECTOR__.seek(${detT});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      report.shots.det_after_inspector_t14_5 = await capturePng(cdp, path.join(opts.outDir, 'det_after_inspector_t14_5.png'));

      // 6) Seek Boundary Clamping (-5 and duration + 10)
      const seekBounds = await evalJs(cdp, `(async () => {
        const sNeg = window.__DIRECTOR__.seek(-5);
        await new Promise(r => requestAnimationFrame(r));
        const stNeg = window.__DIRECTOR__.getState ? window.__DIRECTOR__.getState() : sNeg;
        const sOver = window.__DIRECTOR__.seek(${(duration + 10).toFixed(2)});
        await new Promise(r => requestAnimationFrame(r));
        const stOver = window.__DIRECTOR__.getState ? window.__DIRECTOR__.getState() : sOver;
        return { neg: stNeg, over: stOver };
      })()`);
      report.r2_probes.seek_boundary = seekBounds;

      // 7) Audio Manifest & Toggle Check
      const errBeforeAudio = exceptions.length + consoleErrors.length;
      const audioRes = await evalJs(cdp, `(async () => {
        const manifest = (typeof window.__DIRECTOR__.getAudioManifest === 'function')
          ? window.__DIRECTOR__.getAudioManifest()
          : null;
        let toggled = false;
        const btn = document.querySelector('#btn-audio, [data-audio-toggle]');
        if (btn) {
          btn.click();
          await new Promise(r => setTimeout(r, 80));
          btn.click();
          toggled = true;
        } else if (typeof window.__DIRECTOR__.toggleAudio === 'function') {
          window.__DIRECTOR__.toggleAudio();
          window.__DIRECTOR__.toggleAudio();
          toggled = true;
        }
        return { manifest, toggled };
      })()`);
      const errAfterAudio = exceptions.length + consoleErrors.length;
      report.r2_probes.audio = {
        hasManifest: Array.isArray(audioRes?.manifest) || Boolean(audioRes?.manifest?.cues),
        manifest: audioRes?.manifest || null,
        toggled: Boolean(audioRes?.toggled),
        toggleErrors: Math.max(0, errAfterAudio - errBeforeAudio),
      };

      const telemetry = await evalJs(cdp, `window.__DIRECTOR__.getTelemetry ? window.__DIRECTOR__.getTelemetry() : {}`);
      const r2Diag = await evalJs(cdp, `window.__DIRECTOR__.getR2Diagnostics ? window.__DIRECTOR__.getR2Diagnostics() : null`);
      const webglDiagFinal = await evalJs(cdp, `window.__WEBGL_DIAG__`);
      report.director_telemetry = { ...telemetry, shotStates };
      report.r2_probes.r2_diagnostics = r2Diag;
      report.r2_probes.webgl_diag = webglDiagFinal || perfInfo?.webglDiag || {};
    } else {
      // Uncontaminated baseline without __DIRECTOR__ (e.g., v0_baseline)
      for (let idx = 0; idx < canonicalShots.length; idx++) {
        const s = canonicalShots[idx];
        if (idx > 0) await sleep(600);
        if ([2, 4, 6, 8, 11].includes(idx)) {
          await evalJs(cdp, `(() => {
            const btns = Array.from(document.querySelectorAll('button'));
            const nextBtn = btns.find(b => /next|下一|start|开始|06:40|08:15|13:30|20:30|全景/i.test(b.textContent || ''));
            if (nextBtn) nextBtn.click();
          })()`);
          await sleep(180);
        }
        report.shots[s.id] = await capturePng(cdp, path.join(opts.outDir, `${s.id}.png`));
        const mm = microSamples.find((m) => m.baseShot === s.id);
        if (mm) {
          await sleep(150);
          report.micro_shots[mm.id] = {
            base: report.shots[s.id],
            stepped: await capturePng(cdp, path.join(opts.outDir, `micro_${mm.id}.png`)),
            t: mm.t,
            dt: mm.dt,
          };
        }
      }
      await sleep(900);
      report.shots.finale_t2 = await capturePng(cdp, path.join(opts.outDir, 'finale_t2.png'));

      const beforePath = await capturePng(cdp, path.join(opts.outDir, 'inter_ch1_lidar_before.png'));
      const cx = Math.floor(opts.width * 0.5), cy = Math.floor(opts.height * 0.5);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
      await sleep(250);
      const afterPath = await capturePng(cdp, path.join(opts.outDir, 'inter_ch1_lidar_after.png'));
      report.interaction_shots.ch1_lidar = { ch: 1, before: beforePath, after: afterPath };

      const playSpyRaw = await evalJs(cdp, `window.__WEBGL_SPY__.sliceLast(4)`);
      report.r2_probes.webgl_spy.cover_playing = summarizeSpyFrames(playSpyRaw);
    }

    // 8) Mobile responsive layout check (390x844) — Cover & Finale
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(300);

    let mobileCoverOverflow = false;
    if (hasDirector) {
      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${canonicalShots[0].t});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      mobileCoverOverflow = Boolean(await evalJs(cdp, `document.documentElement.scrollWidth > window.innerWidth + 1`));
      report.shots.mobile_cover_390 = await capturePng(cdp, path.join(opts.outDir, 'mobile_cover_390.png'));
      report.r2_probes.mobile_cover = {
        overflow: mobileCoverOverflow,
        screenshot: report.shots.mobile_cover_390,
      };

      await evalJs(cdp, `(async () => {
        window.__DIRECTOR__.seek(${canonicalShots[11].t});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
    } else {
      mobileCoverOverflow = Boolean(await evalJs(cdp, `document.documentElement.scrollWidth > window.innerWidth + 1`));
    }
    const mobileOverflow = Boolean(await evalJs(cdp, `document.documentElement.scrollWidth > window.innerWidth + 1`));
    report.shots.mobile_390 = await capturePng(cdp, path.join(opts.outDir, 'mobile_390.png'));

    const finalDiag = (report.r2_probes.webgl_diag && Object.keys(report.r2_probes.webgl_diag).length)
      ? report.r2_probes.webgl_diag
      : (perfInfo?.webglDiag || {});
    const shaderErrs = finalDiag.shaderErrors || [];
    const linkErrs = finalDiag.linkErrors || [];
    const ctxLost = Boolean(finalDiag.contextLost);

    report.l1_runtime = {
      exceptions,
      consoleErrors,
      shaderErrors: shaderErrs,
      linkErrors: linkErrs,
      compiledShaderPrograms: Number(finalDiag.compiledShaderPrograms || 0),
      usedShaderPrograms: Number(finalDiag.usedShaderPrograms || 0),
      webglContextLost: ctxLost,
      externalRequests: externalReqs,
      desktopOverflow: Boolean(perfInfo?.overflow),
      mobileOverflow: Boolean(mobileOverflow || mobileCoverOverflow),
      canvasCount: perfInfo?.canvasCount || 0,
      canvasSizes: perfInfo?.canvasSizes || [],
      rafFrames: perfInfo?.rafFrames || 0,
      avgFrameMs: perfInfo?.avgFrameMs || 0,
      estFps: perfInfo?.estFps || 0,
      hasDirector,
      l1Pass:
        exceptions.length === 0 &&
        consoleErrors.length === 0 &&
        shaderErrs.length === 0 &&
        linkErrs.length === 0 &&
        !ctxLost &&
        !perfInfo?.overflow &&
        !mobileOverflow &&
        !mobileCoverOverflow &&
        (perfInfo?.canvasCount || 0) >= 1 &&
        (!opts.strictOffline || externalReqs.length === 0),
    };

    cdp.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${targetInfo.id}`).catch(() => {});
  } finally {
    proc.kill();
    server.close();
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }

  const outJson = path.join(opts.outDir, 'cdp_eval_r2.json');
  await fs.writeFile(outJson, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({
    outJson,
    l1Pass: report.l1_runtime.l1Pass,
    hasDirector: report.l1_runtime.hasDirector,
    estFps: report.l1_runtime.estFps,
    exceptions: report.l1_runtime.exceptions.length,
    shaderErrors: report.l1_runtime.shaderErrors.length,
  }, null, 2));
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
