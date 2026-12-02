# narrative-3d-cinema

**English** | [简体中文](README_zh.md)

[![Live Demo](https://img.shields.io/badge/Live_Demo-Watch_Interactive_3D_Comic-ea580c?style=for-the-badge)](https://zicozhou10.github.io/narrative-3d-cinema/)
[![1080p60 MP4](https://img.shields.io/badge/Release_v1.0.0-Download_1080p60_MP4_(62MB)-0ea5e9?style=for-the-badge)](https://github.com/ZicoZhou10/narrative-3d-cinema/releases/download/v1.0.0/final_cut.mp4)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=for-the-badge)](LICENSE)

Code-driven **4-FBO 3D Interactive Spatial Comic & Cinema Compiler** powering ***DAYLIGHT 2050*** (`v10_omni_cinema_sovereign`) — **100% procedural code, zero Diffusion assets, zero runtime CDN dependencies**, runnable directly in the browser or exported as deterministic `1080p60` video.

Key capabilities:
- **True 4-FBO Unified Compositor**: Both cover and 4-panel finale render 4 live independent `WebGLRenderTarget` portals through a unified `EffectComposer` (`0` `setScissor` bypasses, simultaneous living motion, and all-panel 3D gutter-breaking pop-outs (`4/4` active panels, `0` callout clipping)).
- **Continuous Embodied Protagonist (`#10`)**: Shared procedural rig across all 4 chapters (`06:40 Dawn` → `08:15 Sky-Rail Maglev` → `13:30 Swarm Lab` → `20:30 Dusk Stadium`) with 2-Bone IK, 3 LED visor expressions, and Verlet cloth/ribbon dynamics.
- **Cinematic Post-FX & Deterministic 1080p60 Export**: Custom GLSL volumetric rays, depth of field, animated on-twos toggle, Director's Inspector, deterministic `seek(t)`, and `59`-cue stereo audio-visual parity (Foley onset offset `≤7.0 ms`; soft-attack ambient pads `≤25.9 ms (max 25.81 ms)`).

![DAYLIGHT 2050 Four-Panel Live FBO Spread with 3D Gutter Breakouts](track2_narrative_video/runs/v10_omni_cinema_sovereign/eval_r2/finale_t2.png)

![DAYLIGHT 2050 Coastal Sky-Rail Maglev Scene](track2_narrative_video/runs/v10_omni_cinema_sovereign/eval_r2/frame_05.png)

---

## Quick Start

- **Play Interactive 3D Cinema in Browser**: [https://zicozhou10.github.io/narrative-3d-cinema/](https://zicozhou10.github.io/narrative-3d-cinema/)
- **Download 1080p60 Synced Film (`final_cut.mp4`, `62.40 MB`)**: [GitHub Releases `v1.0.0`](https://github.com/ZicoZhou10/narrative-3d-cinema/releases/download/v1.0.0/final_cut.mp4)
- **Run Offline (`file:///` double-click)**: [`track2_narrative_video/runs/v10_omni_cinema_sovereign/index_standalone.html`](track2_narrative_video/runs/v10_omni_cinema_sovereign/index_standalone.html)

---

## Verified Benchmarks

| Metric | Verified Result |
| :--- | :--- |
| **4-Tier Anti-Reward-Hacking Auto-Eval** | **`30 / 30 (100%)`** flagship single-story gates (reproducible out of the box with `--single-story`; `31 / 31` in internal 3-story suite) · `117.7 FPS` (RTX 3070 headless) · deterministic `seek(t)` pixel diff `0.000` |
| **4-FBO Spatial Comic Pipeline** | 4 independent `WebGLRenderTarget` portals into unified `EffectComposer` (`4/4` active breakout panels, `0` callout clipping, `0` `setScissor` bypasses) |
| **1080p60 Video & Audio Sync** | `1920×1080 @ 60.0 fps` H.264 + AAC (`65,429,354 B`, attached to Release `v1.0.0`) · `59` audio cues verified (`parity_report.json`: Foley `≤7.0 ms`, soft-attack pads `≤25.9 ms (max 25.81 ms)`) |
| **3-Way AB/BA Blind Arena** | **`36.00 / 40` (`8W-0L-0T` isolated dual-subagent AB/BA blind arena; see [`blind_arena_summary_r2.md`](track2_narrative_video/eval/blind_arena_summary_r2.md))** vs R1 handcrafted `v7` (`31.00`) & single-shot `v0` (`9.50`) |
| **Synthetic Training Dataset** | [`track2_video_dataset.jsonl`](track2_narrative_video/data/track2_video_dataset.jsonl) (**`29` records · `6.14 MB`**, SFT / Agentic RSI / DPO / RLVR) |

---

## Repository Layout

```text
narrative-3d-cinema/
├── index.html                                         # GitHub Pages live demo redirect
├── vendor/three/                                      # Vendored Three.js r170 (13 files, 100% offline)
└── track2_narrative_video/
    ├── pipeline/                                      # Storyboard-IR v2 compiler, 4-FBO runtime & AV pipeline
    │   ├── cinema_compiler_v2.py                      # Story IR -> HTTP & standalone HTML compiler
    │   ├── audio_timeline_v2.py                       # 59-event deterministic stereo soundtrack synthesizer
    │   ├── render_video_v2.py                         # Headless 1080p60 frame capture + FFmpeg muxer
    │   ├── narrative_cinema_ir_v2.schema.json         # Storyboard-IR v2 schema
    │   ├── runtime_v2/                                # 4-FBO portals, IK/cloth rig, post-FX & Director Inspector
    │   └── stories/daylight_2050_sovereign/           # DAYLIGHT 2050 story IR & procedural chapter builders
    ├── eval/                                          # External 4-Tier anti-cheat evaluation suite
    ├── data/                                          # 29-record synthetic training JSONL + manifest
    └── runs/v10_omni_cinema_sovereign/                # Compiled interactive builds, IR, parity report & key stills
```

---

## Reproduction Commands

> Prerequisites: Python 3.10+ (`pip install -r requirements.txt`), plus `Node.js 22+` and local Chrome/Edge (or `CHROME_PATH`) for headless browser evaluation and 1080p60 rendering.

```bash
# 1. Recompile interactive build from Storyboard-IR v2 (--standalone works offline via file:///)
python track2_narrative_video/pipeline/cinema_compiler_v2.py \
  --ir track2_narrative_video/pipeline/stories/daylight_2050_sovereign/ir.json \
  --builders track2_narrative_video/pipeline/stories/daylight_2050_sovereign/scene_builders.js \
  --out _tmp_eval/daylight_2050_rebuild.html --standalone

# 2. Run external 4-Tier automated verification (30/30 flagship single-story gates)
python track2_narrative_video/eval/run_eval_r2.py \
  --target track2_narrative_video/runs/v10_omni_cinema_sovereign/index.html \
  --out-dir _tmp_eval/eval_r2 --serve-root . --single-story

# 3. Re-render 1080p60 H.264+AAC MP4 film locally
python track2_narrative_video/pipeline/render_video_v2.py \
  --ir track2_narrative_video/runs/v10_omni_cinema_sovereign/ir.json \
  --target track2_narrative_video/runs/v10_omni_cinema_sovereign/index.html \
  --out _tmp_eval/final_cut.mp4 --serve-root .
```

## License

[MIT License](LICENSE).
