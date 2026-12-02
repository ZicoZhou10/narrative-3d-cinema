"""
Track 2 Round 2 — Deterministic 1080p60 MP4 Renderer (CDP + audio_timeline_v2 + imageio_ffmpeg).
Drives window.__CINEMA_ENGINE__.evaluateAtTime(t) frame-by-frame and muxes 48kHz stereo audio with zero drift.

Usage:
  python render_video_v2.py \
    --ir stories/_smoke_test/ir.json \
    --target _smoke_test/index.html \
    --out _smoke_test/final_cut.mp4 \
    [--width 1920 --height 1080 --fps 60 --max-sec 2.0]
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import imageio_ffmpeg
from PIL import Image, ImageDraw

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import audio_timeline_v2  # noqa: E402

NODE_CAPTURE_HELPER = r"""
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
};

function parseArgs(argv) {
  const o = {
    target: '', serveRoot: '', outMp4: '', ffmpegExe: '',
    width: 1920, height: 1080, fps: 60, duration: 8.0,
    exportMode: true, audioWav: '', crf: 20, preset: 'medium',
    maxrate: '12000k', bufsize: '24000k',
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target') o.target = argv[++i];
    else if (a === '--serve-root') o.serveRoot = argv[++i];
    else if (a === '--out') o.outMp4 = argv[++i];
    else if (a === '--ffmpeg') o.ffmpegExe = argv[++i];
    else if (a === '--width') o.width = Number(argv[++i]);
    else if (a === '--height') o.height = Number(argv[++i]);
    else if (a === '--fps') o.fps = Number(argv[++i]);
    else if (a === '--duration') o.duration = Number(argv[++i]);
    else if (a === '--keep-ui') o.exportMode = false;
    else if (a === '--audio-wav') o.audioWav = argv[++i];
    else if (a === '--crf') o.crf = Number(argv[++i]);
    else if (a === '--preset') o.preset = argv[++i];
    else if (a === '--maxrate') o.maxrate = argv[++i];
    else if (a === '--bufsize') o.bufsize = argv[++i];
  }
  return o;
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
  for (const p of cands) { try { await fs.access(p); return p; } catch {} }
  throw new Error('Chrome/Edge not found. Install Chrome/Edge or set CHROME_PATH.');
}

async function startServer(rootDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const cleanUrl = decodeURIComponent((req.url || '/').split('?')[0]);
      if (cleanUrl === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      let fp = path.join(rootDir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      const st = await fs.stat(fp);
      if (st.isDirectory()) fp = path.join(fp, 'index.html');
      const data = await fs.readFile(fp);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
      res.end(data);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

class CDP {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.listeners = new Map(); }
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
  on(m, cb) { if (!this.listeners.has(m)) this.listeners.set(m, []); this.listeners.get(m).push(cb); }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  close() { try { this.ws.close(); } catch {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const o = parseArgs(process.argv);
  const absTarget = path.resolve(o.target);
  const serveRoot = path.resolve(o.serveRoot);
  await fs.mkdir(path.dirname(path.resolve(o.outMp4)), { recursive: true });

  const chromePath = await findBrowser();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kimi-v2-render-'));
  const { server, baseUrl } = await startServer(serveRoot);
  const relPath = path.relative(serveRoot, absTarget).replaceAll('\\', '/');
  const targetUrl = `${baseUrl}/${relPath}?t=0&export=${o.exportMode ? '1' : '0'}`;

  const chrome = spawn(chromePath, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--enable-unsafe-swiftshader',
    '--disable-gpu-vsync', '--run-all-compositor-stages-before-draw',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let stderr = '';
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome startup timeout')), 25000);
    chrome.stderr.on('data', (buf) => {
      stderr += buf.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
  });
  const port = Number(new URL(wsUrl).port);

  const totalFrames = Math.round(o.duration * o.fps);
  const exactDur = totalFrames / o.fps;

  const ffArgs = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(o.fps),
    '-i', 'pipe:0',
  ];
  if (o.audioWav) {
    ffArgs.push('-i', o.audioWav, '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2');
  }
  ffArgs.push(
    '-c:v', 'libx264',
    '-preset', o.preset,
    '-crf', String(o.crf),
    '-maxrate', o.maxrate,
    '-bufsize', o.bufsize,
    '-pix_fmt', 'yuv420p',
    '-t', exactDur.toFixed(6),
    '-movflags', '+faststart',
    path.resolve(o.outMp4)
  );
  const ff = spawn(o.ffmpegExe, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffErr = '';
  ff.stderr.on('data', (d) => { ffErr += d.toString(); });

  let hasEngine = false;

  try {
    const tInfo = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const cdp = new CDP(tInfo.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: o.width, height: o.height, deviceScaleFactor: 1, mobile: false });

    const loaded = new Promise((r) => cdp.on('Page.loadEventFired', r));
    await cdp.send('Page.navigate', { url: targetUrl });
    await Promise.race([loaded, sleep(15000)]);
    await sleep(900);

    const check = await cdp.send('Runtime.evaluate', {
      expression: `Boolean(window.__CINEMA_ENGINE__ && typeof window.__CINEMA_ENGINE__.evaluateAtTime === 'function')`,
      returnByValue: true,
    });
    hasEngine = Boolean(check.result?.value);
    if (!hasEngine) throw new Error('window.__CINEMA_ENGINE__.evaluateAtTime not found');

    await cdp.send('Runtime.evaluate', {
      expression: `
        window.__CINEMA_ENGINE__.setPlaying(false);
        window.__DIRECTOR__ && window.__DIRECTOR__.setExportMode(${o.exportMode ? 'true' : 'false'});
        window.__CINEMA_ENGINE__.evaluateAtTime(0.0);
      `,
    });

    const t0 = Date.now();
    for (let i = 0; i < totalFrames; i++) {
      const ts = i / o.fps;
      await cdp.send('Runtime.evaluate', {
        expression: `(async () => {
          window.__CINEMA_ENGINE__.evaluateAtTime(${ts.toFixed(6)});
          await new Promise(r => requestAnimationFrame(r));
        })()`,
        awaitPromise: true,
      });
      let shot = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95 });
          break;
        } catch (err) {
          if (attempt === 3) throw err;
          await sleep(80 * (attempt + 1));
        }
      }
      const buf = Buffer.from(shot.data, 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if ((i + 1) % 60 === 0 || i === totalFrames - 1) {
        const el = ((Date.now() - t0) / 1000).toFixed(1);
        console.error(`[render_video_v2] ${i + 1}/${totalFrames} frames (${el}s elapsed)`);
      }
    }

    ff.stdin.end();
    const exitCode = await new Promise((r) => ff.on('close', r));
    if (exitCode !== 0) throw new Error('ffmpeg exited ' + exitCode + ':\n' + ffErr);

    cdp.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${tInfo.id}`).catch(() => {});
    console.log(JSON.stringify({
      outMp4: path.resolve(o.outMp4),
      frames: totalFrames,
      fps: o.fps,
      duration: exactDur,
      width: o.width,
      height: o.height,
      deterministicEngine: hasEngine,
    }));
  } finally {
    chrome.kill();
    server.close();
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
"""


def probe_mp4_streams(mp4_path: Path, expected_fps: int, expected_frames: int) -> dict:
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    res = subprocess.run([ffmpeg, "-i", str(mp4_path)], capture_output=True, text=True)
    info_txt = res.stderr

    m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", info_txt)
    mux_dur = 0.0
    if m_dur:
        mux_dur = int(m_dur.group(1)) * 3600 + int(m_dur.group(2)) * 60 + float(m_dur.group(3))

    has_video = "Video: h264" in info_txt
    has_audio = "Audio: aac" in info_txt and "48000 Hz" in info_txt

    meta_gen = imageio_ffmpeg.read_frames(str(mp4_path))
    header = next(meta_gen)
    meta_gen.close()
    expected_dur = expected_frames / expected_fps
    dur_diff = abs(mux_dur - expected_dur)
    return {
        "mux_duration_sec": round(mux_dur, 4),
        "expected_duration_sec": round(expected_dur, 4),
        "duration_diff_sec": round(dur_diff, 4),
        "within_one_frame": dur_diff < (1.0 / expected_fps),
        "has_h264_video": has_video,
        "has_48k_aac_audio": has_audio,
        "reader_fps": header.get("fps"),
        "reader_size": list(header.get("size", [])),
    }


def main() -> None:
    p = argparse.ArgumentParser(description="Track 2 v2 Deterministic 1080p60 MP4 Renderer")
    p.add_argument("--ir", required=True)
    p.add_argument("--target", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--serve-root", default=str(Path(__file__).resolve().parent.parent.parent))
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--fps", type=int, default=60)
    p.add_argument("--max-sec", type=float, default=None)
    p.add_argument("--crf", type=int, default=20)
    p.add_argument("--preset", default="medium")
    p.add_argument("--keep-ui", action="store_true")
    p.add_argument("--no-audio", action="store_true")
    args = p.parse_args()

    ir = json.loads(Path(args.ir).read_text(encoding="utf-8"))
    dur_total = float(ir["duration_sec"])
    eff_dur = min(dur_total, float(args.max_sec)) if args.max_sec is not None else dur_total
    total_frames = round(eff_dur * args.fps)
    exact_dur = total_frames / args.fps

    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    out_mp4 = Path(args.out).resolve()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        helper_mjs = td_path / "capture_frames_v2.mjs"
        helper_mjs.write_text(NODE_CAPTURE_HELPER, encoding="utf-8")

        wav_args = []
        if not args.no_audio:
            wav_path = td_path / "soundtrack_sync.wav"
            audio_timeline_v2.synthesize_ir_wav(ir, wav_path, max_sec=exact_dur)
            wav_args = ["--audio-wav", str(wav_path)]

        cmd = [
            "node",
            str(helper_mjs),
            "--target", str(Path(args.target).resolve()),
            "--serve-root", str(Path(args.serve_root).resolve()),
            "--out", str(out_mp4),
            "--ffmpeg", ffmpeg_exe,
            "--width", str(args.width),
            "--height", str(args.height),
            "--fps", str(args.fps),
            "--duration", str(exact_dur),
            "--crf", str(args.crf),
            "--preset", args.preset,
            *wav_args,
        ]
        if args.keep_ui:
            cmd.append("--keep-ui")

        r = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        if r.returncode != 0:
            print("STDOUT:", r.stdout, file=sys.stderr)
            print("STDERR:", r.stderr, file=sys.stderr)
            raise SystemExit(r.returncode)

        info = json.loads(r.stdout.strip().splitlines()[-1])

    mux_check = probe_mp4_streams(out_mp4, args.fps, total_frames)
    info["size_bytes"] = out_mp4.stat().st_size
    info["mux_verification"] = mux_check
    print(json.dumps(info, indent=2, ensure_ascii=False))
    if not mux_check["within_one_frame"] or not mux_check["has_h264_video"] or (not args.no_audio and not mux_check["has_48k_aac_audio"]):
        raise SystemExit(2)


if __name__ == "__main__":
    main()
