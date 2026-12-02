# narrative-3d-cinema

[English](README.md) | **简体中文**

[![Live Demo](https://img.shields.io/badge/Live_Demo-浏览器直看_3D_活漫画-ea580c?style=for-the-badge)](https://zicozhou10.github.io/narrative-3d-cinema/)
[![1080p60 MP4](https://img.shields.io/badge/Release_v1.0.0-下载_1080p60_成片_(62MB)-0ea5e9?style=for-the-badge)](https://github.com/ZicoZhou10/narrative-3d-cinema/releases/download/v1.0.0/final_cut.mp4)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=for-the-badge)](LICENSE)

基于统一 **Storyboard-IR v2 编译器** 与 **4-FBO 实时活页合成引擎** 构建的代码驱动 3D 交互叙事电影项目——**《DAYLIGHT 2050 · 具身一日》**（`v10_omni_cinema_sovereign`，**100% 纯代码生成、零 Diffusion 资产、零外部 CDN、浏览器直玩或离线 `file:///` 直开**）。

核心特性：
- **真 4-FBO 统一合成器**：封面与终场 4 格活漫画全部通过 4 个独立 `WebGLRenderTarget` 汇入主 `EffectComposer`（`0` `setScissor` 旁路、全 4 格实时动画与跨缝 3D 道具破框出屏，`4/4` 格破框激活、`0` 标注裁切）；
- **连续具身主角 `#10`**：跨四章（`06:40 晨光醒来` → `08:15 晴空磁浮` → `13:30 蜂群工坊` → `20:30 暮色绝杀`）共享统一骨架、2-Bone IK、3 套 LED 表情与 Verlet 飘带；
- **电影级后处理与 1080p60 成片**：内置 GLSL 体积光、景深、二帧步进、导演检查器，支持确定性 `seek(t)` 与 **`1920×1080 @ 60fps` 音画同步 MP4 导出（`62.40 MB`，`59` 路事件音画对齐，Foley 瞬态偏差 ≤`7.0 ms`、缓起音铺底 ≤`25.9 ms`（最大 `25.81 ms`））**。

![DAYLIGHT 2050 Four-Panel Live FBO Spread with 3D Gutter Breakouts](track2_narrative_video/runs/v10_omni_cinema_sovereign/eval_r2/finale_t2.png)

![DAYLIGHT 2050 Coastal Sky-Rail Maglev Scene](track2_narrative_video/runs/v10_omni_cinema_sovereign/eval_r2/frame_05.png)

---

## 10 秒快速体验

- **在线浏览器直玩**：[https://zicozhou10.github.io/narrative-3d-cinema/](https://zicozhou10.github.io/narrative-3d-cinema/)
- **下载 1080p60 音画同步成片（`62.40 MB`）**：[GitHub Releases `v1.0.0` (`final_cut.mp4`)](https://github.com/ZicoZhou10/narrative-3d-cinema/releases/download/v1.0.0/final_cut.mp4)
- **本地离线双击 `file:///` 直开**：[`track2_narrative_video/runs/v10_omni_cinema_sovereign/index_standalone.html`](track2_narrative_video/runs/v10_omni_cinema_sovereign/index_standalone.html)

---

## 核心实测指标

| 维度 | 实测结果 |
| :--- | :--- |
| **R2 4-Tier 反作弊 Auto-Eval** | **`30 / 30 (100%)`** 旗舰单故事门禁（`--single-story` 开箱可复现；内部 3 故事联测 `31 / 31`） · `117.7 FPS`（RTX 3070 离屏实测） · 确定性 `seek(t)` 帧差 `0.000` |
| **4-FBO 活漫画合成器** | 4 个独立 `WebGLRenderTarget` 汇入统一 `EffectComposer`（`0` `setScissor` 旁路、`4/4` 格破框激活、`0` 标注裁切） |
| **1080p60 成片与音画同步** | `1920×1080 @ 60.0 fps` H.264 + AAC（`65,429,354 B`，托管于 Release `v1.0.0`）· `59` 路音轨对齐（`parity_report.json`：Foley ≤`7.0 ms`，缓起音铺底 ≤`25.9 ms`（最大 `25.81 ms`）） |
| **3-Way AB/BA 独立盲评** | **`36.00 / 40`（隔离双子评委 AB/BA 盲评 `8W-0L-0T`，详见 [`blind_arena_summary_r2.md`](track2_narrative_video/eval/blind_arena_summary_r2.md)）**，胜过 R1 终版 `v7`（`31.00`）与 `v0` 单轮基线（`9.50`） |
| **合成训练数据** | [`track2_video_dataset.jsonl`](track2_narrative_video/data/track2_video_dataset.jsonl)（**`29` 条 · `6.14 MB`**，聚焦《DAYLIGHT 2050》，覆盖 SFT / Agent RSI / DPO / RLVR） |

---

## 复现命令

> 环境依赖：Python 3.10+（`pip install -r requirements.txt`），无头浏览器评测与 1080p60 渲染另需 `Node.js 22+` 与本地 Chrome/Edge（或设置 `CHROME_PATH`）。

```bash
# 1. 从 Story IR 重新编译旗舰交互页（--standalone 可直接双击 file:/// 离线打开）
python track2_narrative_video/pipeline/cinema_compiler_v2.py \
  --ir track2_narrative_video/pipeline/stories/daylight_2050_sovereign/ir.json \
  --builders track2_narrative_video/pipeline/stories/daylight_2050_sovereign/scene_builders.js \
  --out _tmp_eval/daylight_2050_rebuild.html --standalone

# 2. 运行 R2 4-Tier 外部评测（旗舰单故事 30/30 门禁全过）
python track2_narrative_video/eval/run_eval_r2.py \
  --target track2_narrative_video/runs/v10_omni_cinema_sovereign/index.html \
  --out-dir _tmp_eval/eval_r2 --serve-root . --single-story

# 3. 本地重新渲染导出 1080p60 音画同步 MP4
python track2_narrative_video/pipeline/render_video_v2.py \
  --ir track2_narrative_video/runs/v10_omni_cinema_sovereign/ir.json \
  --target track2_narrative_video/runs/v10_omni_cinema_sovereign/index.html \
  --out _tmp_eval/final_cut.mp4 --serve-root .
```

## 开源协议

[MIT License](LICENSE)。
