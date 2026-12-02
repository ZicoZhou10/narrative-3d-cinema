# Blind Arena Summary (`final_v0_v7_v10`)

- **Protocol**: 3-way pairwise comparison (`v0_baseline` vs `v7_slide_transcend` vs `v10_omni_cinema_sovereign`), `6` anonymized AB/BA swap packets, scored by 2 isolated multimodal subagent judges (`100%` AB/BA swap consistency, positional drift `0.0`).
- **Methodological Disclosure**: Judges were two isolated subagents within the same model family (not human or cross-family external evaluators), and Track 2 judge packets included anonymized telemetry (`anon_telemetry_r2.json`) alongside anonymized 6-keyframe contact sheets.

| Candidate | Generation | Record (W-L-T) | Mean Score (/40) | Batch Elo | BT Elo |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `v10_omni_cinema_sovereign` | R2 Final | `8-0-0` | **36.00** | 1628.00 | 1883.36 |
| `v7_slide_transcend` | R1 | `4-4-0` | **31.00** | 1500.00 | 1500.00 |
| `v0_baseline` | Single-Shot v0 | `0-8-0` | **9.50** | 1372.00 | 1116.64 |
