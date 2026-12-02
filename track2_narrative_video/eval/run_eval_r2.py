"""
Track 2 R2 Unified Offline Spatial Comic-Cinema Auto-Eval Runner.
Usage:
  python track2_narrative_video/eval/run_eval_r2.py --target <run_or_html> --out-dir <dir> --serve-root .
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

from video_metrics_r2 import evaluate_video_run_r2, inter_story_structure_diff, pair_diff

TRACK_ROOT = Path(__file__).resolve().parent.parent
RUNS_DIR = TRACK_ROOT / "runs"


def _resolve_target_html(raw: str) -> Path:
    p = Path(raw)
    if p.is_file():
        return p.resolve()
    if p.is_dir():
        idx = p / "index.html"
        if idx.is_file():
            return idx.resolve()
    cand = RUNS_DIR / raw / "index.html"
    if cand.is_file():
        return cand.resolve()
    raise FileNotFoundError(f"Could not resolve target HTML from: {raw}")


def _run_single_target(
    html_path: Path,
    out_dir: Path,
    serve_root: Path,
    wait_ms: int,
    allow_network: bool,
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    mjs = Path(__file__).resolve().parent / "eval_video_r2.mjs"
    cmd = [
        "node",
        str(mjs),
        "--target",
        str(html_path),
        "--serve-root",
        str(serve_root),
        "--out-dir",
        str(out_dir),
        "--wait-ms",
        str(wait_ms),
    ]
    if allow_network:
        cmd.append("--allow-network")

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=360)
    if res.returncode != 0:
        print("STDOUT:", res.stdout, file=sys.stderr)
        print("STDERR:", res.stderr, file=sys.stderr)
        raise RuntimeError(f"eval_video_r2.mjs failed ({res.returncode}) for {html_path}")

    return evaluate_video_run_r2(out_dir / "cdp_eval_r2.json")


def _discover_suite_targets(
    primary_html: Path,
    suite_targets_arg: list[str] | None,
    stories_dir_arg: str | None,
    skip_suite: bool,
) -> tuple[list[Path], str | None]:
    if skip_suite:
        return [], "Skipped via --skip-suite: >=3 distinct compiled stories required for suite_pass"

    if suite_targets_arg:
        raw_items: list[str] = []
        for item in suite_targets_arg:
            for part in item.split(","):
                part = part.strip()
                if part:
                    raw_items.append(part)
        resolved = [_resolve_target_html(x) for x in raw_items]
        # Deduplicate preserving order
        seen: set[Path] = set()
        uniq = []
        for p in resolved:
            if p not in seen:
                seen.add(p)
                uniq.append(p)
        return uniq, None

    if stories_dir_arg:
        sdir = Path(stories_dir_arg).resolve()
        if not sdir.is_dir():
            return [], f"--stories-dir does not exist: {sdir}"
        cands = []
        for sub in sorted(sdir.iterdir()):
            if not sub.is_dir() or sub.name.startswith("blind_arena") or re.match(r"^v[0-7](?:$|_)", sub.name):
                continue
            idx = sub / "index.html"
            if idx.is_file():
                cands.append(idx.resolve())
        return cands, None

    # Auto-detect R2 story suite only when primary target looks like an R2 v8+ run
    primary_parent_name = primary_html.parent.name
    if not primary_parent_name.startswith("v8"):
        return [], "Missing >=3 R2 compiled story runs (single legacy target mode)"

    cands = []
    for sub in sorted(RUNS_DIR.iterdir()):
        if sub.is_dir() and sub.name.startswith("v8"):
            idx = sub / "index.html"
            if idx.is_file():
                cands.append(idx.resolve())
    return cands, None


def _inter_story_visual_metrics(rep_a: dict, rep_b: dict) -> dict:
    cdp_a = json.loads(Path(rep_a["artifacts"]["cdp_eval_r2"]).read_text(encoding="utf-8"))
    cdp_b = json.loads(Path(rep_b["artifacts"]["cdp_eval_r2"]).read_text(encoding="utf-8"))
    shots_a = cdp_a.get("shots", {})
    shots_b = cdp_b.get("shots", {})
    diffs = []
    corrs = []
    ediffs = []
    for sid in ("frame_01", "frame_03", "frame_05", "frame_07", "frame_11"):
        pa = shots_a.get(sid)
        pb = shots_b.get(sid)
        if pa and pb and Path(pa).exists() and Path(pb).exists():
            m = inter_story_structure_diff(Path(pa), Path(pb))
            diffs.append(m["mean_abs_diff"])
            corrs.append(m["gray_corr"])
            ediffs.append(m["edge_diff"])
    if not diffs:
        return {"mean_abs_diff": 0.0, "gray_corr": 1.0, "edge_diff": 0.0}
    return {
        "mean_abs_diff": round(sum(diffs) / len(diffs), 2),
        "gray_corr": round(sum(corrs) / len(corrs), 4),
        "edge_diff": round(sum(ediffs) / len(ediffs), 2),
    }


def _write_error_report(out_dir: Path, raw_target: str, err_msg: str) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    tiers = {
        "tier1_feature": {"passed": 0, "failed": 1, "total": 1, "pass": False},
        "tier2_boundary": {"passed": 0, "failed": 0, "total": 0, "pass": False},
        "tier3_cross_feature": {"passed": 0, "failed": 0, "total": 0, "pass": False},
        "tier4_workload": {"passed": 0, "failed": 0, "total": 0, "pass": False},
    }
    report = {
        "track": "track2_narrative_video",
        "target": raw_target,
        "overall_pass": False,
        "r1_pass": False,
        "r2_pass": False,
        "suite_pass": False,
        "error": err_msg,
        "tiers": tiers,
        "checks": {
            "target_resolved": {
                "tier": "tier1_feature",
                "group": "r1",
                "passed": False,
                "value": raw_target,
                "threshold": "existing HTML file or directory containing index.html",
                "detail": err_msg,
            }
        },
        "anti_reward_hacking": {
            "pixel_variance_non_blank": False,
            "dom_webgl_parity": False,
            "deterministic_replay_pass": False,
            "console_errors": 0,
            "js_exceptions": 0,
            "shader_errors": 0,
            "external_network_requests": 0,
            "cross_story_diversity_ok": False,
        },
        "r1_legacy_summary": {"deterministic_pass_count": "0/11", "deterministic_pass_rate": 0.0},
        "r2_diagnostics": {},
    }
    report_path = out_dir / "eval_report_r2.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    summary_out = {
        "target": raw_target,
        "eval_report_r2": str(report_path),
        "overall_pass": False,
        "r1_pass": False,
        "r2_pass": False,
        "suite_pass": False,
        "r1_count": "0/11",
        "error": err_msg,
        "tiers": tiers,
        "failed_checks": ["target_resolved"],
        "anti_reward_hacking": report["anti_reward_hacking"],
    }
    print(json.dumps(summary_out, indent=2, ensure_ascii=False))


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Track 2 R2 Anti-Reward-Hacking Auto-Eval")
    parser.add_argument("--target", required=True, help="Path to run directory or index.html")
    parser.add_argument("--out-dir", required=True, help="Output directory for eval artifacts and eval_report_r2.json")
    parser.add_argument("--serve-root", default=str(TRACK_ROOT.parent), help="Static HTTP root")
    parser.add_argument("--suite-targets", nargs="*", default=None, help="Explicit >=3 story runs/HTMLs for generalization suite")
    parser.add_argument("--stories-dir", default=None, help="Directory of compiled story subdirs")
    parser.add_argument("--skip-suite", action="store_true", help="Skip multi-story suite (forces suite_pass=False)")
    parser.add_argument(
        "--single-story",
        action="store_true",
        help="Evaluate the 30 single-story R1+R2 anti-reward-hacking gates for the packaged flagship story (exit 0 when all 30 pass)",
    )
    parser.add_argument("--wait-ms", type=int, default=1200)
    parser.add_argument("--allow-network", action="store_true")
    args = parser.parse_args()

    out_dir = Path(args.out_dir).resolve()
    serve_root = Path(args.serve_root).resolve()

    try:
        primary_html = _resolve_target_html(args.target)
    except FileNotFoundError as exc:
        _write_error_report(out_dir, args.target, str(exc))
        raise SystemExit(1)

    primary_report = _run_single_target(
        primary_html,
        out_dir=out_dir,
        serve_root=serve_root,
        wait_ms=args.wait_ms,
        allow_network=args.allow_network,
    )

    if args.single_story:
        suite_targets, skip_reason = [], "Skipped via --single-story"
    else:
        try:
            suite_targets, skip_reason = _discover_suite_targets(
                primary_html,
                args.suite_targets,
                args.stories_dir,
                args.skip_suite,
            )
        except FileNotFoundError as exc:
            suite_targets, skip_reason = [], str(exc)

    suite_pass = False
    suite_detail = skip_reason or ""
    suite_summary: dict = {
        "stories": [],
        "pair_diffs": [],
        "min_inter_story_mean_abs_diff": 0.0,
        "max_inter_story_gray_corr": 1.0,
        "min_inter_story_edge_diff": 0.0,
        "unique_story_ids": [],
    }

    if not skip_reason and len(suite_targets) < 3:
        suite_detail = f"Found {len(suite_targets)} R2 story targets; >=3 distinct compiled stories required"
    elif not skip_reason and len(suite_targets) >= 3:
        story_reports: list[tuple[Path, dict]] = []
        for idx, st_html in enumerate(suite_targets):
            if st_html == primary_html:
                rep = primary_report
            else:
                slug = f"{idx:02d}_{st_html.parent.name}_{st_html.stem}"
                rep = _run_single_target(
                    st_html,
                    out_dir=out_dir / "suite" / slug,
                    serve_root=serve_root,
                    wait_ms=args.wait_ms,
                    allow_network=args.allow_network,
                )
            story_reports.append((st_html, rep))

        unique_ids: set[str] = set()
        story_entries = []
        all_stories_pass = True
        for st_html, rep in story_reports:
            diag = rep.get("r2_diagnostics") or {}
            sm = diag.get("storyMeta") or {}
            sid = str(sm.get("storyId") or "").strip()
            if sid:
                unique_ids.add(sid)
            ok = bool(rep.get("r1_pass") and rep.get("r2_pass"))
            if not ok:
                all_stories_pass = False
            story_entries.append({
                "target": str(st_html),
                "storyId": sid or None,
                "r1_pass": bool(rep.get("r1_pass")),
                "r2_pass": bool(rep.get("r2_pass")),
            })

        pair_diffs = []
        for i in range(len(story_reports)):
            for j in range(i + 1, len(story_reports)):
                m = _inter_story_visual_metrics(story_reports[i][1], story_reports[j][1])
                pair_diffs.append({
                    "a": f"{story_reports[i][0].parent.name}/{story_reports[i][0].name}",
                    "b": f"{story_reports[j][0].parent.name}/{story_reports[j][0].name}",
                    "mean_abs_diff": m["mean_abs_diff"],
                    "gray_corr": m["gray_corr"],
                    "edge_diff": m["edge_diff"],
                })
        min_pair_diff = min((x["mean_abs_diff"] for x in pair_diffs), default=0.0)
        max_pair_corr = max((x["gray_corr"] for x in pair_diffs), default=1.0)
        min_pair_edge = min((x["edge_diff"] for x in pair_diffs), default=0.0)
        diversity_ok = (
            len(unique_ids) >= 3
            and min_pair_diff >= 20.0
            and max_pair_corr <= 0.90
            and min_pair_edge >= 6.0
        )
        suite_pass = bool(len(story_reports) >= 3 and all_stories_pass and diversity_ok)
        suite_detail = (
            f"stories={len(story_reports)}, all_pass={all_stories_pass}, "
            f"unique_story_ids={len(unique_ids)}, min_inter_story_diff={min_pair_diff}, "
            f"max_gray_corr={max_pair_corr}, min_edge_diff={min_pair_edge}"
        )
        suite_summary = {
            "stories": story_entries,
            "pair_diffs": pair_diffs,
            "min_inter_story_mean_abs_diff": min_pair_diff,
            "max_inter_story_gray_corr": max_pair_corr,
            "min_inter_story_edge_diff": min_pair_edge,
            "unique_story_ids": sorted(unique_ids),
            "diversity_ok": diversity_ok,
        }

    if args.single_story:
        primary_report["checks"].pop("r2_multi_story_generalization_suite", None)
        primary_report["suite_pass"] = None
        primary_report["overall_pass"] = bool(primary_report["r1_pass"] and primary_report["r2_pass"])
        primary_report["r2_diagnostics"]["suite_summary"] = {
            "mode": "single_story",
            "note": "Single-story flagship evaluation (30/30 R1+R2 gates); multi-story cross-story diversity suite skipped via --single-story.",
        }
    else:
        # Update primary report with suite outcome and recompute tier4 & overall_pass
        primary_report["suite_pass"] = suite_pass
        primary_report["overall_pass"] = bool(
            primary_report["r1_pass"] and primary_report["r2_pass"] and suite_pass
        )
        primary_report["checks"]["r2_multi_story_generalization_suite"] = {
            "tier": "tier4_workload",
            "group": "suite",
            "passed": suite_pass,
            "value": suite_summary if suite_summary["stories"] else None,
            "threshold": ">=3 distinct stories passing R1+R2 & rgb_diff>=20.0 & gray_corr<=0.90 & edge_diff>=6.0",
            "detail": suite_detail,
        }
        primary_report["anti_reward_hacking"]["cross_story_diversity_ok"] = bool(
            suite_summary.get("diversity_ok", False)
        )
        primary_report["r2_diagnostics"]["suite_summary"] = suite_summary

    # Recompute tier counts
    for tname in ("tier1_feature", "tier2_boundary", "tier3_cross_feature", "tier4_workload"):
        items_t = [v for v in primary_report["checks"].values() if v["tier"] == tname]
        p_cnt = sum(1 for v in items_t if v["passed"])
        tot = len(items_t)
        primary_report["tiers"][tname] = {
            "passed": p_cnt,
            "failed": tot - p_cnt,
            "total": tot,
            "pass": p_cnt == tot,
        }

    report_path = out_dir / "eval_report_r2.json"
    report_path.write_text(json.dumps(primary_report, indent=2, ensure_ascii=False), encoding="utf-8")

    summary_out = {
        "target": str(primary_html),
        "eval_report_r2": str(report_path),
        "overall_pass": primary_report["overall_pass"],
        "r1_pass": primary_report["r1_pass"],
        "r2_pass": primary_report["r2_pass"],
        "suite_pass": primary_report["suite_pass"],
        "r1_count": primary_report["r1_legacy_summary"]["deterministic_pass_count"],
        "tiers": primary_report["tiers"],
        "failed_checks": [k for k, v in primary_report["checks"].items() if not v["passed"]],
        "anti_reward_hacking": primary_report["anti_reward_hacking"],
    }
    print(json.dumps(summary_out, indent=2, ensure_ascii=False))
    raise SystemExit(0 if primary_report["overall_pass"] else 1)


if __name__ == "__main__":
    main()
