function mulberry32Audio(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class AudioEngine {
  constructor(manifest, durationSec = 42.0, chapters = []) {
    this.manifest = manifest || {};
    this.durationSec = Number(durationSec) || 42.0;
    this.chapters = Array.isArray(chapters) ? chapters : [];
    this.ctx = null;
    this.on = false;
    this.master = null;
    this.limiter = null;
    this.busFilter = null;
    this.noiseBuf = null;
    this._cueTable = null;
    this._activeCueIds = [];
    this._playedZeroOnce = false;
    this._inTick = false;
  }

  reset() {
    this._playedZeroOnce = false;
    this._activeCueIds = [];
  }

  onSeek(t) {
    if (Number(t) <= 0.001) {
      this._playedZeroOnce = false;
    }
  }

  _resolveSectionForTime(t) {
    if (!this.chapters.length) return 'ch1';
    if (t < this.chapters[0].t_start) return 'cover';
    for (const ch of this.chapters) {
      if (t >= ch.t_start && t < ch.t_end) return `ch${ch.chapter_id}`;
    }
    return 'finale';
  }

  getScheduledCueTable() {
    if (this._cueTable) return this._cueTable;
    const rows = [];
    const voices = Array.isArray(this.manifest.polyphonic_voices)
      ? this.manifest.polyphonic_voices
      : [];
    for (const v of voices) {
      const notes = Array.isArray(v.notes) ? v.notes : [];
      notes.forEach((n, idx) => {
        const nt = Number(n.t);
        rows.push({
          cue_id: `${v.voice_id}#${idx}`,
          kind: 'voice_note',
          voice_id: v.voice_id,
          role: v.role,
          model: v.waveform,
          t: nt,
          section: this._resolveSectionForTime(nt),
          dur: Number(n.dur),
          freq_hz: Number(n.freq_hz),
          pan: Number(v.pan ?? 0),
          gain: Number(n.vel ?? 0.5),
          seed: 0,
        });
      });
    }
    const foley = Array.isArray(this.manifest.foley_cues)
      ? this.manifest.foley_cues
      : [];
    for (const c of foley) {
      const ct = Number(c.t);
      rows.push({
        cue_id: String(c.cue_id),
        kind: 'foley',
        voice_id: String(c.cue_id),
        role: 'foley',
        model: String(c.model),
        t: ct,
        section: this._resolveSectionForTime(ct),
        dur: Number(c.dur),
        freq_hz: Number(c.freq_hz),
        pan: Number(c.pan ?? 0),
        gain: Number(c.gain ?? 0.5),
        seed: Number(c.seed ?? 1),
      });
    }
    rows.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.cue_id.localeCompare(b.cue_id)));
    this._cueTable = rows;
    return rows;
  }

  getActiveCuesAt(t) {
    const table = this.getScheduledCueTable();
    const out = [];
    for (const c of table) {
      if (t >= c.t && t <= c.t + c.dur) {
        out.push(c.cue_id);
      }
    }
    this._activeCueIds = out;
    return out;
  }

  getTempoStateAt(t) {
    const tmap = Array.isArray(this.manifest.tempo_map) ? this.manifest.tempo_map : [];
    if (!tmap.length) return { bpm: this.manifest.bpm || 120, time_scale: 1.0 };
    let cur = tmap[0];
    for (const item of tmap) {
      if (item.t <= t) cur = item;
    }
    return cur;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const sr = Number(this.manifest.sample_rate) || 48000;
    try {
      this.ctx = new AC({ sampleRate: sr });
    } catch {
      this.ctx = new AC();
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.0001;
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3.0;
    this.limiter.ratio.value = 8.0;
    this.busFilter = this.ctx.createBiquadFilter();
    this.busFilter.type = 'lowpass';
    this.busFilter.frequency.value = 18000;
    this.busFilter.Q.value = 0.707;
    this.busFilter.connect(this.limiter).connect(this.master).connect(this.ctx.destination);

    const len = Math.floor(this.ctx.sampleRate * 1.5);
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    const rng = mulberry32Audio(205099);
    for (let i = 0; i < len; i++) data[i] = rng() * 2.0 - 1.0;
  }

  toggle() {
    this.init();
    if (!this.ctx) return false;
    this.on = !this.on;
    if (this.on && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const mg = Number(this.manifest.master?.gain ?? 0.72);
    if (this.master) {
      this.master.gain.setTargetAtTime(this.on ? mg : 0.0001, this.ctx.currentTime, 0.08);
    }
    return this.on;
  }

  _makePanner(pan) {
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan || 0));
      return p;
    }
    return this.ctx.createGain();
  }

  _triggerVoiceNote(voice, note) {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    const adsr = voice.adsr || { a: 0.02, d: 0.15, s: 0.6, r: 0.25 };
    const env = this.ctx.createGain();
    const peak = Math.max(0.002, (note.vel ?? 0.5) * 0.22);
    const sust = Math.max(0.001, peak * (adsr.s ?? 0.6));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + adsr.a);
    env.gain.linearRampToValueAtTime(sust, now + adsr.a + adsr.d);
    env.gain.setValueAtTime(sust, now + Math.max(adsr.a + adsr.d, note.dur));
    env.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(adsr.a + adsr.d, note.dur) + adsr.r);

    const filt = this.ctx.createBiquadFilter();
    filt.type = voice.filter?.type || 'lowpass';
    filt.frequency.value = voice.filter?.cutoff_hz || 2400;
    filt.Q.value = voice.filter?.q || 0.9;

    const pan = this._makePanner(voice.pan ?? 0);
    filt.connect(env).connect(pan).connect(this.busFilter);

    const isSuper = voice.waveform === 'super_saw';
    const centsList = isSuper
      ? [-(voice.detune_cents || 12), 0, voice.detune_cents || 12]
      : [0];
    const oscType = isSuper ? 'sawtooth' : voice.waveform || 'triangle';
    const stopAt = now + Math.max(adsr.a + adsr.d, note.dur) + adsr.r + 0.05;
    for (const c of centsList) {
      const o = this.ctx.createOscillator();
      o.type = oscType;
      o.frequency.value = note.freq_hz * Math.pow(2, c / 1200);
      o.connect(filt);
      o.start(now);
      o.stop(stopAt);
    }
  }

  _buildKarplusBuffer(cue) {
    const sr = this.ctx.sampleRate;
    const len = Math.max(32, Math.floor(cue.dur * sr));
    const buf = this.ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const N = Math.max(2, Math.round(sr / Math.max(20, cue.freq_hz)));
    const ring = new Float32Array(N);
    const rng = mulberry32Audio(cue.seed ?? 101);
    const bright = Math.max(0.05, Math.min(0.95, cue.brightness ?? 0.65));
    const damp = Math.max(0.9, Math.min(0.999, 1.0 - (cue.damping ?? 0.3) * 0.02));
    let lp = 0;
    for (let i = 0; i < N; i++) {
      const raw = rng() * 2 - 1;
      lp = lp * (1 - bright) + raw * bright;
      ring[i] = lp;
    }
    let idx = 0;
    for (let n = 0; n < len; n++) {
      const nextIdx = (idx + 1) % N;
      const sample = ring[idx];
      out[n] = sample;
      ring[idx] = damp * 0.5 * (sample + ring[nextIdx]);
      idx = nextIdx;
    }
    return buf;
  }

  _triggerFoleyCue(cue) {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    const pan = this._makePanner(cue.pan ?? 0);
    pan.connect(this.busFilter);
    const gainVal = Math.max(0.01, cue.gain ?? 0.4);

    if (cue.model === 'karplus_strong') {
      const src = this.ctx.createBufferSource();
      src.buffer = this._buildKarplusBuffer(cue);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal, now);
      src.connect(g).connect(pan);
      src.start(now);
      return;
    }

    if (cue.model === 'modal_bar') {
      const ratios = [1.0, 2.756, 5.404, 8.933];
      const amps = [1.0, 0.45, 0.22, 0.1];
      const d = cue.damping ?? 2.2;
      ratios.forEach((r, idx) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sine';
        o.frequency.value = cue.freq_hz * r;
        g.gain.setValueAtTime(gainVal * amps[idx] * 0.45, now);
        g.gain.exponentialRampToValueAtTime(0.0005, now + Math.max(0.05, cue.dur / (1 + idx * 0.6)));
        o.connect(g).connect(pan);
        o.start(now);
        o.stop(now + cue.dur + 0.05);
      });
      return;
    }

    if (cue.model === 'kick_membrane') {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(cue.freq_hz || 130, now);
      o.frequency.exponentialRampToValueAtTime(cue.freq_end_hz || 44, now + Math.min(0.14, cue.dur));
      g.gain.setValueAtTime(gainVal * 0.85, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + cue.dur);
      o.connect(g).connect(pan);
      o.start(now);
      o.stop(now + cue.dur + 0.03);
      return;
    }

    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      if (cue.model === 'split_flap') {
        filt.type = 'bandpass';
        filt.frequency.value = cue.freq_hz || 1850;
        filt.Q.value = cue.q || 2.4;
      } else if (cue.model === 'welding_arc') {
        filt.type = 'highpass';
        filt.frequency.value = cue.freq_hz || 2400;
        filt.Q.value = cue.q || 1.2;
      } else {
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(cue.freq_hz || 320, now);
        filt.frequency.exponentialRampToValueAtTime(cue.freq_end_hz || 1280, now + cue.dur);
        filt.Q.value = cue.q || 1.6;
      }
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.002, now);
      g.gain.linearRampToValueAtTime(gainVal * 0.6, now + Math.min(0.02, cue.dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0008, now + cue.dur);
      src.connect(filt).connect(g).connect(pan);
      src.start(now, 0, cue.dur + 0.03);
    }
  }

  ping(freq = 660, freqEnd = null, dur = 0.28, gain = 0.22) {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, now);
    o.frequency.exponentialRampToValueAtTime(freqEnd || freq * 1.28, now + dur * 0.7);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.connect(g).connect(this.busFilter);
    o.start(now);
    o.stop(now + dur + 0.03);
  }

  flapClick() {
    this._triggerFoleyCue({
      cue_id: 'ui_flap',
      t: 0,
      dur: 0.048,
      model: 'split_flap',
      freq_hz: 1850,
      q: 2.4,
      pan: 0,
      gain: 0.35,
      seed: 1337,
    });
  }

  syncContinuous(t) {
    if (!this._inTick && Number(t) <= 0.001) {
      this._playedZeroOnce = false;
    }
    this.getActiveCuesAt(t);
    if (!this.on || !this.ctx || !this.busFilter) return;
    const sweeps = Array.isArray(this.manifest.filter_sweeps)
      ? this.manifest.filter_sweeps
      : [];
    let cutoff = 18000;
    let activeType = 'lowpass';
    let activeQ = 0.707;
    for (const sw of sweeps) {
      if (t >= sw.t0 && t <= sw.t1) {
        const u = Math.max(0, Math.min(1, (t - sw.t0) / Math.max(1e-4, sw.t1 - sw.t0)));
        cutoff = sw.f0_hz * Math.pow(Math.max(1.0, sw.f1_hz) / Math.max(1.0, sw.f0_hz), u);
        activeType = sw.type || 'lowpass';
        activeQ = sw.q || 0.9;
      }
    }
    if (this.busFilter.type !== activeType) {
      this.busFilter.type = activeType;
    }
    this.busFilter.Q.setTargetAtTime(activeQ, this.ctx.currentTime, 0.04);
    this.busFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.04);
  }

  onTick(prevT, currT) {
    this._inTick = true;
    this.syncContinuous(currT);
    this._inTick = false;
    if (!this.on || !this.ctx || currT === prevT) return;
    const wrapped = currT < prevT;
    const delta = wrapped ? (this.durationSec - prevT) + currT : currT - prevT;
    if (delta <= 0 || delta > 0.35) return;

    const includeZero = !wrapped && !this._playedZeroOnce && prevT === 0 && currT > 0;
    if (includeZero || wrapped) this._playedZeroOnce = true;

    const inWindow = wrapped
      ? (t) => (t > prevT && t <= this.durationSec) || (t >= 0 && t <= currT)
      : includeZero
      ? (t) => t >= 0 && t <= currT
      : (t) => t > prevT && t <= currT;

    const voices = Array.isArray(this.manifest.polyphonic_voices)
      ? this.manifest.polyphonic_voices
      : [];
    for (const v of voices) {
      for (const n of v.notes || []) {
        if (inWindow(n.t)) {
          this._triggerVoiceNote(v, n);
        }
      }
    }
    const foley = Array.isArray(this.manifest.foley_cues)
      ? this.manifest.foley_cues
      : [];
    for (const c of foley) {
      if (inWindow(c.t)) {
        this._triggerFoleyCue(c);
      }
    }
  }
}
