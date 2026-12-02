"""
Track 2 Round 2 — Narrative Cinema IR v2 Validator & Modular HTML Compiler.
Compiles any IR v2 JSON + story scene_builders.js + runtime_v2/*.js into a single HTML deliverable.

Usage:
  python cinema_compiler_v2.py \
    --ir stories/_smoke_test/ir.json \
    --builders stories/_smoke_test/scene_builders.js \
    --out _smoke_test/index.html \
    [--standalone]
"""
from __future__ import annotations

import argparse
import base64
import html as html_mod
import json
import re
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
TRACK_ROOT = PIPELINE_DIR.parent
REPO_ROOT = TRACK_ROOT.parent
VENDOR_THREE = REPO_ROOT / "vendor" / "three"
RUNTIME_DIR = PIPELINE_DIR / "runtime_v2"
SCHEMA_PATH = PIPELINE_DIR / "narrative_cinema_ir_v2.schema.json"

ALLOWED_URI_PREFIXES = (
    "http://www.w3.org/2000/svg",
    "http://www.w3.org/1999/xhtml",
)

CLEAN_IMPORTMAP_BLOCK = """<script type="importmap">
{
  "imports": {
    "three": "../../../vendor/three/three.module.min.js",
    "three/addons/": "../../../vendor/three/"
  }
}
</script>"""

RUNTIME_MODULE_ORDER = [
    RUNTIME_DIR / "scene_registry.js",
    RUNTIME_DIR / "audio_engine.js",
    RUNTIME_DIR / "telemetry.js",
    RUNTIME_DIR / "hud.js",
    RUNTIME_DIR / "plugins" / "fbo_portals.js",
    RUNTIME_DIR / "plugins" / "rig_ik_cloth.js",
    RUNTIME_DIR / "plugins" / "post_fx.js",
    RUNTIME_DIR / "plugins" / "director_inspector.js",
]
ENGINE_ENTRY_JS = RUNTIME_DIR / "engine.js"


def build_three_data_importmap(vendor_dir: Path) -> dict[str, dict[str, str]]:
    """Exact 13-file offline base64 importmap matching pipeline/bundle_all_standalone.py."""
    def b64_raw(fname: str) -> str:
        raw = (vendor_dir / fname).read_bytes()
        return "data:text/javascript;base64," + base64.b64encode(raw).decode("ascii")

    def b64_rewrite(fname: str, replacements: dict[str, str]) -> str:
        text = (vendor_dir / fname).read_text(encoding="utf-8")
        for old, new in replacements.items():
            text = text.replace(old, new)
        return "data:text/javascript;base64," + base64.b64encode(text.encode("utf-8")).decode("ascii")

    return {
        "imports": {
            "three": b64_raw("three.module.min.js"),
            "three/addons/OrbitControls.js": b64_raw("OrbitControls.js"),
            "three/addons/RoomEnvironment.js": b64_raw("RoomEnvironment.js"),
            "three/addons/CopyShader.js": b64_raw("CopyShader.js"),
            "three/addons/Pass.js": b64_raw("Pass.js"),
            "three/addons/ShaderPass.js": b64_rewrite("ShaderPass.js", {"'./Pass.js'": "'three/addons/Pass.js'"}),
            "three/addons/MaskPass.js": b64_rewrite("MaskPass.js", {"'./Pass.js'": "'three/addons/Pass.js'"}),
            "three/addons/RenderPass.js": b64_rewrite("RenderPass.js", {"'./Pass.js'": "'three/addons/Pass.js'"}),
            "three/addons/LuminosityHighPassShader.js": b64_raw("LuminosityHighPassShader.js"),
            "three/addons/OutputShader.js": b64_raw("OutputShader.js"),
            "three/addons/OutputPass.js": b64_rewrite(
                "OutputPass.js",
                {"'./Pass.js'": "'three/addons/Pass.js'", "'./OutputShader.js'": "'three/addons/OutputShader.js'"},
            ),
            "three/addons/UnrealBloomPass.js": b64_rewrite(
                "UnrealBloomPass.js",
                {
                    "'./Pass.js'": "'three/addons/Pass.js'",
                    "'./CopyShader.js'": "'three/addons/CopyShader.js'",
                    "'./LuminosityHighPassShader.js'": "'three/addons/LuminosityHighPassShader.js'",
                },
            ),
            "three/addons/EffectComposer.js": b64_rewrite(
                "EffectComposer.js",
                {
                    "'./CopyShader.js'": "'three/addons/CopyShader.js'",
                    "'./ShaderPass.js'": "'three/addons/ShaderPass.js'",
                    "'./MaskPass.js'": "'three/addons/MaskPass.js'",
                },
            ),
        }
    }


def _is_num(val) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool)


def _is_int(val) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _walk_strings(obj, path: str = "$"):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from _walk_strings(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for idx, v in enumerate(obj):
            yield from _walk_strings(v, f"{path}[{idx}]")


def _validate_against_schema(value, schema: dict, path: str, errors: list[str]) -> None:
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: expected const {schema['const']!r}, got {value!r}")
        return
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: {value!r} not in enum {schema['enum']}")
        return

    stype = schema.get("type")
    if stype == "object":
        if not isinstance(value, dict):
            errors.append(f"{path}: expected object, got {type(value).__name__}")
            return
        for req in schema.get("required", []):
            if req not in value:
                errors.append(f"{path}: missing required key {req!r}")
        if "minProperties" in schema and len(value) < schema["minProperties"]:
            errors.append(f"{path}: minProperties {schema['minProperties']}, got {len(value)}")
        props = schema.get("properties", {})
        add_props = schema.get("additionalProperties", True)
        for k, v in value.items():
            if k in props:
                _validate_against_schema(v, props[k], f"{path}.{k}", errors)
            elif add_props is False:
                errors.append(f"{path}: unexpected property {k!r}")
            elif isinstance(add_props, dict):
                _validate_against_schema(v, add_props, f"{path}.{k}", errors)
    elif stype == "array":
        if not isinstance(value, list):
            errors.append(f"{path}: expected array, got {type(value).__name__}")
            return
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append(f"{path}: minItems {schema['minItems']}, got {len(value)}")
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            errors.append(f"{path}: maxItems {schema['maxItems']}, got {len(value)}")
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            for idx, item in enumerate(value):
                _validate_against_schema(item, item_schema, f"{path}[{idx}]", errors)
    elif stype == "string":
        if not isinstance(value, str):
            errors.append(f"{path}: expected string, got {type(value).__name__}")
            return
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: length {len(value)} < minLength {schema['minLength']}")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append(f"{path}: length {len(value)} > maxLength {schema['maxLength']}")
        if "pattern" in schema and not re.match(schema["pattern"], value):
            errors.append(f"{path}: {value!r} fails pattern {schema['pattern']!r}")
    elif stype == "integer":
        if not _is_int(value):
            errors.append(f"{path}: expected integer, got {value!r}")
            return
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: {value} < minimum {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: {value} > maximum {schema['maximum']}")
    elif stype == "number":
        if not _is_num(value):
            errors.append(f"{path}: expected number, got {value!r}")
            return
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: {value} < minimum {schema['minimum']}")
        if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
            errors.append(f"{path}: {value} <= exclusiveMinimum {schema['exclusiveMinimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: {value} > maximum {schema['maximum']}")
    elif stype == "boolean":
        if not isinstance(value, bool):
            errors.append(f"{path}: expected boolean, got {type(value).__name__}")


def validate_ir_v2(ir: dict, schema: dict | None = None) -> list[str]:
    """Zero-dependency pure-Python validator for Narrative Cinema IR v2."""
    if schema is None:
        schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    errors: list[str] = []
    _validate_against_schema(ir, schema, "$", errors)

    # Optional jsonschema double-check if installed
    try:
        import jsonschema  # type: ignore
        jsonschema.validate(instance=ir, schema=schema)
    except ImportError:
        pass
    except Exception as exc:
        errors.append(f"jsonschema: {exc}")

    # Semantic timing & content checks
    dur = ir.get("duration_sec", 0)
    cov = ir.get("cover_slide", {})
    chapters = ir.get("chapters", [])
    fin = ir.get("live_4panel_finale", {})

    if not (3 <= len(chapters) <= 6):
        errors.append(f"chapters count must be in 3..6, got {len(chapters)}")

    if _is_num(cov.get("t_start")) and _is_num(cov.get("t_end")):
        if not (0 <= cov["t_start"] < cov["t_end"] <= dur):
            errors.append(f"cover_slide window invalid: [{cov.get('t_start')}, {cov.get('t_end')}] vs duration {dur}")

    prev_end = cov.get("t_end", 0)
    seen_chapter_ids: set[int] = set()
    req_shot_types = {"wide_crane", "close_up", "over_the_shoulder", "dutch_angle", "overhead_topdown"}
    for idx, ch in enumerate(chapters):
        ch_id = ch.get("chapter_id")
        if _is_int(ch_id):
            if ch_id in seen_chapter_ids:
                errors.append(f"chapters[{idx}]: duplicate chapter_id {ch_id}")
            seen_chapter_ids.add(ch_id)
        ts, te = ch.get("t_start"), ch.get("t_end")
        if _is_num(ts) and _is_num(te):
            if not (0 <= ts < te <= dur):
                errors.append(f"chapters[{idx}] invalid range [{ts}, {te}] vs duration {dur}")
            if _is_num(prev_end) and ts < prev_end - 1e-6:
                errors.append(f"chapters[{idx}] overlaps previous window: t_start={ts} < prev_end={prev_end}")
            prev_end = te
        cuts = ch.get("camera_cuts", [])
        if len(cuts) != 5:
            errors.append(f"chapters[{idx}].camera_cuts must have 5 cuts, got {len(cuts)}")
        else:
            seen_types = {c.get("shot_type") for c in cuts}
            if seen_types != req_shot_types:
                errors.append(f"chapters[{idx}].camera_cuts missing shot_types: {sorted(req_shot_types - seen_types)}")

    if _is_num(fin.get("t_start")) and _is_num(fin.get("t_end")):
        if not (0 <= fin["t_start"] < fin["t_end"] <= dur):
            errors.append(f"live_4panel_finale window invalid: [{fin.get('t_start')}, {fin.get('t_end')}]")
        if _is_num(prev_end) and fin["t_start"] < prev_end - 1e-6:
            errors.append(f"live_4panel_finale.t_start={fin['t_start']} < last chapter t_end={prev_end}")

    audio_manifest = ir.get("audio_manifest", {})
    if audio_manifest.get("sample_rate") != 48000:
        errors.append("audio_manifest.sample_rate must be 48000")

    for idx, sw in enumerate(audio_manifest.get("filter_sweeps", [])):
        t0, t1 = sw.get("t0"), sw.get("t1")
        if _is_num(t0) and _is_num(t1) and _is_num(dur):
            if not (0 <= t0 < t1 <= dur):
                errors.append(
                    f"audio_manifest.filter_sweeps[{idx}] invalid window [{t0}, {t1}] vs duration {dur}"
                )

    for idx, cue in enumerate(audio_manifest.get("foley_cues", [])):
        ct = cue.get("t")
        if _is_num(ct) and _is_num(dur) and not (0 <= ct <= dur):
            errors.append(f"audio_manifest.foley_cues[{idx}].t={ct} out of bounds [0, {dur}]")

    for v_idx, voice in enumerate(audio_manifest.get("polyphonic_voices", [])):
        for n_idx, note in enumerate(voice.get("notes", [])):
            nt = note.get("t")
            if _is_num(nt) and _is_num(dur) and not (0 <= nt <= dur):
                errors.append(
                    f"audio_manifest.polyphonic_voices[{v_idx}].notes[{n_idx}].t={nt} out of bounds [0, {dur}]"
                )

    for spath, sval in _walk_strings(ir):
        if chr(0x5149) + chr(0x68f1) in sval or ("prism " + "sanctuary") in sval.lower():
            errors.append(f"{spath}: forbidden legacy token detected")
        for u in re.findall(r"https?://[^\s\"'<>\\)]+", sval, flags=re.IGNORECASE):
            if spath == "$.$schema" and u == "https://json-schema.org/draft/2020-12/schema":
                continue
            if not any(u.startswith(ok) for ok in ALLOWED_URI_PREFIXES):
                errors.append(f"{spath}: disallowed external URL {u!r}")

    return errors


_REL_IMPORT_RE = re.compile(
    r"^\s*import\s+[\s\S]*?from\s+['\"]\.\.?/[^'\"]+['\"]\s*;\s*$",
    flags=re.MULTILINE,
)
_THREE_IMPORT_RE = re.compile(
    r"^\s*import\s+([\s\S]*?)\s+from\s+['\"](three(?:/addons/[^'\"]+)?)['\"]\s*;\s*$",
    flags=re.MULTILINE,
)
_EXPORT_PREFIX_RE = re.compile(
    r"^(\s*)export\s+(?=(?:async\s+)?(?:class|function|const|let|var)\b)",
    flags=re.MULTILINE,
)


def _bundle_es_modules(module_paths: list[Path]) -> str:
    three_imports: dict[str, str] = {}
    chunks: list[str] = []

    for mp in module_paths:
        src = mp.read_text(encoding="utf-8")
        for m in _THREE_IMPORT_RE.finditer(src):
            clause = " ".join(m.group(1).split())
            spec = m.group(2)
            three_imports.setdefault(spec, clause)
        cleaned = _THREE_IMPORT_RE.sub("", src)
        cleaned = _REL_IMPORT_RE.sub("", cleaned)
        cleaned = _EXPORT_PREFIX_RE.sub(r"\1", cleaned)
        chunks.append(f"// ---- MODULE: {mp.name} ----\n{cleaned.strip()}\n")

    header_lines = [f"import {clause} from '{spec}';" for spec, clause in three_imports.items()]
    return "\n".join(header_lines) + "\n\n" + "\n".join(chunks)


_CSS_BLOCK = """
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: var(--paper-bg, #ece5d8); color: var(--ink-fg, #111827);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
    user-select: none;
  }
  #canvas-wrap { position: fixed; inset: 0; z-index: 1; }
  canvas { display: block; width: 100%; height: 100%; }

  #hud-top {
    position: fixed; top: 14px; left: 20px; right: 20px; z-index: 20;
    display: flex; justify-content: space-between; align-items: center; gap: 10px; pointer-events: none;
  }
  .hud-left-cluster { display: flex; align-items: center; gap: 8px; pointer-events: none; max-width: 100%; }
  .brand-pill {
    pointer-events: auto; display: flex; align-items: center; gap: 10px;
    background: rgba(244, 239, 230, 0.96); color: #111827;
    border: 1.5px solid rgba(17, 24, 39, 0.88); border-radius: 999px; padding: 6px 14px;
    font-size: 11px; font-weight: 700; letter-spacing: 0.12em;
    box-shadow: 0 6px 20px rgba(15, 23, 42, 0.14); white-space: nowrap;
  }
  .brand-pill .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent-col, #e87a1e); flex-shrink: 0; }
  .brand-pill .ch-sep { opacity: 0.35; }
  .brand-pill #ch-badge { color: var(--sec-col, #0c6f8c); font-weight: 600; letter-spacing: 0.06em; }

  .split-flap {
    pointer-events: auto; display: inline-flex; align-items: center; gap: 3px;
    background: #141923; padding: 4px 7px; border-radius: 7px;
    border: 1.5px solid #2b3546;
    box-shadow: 0 6px 18px rgba(10, 15, 26, 0.28), inset 0 1px 0 rgba(255,255,255,0.08);
  }
  .sf-tile {
    position: relative; width: 20px; height: 28px; perspective: 160px;
    font-family: ui-monospace, Consolas, monospace; font-size: 17px; font-weight: 800;
    color: #fbf7ee; background: #1a2230; border-radius: 3px; overflow: hidden;
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08);
  }
  .sf-half { position: absolute; left: 0; right: 0; height: 50%; overflow: hidden; backface-visibility: hidden; background: #1c2535; }
  .sf-half span { position: absolute; left: 0; right: 0; height: 28px; line-height: 28px; text-align: center; }
  .sf-top { top: 0; transform-origin: 50% 100%; }
  .sf-top span { top: 0; }
  .sf-bot { bottom: 0; transform-origin: 50% 0%; background: #151d2b; }
  .sf-bot span { bottom: 0; }
  .sf-flip-top, .sf-flip-bot { z-index: 3; }
  .sf-hinge { position: absolute; left: 0; right: 0; top: 50%; height: 1px; z-index: 4; background: rgba(8, 12, 18, 0.55); }
  .sf-pin { position: absolute; top: 50%; width: 2px; height: 4px; margin-top: -2px; z-index: 5; background: #8a95a6; border-radius: 1px; }
  .sf-pin.l { left: 0; } .sf-pin.r { right: 0; }
  .sf-colon { font-family: ui-monospace, Consolas, monospace; font-size: 16px; font-weight: 900; color: #f5a832; padding: 0 1px; line-height: 1; }
  .cov-flap-wrap { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 3px; justify-content: flex-end; }
  .cov-flap-lbl { font-size: 9.5px; font-weight: 800; letter-spacing: 0.14em; color: #5b6472; }

  #toy-bar {
    pointer-events: auto; display: flex; align-items: center; gap: 8px;
    background: rgba(15, 22, 34, 0.94);
    border: 1.5px solid rgba(244, 239, 230, 0.42); border-radius: 999px; padding: 5px 10px;
    box-shadow: 0 8px 24px rgba(10, 15, 26, 0.28);
  }
  #toy-bar.hidden { display: none; }
  .toy-btn {
    border: 1.5px solid rgba(245, 168, 50, 0.85); background: #fbf8f1; color: #111827;
    font-size: 11.5px; font-weight: 700; padding: 5px 13px; border-radius: 999px;
    cursor: pointer; white-space: nowrap; letter-spacing: 0.03em;
  }
  .toy-btn:hover, .toy-btn.active { background: var(--accent-col, #e87a1e); color: #ffffff; border-color: #ffffff; }

  #editorial-title {
    position: fixed; left: 24px; bottom: 70px; z-index: 18; pointer-events: none;
    display: flex; align-items: stretch; gap: 11px; max-width: 360px;
    background: rgba(246, 241, 232, 0.96); color: #111827;
    border: 1.5px solid rgba(17, 24, 39, 0.88); border-radius: 5px; padding: 8px 14px 8px 10px;
    box-shadow: 0 8px 26px rgba(10, 15, 26, 0.24), 4px 4px 0 rgba(17, 24, 39, 0.16);
  }
  #editorial-title .ed-bar { width: 3.5px; border-radius: 2px; background: var(--accent-col, #e87a1e); flex-shrink: 0; }
  #editorial-title .ed-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  #editorial-title .ed-kicker { font-family: ui-monospace, Consolas, monospace; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; color: var(--sec-col, #0c6f8c); text-transform: uppercase; }
  #editorial-title .ed-cn { font-size: 15.5px; font-weight: 800; letter-spacing: 0.04em; color: #111827; line-height: 1.2; white-space: nowrap; }
  #editorial-title .ed-en { font-size: 9.5px; font-weight: 700; letter-spacing: 0.12em; color: #4b5563; text-transform: uppercase; white-space: nowrap; }
  body.export-mode #editorial-title { bottom: 24px; }
  body.hide-caption #editorial-title { display: none; }

  #svg-callouts { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 14; pointer-events: none; }
  body.hide-callouts #svg-callouts { display: none; }

  #spread-overlay { position: fixed; inset: 0; z-index: 12; pointer-events: none; display: none; }
  #spread-overlay.active { display: block; }
  .spread-header { position: absolute; top: 18px; right: 24px; font-size: 12px; font-weight: 800; letter-spacing: 0.18em; color: #111827; text-transform: uppercase; white-space: nowrap; }
  body.export-mode .spread-header { left: 50%; right: auto; transform: translateX(-50%); top: 15px; }
  .comic-frame { position: absolute; border: 2px solid transparent; pointer-events: auto; cursor: pointer; background: transparent; }
  .comic-frame:hover { border-color: var(--accent-col, #e87a1e); }
  .comic-tag { position: absolute; top: 8px; left: 8px; background: rgba(246, 241, 232, 0.94); color: #111827; border: 1.5px solid #111827; padding: 3px 10px; border-radius: 4px; font-size: 11px; font-weight: 700; }
  .comic-hint { position: absolute; top: 8px; right: 8px; background: rgba(17, 24, 39, 0.88); color: #faf7f0; border: 1px solid rgba(255,255,255,0.22); padding: 3px 9px; border-radius: 4px; font-size: 10px; font-weight: 600; }

  #cover-editorial { position: fixed; inset: 0; z-index: 10; pointer-events: none; display: none; }
  #cover-editorial.active { display: block; }
  .cov-sheet { position: absolute; top: 18px; left: 3.4%; right: 3.4%; bottom: 64px; border: 2.5px solid #111827; pointer-events: none; }
  body.export-mode .cov-sheet { bottom: 20px; }
  .cov-mast { position: absolute; top: 16px; left: 26px; right: 26px; padding-bottom: 10px; border-bottom: 2px solid #111827; display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; }
  .cov-kicker { display: flex; align-items: center; gap: 8px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.16em; color: #111827; margin-bottom: 2px; }
  .cov-kicker i { display: inline-block; width: 9px; height: 9px; background: var(--accent-col, #e87a1e); }
  .cov-title { font-size: clamp(24px, 3.6vw, 46px); font-weight: 900; line-height: 0.96; letter-spacing: -0.02em; color: #111827; }
  .cov-sub { font-size: clamp(12px, 1.4vw, 18px); font-weight: 700; letter-spacing: 0.2em; color: var(--sec-col, #0c6f8c); margin-top: 4px; }
  .cov-meta { text-align: right; font-family: ui-monospace, Consolas, monospace; font-size: 11px; font-weight: 700; color: #3f4858; line-height: 1.6; white-space: nowrap; }
  .cov-panel-frame { position: absolute; border: 2px solid transparent; pointer-events: auto; cursor: pointer; }
  .cov-panel-frame:hover { border-color: var(--accent-col, #e87a1e); }
  .cov-badge { position: absolute; top: 8px; left: 8px; display: inline-flex; align-items: center; gap: 7px; background: rgba(17, 24, 39, 0.92); color: #ffffff; padding: 4px 10px 4px 8px; border-radius: 3px; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; }
  .cov-badge b { display: inline-block; width: 4px; height: 12px; border-radius: 1px; }
  .cov-live-dot { position: absolute; top: 9px; right: 9px; background: rgba(17, 24, 39, 0.78); color: #f6f1e6; border: 1px solid rgba(255,255,255,0.22); border-radius: 3px; padding: 2px 7px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.1em; }

  #cover-cta { position: fixed; left: 50%; bottom: 68px; transform: translateX(-50%); z-index: 19; display: none; pointer-events: auto; }
  #cover-cta.show { display: block; }
  #btn-start-story { background: #111827; color: #faf7f0; border: 2px solid #111827; padding: 7px 22px; border-radius: 999px; font-size: 12.5px; font-weight: 600; letter-spacing: 0.12em; cursor: pointer; white-space: nowrap; box-shadow: 0 8px 24px rgba(17, 24, 39, 0.28); }
  #btn-start-story:hover { background: var(--accent-col, #e87a1e); color: #fff; }

  .inspector-drawer {
    position: fixed; top: 64px; right: 20px; z-index: 24; width: 278px; max-width: calc(100vw - 24px);
    max-height: calc(100vh - 140px); overflow-y: auto;
    background: rgba(17, 24, 39, 0.93); color: #f8fafc; border: 1.5px solid rgba(255,255,255,0.22);
    border-radius: 10px; padding: 10px 12px; font-size: 11px; box-shadow: 0 12px 32px rgba(0,0,0,0.36);
  }
  .inspector-drawer.hidden { display: none; }
  .insp-hdr { display: flex; justify-content: space-between; align-items: center; font-weight: 800; letter-spacing: 0.12em; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.16); }
  .insp-x { background: transparent; border: none; color: #f8fafc; font-size: 16px; cursor: pointer; }
  .insp-row { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; }
  .insp-row-inline { flex-direction: row; align-items: center; justify-content: space-between; gap: 8px; }
  .insp-val { font-family: ui-monospace, Consolas, monospace; color: #38bdf8; font-weight: 700; }
  .insp-cuts { display: flex; gap: 4px; flex-wrap: wrap; }
  .insp-cut, .insp-dbg { background: #1e293b; color: #e2e8f0; border: 1px solid #475569; border-radius: 4px; padding: 3px 7px; font-size: 10px; cursor: pointer; }
  .insp-cut.active, .insp-dbg.active { background: var(--accent-col, #e87a1e); color: #fff; border-color: #fff; }
  .insp-markers { position: relative; height: 18px; margin-top: 2px; background: rgba(255,255,255,0.06); border-radius: 4px; }
  .insp-marker {
    position: absolute; top: 2px; width: 6px; height: 14px; margin-left: -3px; border-radius: 2px;
    border: 1px solid rgba(255,255,255,0.75); cursor: pointer; padding: 0;
  }
  .insp-marker.ch { background: #38bdf8; }
  .insp-marker.beat { background: #f59e0b; width: 4px; margin-left: -2px; height: 10px; top: 4px; }

  #dock {
    position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%); z-index: 25;
    width: min(95vw, 1080px); display: flex; align-items: center; gap: 8px; flex-wrap: nowrap;
    padding: 6px 13px; border-radius: 999px; background: rgba(244, 239, 230, 0.96);
    border: 1.5px solid #111827; box-shadow: 0 8px 26px rgba(15, 23, 42, 0.18);
  }
  body.export-mode #hud-top, body.export-mode #dock, body.export-mode #cover-cta, body.export-mode .comic-hint, body.export-mode #director-inspector { display: none !important; }
  body.is-cover #hud-top { display: none !important; }
  .d-btn { border: 1.5px solid transparent; background: transparent; color: #111827; font-size: 11.5px; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer; white-space: nowrap; }
  .d-btn:hover { background: rgba(17, 24, 39, 0.08); }
  .d-btn.active { background: #111827; color: #faf6ee; }
  .d-btn.accent { background: var(--accent-col, #e87a1e); color: #fff; border-color: #111827; }
  .d-sep { width: 1px; height: 16px; background: rgba(17, 24, 39, 0.22); flex-shrink: 0; }
  .scrub-wrap { display: flex; align-items: center; gap: 7px; flex: 1; min-width: 90px; }
  #scrubber { width: 100%; height: 4px; accent-color: #111827; cursor: pointer; }
  #time-txt { font-family: ui-monospace, Consolas, monospace; font-size: 11px; font-weight: 700; color: #111827; min-width: 76px; text-align: right; white-space: nowrap; }

  @media (max-width: 900px) {
    #hud-top { top: 8px; left: 8px; right: 8px; flex-wrap: wrap; gap: 6px; }
    .brand-pill { padding: 4px 10px; font-size: 10px; gap: 6px; }
    .sf-tile { width: 15px; height: 22px; font-size: 13px; }
    .sf-half span { height: 22px; line-height: 22px; }
    #toy-bar { padding: 4px 8px; gap: 5px; }
    .toy-btn { font-size: 10px; padding: 4px 8px; }
    #editorial-title { left: 10px; bottom: 110px; max-width: calc(100vw - 20px); padding: 6px 10px 6px 8px; gap: 8px; }
    #editorial-title .ed-cn { font-size: 13px; }
    #editorial-title .ed-en { font-size: 8.5px; }
    #dock { bottom: 8px; width: calc(100vw - 14px); border-radius: 16px; flex-wrap: wrap; padding: 6px 8px; gap: 4px; justify-content: center; }
    .d-sep { display: none; }
    .scrub-wrap { order: -1; flex-basis: 100%; }
    .d-btn { font-size: 10px; padding: 4px 7px; }
    .spread-header, .cov-live-dot, .cov-meta-sub { display: none; }
    .cov-meta { display: flex; flex-direction: column; align-items: flex-end; font-size: 9.5px; }
    .cov-flap-wrap { gap: 4px; margin-bottom: 0; }
    .cov-flap-lbl { display: none; }
    .cov-title { font-size: clamp(16px, 4.4vw, 30px); white-space: nowrap; }
    .cov-sub { font-size: clamp(9px, 2.2vw, 13px); letter-spacing: 0.08em; white-space: nowrap; }
    .cov-sheet { top: 12px; left: 3%; right: 3%; bottom: 100px; }
    #cover-cta { bottom: 108px; }
    .cov-mast { top: 12px; left: 12px; right: 12px; padding-bottom: 6px; align-items: center; }
    .cov-badge, .comic-tag { font-size: 9px; padding: 2px 6px; white-space: nowrap; }
    .inspector-drawer { top: 54px; right: 8px; width: min(268px, calc(100vw - 16px)); max-height: calc(100vh - 220px); padding: 8px 10px; }
    .inspector-drawer .insp-row { margin-bottom: 5px; }
  }
"""


def preflight_check_html(html: str, standalone: bool) -> None:
    if chr(0x5149) + chr(0x68f1) in html or ("prism " + "sanctuary") in html.lower():
        raise AssertionError("Pre-flight failed: forbidden legacy token found in compiled HTML")
    urls = sorted(set(re.findall(r'https?://[^\s"\'<>\\)]+', html, flags=re.IGNORECASE)))
    bad = [u for u in urls if not any(u.startswith(ok) for ok in ALLOWED_URI_PREFIXES)]
    if bad:
        raise AssertionError(f"Pre-flight failed: disallowed external http(s) URLs: {bad}")
    if not standalone and "data:text/javascript;base64," in html:
        raise AssertionError("Pre-flight failed: base64 module found in non-standalone HTML")


def compile_ir_v2(
    ir_path: Path,
    builders_path: Path,
    out_path: Path,
    standalone: bool = False,
) -> Path:
    ir = json.loads(ir_path.read_text(encoding="utf-8"))
    errors = validate_ir_v2(ir)
    if errors:
        raise ValueError("IR v2 validation failed:\n  - " + "\n  - ".join(errors))

    module_paths = [*RUNTIME_MODULE_ORDER, builders_path.resolve(), ENGINE_ENTRY_JS]
    bundled_js = _bundle_es_modules(module_paths)

    if standalone:
        imp = build_three_data_importmap(VENDOR_THREE)
        importmap_block = f'<script type="importmap">\n{json.dumps(imp)}\n</script>'
    else:
        importmap_block = CLEAN_IMPORTMAP_BLOCK

    ad = ir.get("art_direction", {})
    paper_hex = ad.get("paper_hex", "#ece5d8")
    ink_hex = ad.get("ink_hex", "#111827")
    accent_hex = ad.get("accent_hex", "#e87a1e")
    sec_hex = ad.get("secondary_hex", "#0c6f8c")
    title = html_mod.escape(str(ir.get("title", "Narrative Cinema v2")))

    ir_embed = {k: v for k, v in ir.items() if k != "$schema"}
    ir_json = json.dumps(ir_embed, ensure_ascii=False).replace("</", "<\\/")
    out_html = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{title}</title>
<style>
  :root {{
    --paper-bg: {paper_hex};
    --ink-fg: {ink_hex};
    --accent-col: {accent_hex};
    --sec-col: {sec_hex};
  }}
{_CSS_BLOCK}
</style>
{importmap_block}
</head>
<body>
<div id="canvas-wrap"></div>
<div id="hud-root"></div>
<script>
window.__CINEMA_IR__ = {ir_json};
</script>
<script type="module">
{bundled_js}
</script>
</body>
</html>
"""
    preflight_check_html(out_html, standalone=standalone)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(out_html, encoding="utf-8")
    return out_path


def main() -> None:
    p = argparse.ArgumentParser(description="Compile Narrative Cinema IR v2 into offline HTML")
    p.add_argument("--ir", required=True)
    p.add_argument("--builders", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--standalone", action="store_true")
    args = p.parse_args()

    out = compile_ir_v2(
        ir_path=Path(args.ir).resolve(),
        builders_path=Path(args.builders).resolve(),
        out_path=Path(args.out).resolve(),
        standalone=args.standalone,
    )
    print(json.dumps({"compiled": str(out), "bytes": out.stat().st_size, "standalone": args.standalone}, indent=2))


if __name__ == "__main__":
    main()
