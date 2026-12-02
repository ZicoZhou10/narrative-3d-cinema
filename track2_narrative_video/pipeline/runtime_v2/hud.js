import * as THREE from 'three';
import { clamp, escHtml, smoothstep } from './scene_registry.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function buildSplitFlapContainer(el) {
  if (!el) return [];
  el.innerHTML = '';
  const tiles = [];
  for (let i = 0; i < 4; i++) {
    if (i === 2) {
      const col = document.createElement('span');
      col.className = 'sf-colon';
      col.textContent = ':';
      el.appendChild(col);
    }
    const t = document.createElement('div');
    t.className = 'sf-tile';
    t.innerHTML = `
      <div class="sf-half sf-top"><span class="sf-n">0</span></div>
      <div class="sf-half sf-bot"><span class="sf-p">0</span></div>
      <div class="sf-half sf-top sf-flip-top"><span class="sf-pt">0</span></div>
      <div class="sf-half sf-bot sf-flip-bot"><span class="sf-nb">0</span></div>
      <div class="sf-hinge"></div><div class="sf-pin l"></div><div class="sf-pin r"></div>
    `;
    el.appendChild(t);
    tiles.push({
      nTop: t.querySelector('.sf-n'),
      pBot: t.querySelector('.sf-p'),
      flipTop: t.querySelector('.sf-flip-top'),
      pTop: t.querySelector('.sf-pt'),
      flipBot: t.querySelector('.sf-flip-bot'),
      nBot: t.querySelector('.sf-nb'),
    });
  }
  tiles._lastKey = '';
  return tiles;
}

function updateSplitFlaps(tiles, prevStr, nextStr, localT) {
  if (!tiles || !tiles.length) return;
  const isStatic = prevStr === nextStr;
  const flipU = isStatic ? 1.0 : smoothstep(0.0, 0.55, localT);
  const key = isStatic
    ? `${prevStr}|static`
    : `${prevStr}|${nextStr}|${flipU < 0.999 ? flipU.toFixed(2) : '1'}`;
  if (tiles._lastKey === key) return;
  tiles._lastKey = key;
  const pDigits = prevStr.replace(':', '');
  const nDigits = nextStr.replace(':', '');
  for (let i = 0; i < 4; i++) {
    const tl = tiles[i];
    const pd = pDigits[i] || '0';
    const nd = nDigits[i] || '0';
    const changed = pd !== nd && flipU < 0.999;
    tl.nTop.textContent = nd;
    tl.pBot.textContent = changed ? pd : nd;
    tl.pTop.textContent = pd;
    tl.nBot.textContent = nd;
    if (!changed) {
      tl.flipTop.style.display = 'none';
      tl.flipBot.style.display = 'none';
    } else if (flipU < 0.5) {
      const ang = flipU * 2.0 * -90.0;
      tl.flipTop.style.display = 'flex';
      tl.flipTop.style.transform = `rotateX(${ang.toFixed(1)}deg)`;
      tl.flipBot.style.display = 'none';
    } else {
      const ang = (1.0 - (flipU - 0.5) * 2.0) * 90.0;
      tl.flipTop.style.display = 'none';
      tl.flipBot.style.display = 'flex';
      tl.flipBot.style.transform = `rotateX(${ang.toFixed(1)}deg)`;
    }
  }
}

export class HudManager {
  constructor(ir, callbacks) {
    this.ir = ir;
    this.cb = callbacks;
    this._cachedCovKey = '';
    this._cachedCovRects = null;
    this._cachedSpreadKey = '';
    this._cachedSpreadRects = null;
    this._lastMetaSec = '';
    this._builtToySec = '';
    this._lastTimeKey = '';
    this._lastScrubKey = '';
    this._lastCtaShow = null;
    this._lastSpreadActive = null;
    this._lastCovActive = null;
    this._lastCovLayoutKey = '';
    this._lastCovOpKey = '';
    this._lastSpreadLayoutKey = '';
    this._cachedObsKey = '';
    this._cachedObs = [];
    this._textFitCache = new Map();
    this._cachedViewBoxKey = '';
    this._tmpProj = new THREE.Vector3();

    this._mountDom();
  }

  _mountDom() {
    const chapters = this.ir.chapters || [];
    const covLabels = this.ir.cover_slide?.panel_labels || chapters.map((c) => c.short_title);
    const editionBadge = this.ir.edition_badge || 'EDITION // 2050';
    const dockButtons = [
      `<button class="d-btn active" data-sec="cover" data-t="0">封面</button>`,
      ...chapters.map(
        (ch) =>
          `<button class="d-btn" data-sec="ch${escHtml(ch.chapter_id)}" data-t="${escHtml(ch.t_start)}">${escHtml(ch.time_of_day)}</button>`
      ),
      `<button class="d-btn accent" data-sec="finale" data-t="${escHtml(this.ir.live_4panel_finale?.t_start ?? 0)}">四格全景</button>`,
    ].join('');

    const covPanelsHtml = [0, 1, 2, 3]
      .map((i) => {
        const ch = chapters[i] || chapters[0];
        const accent = ch?.lighting?.accent || this.ir.art_direction?.accent_hex || '#e87a1e';
        const lbl = covLabels[i] || `${ch.time_of_day} ${ch.short_title}`;
        return `<div class="cov-panel-frame" id="cov-f${i}" data-jump="${escHtml(ch.t_start)}"><div class="cov-badge"><b style="background:${escHtml(accent)}"></b>${escHtml(lbl)}</div><div class="cov-live-dot">LIVE 3D</div></div>`;
      })
      .join('');

    const spreadPanelsHtml = [0, 1, 2, 3]
      .map((i) => {
        const ch = chapters[i] || chapters[0];
        return `<div class="comic-frame" id="cf-${i}" data-jump="${escHtml(ch.t_start)}"><div class="comic-tag">${escHtml(ch.time_of_day)} ${escHtml(ch.short_title)}</div><div class="comic-hint">点击进入</div></div>`;
      })
      .join('');

    const root = document.getElementById('hud-root') || document.body;
    root.innerHTML = `
      <div id="hud-top">
        <div class="hud-left-cluster">
          <div class="brand-pill">
            <span class="dot"></span>
            <span id="edition-badge-hud">${escHtml(editionBadge)}</span>
            <span class="ch-sep">|</span>
            <span id="ch-badge">${escHtml(this.ir.title)}</span>
          </div>
          <div id="split-flap-clock" class="split-flap" aria-label="Timecode"></div>
        </div>
        <div id="toy-bar" class="hidden"></div>
      </div>

      <svg id="svg-callouts" viewBox="0 0 1280 720" preserveAspectRatio="none"></svg>

      <div id="editorial-title">
        <div class="ed-bar"></div>
        <div class="ed-body">
          <div id="ed-kicker" class="ed-kicker"></div>
          <div id="ed-cn" class="ed-cn"></div>
          <div id="ed-en" class="ed-en"></div>
        </div>
      </div>

      <div id="cover-editorial" class="active">
        <div id="cov-sheet" class="cov-sheet">
          <div class="cov-mast">
            <div>
              <div class="cov-kicker"><i></i><span id="cov-edition">${escHtml(editionBadge)}</span></div>
              <div class="cov-title">${escHtml(this.ir.title)}</div>
              <div class="cov-sub">${escHtml(this.ir.subtitle)}</div>
            </div>
            <div class="cov-meta">
              <div class="cov-flap-wrap"><span class="cov-flap-lbl">CLOCK</span><div id="cov-split-flap" class="split-flap"></div></div>
              <div class="cov-meta-sub">4-FBO LIVE PORTALS</div>
            </div>
          </div>
        </div>
        ${covPanelsHtml}
      </div>

      <div id="cover-cta" class="show">
        <button id="btn-start-story">▶ 开始故事 · ${escHtml(this.ir.cover_slide?.clock_start || '06:40')}</button>
      </div>

      <div id="spread-overlay">
        <div class="spread-header">${escHtml(editionBadge)} · 4-PANEL LIVE SPREAD</div>
        ${spreadPanelsHtml}
      </div>

      <div id="director-inspector" class="inspector-drawer hidden"></div>

      <div id="dock">
        <button class="d-btn" id="btn-play">暂停</button>
        <div class="d-sep"></div>
        ${dockButtons}
        <div class="d-sep"></div>
        <div class="scrub-wrap">
          <input id="scrubber" type="range" min="0" max="${escHtml(this.ir.duration_sec)}" step="0.02" value="0" />
          <span id="time-txt">00.0 / ${escHtml(this.ir.duration_sec)}s</span>
        </div>
        <button class="d-btn" id="btn-audio">🔊 音景</button>
        <button class="d-btn" id="btn-inspector" title="Director Inspector (D)">🎛 导演</button>
      </div>
    `;

    this.elBadge = document.getElementById('ch-badge');
    this.elEdTitle = document.getElementById('editorial-title');
    this.elEdKicker = document.getElementById('ed-kicker');
    this.elEdCn = document.getElementById('ed-cn');
    this.elEdEn = document.getElementById('ed-en');
    this.elSvgCallouts = document.getElementById('svg-callouts');
    this.elToyBar = document.getElementById('toy-bar');
    this.elSpread = document.getElementById('spread-overlay');
    this.elCoverEdit = document.getElementById('cover-editorial');
    this.elCovSheet = document.getElementById('cov-sheet');
    this.elCoverCta = document.getElementById('cover-cta');
    this.elScrub = document.getElementById('scrubber');
    this.elTimeTxt = document.getElementById('time-txt');
    this.btnPlay = document.getElementById('btn-play');
    this.btnAudio = document.getElementById('btn-audio');
    this.btnInspector = document.getElementById('btn-inspector');
    this.elInspectorMount = document.getElementById('director-inspector');
    this.navBtns = Array.from(document.querySelectorAll('#dock [data-sec]'));
    this.comicFrames = [0, 1, 2, 3].map((i) => document.getElementById(`cf-${i}`));
    this.covFrames = [0, 1, 2, 3].map((i) => document.getElementById(`cov-f${i}`));

    this.hudFlaps = buildSplitFlapContainer(document.getElementById('split-flap-clock'));
    this.covFlaps = buildSplitFlapContainer(document.getElementById('cov-split-flap'));

    this.elCoverEdit.style.willChange = 'opacity, transform';
    this.elCoverEdit.style.transform = 'translateZ(0)';
    this.elCoverEdit.style.contain = 'layout style';
    this.elCoverCta.style.willChange = 'opacity, transform';
    this.elCoverCta.style.transform = 'translateX(-50%) translateZ(0)';
    this.elCoverCta.style.contain = 'layout style';
    this.elSpread.style.willChange = 'transform';
    this.elSpread.style.transform = 'translateZ(0)';
    this.elSpread.style.contain = 'layout style';
    const dockEl = document.getElementById('dock');
    if (dockEl) {
      dockEl.style.willChange = 'transform';
      dockEl.style.transform = 'translateX(-50%) translateZ(0)';
      dockEl.style.contain = 'layout style';
    }

    this.lastCalloutBoxes = [];
    this.calloutPool = [0, 1].map(() => {
      const g = document.createElementNS(SVG_NS, 'g');
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('r', '7.5');
      ring.setAttribute('fill', 'none');
      ring.setAttribute('stroke', '#e87a1e');
      ring.setAttribute('stroke-width', '1.8');
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('r', '3.5');
      dot.setAttribute('fill', '#26eeff');
      dot.setAttribute('stroke', '#111827');
      dot.setAttribute('stroke-width', '1.2');
      const lineBg = document.createElementNS(SVG_NS, 'polyline');
      lineBg.setAttribute('fill', 'none');
      lineBg.setAttribute('stroke', 'rgba(250,247,240,0.92)');
      lineBg.setAttribute('stroke-width', '3.8');
      lineBg.setAttribute('stroke-linecap', 'round');
      lineBg.setAttribute('stroke-linejoin', 'round');
      const line = document.createElementNS(SVG_NS, 'polyline');
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', '#111827');
      line.setAttribute('stroke-width', '1.8');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-linejoin', 'round');
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('rx', '3');
      rect.setAttribute('height', '22');
      rect.setAttribute('fill', 'rgba(246,241,232,0.95)');
      rect.setAttribute('stroke', '#111827');
      rect.setAttribute('stroke-width', '1.5');
      const accent = document.createElementNS(SVG_NS, 'rect');
      accent.setAttribute('width', '4');
      accent.setAttribute('height', '22');
      accent.setAttribute('rx', '1');
      accent.setAttribute('fill', '#e87a1e');
      const txt = document.createElementNS(SVG_NS, 'text');
      txt.setAttribute('fill', '#111827');
      txt.setAttribute('font-size', '12');
      txt.setAttribute('font-weight', '800');
      txt.setAttribute('font-family', 'ui-monospace, Consolas, "PingFang SC", "Segoe UI", sans-serif');
      g.append(lineBg, line, ring, dot, rect, accent, txt);
      this.elSvgCallouts.appendChild(g);
      return { g, ring, dot, lineBg, line, rect, accent, txt };
    });

    this.btnPlay.addEventListener('click', () => this.cb.onTogglePlay());
    document.getElementById('btn-start-story').addEventListener('click', () => this.cb.onStartStory());
    this.btnAudio.addEventListener('click', () => {
      const on = this.cb.onToggleAudio();
      this.btnAudio.classList.toggle('active', on);
      this.btnAudio.textContent = on ? '🔊 音景开' : '🔊 音景';
    });
    this.elScrub.addEventListener('input', (e) => this.cb.onScrub(parseFloat(e.target.value)));
    for (const b of this.navBtns) {
      b.addEventListener('click', () => this.cb.onJump(parseFloat(b.dataset.t)));
    }
    for (const cf of this.comicFrames) {
      cf.addEventListener('click', () => this.cb.onJump(parseFloat(cf.dataset.jump)));
    }
    for (const cvf of this.covFrames) {
      cvf.addEventListener('click', () => this.cb.onJump(parseFloat(cvf.dataset.jump)));
    }
  }

  getCoverPanelRects(W, H, exportMode) {
    const rk = `${W}x${H}|${exportMode}`;
    if (rk === this._cachedCovKey && this._cachedCovRects) return this._cachedCovRects;
    this._cachedCovKey = rk;
    const isMob = W <= 700;
    const padX = Math.round(W * (isMob ? 0.055 : 0.058));
    const topY = Math.round(H * (isMob ? 0.21 : 0.275));
    const botY = Math.round(H * (exportMode ? 0.935 : isMob ? 0.775 : 0.825));
    const gap = isMob ? 10 : 20;
    const availW = W - padX * 2 - gap;
    const ph = Math.floor((botY - topY - gap) / 2);
    const wTopL = isMob ? Math.floor(availW * 0.5) : Math.floor(availW * 0.54);
    const wTopR = availW - wTopL;
    const wBotL = isMob ? Math.floor(availW * 0.5) : Math.floor(availW * 0.46);
    const wBotR = availW - wBotL;
    this._cachedCovRects = [
      { left: padX, top: topY, width: wTopL, height: ph },
      { left: padX + wTopL + gap, top: topY, width: wTopR, height: ph },
      { left: padX, top: topY + ph + gap, width: wBotL, height: ph },
      { left: padX + wBotL + gap, top: topY + ph + gap, width: wBotR, height: ph },
    ];
    return this._cachedCovRects;
  }

  getSpreadRects(W, H, exportMode) {
    const rk = `${W}x${H}|${exportMode}`;
    if (rk === this._cachedSpreadKey && this._cachedSpreadRects) return this._cachedSpreadRects;
    this._cachedSpreadKey = rk;
    const isMob = W <= 700;
    const padX = Math.round(W * (isMob ? 0.045 : 0.048));
    const topY = Math.round(H * (exportMode ? 0.075 : isMob ? 0.08 : 0.085));
    const botY = Math.round(H * (exportMode ? 0.935 : isMob ? 0.855 : 0.88));
    const gap = isMob ? 10 : 18;
    const availW = W - padX * 2 - gap;
    const ph = Math.floor((botY - topY - gap) / 2);
    const wTopL = isMob ? Math.floor(availW * 0.5) : Math.floor(availW * 0.54);
    const wTopR = availW - wTopL;
    const wBotL = isMob ? Math.floor(availW * 0.5) : Math.floor(availW * 0.46);
    const wBotR = availW - wBotL;
    this._cachedSpreadRects = [
      { left: padX, top: topY, width: wTopL, height: ph },
      { left: padX + wTopL + gap, top: topY, width: wTopR, height: ph },
      { left: padX, top: topY + ph + gap, width: wBotL, height: ph },
      { left: padX + wBotL + gap, top: topY + ph + gap, width: wBotR, height: ph },
    ];
    return this._cachedSpreadRects;
  }

  syncToyBar(sec, chapter, toyActive) {
    if (this._builtToySec === sec) {
      if (chapter) {
        const btn = this.elToyBar.querySelector(`[data-toy-ch="${chapter.chapter_id}"]`);
        if (btn) btn.classList.toggle('active', Boolean(toyActive));
      }
      return;
    }
    this._builtToySec = sec;
    this.elToyBar.innerHTML = '';
    if (!chapter || !chapter.interactive_toy) {
      this.elToyBar.classList.add('hidden');
      return;
    }
    this.elToyBar.classList.remove('hidden');
    const toy = chapter.interactive_toy;
    const btn = document.createElement('button');
    btn.className = `toy-btn ${toyActive ? 'active' : ''}`;
    btn.id = `toy-ch-${chapter.chapter_id}`;
    btn.dataset.toyCh = String(chapter.chapter_id);
    btn.textContent = toy.ui_label;
    btn.addEventListener('click', () => this.cb.onTriggerChapterAction(chapter.chapter_id));
    this.elToyBar.appendChild(btn);
  }

  _estimateLabelWidth(label, fontSize) {
    let units = 0;
    for (const ch of String(label || '')) {
      units += ch.charCodeAt(0) > 0x2e80 ? 1.08 : 0.62;
    }
    return units * fontSize + 24;
  }

  _rectsOverlap(a, b, pad = 6) {
    return !(
      a.x + a.w + pad <= b.x ||
      b.x + b.w + pad <= a.x ||
      a.y + a.h + pad <= b.y ||
      b.y + b.h + pad <= a.y
    );
  }

  _fitCalloutText(txtEl, rawLabel, fontSize, maxBoxW) {
    const label = String(rawLabel || '');
    const cacheKey = `${label}|${fontSize}|${maxBoxW}`;
    const cached = this._textFitCache.get(cacheKey);
    if (cached) {
      if (txtEl.textContent !== cached.text) txtEl.textContent = cached.text;
      if (txtEl._lastFs !== fontSize) {
        txtEl._lastFs = fontSize;
        txtEl.setAttribute('font-size', String(fontSize));
      }
      return cached.boxW;
    }
    txtEl._lastFs = fontSize;
    txtEl.setAttribute('font-size', String(fontSize));
    txtEl.textContent = label;
    let measured = typeof txtEl.getComputedTextLength === 'function'
      ? txtEl.getComputedTextLength()
      : this._estimateLabelWidth(label, fontSize) - 20;
    const maxTextW = Math.max(24, maxBoxW - 22);
    let finalText = label;
    if (measured > maxTextW && label.length > 1) {
      let lo = 1;
      let hi = label.length - 1;
      let best = 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        txtEl.textContent = `${label.slice(0, mid)}…`;
        const w = typeof txtEl.getComputedTextLength === 'function'
          ? txtEl.getComputedTextLength()
          : this._estimateLabelWidth(txtEl.textContent, fontSize) - 20;
        if (w <= maxTextW) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      finalText = `${label.slice(0, best)}…`;
      txtEl.textContent = finalText;
      measured = typeof txtEl.getComputedTextLength === 'function'
        ? txtEl.getComputedTextLength()
        : this._estimateLabelWidth(finalText, fontSize) - 20;
    }
    const boxW = Math.min(maxBoxW, Math.max(48, Math.ceil(measured + 20)));
    this._textFitCache.set(cacheKey, { text: finalText, boxW });
    return boxW;
  }

  _lineCrossesBox(ax, ay, ex, ey, rx, box) {
    if (!box) return false;
    const pad = 4;
    const bx0 = box.x - pad, bx1 = box.x + box.w + pad;
    const by0 = box.y - pad, by1 = box.y + box.h + pad;
    const segHits = (x0, y0, x1, y1) => {
      const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
      const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
      return !(maxX < bx0 || minX > bx1 || maxY < by0 || minY > by1);
    };
    return segHits(ax, ay, ex, ey) || segHits(ex, ey, rx, ey);
  }

  updateCallouts(cam, callouts, anchors, localT, W, H, exportMode, calloutLabels = null) {
    const vbKey = `${W}x${H}`;
    if (vbKey !== this._cachedViewBoxKey) {
      this._cachedViewBoxKey = vbKey;
      this.elSvgCallouts.setAttribute('viewBox', `0 0 ${W} ${H}`);
    }
    const fade = smoothstep(0.15, 0.45, localT);
    if (!callouts || !callouts.length || !cam || fade <= 0.02) {
      this.lastCalloutBoxes = [];
      this.calloutPool.forEach((c) => {
        if (c._disp !== 'none') {
          c._disp = 'none';
          c.g.style.display = 'none';
        }
      });
      return;
    }
    cam.updateMatrixWorld(true);
    const isMob = W <= 700;
    const fontSize = isMob ? 10 : W >= 1680 ? 13 : 12;
    const boxH = Math.round(fontSize + 12);
    const safeTop = 64;
    const safeBot = H - (exportMode ? 48 : isMob ? 174 : 114);
    const safeLeft = 12;
    const safeRight = W - 12;

    const inspOpen = Boolean(this.elInspectorMount && !this.elInspectorMount.classList.contains('hidden'));
    const hideCap = document.body.classList.contains('hide-caption');
    const obsKey = `${W}x${H}|${exportMode}|${inspOpen}|${hideCap}|${this._lastMetaSec}|${this._builtToySec}`;
    if (inspOpen || obsKey !== this._cachedObsKey) {
      this._cachedObsKey = obsKey;
      const obs = [];
      const pushElRect = (el, pad = 4) => {
        if (!el || el.classList.contains('hidden')) return;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          obs.push({ x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 });
        }
      };
      if (!exportMode) {
        pushElRect(document.getElementById('hud-top'), 4);
        pushElRect(document.getElementById('dock'), 4);
        if (!hideCap) pushElRect(this.elEdTitle, 4);
        pushElRect(this.elInspectorMount, 10);
      }
      this._cachedObs = obs;
    }
    const obstacles = this._cachedObs;

    const maxBoxW = isMob ? Math.min(240, safeRight - safeLeft) : Math.min(340, Math.round(W * 0.32));
    const placed = [];

    for (let i = 0; i < 2; i++) {
      const c = this.calloutPool[i];
      const sp = callouts[i];
      if (!sp) {
        if (c._disp !== 'none') { c._disp = 'none'; c.g.style.display = 'none'; }
        continue;
      }
      const basePos = (anchors && anchors[sp.anchor_target]) || new THREE.Vector3(0, 1.2, 0);
      this._tmpProj.copy(basePos);
      if (Array.isArray(sp.anchor_offset)) {
        this._tmpProj.x += sp.anchor_offset[0] || 0;
        this._tmpProj.y += sp.anchor_offset[1] || 0;
        this._tmpProj.z += sp.anchor_offset[2] || 0;
      }
      this._tmpProj.project(cam);
      if (
        this._tmpProj.z < -1 ||
        this._tmpProj.z > 1 ||
        Math.abs(this._tmpProj.x) > 0.96 ||
        Math.abs(this._tmpProj.y) > 0.96
      ) {
        if (c._disp !== 'none') { c._disp = 'none'; c.g.style.display = 'none'; }
        continue;
      }

      const ax = clamp((this._tmpProj.x * 0.5 + 0.5) * W, safeLeft + 8, safeRight - 8);
      const ay = clamp((1.0 - (this._tmpProj.y * 0.5 + 0.5)) * H, safeTop + 8, safeBot - 8);

      if (c._disp !== 'inline') { c._disp = 'inline'; c.g.style.display = 'inline'; }
      const effLabel = (calloutLabels && (calloutLabels[sp.id] || calloutLabels[sp.anchor_target])) || sp.label;
      const boxW = this._fitCalloutText(c.txt, effLabel, fontSize, maxBoxW);

      const prefDirX = sp.align === 'left' ? -1 : 1;
      const prefDirY = ay > H * 0.52 ? -1 : 1;
      const candidates = [
        [prefDirX, prefDirY],
        [-prefDirX, prefDirY],
        [prefDirX, -prefDirY],
        [-prefDirX, -prefDirY],
      ];

      let best = null;
      const elbowDx = isMob ? 18 : 30;
      const elbowDy = isMob ? 18 : 26;
      const stemGap = isMob ? 12 : 18;
      const allObs = [...obstacles, ...placed];

      for (const [dx, dy] of candidates) {
        const ex = clamp(ax + dx * elbowDx, safeLeft + 8, safeRight - 8);
        let ey = clamp(ay + dy * elbowDy, safeTop + boxH * 0.5 + 2, safeBot - boxH * 0.5 - 2);
        const lx =
          dx > 0
            ? clamp(ex + stemGap, safeLeft, safeRight - boxW)
            : clamp(ex - stemGap - boxW, safeLeft, safeRight - boxW);
        const box = { x: lx, y: ey - boxH * 0.5, w: boxW, h: boxH };

        for (let step = 0; step < 8; step++) {
          const hit = allObs.find((ob) => this._rectsOverlap(box, ob, 10));
          if (!hit) break;
          const tryUp = hit.y - boxH - 10;
          const tryDn = hit.y + hit.h + 10;
          const tryLeft = hit.x - boxW - 10;
          const tryRight = hit.x + hit.w + 10;
          if (tryLeft >= safeLeft && !allObs.some((ob) => this._rectsOverlap({ ...box, x: tryLeft }, ob, 10))) {
            box.x = tryLeft;
          } else if (tryRight + boxW <= safeRight && !allObs.some((ob) => this._rectsOverlap({ ...box, x: tryRight }, ob, 10))) {
            box.x = tryRight;
          } else if (tryUp >= safeTop) {
            box.y = tryUp;
          } else if (tryDn + boxH <= safeBot) {
            box.y = tryDn;
          } else {
            box.y = clamp(box.y + (dy < 0 ? -28 : 28), safeTop, safeBot - boxH);
          }
          ey = box.y + boxH * 0.5;
        }

        const rxCand = box.x + boxW * 0.5 >= ax ? box.x : box.x + boxW;
        const hasHit =
          allObs.some((ob) => this._rectsOverlap(box, ob, 10)) ||
          this._lineCrossesBox(ax, ay, ex, ey, rxCand, placed[0]);
        if (!hasHit) {
          best = { dx: box.x + boxW * 0.5 >= ax ? 1 : -1, ex, ey, lx: box.x, box };
          break;
        }
        if (!best) best = { dx: box.x + boxW * 0.5 >= ax ? 1 : -1, ex, ey, lx: box.x, box };
      }

      if (best && (allObs.some((ob) => this._rectsOverlap(best.box, ob, 8)) || this._lineCrossesBox(ax, ay, best.ex, best.ey, best.dx > 0 ? best.lx : best.lx + boxW, placed[0]))) {
        let bestScore = Infinity;
        const xCands = [
          clamp(ax - boxW * 0.5, safeLeft, safeRight - boxW),
          safeLeft,
          safeRight - boxW,
        ];
        for (const ob of allObs) {
          if (ob.x - boxW - 10 >= safeLeft) xCands.push(ob.x - boxW - 10);
          if (ob.x + ob.w + 10 + boxW <= safeRight) xCands.push(ob.x + ob.w + 10);
        }
        const yCands = [];
        for (let y = safeTop; y <= safeBot - boxH; y += 20) yCands.push(y);
        for (const ob of allObs) {
          if (ob.y + ob.h + 10 <= safeBot - boxH) yCands.push(ob.y + ob.h + 10);
          if (ob.y - boxH - 10 >= safeTop) yCands.push(ob.y - boxH - 10);
        }
        for (const cx of xCands) {
          for (const cy of yCands) {
            const cand = { x: clamp(cx, safeLeft, safeRight - boxW), y: clamp(cy, safeTop, safeBot - boxH), w: boxW, h: boxH };
            if (allObs.some((ob) => this._rectsOverlap(cand, ob, 8))) continue;
            const useRight = cand.x + boxW * 0.5 >= ax;
            const exC = clamp(ax + (useRight ? elbowDx : -elbowDx), safeLeft + 8, safeRight - 8);
            const eyC = cand.y + boxH * 0.5;
            const rxC = useRight ? cand.x : cand.x + boxW;
            const lineCross = this._lineCrossesBox(ax, ay, exC, eyC, rxC, placed[0]) ? 1e6 : 0;
            const ddx = (cand.x + boxW * 0.5) - ax;
            const ddy = (cand.y + boxH * 0.5) - ay;
            const score = ddx * ddx + ddy * ddy + lineCross;
            if (score < bestScore) {
              bestScore = score;
              best = { dx: useRight ? 1 : -1, ex: exC, ey: eyC, lx: cand.x, box: cand };
            }
          }
        }
      }

      placed.push(best.box);
      if (i === 1 && this._lineCrossesBox(ax, ay, best.ex, best.ey, best.dx > 0 ? best.lx : best.lx + boxW, placed[0])) {
        if (this.calloutPool[0].g.previousElementSibling !== c.g) {
          this.elSvgCallouts.insertBefore(c.g, this.calloutPool[0].g);
        }
      } else if (i === 1 && this.calloutPool[0].g.nextElementSibling !== c.g) {
        this.elSvgCallouts.appendChild(c.g);
      }
      const rx = best.dx > 0 ? best.lx : best.lx + boxW;
      const pts = `${ax.toFixed(1)},${ay.toFixed(1)} ${best.ex.toFixed(1)},${best.ey.toFixed(1)} ${rx.toFixed(1)},${best.ey.toFixed(1)}`;
      const opStr = fade.toFixed(3);
      if (c._op !== opStr) { c._op = opStr; c.g.style.opacity = opStr; }
      c.ring.setAttribute('cx', ax.toFixed(1));
      c.ring.setAttribute('cy', ay.toFixed(1));
      c.ring.setAttribute('stroke', sp.accent_hex || '#e87a1e');
      c.dot.setAttribute('cx', ax.toFixed(1));
      c.dot.setAttribute('cy', ay.toFixed(1));
      c.lineBg.setAttribute('points', pts);
      c.line.setAttribute('points', pts);
      c.rect.setAttribute('x', best.lx.toFixed(1));
      c.rect.setAttribute('y', best.box.y.toFixed(1));
      c.rect.setAttribute('width', boxW.toFixed(1));
      c.rect.setAttribute('height', String(boxH));
      c.accent.setAttribute('x', best.lx.toFixed(1));
      c.accent.setAttribute('y', best.box.y.toFixed(1));
      c.accent.setAttribute('height', String(boxH));
      c.accent.setAttribute('fill', sp.accent_hex || '#e87a1e');
      c.txt.setAttribute('x', (best.lx + 9).toFixed(1));
      c.txt.setAttribute('y', (best.box.y + boxH * 0.5 + fontSize * 0.36).toFixed(1));
    }
    this.lastCalloutBoxes = placed;
  }

  setPlayingUI(playing) {
    this.btnPlay.textContent = playing ? '暂停' : '▶ 自动播放';
  }

  update({ t, section, localT, chapter, toyActive, camera, calloutAnchors, calloutLabels = null, playing, exportMode, W, H }) {
    const isSolo = section !== 'cover' && section !== 'finale';
    const editionBadge = this.ir.edition_badge || 'EDITION // 2050';
    const coverClock = this.ir.cover_slide?.clock_start || '06:40';
    const prevTime =
      section === 'cover'
        ? coverClock
        : section === 'finale'
        ? (this.ir.chapters[this.ir.chapters.length - 1]?.time_of_day || '20:30')
        : chapter?.prev_time_of_day || coverClock;
    const nextTime =
      section === 'cover'
        ? coverClock
        : section === 'finale'
        ? '24:00'
        : chapter?.time_of_day || coverClock;

    if (section !== this._lastMetaSec) {
      this._lastMetaSec = section;
      if (section === 'cover') {
        this.elBadge.textContent = this.ir.title;
      } else if (section === 'finale') {
        this.elBadge.textContent = '四格全景 · LIVE SPREAD';
        this.elEdKicker.textContent = `${editionBadge} · LIVE SPREAD`;
        this.elEdCn.textContent = '四格实时运转';
        this.elEdEn.textContent = 'SIMULTANEOUS 4-FBO PORTALS';
      } else if (chapter) {
        this.elBadge.textContent = `${chapter.time_of_day} · ${chapter.short_title}`;
        this.elEdKicker.textContent = chapter.kicker;
        this.elEdCn.textContent = chapter.micro_caption_zh;
        this.elEdEn.textContent = chapter.micro_caption_en;
      }
      document.body.classList.toggle('is-cover', section === 'cover');
      document.body.classList.toggle('hide-caption', !isSolo);
      document.body.classList.toggle('hide-callouts', !isSolo);
      for (const b of this.navBtns) {
        b.classList.toggle('active', b.dataset.sec === section);
      }
    }

    this.syncToyBar(section, chapter, toyActive);
    updateSplitFlaps(this.hudFlaps, prevTime, nextTime, localT);
    if (section === 'cover') {
      updateSplitFlaps(this.covFlaps, prevTime, nextTime, localT);
    }

    const foldStart = this.ir.cover_slide?.origami_fold_window?.[0] ?? 0.6;
    const ctaShow = section === 'cover' && t < foldStart;
    if (ctaShow !== this._lastCtaShow) {
      this._lastCtaShow = ctaShow;
      this.elCoverCta.classList.toggle('show', ctaShow);
    }
    const covActive = section === 'cover' && t < foldStart;
    if (covActive !== this._lastCovActive) {
      this._lastCovActive = covActive;
      this.elCoverEdit.classList.toggle('active', covActive);
    }
    const spreadActive = section === 'finale';
    if (spreadActive !== this._lastSpreadActive) {
      this._lastSpreadActive = spreadActive;
      this.elSpread.classList.toggle('active', spreadActive);
    }

    if (covActive) {
      const layoutKey = `${W}x${H}|${exportMode}`;
      if (layoutKey !== this._lastCovLayoutKey) {
        this._lastCovLayoutKey = layoutKey;
        const rects = this.getCoverPanelRects(W, H, exportMode);
        for (let i = 0; i < 4; i++) {
          const r = rects[i];
          const cf = this.covFrames[i];
          cf.style.left = `${r.left}px`;
          cf.style.top = `${r.top}px`;
          cf.style.width = `${r.width}px`;
          cf.style.height = `${r.height}px`;
        }
      }
      const fadeBegin = Math.max(0, foldStart - 0.18);
      const op = t < fadeBegin ? 0.999 : 1.0 - smoothstep(fadeBegin, foldStart, t);
      const opStr = op.toFixed(3);
      if (opStr !== this._lastCovOpKey) {
        this._lastCovOpKey = opStr;
        this.elCoverEdit.style.opacity = opStr;
      }
    }

    if (spreadActive) {
      const layoutKey = `${W}x${H}|${exportMode}`;
      if (layoutKey !== this._lastSpreadLayoutKey) {
        this._lastSpreadLayoutKey = layoutKey;
        const rects = this.getSpreadRects(W, H, exportMode);
        for (let i = 0; i < 4; i++) {
          const r = rects[i];
          const cf = this.comicFrames[i];
          cf.style.left = `${r.left}px`;
          cf.style.top = `${r.top}px`;
          cf.style.width = `${r.width}px`;
          cf.style.height = `${r.height}px`;
        }
      }
    }

    if (isSolo && chapter) {
      this.updateCallouts(camera, chapter.svg_callouts, calloutAnchors, localT, W, H, exportMode, calloutLabels);
    } else {
      this.updateCallouts(null, null, null, 0, W, H, exportMode, null);
    }

    const scrubKey = playing ? Math.round(t * 10).toString() : Math.round(t * 20).toString();
    if (scrubKey !== this._lastScrubKey) {
      this._lastScrubKey = scrubKey;
      this.elScrub.value = (Math.round(t * 20) / 20).toFixed(2);
    }
    const timeStr = `${t.toFixed(1).padStart(4, '0')} / ${this.ir.duration_sec}s`;
    if (timeStr !== this._lastTimeKey) {
      this._lastTimeKey = timeStr;
      this.elTimeTxt.textContent = timeStr;
    }
  }
}
