import { escHtml } from '../scene_registry.js';

export class DirectorInspectorPlugin {
  constructor() {
    this.name = 'director_inspector';
    this.open = false;
    this.mountEl = null;
    this.toggleBtn = null;
    this.engine = null;
  }

  onBuildInspectorUI({ mountEl, toggleBtn, engine }) {
    this.mountEl = mountEl;
    this.toggleBtn = toggleBtn;
    this.engine = engine;
    if (!mountEl) return;

    const ir = engine.ir || {};
    const dur = Number(ir.duration_sec) || 8.0;
    const chapters = ir.chapters || [];
    const beats = ir.canonical_eval_timestamps || [];

    const cuts = [
      ['wide_crane', 'Wide'],
      ['close_up', 'Close'],
      ['over_the_shoulder', 'OTS'],
      ['dutch_angle', 'Dutch'],
      ['overhead_topdown', 'Top'],
    ];

    const markerHtml = [
      ...chapters.map((ch) => {
        const pct = Math.max(0, Math.min(100, (ch.t_start / dur) * 100));
        return `<button class="insp-marker ch" data-jump-t="${escHtml(ch.t_start)}" style="left:${pct.toFixed(2)}%" title="Ch${escHtml(ch.chapter_id)} ${escHtml(ch.time_of_day)}"></button>`;
      }),
      ...beats.map((b) => {
        const pct = Math.max(0, Math.min(100, (b.t / dur) * 100));
        return `<button class="insp-marker beat" data-jump-t="${escHtml(b.t)}" style="left:${pct.toFixed(2)}%" title="${escHtml(b.label)} (${escHtml(b.t)}s)"></button>`;
      }),
    ].join('');

    mountEl.innerHTML = `
      <div class="insp-hdr"><span>DIRECTOR INSPECTOR</span><button id="insp-close" class="insp-x">×</button></div>
      <div class="insp-row">
        <div class="insp-row insp-row-inline" style="margin-bottom:0">
          <label>Timeline</label>
          <span id="insp-time-val" class="insp-val">0.00s</span>
        </div>
        <input id="insp-scrub" type="range" min="0" max="${dur}" step="0.02" value="0" />
        <div id="insp-markers" class="insp-markers">${markerHtml}</div>
      </div>
      <div class="insp-row">
        <label>Camera Cut</label>
        <div class="insp-cuts">${cuts
          .map(([id, lbl]) => `<button class="insp-cut" data-cut="${id}" data-cam-cut="${id}">${lbl}</button>`)
          .join('')}</div>
      </div>
      <div class="insp-row">
        <div class="insp-row insp-row-inline" style="margin-bottom:0">
          <label>Focal Length</label>
          <span class="insp-val"><span id="insp-fl-val">35</span>mm</span>
        </div>
        <input id="insp-fl" type="range" min="24" max="85" step="1" value="35" />
      </div>
      <div class="insp-row">
        <div class="insp-row insp-row-inline" style="margin-bottom:0">
          <label><input id="insp-dof-en" type="checkbox" /> DoF Aperture</label>
          <span class="insp-val">f/<span id="insp-fstop-val">4.0</span></span>
        </div>
        <input id="insp-fstop" type="range" min="1.4" max="16.0" step="0.2" value="4.0" />
      </div>
      <div class="insp-row">
        <div class="insp-row insp-row-inline" style="margin-bottom:0">
          <label>Sun Elevation</label>
          <span class="insp-val"><span id="insp-sun-val">38</span>°</span>
        </div>
        <input id="insp-sun" type="range" min="-10" max="89" step="1" value="38" />
      </div>
      <div class="insp-row">
        <label>Render Mode</label>
        <div class="insp-cuts">
          <button class="insp-dbg active" data-dbg="cinema">Cinema</button>
          <button class="insp-dbg" data-dbg="clay">Clay</button>
          <button class="insp-dbg" data-dbg="wireframe">Wire</button>
          <button class="insp-dbg" data-dbg="depth">Depth</button>
        </div>
      </div>
      <div class="insp-row" style="margin-bottom:2px">
        <label><input id="insp-ontwos" type="checkbox" /> On-Twos (12fps stepped)</label>
      </div>
    `;

    this.setOpen = (v) => {
      this.open = Boolean(v);
      mountEl.classList.toggle('hidden', !this.open);
      if (toggleBtn) toggleBtn.classList.toggle('active', this.open);
      if (this.open) this.syncUI();
      if (this.engine?.hud) this.engine.hud._cachedObsKey = '';
      if (this.engine && typeof this.engine.evaluateAtTime === 'function') {
        this.engine.evaluateAtTime(this.engine.state.t);
      }
    };

    if (toggleBtn) toggleBtn.addEventListener('click', () => this.setOpen(!this.open));
    mountEl.querySelector('#insp-close').addEventListener('click', () => this.setOpen(false));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'd' || e.key === 'D') this.setOpen(!this.open);
    });

    mountEl.querySelector('#insp-scrub').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      engine.setPlaying(false);
      engine.evaluateAtTime(v);
    });

    mountEl.querySelectorAll('[data-jump-t]').forEach((m) => {
      m.addEventListener('click', () => {
        const v = parseFloat(m.dataset.jumpT);
        engine.setPlaying(false);
        engine.evaluateAtTime(v);
      });
    });

    mountEl.querySelectorAll('[data-cut]').forEach((b) => {
      b.addEventListener('click', () => {
        engine.setCameraCut(b.dataset.cut);
      });
    });

    mountEl.querySelector('#insp-fl').addEventListener('input', (e) => {
      engine.setFocalLengthMm(Number(e.target.value));
    });

    mountEl.querySelector('#insp-dof-en').addEventListener('change', (e) => {
      const fstop = Number(mountEl.querySelector('#insp-fstop').value);
      engine.setDofOverride({ enabled: e.target.checked, f_stop: fstop });
    });

    mountEl.querySelector('#insp-fstop').addEventListener('input', (e) => {
      const fstop = Number(e.target.value);
      const en = mountEl.querySelector('#insp-dof-en').checked;
      engine.setDofOverride({ enabled: en, f_stop: fstop });
    });

    mountEl.querySelector('#insp-sun').addEventListener('input', (e) => {
      engine.setSunElevationDeg(Number(e.target.value));
    });

    mountEl.querySelectorAll('[data-dbg]').forEach((b) => {
      b.addEventListener('click', () => {
        engine.setDebugMode(b.dataset.dbg);
      });
    });

    mountEl.querySelector('#insp-ontwos').addEventListener('change', (e) => {
      engine.setOnTwos(e.target.checked);
    });

    this.syncUI();
  }

  syncUI(snap = null) {
    if (!this.open || !this.mountEl || !this.engine) return;
    const st = this.engine.state;
    const tel = snap || this.engine.telemetry?.cinemaState || {};
    const tVal = Number(st.t || 0);

    const scrubEl = this.mountEl.querySelector('#insp-scrub');
    const timeValEl = this.mountEl.querySelector('#insp-time-val');
    if (scrubEl && document.activeElement !== scrubEl) scrubEl.value = tVal.toFixed(2);
    if (timeValEl) timeValEl.textContent = `${tVal.toFixed(2)}s`;

    const activeCut = tel.activeCameraCut || st.activeCameraCut || 'wide_crane';
    this.mountEl.querySelectorAll('[data-cut]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cut === activeCut);
    });

    const fl = Math.round(tel.focalLengthMm ?? st.focalLengthMm ?? 35);
    const flEl = this.mountEl.querySelector('#insp-fl');
    const flValEl = this.mountEl.querySelector('#insp-fl-val');
    if (flEl && document.activeElement !== flEl) flEl.value = String(Math.max(24, Math.min(85, fl)));
    if (flValEl) flValEl.textContent = String(fl);

    const dofEn = Boolean(tel.postFx?.dofEnabled ?? st.dofOverride?.enabled);
    const fStop = Number(tel.postFx?.fStop ?? st.dofOverride?.f_stop ?? 4.0);
    const dofChk = this.mountEl.querySelector('#insp-dof-en');
    const fstopEl = this.mountEl.querySelector('#insp-fstop');
    const fstopVal = this.mountEl.querySelector('#insp-fstop-val');
    if (dofChk) dofChk.checked = dofEn;
    if (fstopEl && document.activeElement !== fstopEl) fstopEl.value = fStop.toFixed(1);
    if (fstopVal) fstopVal.textContent = fStop.toFixed(1);

    const sun = Math.round(tel.sunElevationDeg ?? st.sunElevationDeg ?? 38);
    const sunEl = this.mountEl.querySelector('#insp-sun');
    const sunVal = this.mountEl.querySelector('#insp-sun-val');
    if (sunEl && document.activeElement !== sunEl) sunEl.value = String(sun);
    if (sunVal) sunVal.textContent = String(sun);

    const dbgRaw = st.debugMode || 'cinema';
    const dbgNorm = dbgRaw === 'beauty' ? 'cinema' : dbgRaw === 'shader' ? 'depth' : dbgRaw;
    this.mountEl.querySelectorAll('[data-dbg]').forEach((b) => {
      b.classList.toggle('active', b.dataset.dbg === dbgNorm);
    });

    const onTwosEl = this.mountEl.querySelector('#insp-ontwos');
    if (onTwosEl) onTwosEl.checked = Boolean(st.onTwosActive);
  }

  getState() {
    return { open: this.open };
  }
}
