"""
Track 2 Round 2 — Unified Deterministic 48 kHz Stereo Audio Synthesizer & Parity Verifier.
Consumes exact IR.audio_manifest JSON (polyphonic voices, physical-modeling foley, filter sweeps).
"""
from __future__ import annotations

import argparse
import json
import math
import wave
from pathlib import Path

import numpy as np
from scipy import signal

SAMPLE_RATE = 48000


def mulberry32(seed: int):
    a = seed & 0xFFFFFFFF

    def rng() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((a ^ (a >> 15)) * (1 | a)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) ^ t) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return rng


def _rbj_biquad(ftype: str, cutoff_hz: float, q: float, sr: int = SAMPLE_RATE) -> tuple[np.ndarray, np.ndarray]:
    fc = max(20.0, min(sr * 0.45, float(cutoff_hz)))
    q_val = max(0.1, float(q))
    w0 = 2.0 * math.pi * fc / sr
    cos_w0 = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * q_val)

    if ftype == "highpass":
        b0 = (1.0 + cos_w0) * 0.5
        b1 = -(1.0 + cos_w0)
        b2 = (1.0 + cos_w0) * 0.5
    elif ftype == "bandpass":
        b0 = alpha
        b1 = 0.0
        b2 = -alpha
    else:  # lowpass
        b0 = (1.0 - cos_w0) * 0.5
        b1 = 1.0 - cos_w0
        b2 = (1.0 - cos_w0) * 0.5

    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha
    b = np.array([b0 / a0, b1 / a0, b2 / a0], dtype=np.float64)
    a = np.array([1.0, a1 / a0, a2 / a0], dtype=np.float64)
    return b, a


def _apply_biquad(x: np.ndarray, ftype: str, cutoff_hz: float, q: float, sr: int = SAMPLE_RATE) -> np.ndarray:
    b, a = _rbj_biquad(ftype, cutoff_hz, q, sr)
    return signal.lfilter(b, a, x.astype(np.float64)).astype(np.float32)


def _apply_time_varying_biquad(
    x: np.ndarray,
    ftype: str,
    f0_hz: float,
    f1_hz: float,
    q: float,
    sr: int = SAMPLE_RATE,
    block_size: int = 64,
) -> np.ndarray:
    n = len(x)
    out = np.empty(n, dtype=np.float32)
    zi = np.zeros(2, dtype=np.float64)
    f0 = max(20.0, float(f0_hz))
    f1 = max(20.0, float(f1_hz))
    ratio = f1 / f0
    for start in range(0, n, block_size):
        end = min(n, start + block_size)
        u = (start + 0.5 * (end - start)) / max(1, n)
        fc = f0 * (ratio ** u)
        b, a = _rbj_biquad(ftype, fc, q, sr)
        y, zi = signal.lfilter(b, a, x[start:end].astype(np.float64), zi=zi)
        out[start:end] = y.astype(np.float32)
    return out


def _equal_power_pan(pan: float) -> tuple[float, float]:
    p = max(-1.0, min(1.0, float(pan)))
    theta = (p + 1.0) * 0.25 * math.pi
    return math.cos(theta), math.sin(theta)


def _render_waveform(waveform: str, freq_hz: float, n_samp: int, detune_cents: float = 12.0, sr: int = SAMPLE_RATE) -> np.ndarray:
    t = np.arange(n_samp, dtype=np.float64) / sr
    if waveform == "sine":
        return np.sin(2.0 * math.pi * freq_hz * t).astype(np.float32)

    def _saw(f: float) -> np.ndarray:
        max_h = max(1, min(16, int((sr * 0.42) / max(20.0, f))))
        acc = np.zeros(n_samp, dtype=np.float64)
        for k in range(1, max_h + 1):
            acc += ((-1.0) ** (k + 1)) * np.sin(2.0 * math.pi * k * f * t) / k
        return (2.0 / math.pi * acc).astype(np.float32)

    if waveform == "sawtooth":
        return _saw(freq_hz)
    if waveform == "super_saw":
        acc = np.zeros(n_samp, dtype=np.float32)
        for cents in (-detune_cents, 0.0, detune_cents):
            acc += _saw(freq_hz * (2.0 ** (cents / 1200.0)))
        return acc * (1.0 / 3.0)
    if waveform == "square":
        max_h = max(1, min(15, int((sr * 0.42) / max(20.0, freq_hz))))
        acc = np.zeros(n_samp, dtype=np.float64)
        for k in range(1, max_h + 1, 2):
            acc += np.sin(2.0 * math.pi * k * freq_hz * t) / k
        return (4.0 / math.pi * acc).astype(np.float32)
    # triangle
    acc = np.zeros(n_samp, dtype=np.float64)
    for idx, k in enumerate((1, 3, 5, 7, 9)):
        if k * freq_hz >= sr * 0.45:
            break
        sign = -1.0 if (idx % 2) else 1.0
        acc += sign * np.sin(2.0 * math.pi * k * freq_hz * t) / (k * k)
    return (8.0 / (math.pi ** 2) * acc).astype(np.float32)


def _adsr_env(dur: float, adsr: dict, sr: int = SAMPLE_RATE) -> np.ndarray:
    a = max(0.001, float(adsr.get("a", 0.02)))
    d = max(0.001, float(adsr.get("d", 0.15)))
    s = max(0.0, min(1.0, float(adsr.get("s", 0.6))))
    r = max(0.005, float(adsr.get("r", 0.25)))
    hold_end = max(a + d, dur)
    total_dur = hold_end + r
    n = max(1, int(round(total_dur * sr)))
    t = np.arange(n, dtype=np.float32) / sr
    env = np.empty(n, dtype=np.float32)
    m_a = t < a
    m_d = (t >= a) & (t < a + d)
    m_s = (t >= a + d) & (t < hold_end)
    m_r = t >= hold_end
    env[m_a] = t[m_a] / a
    env[m_d] = 1.0 - (1.0 - s) * ((t[m_d] - a) / d)
    env[m_s] = s
    env[m_r] = s * np.exp(-(t[m_r] - hold_end) * (4.6 / r))
    return env


def synth_foley_cue(cue: dict, sr: int = SAMPLE_RATE) -> np.ndarray:
    dur = max(0.01, float(cue["dur"]))
    n = max(32, int(round(dur * sr)))
    model = cue["model"]
    freq = float(cue["freq_hz"])
    freq_end = float(cue.get("freq_end_hz") or freq * 0.35)
    damping = float(cue.get("damping", 0.35))
    brightness = float(cue.get("brightness", 0.65))
    q = float(cue.get("q", 2.0))
    gain = float(cue.get("gain", 0.5))
    rng = mulberry32(int(cue.get("seed", 101)))

    if model == "karplus_strong":
        delay_n = max(2, int(round(sr / max(20.0, freq))))
        ring = np.zeros(delay_n, dtype=np.float64)
        bright = max(0.05, min(0.95, brightness))
        damp = max(0.90, min(0.999, 1.0 - damping * 0.02))
        lp = 0.0
        for i in range(delay_n):
            raw = rng() * 2.0 - 1.0
            lp = lp * (1.0 - bright) + raw * bright
            ring[i] = lp
        out = np.empty(n, dtype=np.float32)
        idx = 0
        for k in range(n):
            nxt = (idx + 1) % delay_n
            samp = ring[idx]
            out[k] = samp
            ring[idx] = damp * 0.5 * (samp + ring[nxt])
            idx = nxt
        return out * gain

    t = np.arange(n, dtype=np.float64) / sr
    if model == "modal_bar":
        ratios = (1.0, 2.756, 5.404, 8.933)
        amps = (1.0, 0.45, 0.22, 0.10)
        decays = (1.0, 1.8, 3.1, 4.8)
        sig = np.zeros(n, dtype=np.float64)
        for r_f, a_m, d_m in zip(ratios, amps, decays):
            sig += a_m * np.sin(2.0 * math.pi * freq * r_f * t) * np.exp(-t * max(0.5, damping) * d_m)
        return (sig * gain * 0.45).astype(np.float32)

    if model == "kick_membrane":
        f_end = max(24.0, freq_end)
        tau = min(0.14, dur * 0.6)
        phase = 2.0 * math.pi * (f_end * t + (freq - f_end) * (tau / 3.0) * (1.0 - np.exp(-t / max(1e-4, tau / 3.0))))
        env = np.exp(-t * (4.5 / max(0.04, dur)))
        click = np.exp(-t * 220.0) * 0.25
        return ((np.sin(phase) * 0.85 + click) * env * gain).astype(np.float32)

    noise = np.array([rng() * 2.0 - 1.0 for _ in range(n)], dtype=np.float32)
    if model == "split_flap":
        bp = _apply_biquad(noise, "bandpass", freq or 1850.0, q or 2.4, sr)
        env = np.exp(-t * 95.0).astype(np.float32)
        return bp * env * (gain * 1.35)

    if model == "welding_arc":
        crackle = np.where(np.abs(noise) > 0.78, noise, 0.0).astype(np.float32)
        hp = _apply_biquad(crackle, "highpass", freq or 2400.0, q or 1.2, sr)
        buzz = (0.18 * np.sin(2.0 * math.pi * 120.0 * t)).astype(np.float32)
        env = np.sin(math.pi * np.clip(t / dur, 0.0, 1.0)).astype(np.float32)
        return (hp * 0.8 + buzz) * env * gain

    # whoosh_svf
    swept = _apply_time_varying_biquad(noise, "bandpass", freq or 320.0, freq_end or 1280.0, q or 1.6, sr)
    win = np.power(np.sin(math.pi * np.clip(t / dur, 0.0, 1.0)), 1.4).astype(np.float32)
    return swept * win * (gain * 1.4)


def get_ir_cue_table(ir: dict) -> list[dict]:
    manifest = ir.get("audio_manifest", {})
    rows = []
    for v in manifest.get("polyphonic_voices", []):
        for idx, n in enumerate(v.get("notes", [])):
            rows.append({
                "cue_id": f"{v['voice_id']}#{idx}",
                "kind": "voice_note",
                "voice_id": v["voice_id"],
                "role": v["role"],
                "model": v["waveform"],
                "t": float(n["t"]),
                "dur": float(n["dur"]),
                "freq_hz": float(n["freq_hz"]),
                "pan": float(v.get("pan", 0.0)),
                "gain": float(n.get("vel", 0.5)),
                "seed": 0,
            })
    for c in manifest.get("foley_cues", []):
        rows.append({
            "cue_id": str(c["cue_id"]),
            "kind": "foley",
            "voice_id": str(c["cue_id"]),
            "role": "foley",
            "model": str(c["model"]),
            "t": float(c["t"]),
            "dur": float(c["dur"]),
            "freq_hz": float(c["freq_hz"]),
            "pan": float(c.get("pan", 0.0)),
            "gain": float(c.get("gain", 0.5)),
            "seed": int(c.get("seed", 1)),
        })
    rows.sort(key=lambda r: (r["t"], r["cue_id"]))
    return rows


def synthesize_ir_wav(
    ir: dict,
    wav_path: Path,
    max_sec: float | None = None,
    return_stems: bool = False,
) -> dict:
    manifest = ir["audio_manifest"]
    sr = int(manifest.get("sample_rate", SAMPLE_RATE))
    dur_total = float(ir["duration_sec"])
    eff_dur = min(dur_total, float(max_sec)) if max_sec is not None else dur_total
    n_samples = max(1, int(round(eff_dur * sr)))

    left = np.zeros(n_samples, dtype=np.float32)
    right = np.zeros(n_samples, dtype=np.float32)
    stems: dict[str, tuple[np.ndarray, np.ndarray]] = {}

    for v in manifest.get("polyphonic_voices", []):
        adsr = v.get("adsr", {"a": 0.02, "d": 0.15, "s": 0.6, "r": 0.25})
        filt = v.get("filter", {"type": "lowpass", "cutoff_hz": 2400, "q": 0.9})
        gl, gr = _equal_power_pan(v.get("pan", 0.0))
        for idx, note in enumerate(v.get("notes", [])):
            t0 = float(note["t"])
            if t0 >= eff_dur:
                continue
            env = _adsr_env(float(note["dur"]), adsr, sr)
            raw = _render_waveform(
                v["waveform"],
                float(note["freq_hz"]),
                len(env),
                detune_cents=float(v.get("detune_cents", 12.0)),
                sr=sr,
            )
            sig = _apply_biquad(raw * env * (float(note["vel"]) * 0.22), filt["type"], filt["cutoff_hz"], filt["q"], sr)
            i0 = int(round(t0 * sr))
            i1 = min(n_samples, i0 + len(sig))
            if i1 > i0:
                seg = sig[: i1 - i0]
                sl, sr_c = seg * gl, seg * gr
                left[i0:i1] += sl
                right[i0:i1] += sr_c
                if return_stems:
                    cid = f"{v['voice_id']}#{idx}"
                    stems[cid] = (sl.copy(), sr_c.copy())

    for cue in manifest.get("foley_cues", []):
        t0 = float(cue["t"])
        if t0 >= eff_dur:
            continue
        sig = synth_foley_cue(cue, sr)
        gl, gr = _equal_power_pan(cue.get("pan", 0.0))
        i0 = int(round(t0 * sr))
        i1 = min(n_samples, i0 + len(sig))
        if i1 > i0:
            seg = sig[: i1 - i0]
            sl, sr_c = seg * gl, seg * gr
            left[i0:i1] += sl
            right[i0:i1] += sr_c
            if return_stems:
                stems[str(cue["cue_id"])] = (sl.copy(), sr_c.copy())

    for sw in manifest.get("filter_sweeps", []):
        i0 = max(0, int(round(float(sw["t0"]) * sr)))
        i1 = min(n_samples, int(round(float(sw["t1"]) * sr)))
        if i1 > i0 + 64:
            left[i0:i1] = _apply_time_varying_biquad(left[i0:i1], sw["type"], sw["f0_hz"], sw["f1_hz"], sw["q"], sr)
            right[i0:i1] = _apply_time_varying_biquad(right[i0:i1], sw["type"], sw["f0_hz"], sw["f1_hz"], sw["q"], sr)

    master = manifest.get("master", {})
    drive = float(master.get("limiter_drive", 1.25))
    mgain = float(master.get("gain", 0.82))
    fade_in = min(n_samples, int(0.03 * sr))
    fade_out = min(n_samples, int(0.08 * sr))
    env_m = np.ones(n_samples, dtype=np.float32)
    if fade_in > 0:
        env_m[:fade_in] = np.linspace(0.0, 1.0, fade_in, dtype=np.float32)
    if fade_out > 0:
        env_m[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)

    left_out = np.tanh(left * drive) * mgain * env_m
    right_out = np.tanh(right * drive) * mgain * env_m

    interleaved = np.empty(n_samples * 2, dtype=np.int16)
    interleaved[0::2] = np.clip(left_out * 32767.0, -32768, 32767).astype(np.int16)
    interleaved[1::2] = np.clip(right_out * 32767.0, -32768, 32767).astype(np.int16)

    wav_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(interleaved.tobytes())

    return {
        "wav_path": str(wav_path),
        "sample_rate": sr,
        "samples": n_samples,
        "duration_sec": n_samples / sr,
        "left": left_out,
        "right": right_out,
        "stems": stems,
    }


def verify_audio_parity(
    ir: dict,
    wav_path: Path,
    js_cues: list[dict],
    out_report: Path,
    max_sec: float | None = None,
) -> dict:
    res = synthesize_ir_wav(ir, wav_path, max_sec=max_sec, return_stems=True)
    sr = res["sample_rate"]
    left = res["left"]
    right = res["right"]
    stems = res["stems"]
    eff_dur = min(float(ir["duration_sec"]), float(max_sec)) if max_sec is not None else float(ir["duration_sec"])

    ir_cues = get_ir_cue_table(ir)
    js_by_id = {c["cue_id"]: c for c in js_cues}
    schedule_diffs = []
    for ic in ir_cues:
        jc = js_by_id.get(ic["cue_id"])
        if jc is None:
            schedule_diffs.append({"cue_id": ic["cue_id"], "error": "missing_in_js"})
        else:
            dt = abs(float(jc["t"]) - ic["t"])
            df = abs(float(jc["freq_hz"]) - ic["freq_hz"])
            dp = abs(float(jc["pan"]) - ic["pan"])
            if dt > 1e-6 or df > 1e-3 or dp > 1e-4 or jc["model"] != ic["model"]:
                schedule_diffs.append({"cue_id": ic["cue_id"], "dt": dt, "df": df, "dp": dp})

    cue_checks = []
    max_onset_err_ms = 0.0
    for ic in ir_cues:
        t0 = ic["t"]
        if t0 >= eff_dur:
            continue
        cid = ic["cue_id"]
        sl, sr_c = stems.get(cid, (np.zeros(0), np.zeros(0)))
        stem_mono = 0.5 * (np.abs(sl) + np.abs(sr_c))
        stem_rms = float(np.sqrt(np.mean(stem_mono ** 2))) if len(stem_mono) else 0.0
        # Find onset latency inside stem:
        # - percussive models: time to reach 20% of stem peak
        # - swell models (whoosh_svf, welding_arc): time to cross active threshold (1e-4)
        peak_val = float(np.max(stem_mono)) if len(stem_mono) else 0.0
        onset_ms = 0.0
        if peak_val > 1e-6:
            if ic["model"] in ("whoosh_svf", "welding_arc"):
                idx_on = int(np.argmax(stem_mono >= 1e-4))
            else:
                idx_on = int(np.argmax(stem_mono >= 0.20 * peak_val))
            onset_ms = (idx_on / sr) * 1000.0
        # For foley/percussive hits or high-attack cues, onset inside [0, 20ms] or attack time
        rms_l = float(np.sqrt(np.mean(sl ** 2))) if len(sl) else 0.0
        rms_r = float(np.sqrt(np.mean(sr_c ** 2))) if len(sr_c) else 0.0
        pan_ok = True
        if ic["pan"] < -0.25:
            pan_ok = rms_l > rms_r
        elif ic["pan"] > 0.25:
            pan_ok = rms_r > rms_l

        # Also check full mix window energy around t0
        i0 = max(0, int(round(t0 * sr)))
        i1 = min(len(left), int(round((t0 + min(ic["dur"], 0.15)) * sr)))
        mix_rms = float(np.sqrt(np.mean((0.5 * (left[i0:i1] + right[i0:i1])) ** 2))) if i1 > i0 else 0.0

        if ic["kind"] == "foley":
            max_onset_err_ms = max(max_onset_err_ms, onset_ms)

        cue_checks.append({
            "cue_id": cid,
            "kind": ic["kind"],
            "model": ic["model"],
            "t_sec": ic["t"],
            "pan": ic["pan"],
            "stem_rms": round(stem_rms, 5),
            "mix_window_rms": round(mix_rms, 5),
            "onset_offset_ms": round(onset_ms, 2),
            "pan_polarity_ok": pan_ok,
        })

    peak_abs = float(max(np.max(np.abs(left)), np.max(np.abs(right))))
    has_nan_inf = bool(np.isnan(left).any() or np.isnan(right).any() or np.isinf(left).any() or np.isinf(right).any())
    dur_err = abs(res["duration_sec"] - eff_dur)
    all_pan_ok = all(c["pan_polarity_ok"] for c in cue_checks)
    all_stem_active = all(c["stem_rms"] > 1e-4 for c in cue_checks)

    report = {
        "status": "PASS"
        if (
            dur_err <= 1.0 / sr
            and len(schedule_diffs) == 0
            and len(js_cues) == len(ir_cues)
            and all_pan_ok
            and all_stem_active
            and max_onset_err_ms <= 20.0
            and 0.01 < peak_abs <= 0.99
            and not has_nan_inf
        )
        else "FAIL",
        "sample_rate": sr,
        "expected_duration_sec": eff_dur,
        "actual_duration_sec": res["duration_sec"],
        "duration_error_sec": dur_err,
        "samples": res["samples"],
        "js_cue_count": len(js_cues),
        "ir_cue_count": len(ir_cues),
        "schedule_diffs": schedule_diffs,
        "max_foley_onset_offset_ms": round(max_onset_err_ms, 2),
        "peak_amplitude": round(peak_abs, 4),
        "has_nan_or_inf": has_nan_inf,
        "all_pan_polarity_ok": all_pan_ok,
        "all_stems_active": all_stem_active,
        "cue_verification_table": cue_checks,
    }
    out_report.parent.mkdir(parents=True, exist_ok=True)
    out_report.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return report


def main() -> None:
    p = argparse.ArgumentParser(description="Synthesize IR v2 48kHz stereo WAV and optionally verify JS parity")
    p.add_argument("--ir", required=True)
    p.add_argument("--wav", required=True)
    p.add_argument("--max-sec", type=float, default=None)
    p.add_argument("--js-cues-json", default="")
    p.add_argument("--parity-out", default="")
    args = p.parse_args()

    ir = json.loads(Path(args.ir).read_text(encoding="utf-8"))
    wav_path = Path(args.wav).resolve()

    if args.js_cues_json and args.parity_out:
        js_cues = json.loads(Path(args.js_cues_json).read_text(encoding="utf-8"))
        rep = verify_audio_parity(ir, wav_path, js_cues, Path(args.parity_out).resolve(), max_sec=args.max_sec)
        print(json.dumps({k: v for k, v in rep.items() if k != "cue_verification_table"}, indent=2))
        if rep["status"] != "PASS":
            raise SystemExit(1)
    else:
        res = synthesize_ir_wav(ir, wav_path, max_sec=args.max_sec)
        print(json.dumps({"wav_path": res["wav_path"], "samples": res["samples"], "duration_sec": res["duration_sec"]}, indent=2))


if __name__ == "__main__":
    main()
