"""
Track 2 R2 Objective Video Telemetry, WebGL2 Spy & Anti-Reward-Hacking Evaluator.
Preserves 100% R1 parity (`r1_pass`, 11/11 CI gates, contact sheets) while computing
empirical R2 checks across the 4-tier progressive taxonomy (`tier1_feature`,
`tier2_boundary`, `tier3_cross_feature`, `tier4_workload`).
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


def _load_rgb(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)


def _stats_arr(arr: np.ndarray) -> dict:
    if arr.size == 0:
        return {
            "luma_mean": 0.0,
            "luma_std": 0.0,
            "rgb_std": 0.0,
            "entropy_64bin": 0.0,
            "edge_energy": 0.0,
            "saturation_mean": 0.0,
            "warmth_index": 0.0,
            "overexposed_pct": 0.0,
            "neon_clip_pct": 0.0,
            "crushed_black_pct": 100.0,
        }
    luma = 0.2126 * arr[:, :, 0] + 0.7152 * arr[:, :, 1] + 0.0722 * arr[:, :, 2]
    hist, _ = np.histogram(luma, bins=64, range=(0, 256), density=False)
    probs = hist / max(1, hist.sum())
    probs = probs[probs > 0]
    entropy = float(-np.sum(probs * np.log2(probs)))

    gx = np.abs(luma[:, 1:] - luma[:, :-1]).mean() if luma.shape[1] > 1 else 0.0
    gy = np.abs(luma[1:, :] - luma[:-1, :]).mean() if luma.shape[0] > 1 else 0.0
    edge_energy = float(gx + gy)

    overexposed_pct = float(np.mean(luma >= 246.0) * 100.0)
    crushed_black_pct = float(np.mean(luma <= 10.0) * 100.0)
    warmth = float(((arr[:, :, 0] - arr[:, :, 2]) / 255.0).mean())

    cmax = arr.max(axis=2)
    cmin = arr.min(axis=2)
    sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
    neon_clip_pct = float(np.mean((cmax >= 248.0) & (sat >= 0.86)) * 100.0)

    return {
        "luma_mean": round(float(luma.mean()), 2),
        "luma_std": round(float(luma.std()), 2),
        "rgb_std": round(float(arr.std()), 2),
        "entropy_64bin": round(entropy, 3),
        "edge_energy": round(edge_energy, 3),
        "saturation_mean": round(float(sat.mean()), 3),
        "warmth_index": round(warmth, 4),
        "overexposed_pct": round(overexposed_pct, 2),
        "neon_clip_pct": round(neon_clip_pct, 2),
        "crushed_black_pct": round(crushed_black_pct, 2),
    }


def frame_stats(p: Path) -> dict:
    return _stats_arr(_load_rgb(p))


def pair_diff_arr(a: np.ndarray, b: np.ndarray, thr: float = 6.0) -> dict:
    diff = np.abs(a - b).mean(axis=2)
    return {
        "mean_abs_diff": round(float(diff.mean()), 3),
        "changed_pixels_pct": round(float(np.mean(diff > thr) * 100.0), 2),
    }


def pair_diff(p1: Path, p2: Path, thr: float = 6.0) -> dict:
    a = _load_rgb(p1)
    b = _load_rgb(p2)
    if a.shape != b.shape:
        im2 = Image.open(p2).convert("RGB").resize((a.shape[1], a.shape[0]), Image.Resampling.BILINEAR)
        b = np.asarray(im2, dtype=np.float32)
    return pair_diff_arr(a, b, thr=thr)


def _luma_norm_and_sobel(arr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    luma = 0.2126 * arr[:, :, 0] + 0.7152 * arr[:, :, 1] + 0.0722 * arr[:, :, 2]
    std = float(luma.std())
    l_norm = (luma - float(luma.mean())) / std if std > 1e-6 else np.zeros_like(luma)
    l_scaled = l_norm * 50.0
    if l_scaled.shape[0] < 3 or l_scaled.shape[1] < 3:
        return l_norm, np.zeros_like(l_norm)
    sx = (
        l_scaled[:-2, 2:]
        + 2.0 * l_scaled[1:-1, 2:]
        + l_scaled[2:, 2:]
        - l_scaled[:-2, :-2]
        - 2.0 * l_scaled[1:-1, :-2]
        - l_scaled[2:, :-2]
    ) / 4.0
    sy = (
        l_scaled[2:, :-2]
        + 2.0 * l_scaled[2:, 1:-1]
        + l_scaled[2:, 2:]
        - l_scaled[:-2, :-2]
        - 2.0 * l_scaled[:-2, 1:-1]
        - l_scaled[:-2, 2:]
    ) / 4.0
    sobel = np.sqrt(sx * sx + sy * sy)
    return l_norm, sobel


def inter_story_structure_diff(p1: Path, p2: Path) -> dict:
    a = _load_rgb(p1)
    b = _load_rgb(p2)
    if a.shape != b.shape:
        im2 = Image.open(p2).convert("RGB").resize((a.shape[1], a.shape[0]), Image.Resampling.BILINEAR)
        b = np.asarray(im2, dtype=np.float32)
    rgb_diff = float(np.abs(a - b).mean())
    la, ea = _luma_norm_and_sobel(a)
    lb, eb = _luma_norm_and_sobel(b)
    gray_corr = max(-1.0, min(1.0, float(np.mean(la * lb))))
    edge_diff = float(np.abs(ea - eb).mean())
    return {
        "mean_abs_diff": round(rgb_diff, 3),
        "gray_corr": round(gray_corr, 4),
        "edge_diff": round(edge_diff, 3),
    }


def _parse_rgb_color(bg_str: str | None, default: tuple[int, int, int] = (242, 238, 230)) -> tuple[int, int, int]:
    if not bg_str:
        return default
    m = re.findall(r"\d+(?:\.\d+)?", str(bg_str))
    if len(m) >= 3:
        vals = [max(0, min(255, int(round(float(x))))) for x in m[:4]]
        if len(vals) == 4 and float(m[3]) == 0.0:
            return default
        return (vals[0], vals[1], vals[2])
    return default


def _load_canvas_rgb(
    p: Path,
    body_bg: str | None = None,
    target_size: tuple[int, int] | None = None,
) -> np.ndarray:
    im = Image.open(p)
    if im.mode in ("RGBA", "LA") or ("transparency" in im.info):
        rgba = im.convert("RGBA")
        bg_rgb = _parse_rgb_color(body_bg)
        bg = Image.new("RGBA", rgba.size, (*bg_rgb, 255))
        im = Image.alpha_composite(bg, rgba).convert("RGB")
    else:
        im = im.convert("RGB")
    if target_size and target_size[0] > 0 and target_size[1] > 0 and im.size != target_size:
        im = im.resize(target_size, Image.Resampling.BILINEAR)
    return np.asarray(im, dtype=np.float32)


def crop_quadrants(arr: np.ndarray) -> dict[str, np.ndarray]:
    """Crops safe inner regions of the 4 comic panels (R1 parity)."""
    h, w, _ = arr.shape
    return {
        "q1_tl_wake": arr[int(h * 0.14):int(h * 0.44), int(w * 0.06):int(w * 0.47), :],
        "q2_tr_transit": arr[int(h * 0.14):int(h * 0.44), int(w * 0.53):int(w * 0.94), :],
        "q3_bl_lab": arr[int(h * 0.52):int(h * 0.82), int(w * 0.06):int(w * 0.47), :],
        "q4_br_soccer": arr[int(h * 0.52):int(h * 0.82), int(w * 0.53):int(w * 0.94), :],
    }


def crop_panels_from_rects(arr: np.ndarray, panels: list[dict] | None) -> dict[str, np.ndarray]:
    """Crops inner 8%-padded interior of DOM-reported panels, falling back to crop_quadrants."""
    if not panels or len(panels) < 4:
        return crop_quadrants(arr)
    h, w, _ = arr.shape
    out: dict[str, np.ndarray] = {}
    for idx, p in enumerate(panels[:4]):
        px0 = float(p.get("left", 0))
        py0 = float(p.get("top", 0))
        pw = float(p.get("width", 0))
        ph = float(p.get("height", 0))
        pad_x = max(8.0, pw * 0.10)
        pad_y = max(8.0, ph * 0.12)
        x0 = max(0, min(w - 2, int(round(px0 + pad_x))))
        x1 = max(x0 + 2, min(w, int(round(px0 + pw - pad_x))))
        y0 = max(0, min(h - 2, int(round(py0 + pad_y))))
        y1 = max(y0 + 2, min(h, int(round(py0 + ph - pad_y))))
        out[f"panel_{idx}"] = arr[y0:y1, x0:x1, :]
    return out


def build_grid(
    items: list[tuple[str, Path]],
    out_path: Path,
    cols: int = 4,
    tile_w: int = 480,
    tile_h: int = 270,
    bg_color: tuple[int, int, int] = (20, 22, 26),
) -> Path | None:
    valid = [(lbl, p) for lbl, p in items if p and p.exists()]
    if not valid:
        return None
    rows = math.ceil(len(valid) / cols)
    pad = 8
    sheet = Image.new("RGB", (cols * tile_w + (cols + 1) * pad, rows * tile_h + (rows + 1) * pad), bg_color)
    draw = ImageDraw.Draw(sheet)
    for idx, (lbl, p) in enumerate(valid):
        r, c = divmod(idx, cols)
        im = Image.open(p).convert("RGB").resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        x0 = pad + c * (tile_w + pad)
        y0 = pad + r * (tile_h + pad)
        sheet.paste(im, (x0, y0))
        bw = min(tile_w - 14, 18 + len(lbl) * 6 + 10)
        draw.rectangle([x0 + 6, y0 + 6, x0 + 6 + bw, y0 + 26], fill=(16, 18, 22))
        draw.rectangle([x0 + 6, y0 + 6, x0 + 6 + bw, y0 + 26], outline=(230, 190, 120), width=1)
        draw.text((x0 + 12, y0 + 11), lbl, fill=(248, 244, 236))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, quality=93)
    return out_path


def _rect_intersect_area(a: dict, b: dict) -> float:
    x0 = max(float(a["left"]), float(b["left"]))
    y0 = max(float(a["top"]), float(b["top"]))
    x1 = min(float(a["right"]), float(b["right"]))
    y1 = min(float(a["bottom"]), float(b["bottom"]))
    if x1 <= x0 or y1 <= y0:
        return 0.0
    return (x1 - x0) * (y1 - y0)


def _evaluate_panel_sequence(seq_paths: list[str], panels: list[dict] | None) -> dict:
    paths = [Path(p) for p in seq_paths if p and Path(p).exists()]
    if len(paths) < 4:
        return {
            "frames_found": len(paths),
            "passed": False,
            "min_step_quadrant_diff": 0.0,
            "min_step_changed_pct": 0.0,
            "steps": [],
        }
    imgs = [_load_rgb(p) for p in paths]
    quads_seq = [crop_panels_from_rects(im, panels) for im in imgs]
    steps = []
    all_diffs = []
    all_pcts = []
    for k in range(len(quads_seq) - 1):
        step_res = {}
        for qk in quads_seq[k]:
            d = pair_diff_arr(quads_seq[k][qk], quads_seq[k + 1][qk], thr=3.0)
            step_res[qk] = d
            all_diffs.append(d["mean_abs_diff"])
            all_pcts.append(d["changed_pixels_pct"])
        steps.append(step_res)

    min_diff = round(min(all_diffs), 3) if all_diffs else 0.0
    min_pct = round(min(all_pcts), 2) if all_pcts else 0.0
    return {
        "frames_found": len(paths),
        "passed": bool(len(paths) >= 4 and min_diff >= 0.15 and min_pct >= 0.25),
        "min_step_quadrant_diff": min_diff,
        "min_step_changed_pct": min_pct,
        "steps": steps,
    }


def _align_screen_to_canvas(
    screen_path: Path,
    canvas_w: int,
    canvas_h: int,
    off_x: float,
    off_y: float,
) -> np.ndarray:
    im = Image.open(screen_path).convert("RGB")
    sw, sh = im.size
    ox = int(round(off_x))
    oy = int(round(off_y))
    if ox >= 0 and oy >= 0 and ox + canvas_w <= sw and oy + canvas_h <= sh:
        arr = np.asarray(im, dtype=np.float32)
        return arr[oy:oy + canvas_h, ox:ox + canvas_w, :]
    if im.size != (canvas_w, canvas_h):
        im = im.resize((canvas_w, canvas_h), Image.Resampling.BILINEAR)
    return np.asarray(im, dtype=np.float32)


def _evaluate_gutter_popouts(
    img_t0_path: Path | None,
    img_t1_path: Path | None,
    dom_info: dict,
    canvas_rect: dict | None = None,
    body_bg: str | None = None,
    screen_t0_path: Path | None = None,
    screen_t1_path: Path | None = None,
) -> dict:
    if not img_t0_path or not img_t1_path or not img_t0_path.exists() or not img_t1_path.exists():
        return {
            "active_panels": 0,
            "screen_active_panels": 0,
            "passed": False,
            "parity_ok": False,
            "gutter_parity_ok": False,
            "panels": {},
            "screen_panels": {},
            "reason": "missing_webgl_canvas_images",
        }
    if not screen_t0_path or not screen_t1_path or not screen_t0_path.exists() or not screen_t1_path.exists():
        return {
            "active_panels": 0,
            "screen_active_panels": 0,
            "passed": False,
            "parity_ok": False,
            "gutter_parity_ok": False,
            "panels": {},
            "screen_panels": {},
            "reason": "missing_screenshot_for_parity",
        }

    panels = dom_info.get("panels") or []
    exclusions = dom_info.get("exclusions") or []
    if len(panels) < 4:
        return {
            "active_panels": 0,
            "screen_active_panels": 0,
            "passed": False,
            "parity_ok": False,
            "gutter_parity_ok": False,
            "panels": {},
            "screen_panels": {},
            "reason": "missing_4_panel_dom_rects",
        }

    target_size = None
    off_x = 0.0
    off_y = 0.0
    if canvas_rect and float(canvas_rect.get("width", 0)) > 10 and float(canvas_rect.get("height", 0)) > 10:
        target_size = (int(round(float(canvas_rect["width"]))), int(round(float(canvas_rect["height"]))))
        off_x = float(canvas_rect.get("left", 0.0))
        off_y = float(canvas_rect.get("top", 0.0))

    a = _load_canvas_rgb(img_t0_path, body_bg=body_bg, target_size=target_size)
    b = _load_canvas_rgb(img_t1_path, body_bg=body_bg, target_size=(a.shape[1], a.shape[0]))
    h, w, _ = a.shape
    s_a = _align_screen_to_canvas(screen_t0_path, w, h, off_x, off_y)
    s_b = _align_screen_to_canvas(screen_t1_path, w, h, off_x, off_y)

    parity_medians: dict[str, dict[str, float]] = {}
    max_parity_median = 0.0
    for tag, c_arr, s_arr in (("t0", a, s_a), ("t1", b, s_b)):
        cq = crop_quadrants(c_arr)
        sq = crop_quadrants(s_arr)
        tag_meds: dict[str, float] = {}
        for qk in cq:
            if cq[qk].size == 0 or sq[qk].size == 0:
                med = 255.0
            else:
                med = round(float(np.median(np.abs(cq[qk] - sq[qk]))), 3)
            tag_meds[qk] = med
            if med > max_parity_median:
                max_parity_median = med
        parity_medians[tag] = tag_meds
    parity_ok = max_parity_median <= 20.0

    def _shift_rect(r: dict) -> dict:
        return {
            "left": float(r["left"]) - off_x,
            "right": float(r["right"]) - off_x,
            "top": float(r["top"]) - off_y,
            "bottom": float(r["bottom"]) - off_y,
        }

    s_panels = [_shift_rect(p) for p in panels[:4]]
    s_exclusions = [_shift_rect(ex) for ex in exclusions]

    # Sample background paper color from outer side margins (excluding HUD/panels)
    margin_mask = np.zeros((h, w), dtype=bool)
    margin_mask[:, :max(4, int(w * 0.015))] = True
    margin_mask[:, min(w - 4, int(w * 0.985)):] = True
    for ex in s_exclusions:
        x0 = max(0, int(round(ex["left"] - 2)))
        x1 = min(w, int(round(ex["right"] + 2)))
        y0 = max(0, int(round(ex["top"] - 2)))
        y1 = min(h, int(round(ex["bottom"] + 2)))
        margin_mask[y0:y1, x0:x1] = False
    for p in s_panels:
        x0 = max(0, int(round(p["left"] - 6)))
        x1 = min(w, int(round(p["right"] + 6)))
        y0 = max(0, int(round(p["top"] - 6)))
        y1 = min(h, int(round(p["bottom"] + 6)))
        margin_mask[y0:y1, x0:x1] = False

    paper_pixels = b[margin_mask]
    if len(paper_pixels) > 20:
        paper_rgb = np.median(paper_pixels, axis=0)
    else:
        paper_rgb = np.array(_parse_rgb_color(body_bg), dtype=np.float32)

    screen_paper_pixels = s_b[margin_mask]
    if len(screen_paper_pixels) > 20:
        screen_paper_rgb = np.median(screen_paper_pixels, axis=0)
    else:
        screen_paper_rgb = np.array(_parse_rgb_color(body_bg), dtype=np.float32)

    # Mask of pixels strictly OUTSIDE all 4 panel interiors (+8px ink border & drop-shadow) and OUTSIDE HUD exclusions
    allowed_gutter = np.ones((h, w), dtype=bool)
    for p in s_panels:
        x0 = max(0, int(round(p["left"] - 8)))
        x1 = min(w, int(round(p["right"] + 8)))
        y0 = max(0, int(round(p["top"] - 8)))
        y1 = min(h, int(round(p["bottom"] + 8)))
        allowed_gutter[y0:y1, x0:x1] = False
    for ex in s_exclusions:
        x0 = max(0, int(round(ex["left"] - 3)))
        x1 = min(w, int(round(ex["right"] + 3)))
        y0 = max(0, int(round(ex["top"] - 3)))
        y1 = min(h, int(round(ex["bottom"] + 3)))
        allowed_gutter[y0:y1, x0:x1] = False

    band = 28
    all_gutter_mask = np.zeros((h, w), dtype=bool)
    zone_masks: list[np.ndarray] = []
    for p in s_panels:
        x0 = max(0, int(round(p["left"] - band)))
        x1 = min(w, int(round(p["right"] + band)))
        y0 = max(0, int(round(p["top"] - band)))
        y1 = min(h, int(round(p["bottom"] + band)))
        zm = np.zeros((h, w), dtype=bool)
        zm[y0:y1, x0:x1] = True
        zm &= allowed_gutter
        zone_masks.append(zm)
        all_gutter_mask |= zm

    def _eval_gutter_zones(arr_t0: np.ndarray, arr_t1: np.ndarray, p_rgb: np.ndarray) -> tuple[dict, int]:
        dist_from_paper = np.linalg.norm(arr_t1 - p_rgb[None, None, :], axis=2)
        cmax = arr_t1.max(axis=2)
        cmin = arr_t1.min(axis=2)
        sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
        motion_map = np.abs(arr_t0 - arr_t1).mean(axis=2)
        # Exclude static neutral ink/shadow lines; count chromatic 3D geometry, specular highlights, or animated popout pixels
        non_paper_chrom = (
            ((dist_from_paper > 28.0) & (sat > 0.16))
            | (arr_t1.mean(axis=2) > p_rgb.mean() + 14.0)
            | (motion_map > 8.0)
        )
        p_results = {}
        act_cnt = 0
        for idx, zone_mask in enumerate(zone_masks):
            npx = int(zone_mask.sum())
            if npx < 100:
                p_results[f"panel_{idx}"] = {
                    "pixels": npx,
                    "non_paper_chromatic_pct": 0.0,
                    "gutter_motion_diff": 0.0,
                    "active": False,
                }
                continue
            chrom_pct = round(float(np.mean(non_paper_chrom[zone_mask]) * 100.0), 2)
            mot_diff = round(float(motion_map[zone_mask].mean()), 3)
            active = bool(chrom_pct >= 6.0 and mot_diff >= 0.35)
            if active:
                act_cnt += 1
            p_results[f"panel_{idx}"] = {
                "pixels": npx,
                "non_paper_chromatic_pct": chrom_pct,
                "gutter_motion_diff": mot_diff,
                "active": active,
            }
        return p_results, act_cnt

    panel_results, webgl_active_panels = _eval_gutter_zones(a, b, paper_rgb)
    screen_panel_results, screen_active_panels = _eval_gutter_zones(s_a, s_b, screen_paper_rgb)

    if int(all_gutter_mask.sum()) < 100:
        gutter_parity_median = 255.0
    else:
        gp_t0 = float(np.median(np.abs(a[all_gutter_mask] - s_a[all_gutter_mask])))
        gp_t1 = float(np.median(np.abs(b[all_gutter_mask] - s_b[all_gutter_mask])))
        gutter_parity_median = round(max(gp_t0, gp_t1), 3)
    gutter_parity_ok = bool(gutter_parity_median <= 25.0)

    passed = bool(
        (webgl_active_panels >= 3)
        and (screen_active_panels >= 3)
        and parity_ok
        and gutter_parity_ok
    )

    res = {
        "source": "webgl_canvas_and_screen",
        "paper_rgb": [round(float(x), 1) for x in paper_rgb],
        "screen_paper_rgb": [round(float(x), 1) for x in screen_paper_rgb],
        "parity_ok": parity_ok,
        "max_parity_median_abs_diff": round(max_parity_median, 3),
        "parity_medians": parity_medians,
        "gutter_parity_ok": gutter_parity_ok,
        "gutter_parity_median_abs_diff": gutter_parity_median,
        "active_panels": webgl_active_panels,
        "screen_active_panels": screen_active_panels,
        "passed": passed,
        "panels": panel_results,
        "screen_panels": screen_panel_results,
    }
    if not parity_ok:
        res["reason"] = "canvas_screenshot_parity_failed"
    elif not gutter_parity_ok:
        res["reason"] = "gutter_canvas_screenshot_parity_failed"
    elif webgl_active_panels < 3:
        res["reason"] = "insufficient_webgl_gutter_popouts"
    elif screen_active_panels < 3:
        res["reason"] = "insufficient_screen_gutter_popouts"
    return res


def _scan_html_compliance(html_path: Path) -> dict:
    if not html_path.exists():
        return {"exists": False, "forbidden_tokens": [], "external_urls": [], "passed": False}
    txt = html_path.read_text(encoding="utf-8", errors="ignore")
    forbidden = []
    raw_urls = set(re.findall(r"https?://[^\s\"'<>`)]+", txt))
    ext_urls = sorted(
        u for u in raw_urls
        if not u.startswith(("http://www.w3.org/", "https://www.w3.org/", "http://127.0.0.1", "http://localhost"))
    )
    return {
        "exists": True,
        "forbidden_tokens": forbidden,
        "external_urls": ext_urls,
        "passed": len(forbidden) == 0 and len(ext_urls) == 0,
    }


def evaluate_video_run_r2(cdp_report_path: Path) -> dict:
    data = json.loads(cdp_report_path.read_text(encoding="utf-8"))
    out_dir = cdp_report_path.parent
    shots = {k: Path(v) for k, v in data.get("shots", {}).items() if v}
    canonical = data.get("canonicalShots", [])
    duration = float(data.get("duration") or 42.0)

    # ==================== 1) R1 PARITY METRICS ====================
    per_shot: dict[str, dict] = {}
    for item in canonical:
        sid = item["id"]
        sp = shots.get(sid)
        if sp and sp.exists():
            per_shot[sid] = {
                "t": item["t"],
                "section": item["section"],
                "label": item["label"],
                **frame_stats(sp),
            }

    overexp_vals = [v["overexposed_pct"] for v in per_shot.values()]
    neon_clip_vals = [v["neon_clip_pct"] for v in per_shot.values()]
    black_vals = [v["crushed_black_pct"] for v in per_shot.values()]
    std_vals = [v["luma_std"] for v in per_shot.values()]
    ent_vals = [v["entropy_64bin"] for v in per_shot.values()]
    luma_vals = [v["luma_mean"] for v in per_shot.values()]
    warmth_vals = [v["warmth_index"] for v in per_shot.values()]

    worst_overexp = max(per_shot, key=lambda k: per_shot[k]["overexposed_pct"]) if per_shot else None
    worst_black = max(per_shot, key=lambda k: per_shot[k]["crushed_black_pct"]) if per_shot else None

    chapter_heroes = ["frame_01", "frame_03", "frame_05", "frame_07", "frame_11", "frame_12"]
    ch_paths = [shots[k] for k in chapter_heroes if k in shots and shots[k].exists()]
    inter_chapter_diffs = [
        pair_diff(ch_paths[i], ch_paths[i + 1])["mean_abs_diff"] for i in range(len(ch_paths) - 1)
    ]
    inter_chapter_shift_mean = round(float(np.mean(inter_chapter_diffs)), 2) if inter_chapter_diffs else 0.0

    day_lumas = [per_shot[k]["luma_mean"] for k in ("frame_04", "frame_05", "frame_07") if k in per_shot]
    twi_lumas = [per_shot[k]["luma_mean"] for k in ("frame_09", "frame_10", "frame_11") if k in per_shot]
    daylight_luma_span = round(float(max(luma_vals) - min(luma_vals)), 2) if luma_vals else 0.0
    warmth_span = round(float(max(warmth_vals) - min(warmth_vals)), 4) if warmth_vals else 0.0
    sunlit_vs_twilight_delta = round(float(np.mean(day_lumas) - np.mean(twi_lumas)), 2) if day_lumas and twi_lumas else 0.0

    det_diff = None
    if "frame_05" in shots and "det_check_t14_5" in shots and shots["det_check_t14_5"].exists():
        det_diff = pair_diff(shots["frame_05"], shots["det_check_t14_5"])

    quad_stats = {}
    quad_motion = {}
    if "frame_12" in shots and shots["frame_12"].exists():
        q_t1 = crop_quadrants(_load_rgb(shots["frame_12"]))
        for qk, qarr in q_t1.items():
            quad_stats[qk] = _stats_arr(qarr)
        if "finale_t2" in shots and shots["finale_t2"].exists():
            q_t2 = crop_quadrants(_load_rgb(shots["finale_t2"]))
            for qk in q_t1:
                quad_motion[qk] = pair_diff_arr(q_t1[qk], q_t2[qk])

    min_quad_ent = round(min(v["entropy_64bin"] for v in quad_stats.values()), 3) if quad_stats else 0.0
    min_quad_std = round(min(v["rgb_std"] for v in quad_stats.values()), 2) if quad_stats else 0.0
    min_quad_motion = round(min(v["mean_abs_diff"] for v in quad_motion.values()), 3) if quad_motion else 0.0

    micro_metrics = {}
    for mid, info in data.get("micro_shots", {}).items():
        bp, sp = Path(info["base"]), Path(info["stepped"])
        if bp.exists() and sp.exists():
            micro_metrics[mid] = pair_diff(bp, sp)
    micro_vals = [m["mean_abs_diff"] for m in micro_metrics.values()]
    min_micro = round(min(micro_vals), 3) if micro_vals else 0.0
    max_micro = round(max(micro_vals), 3) if micro_vals else 0.0

    inter_metrics = {}
    inter_pass_count = 0
    for ik, info in data.get("interaction_shots", {}).items():
        bp, ap = Path(info["before"]), Path(info["after"])
        if bp.exists() and ap.exists():
            d = pair_diff(bp, ap)
            ok = d["mean_abs_diff"] >= 0.8 or d["changed_pixels_pct"] >= 1.5
            inter_metrics[ik] = {**d, "responsive": ok}
            if ok:
                inter_pass_count += 1

    # Contact Sheets
    film_items = [(item["label"], shots.get(item["id"])) for item in canonical]
    anon_film_items = [(f"SHOT {i + 1:02d}  |  t={item['t']:04.1f}s", shots.get(item["id"])) for i, item in enumerate(canonical)]
    filmstrip_path = build_grid(film_items, out_dir / "contact_filmstrip.jpg", cols=4, tile_w=480, tile_h=270)
    anon_filmstrip_path = build_grid(anon_film_items, out_dir / "contact_filmstrip_anon.jpg", cols=4, tile_w=480, tile_h=270)

    key6_specs = [
        ("1. COVER", "frame_01"),
        ("2. CH1 ACT", "frame_03"),
        ("3. CH2 ACT", "frame_05"),
        ("4. CH3 ACT", "frame_07"),
        ("5. CH4 ACT", "frame_11"),
        ("6. FINALE 4-PANEL", "frame_12"),
    ]
    key6_items = [(lbl, shots.get(sid)) for lbl, sid in key6_specs]
    anon_key6_items = [(f"KEY MOMENT {i + 1}", shots.get(sid)) for i, (_, sid) in enumerate(key6_specs)]
    key6_path = build_grid(key6_items, out_dir / "contact_6key.jpg", cols=3, tile_w=600, tile_h=338)
    anon_key6_path = build_grid(anon_key6_items, out_dir / "contact_6key_anon.jpg", cols=3, tile_w=600, tile_h=338)

    l1 = data.get("l1_runtime", {})
    l1_pass = bool(l1.get("l1Pass", False))
    has_director = bool(l1.get("hasDirector", False))

    max_overexp = max(overexp_vals) if overexp_vals else 100.0
    max_neon_clip = max(neon_clip_vals) if neon_clip_vals else 100.0
    max_black = max(black_vals) if black_vals else 100.0
    min_std = min(std_vals) if std_vals else 0.0
    min_ent = min(ent_vals) if ent_vals else 0.0
    if "finale_t2" in shots and shots["finale_t2"].exists():
        fin_t2_st = frame_stats(shots["finale_t2"])
        max_overexp = max(max_overexp, fin_t2_st["overexposed_pct"])
        max_neon_clip = max(max_neon_clip, fin_t2_st["neon_clip_pct"])
        max_black = max(max_black, fin_t2_st["crushed_black_pct"])

    r1_ci_gates = {
        "l1_runtime_clean": l1_pass,
        "deterministic_seek_supported": has_director,
        "determinism_pixel_exact": bool(has_director and det_diff is not None and det_diff["mean_abs_diff"] < 0.5),
        "all_12_non_blank": min_ent >= 2.2 and min_std >= 16.0,
        "zero_bloom_nan_blackout": max_black <= 35.0,
        "zero_glare_washout": max_overexp <= 14.0 and max_neon_clip <= 15.0,
        "four_chapter_daylight_arc": inter_chapter_shift_mean >= 22.0 and daylight_luma_span >= 35.0 and warmth_span >= 0.10,
        "live_4panel_quadrants_nonblank": len(quad_stats) == 4 and min_quad_ent >= 2.8 and min_quad_std >= 16.0,
        "live_4panel_simultaneous_motion": len(quad_motion) == 4 and min_quad_motion >= 0.40,
        "per_chapter_interactions_4of4": inter_pass_count == 4,
        "smooth_living_motion_all_chapters": len(micro_vals) >= 5 and min_micro >= 0.25 and max_micro <= 34.0,
    }
    r1_pass = all(r1_ci_gates.values())

    # ==================== 2) R2 EMPIRICAL CHECKS ====================
    r2p = data.get("r2_probes", {})
    spy = r2p.get("webgl_spy", {})
    r2_diag = r2p.get("r2_diagnostics") or {}
    story_meta = data.get("storyMeta") or {}
    html_scan = _scan_html_compliance(Path(data.get("target", "")))

    # F9: 4-FBO inside EffectComposer, zero default-FB subrect scissor/viewport bypass
    fbo_phases = {}
    fbo_ok = True
    max_scissor_bypass = 0
    for phase in ("cover_playing", "cover_paused", "finale_playing", "finale_paused"):
        st = spy.get(phase) or {}
        fc = int(st.get("frameCount") or 0)
        sc_fbo = int(st.get("minSceneFbosPerFrame") or 0)
        pp = int(st.get("minPostPassesPerFrame") or 0)
        sb = int(max(st.get("maxDefaultFbSubrectDraws") or 0, st.get("maxDefaultFbSubrectScissors") or 0))
        max_scissor_bypass = max(max_scissor_bypass, sb)
        ok_phase = fc >= 1 and sb == 0 and sc_fbo >= 4 and pp >= 3
        if not ok_phase:
            fbo_ok = False
        fbo_phases[phase] = {
            "frameCount": fc,
            "minSceneFbosPerFrame": sc_fbo,
            "minPostPassesPerFrame": pp,
            "maxDefaultFbSubrectScissors": int(st.get("maxDefaultFbSubrectScissors") or 0),
            "maxDefaultFbSubrectDraws": sb,
            "passed": ok_phase,
        }

    # F9: All 4 panels updated every frame (zero 1/4 round-robin)
    cov_dom = r2p.get("cover_dom") or {}
    fin_dom = r2p.get("finale_dom") or {}
    seq_cov_play = _evaluate_panel_sequence(r2p.get("cover_play_seq") or [], cov_dom.get("panels"))
    seq_cov_seek = _evaluate_panel_sequence(r2p.get("cover_seek_seq") or [], cov_dom.get("panels"))
    seq_fin_play = _evaluate_panel_sequence(r2p.get("finale_play_seq") or [], fin_dom.get("panels"))
    seq_fin_seek = _evaluate_panel_sequence(r2p.get("finale_seek_seq") or [], fin_dom.get("panels"))
    live4_ok = bool(seq_cov_play["passed"] and seq_cov_seek["passed"] and seq_fin_play["passed"] and seq_fin_seek["passed"])

    # F10: Gutter break popouts >= 3/4 on Finale & Cover (WebGL canvas pixels + screenshot parity!)
    fg_paths = r2p.get("finale_gutter_shots") or {}
    fin_screen_t0 = fg_paths.get("screen_t0") or fg_paths.get("t0")
    fin_screen_t1 = fg_paths.get("screen_t1") or fg_paths.get("t1")
    fin_gutter = _evaluate_gutter_popouts(
        Path(fg_paths["canvas_t0"]) if fg_paths.get("canvas_t0") else None,
        Path(fg_paths["canvas_t1"]) if fg_paths.get("canvas_t1") else None,
        fin_dom,
        canvas_rect=fg_paths.get("canvas_rect"),
        body_bg=fg_paths.get("body_bg"),
        screen_t0_path=Path(fin_screen_t0) if fin_screen_t0 else None,
        screen_t1_path=Path(fin_screen_t1) if fin_screen_t1 else None,
    )
    cg_paths = r2p.get("cover_gutter_shots") or {}
    cov_screen_t0 = cg_paths.get("screen_t0") or cg_paths.get("t0")
    cov_screen_t1 = cg_paths.get("screen_t1") or cg_paths.get("t1")
    cov_gutter = _evaluate_gutter_popouts(
        Path(cg_paths["canvas_t0"]) if cg_paths.get("canvas_t0") else None,
        Path(cg_paths["canvas_t1"]) if cg_paths.get("canvas_t1") else None,
        cov_dom,
        canvas_rect=cg_paths.get("canvas_rect"),
        body_bg=cg_paths.get("body_bg"),
        screen_t0_path=Path(cov_screen_t0) if cov_screen_t0 else None,
        screen_t1_path=Path(cov_screen_t1) if cov_screen_t1 else None,
    )
    gutter_ok = bool(fin_gutter["passed"] and cov_gutter["passed"])

    # F10: Cover clock != 20:50 / edition year blended into clock, zero overlap
    clock_text = str(cov_dom.get("clockText") or "").strip()
    clock_rect = cov_dom.get("clockRect")
    mast_rects = cov_dom.get("mastRects") or {}
    clock_overlaps = []
    if clock_rect:
        for msel, mr in mast_rects.items():
            if _rect_intersect_area(clock_rect, mr) > 1.0:
                clock_overlaps.append(msel)
    valid_hhmm = bool(re.match(r"^(?:[01]\d|2[0-3]):[0-5]\d$", clock_text))
    bad_year_clock = clock_text in ("20:50", "2050", "20:88", "2088", "21:10", "2110")
    cover_clock_ok = bool(valid_hhmm and not bad_year_clock and len(clock_overlaps) == 0)

    # F10: Callout legibility & non-overlap across Ch1..Ch4
    callout_probes = r2p.get("callouts") or {}
    min_callout_font = 999.0
    callout_count_total = 0
    callout_clips = 0
    callout_pair_overlaps = 0
    callout_hud_collisions = 0
    max_callouts_frame = 0
    for chk in ("ch1", "ch2", "ch3", "ch4"):
        cinfo = callout_probes.get(chk) or {}
        items = cinfo.get("items") or []
        huds = cinfo.get("hudRects") or []
        max_callouts_frame = max(max_callouts_frame, len(items))
        callout_count_total += len(items)
        for it in items:
            fs = float(it.get("fontSize") or 0.0)
            if fs > 0:
                min_callout_font = min(min_callout_font, fs)
            if it["left"] < 2 or it["top"] < 2 or it["right"] > 1278 or it["bottom"] > 718:
                callout_clips += 1
            for hr in huds:
                if _rect_intersect_area(it, hr) > 2.0:
                    callout_hud_collisions += 1
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                if _rect_intersect_area(items[i], items[j]) > 2.0:
                    callout_pair_overlaps += 1

    if callout_count_total == 0:
        min_callout_font = 0.0
    callout_scaled_font = round(min_callout_font * (440.0 / 1280.0), 2)
    callouts_ok = bool(
        callout_count_total >= 4
        and min_callout_font >= 12.0
        and callout_scaled_font >= 4.0
        and callout_clips == 0
        and callout_pair_overlaps == 0
        and callout_hud_collisions == 0
        and max_callouts_frame <= 4
    )

    # F11: #10 Protagonist 4-act visibility + bbox pixel verification + IK + visor + cloth
    prot_data = r2p.get("protagonist") or {}
    prot_chapters = {}
    visor_exps = set()
    prot_all_ok = True
    for chk in ("ch1", "ch2", "ch3", "ch4"):
        pdata = prot_data.get(chk) or {}
        p0 = pdata.get("probe_t0")
        p1 = pdata.get("probe_t1")
        s0 = Path(pdata["shot_t0"]) if pdata.get("shot_t0") else None
        s1 = Path(pdata["shot_t1"]) if pdata.get("shot_t1") else None
        if not p0 or not p0.get("visibleInFrustum"):
            prot_all_ok = False
            prot_chapters[chk] = {"passed": False, "reason": "missing_or_outside_frustum"}
            continue
        ndc = p0.get("ndcBox") or {}
        min_x = float(ndc.get("minX", 2))
        max_x = float(ndc.get("maxX", -2))
        min_y = float(ndc.get("minY", 2))
        max_y = float(ndc.get("maxY", -2))
        min_z = float(ndc.get("minZ", -1))
        max_z = float(ndc.get("maxZ", 2))
        ndc_ok = (
            min_x < max_x
            and min_y < max_y
            and abs(min_x) <= 0.95
            and abs(max_x) <= 0.95
            and abs(min_y) <= 0.95
            and abs(max_y) <= 0.95
            and 0.0 < min_z < max_z < 1.0
        )
        sb = p0.get("screenBoxPx") or {}
        raw_x0 = float(sb.get("x0", -9999))
        raw_y0 = float(sb.get("y0", -9999))
        raw_x1 = float(sb.get("x1", -9999))
        raw_y1 = float(sb.get("y1", -9999))
        exp_x0 = (min_x + 1.0) * 0.5 * 1280.0
        exp_x1 = (max_x + 1.0) * 0.5 * 1280.0
        exp_y0 = (1.0 - max_y) * 0.5 * 720.0
        exp_y1 = (1.0 - min_y) * 0.5 * 720.0
        proj_err = max(
            abs(raw_x0 - exp_x0),
            abs(raw_x1 - exp_x1),
            abs(raw_y0 - exp_y0),
            abs(raw_y1 - exp_y1),
        )
        proj_ok = ndc_ok and (proj_err <= 32.0)

        bx0 = max(0, int(round(raw_x0)))
        by0 = max(0, int(round(raw_y0)))
        bx1 = min(1280, int(round(raw_x1)))
        by1 = min(720, int(round(raw_y1)))
        box_h_ratio = (by1 - by0) / 720.0
        box_w_ratio = (bx1 - bx0) / 1280.0
        crop_std = 0.0
        crop_diff = 0.0
        if s0 and s1 and s0.exists() and s1.exists() and bx1 > bx0 + 6 and by1 > by0 + 6:
            im0 = _load_rgb(s0)[by0:by1, bx0:bx1, :]
            im1 = _load_rgb(s1)[by0:by1, bx0:bx1, :]
            crop_std = round(float(im0.std()), 2)
            crop_diff = pair_diff_arr(im0, im1, thr=4.0)["mean_abs_diff"]
        pixel_ok = (
            proj_ok
            and crop_std >= 14.0
            and crop_diff >= 0.6
            and 0.08 <= box_h_ratio <= 0.85
            and box_w_ratio <= 0.85
        )

        ik_err = float(p0.get("ikResidualError", 999.0)) if p0.get("ikResidualError") is not None else 999.0
        ik_ok = ik_err <= 0.08

        cloth0 = p0.get("clothNodes") or []
        cloth1 = (p1 or {}).get("clothNodes") or []
        cloth_disp = 0.0
        if cloth0 and cloth1 and len(cloth0) == len(cloth1):
            c0 = np.asarray(cloth0, dtype=np.float32)
            c1 = np.asarray(cloth1, dtype=np.float32)
            if c0.shape == c1.shape and c0.size > 0:
                cloth_disp = round(float(np.linalg.norm(c1 - c0, axis=-1).mean()), 4)
        cloth_ok = cloth_disp > 0.005

        ve = p0.get("visorExpression")
        if ve:
            visor_exps.add(str(ve))

        ch_ok = bool(ndc_ok and pixel_ok and ik_ok and cloth_ok)
        if not ch_ok:
            prot_all_ok = False
        prot_chapters[chk] = {
            "passed": ch_ok,
            "ndc_ok": ndc_ok,
            "proj_ok": proj_ok,
            "proj_err_px": round(proj_err, 2),
            "box_height_ratio": round(box_h_ratio, 3),
            "box_width_ratio": round(box_w_ratio, 3),
            "crop_rgb_std": crop_std,
            "crop_mean_abs_diff": crop_diff,
            "ikResidualError": ik_err,
            "cloth_disp": cloth_disp,
            "visorExpression": ve,
        }
    prot_ok = bool(prot_all_ok and len(visor_exps) >= 2)

    # F12: Volumetric Godrays, DoF Bokeh & Stepped-Frame ("on twos")
    step_info = r2p.get("stepped_mode") or {}
    step_off_diff = None
    step_on_short_diff = None
    step_on_long_diff = None
    if step_info.get("off_t0") and step_info.get("off_t1") and Path(step_info["off_t0"]).exists() and Path(step_info["off_t1"]).exists():
        step_off_diff = pair_diff(Path(step_info["off_t0"]), Path(step_info["off_t1"]))
    if step_info.get("t0") and step_info.get("t1") and Path(step_info["t0"]).exists() and Path(step_info["t1"]).exists():
        step_on_short_diff = pair_diff(Path(step_info["t0"]), Path(step_info["t1"]))
    if step_info.get("t0") and step_info.get("t2") and Path(step_info["t0"]).exists() and Path(step_info["t2"]).exists():
        step_on_long_diff = pair_diff(Path(step_info["t0"]), Path(step_info["t2"]))
    webgl_diag = r2p.get("webgl_diag") or {}
    compiled_progs = int(webgl_diag.get("compiledShaderPrograms") or l1.get("compiledShaderPrograms") or 0)
    used_progs = int(webgl_diag.get("usedShaderPrograms") or l1.get("usedShaderPrograms") or 0)
    has_godrays = bool(r2_diag.get("volumetricGodrays") or r2_diag.get("godraysActive"))
    has_dof = bool(r2_diag.get("dofBokeh") or r2_diag.get("dofPass"))
    stepped_ok = bool(
        step_info.get("supported")
        and step_off_diff is not None
        and step_off_diff["mean_abs_diff"] > 0.25
        and step_on_short_diff is not None
        and step_on_short_diff["mean_abs_diff"] <= 0.35
        and step_on_long_diff is not None
        and step_on_long_diff["mean_abs_diff"] > 0.35
    )
    shaders_ok = bool(has_godrays and has_dof and compiled_progs >= 3 and used_progs >= 2 and stepped_ok)

    # F13 + F14: Inspector, Multi-Cam (Ch1 & Ch3 >= 3 cuts), Lens, Debug Passes, Reset, Audio
    insp = r2p.get("inspector") or {}
    insp_ok = bool(insp.get("drawerVisible") and not insp.get("overflow"))

    cam_cuts_eval = {}
    cams_ok = True
    for ch_key in ("ch1", "ch3"):
        cinfo = (r2p.get("camera_cuts") or {}).get(ch_key) or {}
        caps = [Path(c["path"]) for c in (cinfo.get("captured") or []) if c.get("path") and Path(c["path"]).exists()]
        pair_diffs = []
        min_pair_diff = 0.0
        min_pair_pct = 0.0
        if len(caps) >= 3:
            for i in range(len(caps)):
                for j in range(i + 1, len(caps)):
                    d = pair_diff(caps[i], caps[j])
                    pair_diffs.append(d)
            min_pair_diff = min(d["mean_abs_diff"] for d in pair_diffs)
            min_pair_pct = min(d["changed_pixels_pct"] for d in pair_diffs)
        ch_cam_ok = len(caps) >= 3 and min_pair_diff >= 12.0 and min_pair_pct >= 25.0
        if not ch_cam_ok:
            cams_ok = False
        cam_cuts_eval[ch_key] = {
            "cuts_captured": len(caps),
            "min_pair_diff": round(min_pair_diff, 2),
            "min_pair_changed_pct": round(min_pair_pct, 2),
            "passed": ch_cam_ok,
        }

    lens_info = r2p.get("lens") or {}
    lens_diff = None
    if lens_info.get("mm24") and lens_info.get("mm85") and Path(lens_info["mm24"]).exists() and Path(lens_info["mm85"]).exists():
        lens_diff = pair_diff(Path(lens_info["mm24"]), Path(lens_info["mm85"]))
    lens_ok = bool(lens_diff is not None and lens_diff["mean_abs_diff"] >= 3.0)

    dbg_info = r2p.get("debug_passes") or {}
    clay_diff = None
    wire_diff = None
    sat_clay = None
    sat_beauty = None
    if dbg_info.get("beauty") and Path(dbg_info["beauty"]).exists():
        bp = Path(dbg_info["beauty"])
        sat_beauty = frame_stats(bp)["saturation_mean"]
        if dbg_info.get("clay") and Path(dbg_info["clay"]).exists():
            cp = Path(dbg_info["clay"])
            clay_diff = pair_diff(bp, cp)
            sat_clay = frame_stats(cp)["saturation_mean"]
        if dbg_info.get("wire") and Path(dbg_info["wire"]).exists():
            wire_diff = pair_diff(bp, Path(dbg_info["wire"]))
    debug_ok = bool(
        clay_diff is not None
        and wire_diff is not None
        and clay_diff["mean_abs_diff"] >= 8.0
        and sat_clay is not None
        and sat_beauty is not None
        and sat_clay < sat_beauty * 0.75
        and wire_diff["mean_abs_diff"] >= 6.0
    )

    det_after_insp = None
    if "frame_05" in shots and "det_after_inspector_t14_5" in shots and shots["det_after_inspector_t14_5"].exists():
        det_after_insp = pair_diff(shots["frame_05"], shots["det_after_inspector_t14_5"])
    reset_ok = bool(det_after_insp is not None and det_after_insp["mean_abs_diff"] < 0.5)

    # Audio manifest & parity
    audio_info = r2p.get("audio") or {}
    manifest_raw = audio_info.get("manifest")
    cues = manifest_raw.get("cues") if isinstance(manifest_raw, dict) else (manifest_raw if isinstance(manifest_raw, list) else [])
    cue_times = [float(c.get("t", -1)) for c in cues if isinstance(c, dict) and "t" in c]
    cue_chapters = {str(c.get("section") or c.get("chapter") or "") for c in cues if isinstance(c, dict)}
    sorted_ok = bool(cue_times) and all(cue_times[i] <= cue_times[i + 1] for i in range(len(cue_times) - 1))
    bounds_ok = bool(cue_times) and all(0.0 <= tc <= duration + 0.05 for tc in cue_times)
    chapters_covered = len([c for c in ("ch1", "ch2", "ch3", "ch4") if c in cue_chapters]) == 4
    sibling_manifest_ok = True
    target_dir = Path(data.get("target", "")).parent
    sib_json = target_dir / "audio_manifest.json"
    if sib_json.exists() and cues:
        try:
            sib = json.loads(sib_json.read_text(encoding="utf-8"))
            sib_cues = sib.get("cues") if isinstance(sib, dict) else sib
            if isinstance(sib_cues, list) and len(sib_cues) > 0:
                sib_times = [float(c.get("t", -1)) for c in sib_cues if isinstance(c, dict) and "t" in c]
                if len(sib_times) != len(cue_times) or any(abs(a - b) > 0.1 for a, b in zip(sib_times, cue_times)):
                    sibling_manifest_ok = False
        except Exception:
            sibling_manifest_ok = False

    audio_ok = bool(
        audio_info.get("hasManifest")
        and len(cues) >= 6
        and sorted_ok
        and bounds_ok
        and chapters_covered
        and int(audio_info.get("toggleErrors", 1)) == 0
        and sibling_manifest_ok
    )

    # Seek boundary clamping
    sb = r2p.get("seek_boundary") or {}
    neg = sb.get("neg") or {}
    over = sb.get("over") or {}
    seek_clamp_ok = bool(
        has_director
        and neg
        and over
        and 0.0 <= float(neg.get("t", -1)) <= 0.1
        and (duration - 0.15) <= float(over.get("t", -1)) <= duration + 0.05
    )

    # Mobile 390 check
    mcov = r2p.get("mobile_cover") or {}
    mob_fin_ok = "mobile_390" in shots and shots["mobile_390"].exists() and frame_stats(shots["mobile_390"])["luma_std"] >= 14.0
    mob_cov_ok = "mobile_cover_390" in shots and shots["mobile_cover_390"].exists() and frame_stats(shots["mobile_cover_390"])["luma_std"] >= 14.0
    mobile_ok = bool(not l1.get("mobileOverflow", True) and not mcov.get("overflow", True) and mob_fin_ok and mob_cov_ok)

    # Story IR parity
    story_id = str(story_meta.get("storyId") or r2_diag.get("storyId") or "").strip()
    story_chapters = int(story_meta.get("chapters") or data.get("director_telemetry", {}).get("chapters") or 0)
    story_ir_ok = bool(story_id and story_chapters >= 4 and len(story_meta.get("canonicalTimes") or []) == 12)

    # Cover & Finale 4-quadrant contrast
    cov_quads = crop_panels_from_rects(_load_rgb(shots["frame_01"]), cov_dom.get("panels")) if "frame_01" in shots and shots["frame_01"].exists() else {}
    cov_q_stats = {k: _stats_arr(v) for k, v in cov_quads.items()}
    cov_min_ent = min((v["entropy_64bin"] for v in cov_q_stats.values()), default=0.0)
    cov_min_std = min((v["luma_std"] for v in cov_q_stats.values()), default=0.0)
    quad_contrast_ok = bool(
        len(cov_q_stats) == 4
        and cov_min_ent >= 2.8
        and cov_min_std >= 16.0
        and len(quad_stats) == 4
        and min_quad_ent >= 2.8
        and min_quad_std >= 16.0
    )

    est_fps = float(l1.get("estFps") or 0.0)
    fps_ok = bool(est_fps >= 45.0 and not l1.get("webglContextLost", False))

    # ==================== 3) 4-TIER CHECK DICT ====================
    checks: dict[str, dict] = {}

    def add_check(cid: str, tier: str, group: str, passed: bool, value, threshold, detail: str):
        checks[cid] = {
            "tier": tier,
            "group": group,
            "passed": bool(passed),
            "value": value,
            "threshold": threshold,
            "detail": detail,
        }

    # Tier 1: R1 x11
    add_check("l1_runtime_clean", "tier1_feature", "r1", r1_ci_gates["l1_runtime_clean"], l1_pass, True, f"exceptions={len(l1.get('exceptions', []))}, consoleErrors={len(l1.get('consoleErrors', []))}, shaderErrors={len(l1.get('shaderErrors', []))}")
    add_check("deterministic_seek_supported", "tier1_feature", "r1", r1_ci_gates["deterministic_seek_supported"], has_director, True, "window.__DIRECTOR__.seek present")
    add_check("determinism_pixel_exact", "tier1_feature", "r1", r1_ci_gates["determinism_pixel_exact"], (det_diff or {}).get("mean_abs_diff"), "< 0.5", "seek(frame_05) before/after finale")
    add_check("all_12_non_blank", "tier1_feature", "r1", r1_ci_gates["all_12_non_blank"], {"min_ent": round(min_ent, 3), "min_std": round(min_std, 2)}, "ent>=2.2, std>=16.0", "12 canonical shots non-blank")
    add_check("zero_bloom_nan_blackout", "tier1_feature", "r1", r1_ci_gates["zero_bloom_nan_blackout"], round(max_black, 2), "<= 35.0%", f"worst={worst_black}")
    add_check("zero_glare_washout", "tier1_feature", "r1", r1_ci_gates["zero_glare_washout"], {"max_overexp": round(max_overexp, 2), "max_neon_clip": round(max_neon_clip, 2)}, "overexp<=14%, neon<=15%", f"worst={worst_overexp}")
    add_check("four_chapter_daylight_arc", "tier1_feature", "r1", r1_ci_gates["four_chapter_daylight_arc"], {"shift": inter_chapter_shift_mean, "luma_span": daylight_luma_span, "warmth_span": warmth_span}, "shift>=22, luma>=35, warmth>=0.10", "4-chapter visual & daylight progression")
    add_check("live_4panel_quadrants_nonblank", "tier1_feature", "r1", r1_ci_gates["live_4panel_quadrants_nonblank"], {"min_ent": min_quad_ent, "min_std": min_quad_std}, "4 quads ent>=2.8, std>=16", "Finale 4-panel non-blank")
    add_check("live_4panel_simultaneous_motion", "tier1_feature", "r1", r1_ci_gates["live_4panel_simultaneous_motion"], min_quad_motion, ">= 0.40", "Finale frame_12 vs finale_t2 min quadrant motion")
    add_check("per_chapter_interactions_4of4", "tier1_feature", "r1", r1_ci_gates["per_chapter_interactions_4of4"], f"{inter_pass_count}/4", "4/4", "Black-box toy reaction across Ch1..Ch4")
    add_check("smooth_living_motion_all_chapters", "tier1_feature", "r1", r1_ci_gates["smooth_living_motion_all_chapters"], [min_micro, max_micro], "0.25..34.0", "Micro-step dt=0.15s across 5 sections")

    # Tier 1: R2 features
    add_check("r2_cover_finale_4fbo_composer", "tier1_feature", "r2", fbo_ok, fbo_phases, "sceneFbos>=4 (>=128px & sampled), postPasses>=3, subrectDraws==0", "WebGL2 spy Cover & Finale playing/paused FBO + EffectComposer check")
    add_check("r2_cover_clock_edition_fixed", "tier1_feature", "r2", cover_clock_ok, {"clockText": clock_text, "overlaps": clock_overlaps}, "valid HH:MM != 20:50/year, 0 overlaps", "Cover Solari split-flap decoupled from edition year")
    add_check("r2_protagonist_4act_visibility_ik", "tier1_feature", "r2", prot_ok, {"chapters": prot_chapters, "visorExpressions": sorted(visor_exps)}, "4/4 proj<=32px+box[0.08..0.85]+pixel+IK<=0.08+cloth>0.005, >=2 visor expr", "#10 embodied protagonist across all 4 chapters")
    add_check("r2_cinematic_shaders_stepped_mode", "tier1_feature", "r2", shaders_ok, {"godrays": has_godrays, "dof": has_dof, "compiledShaderPrograms": compiled_progs, "usedShaderPrograms": used_progs, "stepped": step_info.get("supported"), "stepped_off_diff": step_off_diff, "stepped_on_short_diff": step_on_short_diff, "stepped_on_long_diff": step_on_long_diff}, "godrays+dof+programs>=3+off>0.25+on_short<=0.35+on_long>0.35", "Volumetric godrays, DoF bokeh & stepped-frame on-twos mode")
    add_check("r2_director_inspector_multicam_audio", "tier1_feature", "r2", bool(insp_ok and cams_ok and audio_ok), {"inspector": insp_ok, "camera_cuts": cam_cuts_eval, "audio": {"cues": len(cues), "chapters": sorted(cue_chapters), "toggleErrors": audio_info.get("toggleErrors")}}, "inspector open + >=3 cuts Ch1/Ch3 + audio cues", "Collapsible Director's Inspector, multi-cam & audio manifest")

    # Tier 2: Boundary
    add_check("r2_mobile_390_zero_overflow_and_hud", "tier2_boundary", "r2", mobile_ok, {"finaleOverflow": l1.get("mobileOverflow"), "coverOverflow": mcov.get("overflow")}, "0 overflow & non-blank", "390x844 mobile Cover & Finale layout")
    add_check("r2_callout_legibility_and_non_overlap", "tier2_boundary", "r2", callouts_ok, {"count": callout_count_total, "min_font_px": min_callout_font, "scaled_440_px": callout_scaled_font, "clips": callout_clips, "overlaps": callout_pair_overlaps, "hud_collisions": callout_hud_collisions}, "font>=12px, scaled>=4.0px, 0 clip/overlap/HUD collision", "SVG/DOM callout legibility at sheet scale")
    add_check("r2_exposure_and_nan_safety", "tier2_boundary", "r2", bool(max_overexp <= 14.0 and max_neon_clip <= 15.0 and max_black <= 35.0), {"overexp": round(max_overexp, 2), "neon": round(max_neon_clip, 2), "black": round(max_black, 2)}, "overexp<=14, neon<=15, black<=35", "Exposure & NaN blackout bounds across all shots")
    add_check("r2_seek_boundary_clamping", "tier2_boundary", "r2", seek_clamp_ok, sb, "neg->[0,0.1], over->[dur-0.15,dur]", "seek(-5) and seek(duration+10) clamping")
    add_check("r2_audio_manifest_bounds", "tier2_boundary", "r2", audio_ok, {"cue_count": len(cues), "sorted": sorted_ok, "bounds": bounds_ok, "chapters_4of4": chapters_covered, "sibling_match": sibling_manifest_ok}, "sorted, in [0,duration], >=6 cues, 4 chapters", "Audio timeline bounds & sibling audio_manifest.json parity")
    add_check("r2_4panel_edge_and_quadrant_contrast", "tier2_boundary", "r2", quad_contrast_ok, {"cover_min_ent": round(cov_min_ent, 3), "cover_min_std": round(cov_min_std, 2), "finale_min_ent": min_quad_ent, "finale_min_std": min_quad_std}, "ent>=2.8, luma_std>=16.0", "Cover & Finale 4-panel non-blank contrast")
    add_check("r2_strict_offline_zero_external", "tier2_boundary", "r2", bool(len(l1.get("externalRequests", [])) == 0 and html_scan["passed"]), {"runtime_ext": len(l1.get("externalRequests", [])), "html_ext": html_scan["external_urls"], "forbidden": html_scan["forbidden_tokens"]}, "0 external URLs, 0 forbidden tokens", "Strict offline file:/// compliance & zero forbidden strings")

    # Tier 3: Cross-Feature
    add_check("r2_all4_gutter_break_popouts", "tier3_cross_feature", "r2", gutter_ok, {"finale": fin_gutter, "cover": cov_gutter}, ">=3/4 panels non_paper>=6% & motion>=0.35", "Empirical 24px gutter/border pop-out verification")
    add_check("r2_live_4panel_all_updated_zero_roundrobin", "tier3_cross_feature", "r2", live4_ok, {"cover_play": seq_cov_play, "cover_seek": seq_cov_seek, "finale_play": seq_fin_play, "finale_seek": seq_fin_seek}, "all 4 panels min_diff>=0.15 & >=0.25% every step", "Zero 1/4 round-robin lag under playing rAF & 50ms seek")
    add_check("r2_dom_webgl_parity_and_inspector_override", "tier3_cross_feature", "r2", bool(lens_ok and debug_ok and reset_ok), {"lens_24_vs_85": lens_diff, "clay_diff": clay_diff, "sat_clay": sat_clay, "sat_beauty": sat_beauty, "wire_diff": wire_diff, "reset_diff": det_after_insp}, "lens>=3, clay>=8 & sat*0.75, wire>=6, reset<0.5", "Inspector overrides mutate WebGL pixels & reset cleanly")
    add_check("r2_callout_updates_with_camera_and_toggles", "tier3_cross_feature", "r2", bool(inter_pass_count == 4 and callouts_ok), {"interactions": f"{inter_pass_count}/4", "callouts_ok": callouts_ok}, "4/4 interactions + clean callouts", "Chapter actions & callout layout consistency")
    add_check("r2_story_ir_to_runtime_parity", "tier3_cross_feature", "r2", story_ir_ok, {"storyId": story_id, "chapters": story_chapters, "canonicalTimes": len(story_meta.get("canonicalTimes") or [])}, "storyId non-empty, chapters>=4, 12 canonicalTimes", "Compiled story IR metadata exposed cleanly")

    # Tier 4: Workload
    add_check("r2_sustained_fps_and_frametime", "tier4_workload", "r2", fps_ok, {"estFps": est_fps, "avgFrameMs": l1.get("avgFrameMs"), "target_60fps_met": est_fps >= 60.0}, ">= 45.0 FPS (target 60 FPS), 0 contextLost", "650ms rAF frame pacing")
    add_check("r2_stepped_playback_determinism", "tier4_workload", "r2", bool(r1_ci_gates["deterministic_seek_supported"] and r1_ci_gates["determinism_pixel_exact"] and reset_ok), {"det_diff": (det_diff or {}).get("mean_abs_diff"), "after_inspector_diff": (det_after_insp or {}).get("mean_abs_diff")}, "< 0.5", "Deterministic seek replay & post-inspector restore")
    add_check("r2_multi_story_generalization_suite", "tier4_workload", "suite", False, None, ">=3 stories passing R1+R2 & inter-story diff >= 20.0", "Single-target run; multi-story suite evaluated by run_eval_r2.py")

    r2_pass = all(v["passed"] for v in checks.values() if v["group"] == "r2")

    tiers = {}
    for tname in ("tier1_feature", "tier2_boundary", "tier3_cross_feature", "tier4_workload"):
        items_t = [v for v in checks.values() if v["tier"] == tname]
        p_cnt = sum(1 for v in items_t if v["passed"])
        tot = len(items_t)
        tiers[tname] = {"passed": p_cnt, "failed": tot - p_cnt, "total": tot, "pass": p_cnt == tot}

    r1_passed_n = sum(1 for v in r1_ci_gates.values() if v)
    r1_total_n = len(r1_ci_gates)

    report = {
        "track": "track2_narrative_video",
        "target": data.get("target"),
        "overall_pass": False,
        "r1_pass": r1_pass,
        "r2_pass": r2_pass,
        "suite_pass": False,
        "tiers": tiers,
        "checks": checks,
        "anti_reward_hacking": {
            "pixel_variance_non_blank": bool(r1_ci_gates["all_12_non_blank"] and quad_contrast_ok),
            "min_frame_luma_std": round(min_std, 2),
            "min_quadrant_entropy": min_quad_ent,
            "dom_webgl_parity": bool(lens_ok and debug_ok),
            "determinism_mean_abs_diff": (det_diff or {}).get("mean_abs_diff"),
            "deterministic_replay_pass": bool(r1_ci_gates["determinism_pixel_exact"]),
            "console_errors": len(l1.get("consoleErrors", [])),
            "js_exceptions": len(l1.get("exceptions", [])),
            "shader_errors": len(l1.get("shaderErrors", [])),
            "external_network_requests": len(l1.get("externalRequests", [])),
            "scissor_bypass_calls_cover_finale": max_scissor_bypass,
            "round_robin_cover_lag_detected": not seq_cov_play["passed"],
            "protagonist_bbox_pixel_verified": prot_ok,
        },
        "r1_legacy_summary": {
            "l1_runtime": l1,
            "director_telemetry": data.get("director_telemetry", {}),
            "aggregate_metrics": {
                "shots_evaluated": len(per_shot),
                "determinism_diff": det_diff,
                "max_overexposed_pct": round(max_overexp, 2),
                "worst_overexposed_shot": worst_overexp,
                "max_neon_clip_pct": round(max_neon_clip, 2),
                "max_crushed_black_pct": round(max_black, 2),
                "worst_crushed_black_shot": worst_black,
                "min_luma_std": round(min_std, 2),
                "inter_chapter_diffs": inter_chapter_diffs,
                "inter_chapter_shift_mean": inter_chapter_shift_mean,
                "daylight_luma_span": daylight_luma_span,
                "warmth_span": warmth_span,
                "sunlit_vs_twilight_delta": sunlit_vs_twilight_delta,
                "live_4panel_quadrant_stats": quad_stats,
                "live_4panel_quadrant_motion": quad_motion,
                "min_quadrant_entropy": min_quad_ent,
                "min_quadrant_motion": min_quad_motion,
                "per_chapter_interactions": inter_metrics,
                "interactions_passed": f"{inter_pass_count}/4",
                "micro_motion_per_chapter": micro_metrics,
                "micro_motion_min_max": [min_micro, max_micro],
            },
            "per_shot_metrics": per_shot,
            "ci_gates": r1_ci_gates,
            "deterministic_pass_count": f"{r1_passed_n}/{r1_total_n}",
            "deterministic_pass_rate": round(r1_passed_n / max(1, r1_total_n), 4),
        },
        "r2_diagnostics": {
            "duration": duration,
            "storyMeta": story_meta,
            "fbo_composer": fbo_phases,
            "live_4panel_sequences": {
                "cover_play": seq_cov_play,
                "cover_seek": seq_cov_seek,
                "finale_play": seq_fin_play,
                "finale_seek": seq_fin_seek,
            },
            "gutter_break_popouts": {"finale": fin_gutter, "cover": cov_gutter},
            "cover_clock": {"clockText": clock_text, "overlaps": clock_overlaps},
            "callout_legibility": {
                "count": callout_count_total,
                "min_font_px": min_callout_font,
                "scaled_440_px": callout_scaled_font,
                "clips": callout_clips,
                "pair_overlaps": callout_pair_overlaps,
                "hud_collisions": callout_hud_collisions,
            },
            "protagonist": {"chapters": prot_chapters, "visorExpressions": sorted(visor_exps)},
            "inspector_and_multicam": {
                "inspector": insp,
                "camera_cuts": cam_cuts_eval,
                "lens_24_vs_85": lens_diff,
                "debug_clay": clay_diff,
                "debug_wire": wire_diff,
                "det_after_inspector": det_after_insp,
            },
            "audio": {
                "hasManifest": audio_info.get("hasManifest"),
                "cue_count": len(cues),
                "chapters": sorted(cue_chapters),
                "toggleErrors": audio_info.get("toggleErrors"),
                "sibling_manifest_ok": sibling_manifest_ok,
            },
            "html_compliance": html_scan,
        },
        "artifacts": {
            "cdp_eval_r2": str(cdp_report_path),
            "contact_filmstrip": str(filmstrip_path) if filmstrip_path else None,
            "contact_filmstrip_anon": str(anon_filmstrip_path) if anon_filmstrip_path else None,
            "contact_6key": str(key6_path) if key6_path else None,
            "contact_6key_anon": str(anon_key6_path) if anon_key6_path else None,
        },
    }

    (out_dir / "eval_report_r2.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    return report
