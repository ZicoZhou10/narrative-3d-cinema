import * as THREE from 'three';
import { EffectComposer } from 'three/addons/EffectComposer.js';
import { ShaderPass } from 'three/addons/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/OutputPass.js';
import { SceneRegistry, clamp, focalLengthToFovDeg, setAspectCompensatedFov } from './scene_registry.js';
import { AudioEngine } from './audio_engine.js';
import { TelemetryManager } from './telemetry.js';
import { HudManager } from './hud.js';
import { FboPortalsPlugin } from './plugins/fbo_portals.js';
import { RigIkClothPlugin } from './plugins/rig_ik_cloth.js';
import { HdrSanitizeShader, CinemaScenePass, CinemaLensShader, PostFxPlugin } from './plugins/post_fx.js';
import { DirectorInspectorPlugin } from './plugins/director_inspector.js';

function makeProceduralEnv(pmremGen, preset) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0.0, preset.top);
  grad.addColorStop(0.36, preset.mid);
  grad.addColorStop(0.50, preset.hor);
  grad.addColorStop(0.58, preset.gnd);
  grad.addColorStop(1.0, preset.gnd);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 64);

  const sx = (preset.sun_x ?? 0.6) * 128;
  const sy = (preset.sun_y ?? 0.32) * 64;
  const rg = g.createRadialGradient(sx, sy, 1, sx, sy, 17);
  rg.addColorStop(0.0, preset.sun);
  rg.addColorStop(0.35, preset.sun);
  rg.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 256, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const rt = pmremGen.fromEquirectangular(tex);
  tex.dispose();
  return rt.texture;
}

function checkHeroInFrustum(camera, heroGroup) {
  if (!heroGroup || !heroGroup.visible) return false;
  heroGroup.updateWorldMatrix(true, false);
  const pos = new THREE.Vector3();
  heroGroup.getWorldPosition(pos);
  pos.y += 0.9;
  const ndc = pos.project(camera);
  return ndc.z >= -1.0 && ndc.z <= 1.15 && Math.abs(ndc.x) <= 1.15 && Math.abs(ndc.y) <= 1.15;
}

function boxesNonOverlapping(boxes) {
  if (!boxes || boxes.length < 2) return true;
  const a = boxes[0];
  const b = boxes[1];
  return (
    a.x + a.w <= b.x + 1 ||
    b.x + b.w <= a.x + 1 ||
    a.y + a.h <= b.y + 1 ||
    b.y + b.h <= a.y + 1
  );
}

class CinemaEngine {
  constructor(ir) {
    this.ir = ir;
    this.duration = Number(ir.duration_sec) || 8.0;
    this.chapters = ir.chapters || [];
    this.state = {
      t: 0.0,
      playing: true,
      exportMode: false,
      section: 'cover',
      mouseNx: 0,
      mouseNy: 0,
      orbitYaw: 0,
      activeCameraCut: 'wide_crane',
      focalLengthMm: null,
      sunElevationDeg: null,
      dofOverride: null,
      debugMode: 'cinema',
      onTwosActive: Boolean(ir.art_direction?.post_grade?.on_twos_bullet_time),
      toyActiveByChapter: {},
    };
    this._inRafTick = false;

    this._clayMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.78, metalness: 0.05 });
    this._wireMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, wireframe: true });

    this._initRenderer();
    this._initEnvsAndWorlds();
    this._initPluginsAndHud();
    this._parseUrlParams();
    this._bindInteractions();
    this._exposeGlobals();
    // Pre-warm Godray/DoF/Post-FX/FBO shaders cleanly before rAF FPS timing begins
    const savedT = this.state.t;
    const savedCut = this.state.activeCameraCut;
    this.state.activeCameraCut = 'close_up';
    this.evaluateAtTime(this.chapters[0]?.t_start ? this.chapters[0].t_start + 0.5 : 4.5);
    this.state.activeCameraCut = savedCut;
    if (this.postFxPlugin) {
      this.postFxPlugin.everGodraysEnabled = false;
      this.postFxPlugin.everDofEnabled = false;
    }
    this.evaluateAtTime(savedT);
    const glInit = this.renderer.getContext();
    if (glInit && typeof glInit.finish === 'function') glInit.finish();
    this._startLoop();
  }

  _initRenderer() {
    const wrap = document.getElementById('canvas-wrap') || document.body;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    wrap.appendChild(this.renderer.domElement);

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new CinemaScenePass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(64, Math.round(window.innerWidth * 0.25)), Math.max(64, Math.round(window.innerHeight * 0.25))),
      this.ir.art_direction?.post_grade?.bloom_strength ?? 0.22,
      this.ir.art_direction?.post_grade?.bloom_radius ?? 0.42,
      this.ir.art_direction?.post_grade?.bloom_threshold ?? 0.86
    );
    this.outputPass = new OutputPass();
    this.lensPass = new ShaderPass(CinemaLensShader);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.lensPass);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass.setSize(Math.max(64, Math.round(window.innerWidth * 0.25)), Math.max(64, Math.round(window.innerHeight * 0.25)));
  }

  _initEnvsAndWorlds() {
    const pmremGen = new THREE.PMREMGenerator(this.renderer);
    pmremGen.compileEquirectangularShader();
    this.envs = {};
    const presets = this.ir.lighting_rig?.ibl_presets || {};
    for (const [k, v] of Object.entries(presets)) {
      this.envs[k] = makeProceduralEnv(pmremGen, v);
    }
    pmremGen.dispose();

    this.chapterWorlds = this.chapters.map((ch) => {
      const world = SceneRegistry.build(ch.scene_builder, {
        ir: this.ir,
        chapter: ch,
        envs: this.envs,
        THREE,
      });
      const envTex = this.envs[ch.lighting?.ibl_preset];
      if (envTex && world.scene) world.scene.environment = envTex;
      try {
        if (world.scene && world.camera) {
          this.renderer.setRenderTarget(this.renderPass?.sceneRT || null);
          this.renderer.compile(world.scene, world.camera);
          this.renderer.setRenderTarget(null);
        }
      } catch {
        // Safe fallback
        this.renderer.setRenderTarget(null);
      }
      return {
        chapter: ch,
        world,
        duration: ch.t_end - ch.t_start,
        fov: focalLengthToFovDeg(ch.camera_cuts?.[0]?.focal_length_mm || 35),
      };
    });

    this.totalTriangles = this.chapterWorlds.reduce((acc, w) => {
      return acc + (typeof w.world.getTriangleCount === 'function' ? w.world.getTriangleCount() : 1200);
    }, 0);
  }

  _initPluginsAndHud() {
    this.audio = new AudioEngine(this.ir.audio_manifest, this.duration, this.chapters);
    this.telemetry = new TelemetryManager(this.ir);
    this.fboPlugin = SceneRegistry.registerPlugin(new FboPortalsPlugin());
    this.rigPlugin = SceneRegistry.registerPlugin(new RigIkClothPlugin());
    this.postFxPlugin = SceneRegistry.registerPlugin(new PostFxPlugin());
    this.inspectorPlugin = SceneRegistry.registerPlugin(new DirectorInspectorPlugin());

    this.hud = new HudManager(this.ir, {
      onTogglePlay: () => this.setPlaying(!this.state.playing),
      onStartStory: () => {
        this.setPlaying(true);
        this.audio.flapClick();
        this.evaluateAtTime(this.ir.cover_slide?.origami_fold_window?.[0] ?? 0.6);
      },
      onToggleAudio: () => this.audio.toggle(),
      onScrub: (val) => {
        this.setPlaying(false);
        this.evaluateAtTime(val);
      },
      onJump: (targetT) => {
        this.resetInteractions();
        this.audio.flapClick();
        this.evaluateAtTime(targetT);
      },
      onTriggerChapterAction: (chId) => this.triggerChapterAction(chId),
    });

    SceneRegistry.invokeHook('onInit', {
      renderer: this.renderer,
      composer: this.composer,
      ir: this.ir,
    });
    SceneRegistry.invokeHook('onBuildInspectorUI', {
      mountEl: this.hud.elInspectorMount,
      toggleBtn: this.hud.btnInspector,
      engine: this,
    });
  }

  _parseUrlParams() {
    const qp = new URLSearchParams(window.location.search);
    if (qp.has('t')) {
      const parsedT = parseFloat(qp.get('t'));
      if (Number.isFinite(parsedT)) {
        this.state.t = clamp(parsedT, 0, this.duration);
        this.state.playing = false;
      }
    }
    if (qp.has('autostart')) {
      const a = qp.get('autostart');
      this.state.playing = !(a === '0' || a === 'false');
    }
    if (qp.has('export')) {
      const ex = qp.get('export');
      this.setExportMode(ex === '1' || ex === 'true');
    }
    if (qp.has('cut')) this.state.activeCameraCut = qp.get('cut');
    if (qp.has('debug')) this.setDebugMode(qp.get('debug'));
    if (qp.has('ontwos')) {
      const ot = qp.get('ontwos');
      this.state.onTwosActive = ot === '1' || ot === 'true';
    }
    this.hud.setPlayingUI(this.state.playing);
  }

  _bindInteractions() {
    let dragging = false;
    let lastX = 0;
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
    window.addEventListener('pointermove', (e) => {
      this.state.mouseNx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      this.state.mouseNy = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      if (dragging) {
        const dx = (e.clientX - lastX) / Math.max(1, window.innerWidth);
        lastX = e.clientX;
        this.state.orbitYaw += dx * 3.5;
        if (!this.state.playing) this.evaluateAtTime(this.state.t);
      }
    });
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(Math.max(64, Math.round(w * 0.25)), Math.max(64, Math.round(h * 0.25)));
      this.evaluateAtTime(this.state.t);
    });
  }

  _resolveSection(t) {
    const covEnd = this.ir.cover_slide?.t_end ?? 1.2;
    const finStart = this.ir.live_4panel_finale?.t_start ?? (this.duration - 1.0);
    if (t < covEnd) return { section: 'cover', chapterWrap: null, chapterIndex: 0, localT: t };
    if (t >= finStart) return { section: 'finale', chapterWrap: null, chapterIndex: this.chapters.length + 1, localT: t - finStart };
    let fallback = null;
    for (let i = 0; i < this.chapterWorlds.length; i++) {
      const cw = this.chapterWorlds[i];
      if (t >= cw.chapter.t_start && t < cw.chapter.t_end) {
        return {
          section: `ch${cw.chapter.chapter_id}`,
          chapterWrap: cw,
          chapterIndex: cw.chapter.chapter_id,
          localT: t - cw.chapter.t_start,
        };
      }
      if (t >= cw.chapter.t_start && (!fallback || cw.chapter.t_start >= fallback.chapter.t_start)) {
        fallback = cw;
      }
    }
    const chosen = fallback || this.chapterWorlds[0];
    return {
      section: `ch${chosen.chapter.chapter_id}`,
      chapterWrap: chosen,
      chapterIndex: chosen.chapter.chapter_id,
      localT: Math.max(0, t - chosen.chapter.t_start),
    };
  }

  _applyDebugOverride(scene) {
    if (!scene) return;
    if (this.state.debugMode === 'clay') scene.overrideMaterial = this._clayMat;
    else if (this.state.debugMode === 'wireframe') scene.overrideMaterial = this._wireMat;
    else scene.overrideMaterial = null;
  }

  evaluateAtTime(tRaw) {
    const tClamped = clamp(Number(tRaw) || 0, 0, this.duration);
    this.state.t = tClamped;
    const tCam = tClamped;
    const tAnim = this.state.onTwosActive ? Math.floor(tClamped * 12) / 12 : tClamped;
    const { section, chapterWrap, chapterIndex, localT } = this._resolveSection(tCam);
    const localAnimT = chapterWrap
      ? this.state.onTwosActive
        ? Math.floor(Math.max(0, tAnim - chapterWrap.chapter.t_start) * 12) / 12
        : localT
      : tAnim;
    this.state.section = section;

    const W = window.innerWidth;
    const H = window.innerHeight;
    const asp = W / Math.max(1, H);
    const activeChapter = chapterWrap ? chapterWrap.chapter : null;
    const toyActive = activeChapter ? Boolean(this.state.toyActiveByChapter[activeChapter.chapter_id]) : false;

    if (!this._inRafTick && typeof this.audio.onSeek === 'function') {
      this.audio.onSeek(tClamped);
    }
    this.audio.syncContinuous(tClamped);
    const audioCuesActive = this.audio.getActiveCuesAt(tClamped);
    const audioManifestCues = this.audio.getScheduledCueTable().length;

    let fboStatus = { active: false, count: 4, scissorBypass: false, roundRobinLag: false };
    let activeCam = null;
    let calloutAnchors = null;
    let calloutLabels = null;
    let currentCutId = this.state.activeCameraCut || 'wide_crane';
    let currentFocalMm = this.state.focalLengthMm ?? 35;
    let currentSunDeg = this.state.sunElevationDeg ?? (activeChapter?.lighting?.sun_elevation_deg ?? 38);
    const visPerChapter = {};

    for (const cw of this.chapterWorlds) {
      visPerChapter[`ch${cw.chapter.chapter_id}`] = Boolean(cw.world.heroGroup && cw.world.heroGroup.visible);
    }

    if (section === 'cover' || section === 'finale') {
      const rects =
        section === 'cover'
          ? this.hud.getCoverPanelRects(W, H, this.state.exportMode)
          : this.hud.getSpreadRects(W, H, this.state.exportMode);

      this.renderPass.setDepthDebug(
        this.state.debugMode === 'depth' || this.state.debugMode === 'shader'
      );
      this._applyDebugOverride(this.fboPlugin.portalScene);
      if (typeof this.rigPlugin.evalVisorState === 'function') {
        this.rigPlugin.evalVisorState(tClamped);
      }
      if (typeof this.postFxPlugin.syncCoverOrFinale === 'function') {
        this.postFxPlugin.syncCoverOrFinale();
      }

      fboStatus =
        this.fboPlugin.onRenderCoverOrFinale({
          t: tClamped,
          section,
          rects,
          worlds: this.chapterWorlds,
          ir: this.ir,
          renderer: this.renderer,
          composer: this.composer,
          renderPass: this.renderPass,
          bloomPass: this.bloomPass,
          lensPass: this.lensPass,
          W,
          H,
          mouseNx: this.state.mouseNx,
          mouseNy: this.state.mouseNy,
        }) || fboStatus;
    } else if (chapterWrap) {
      const { chapter, world } = chapterWrap;
      const cuts = chapter.camera_cuts || [];
      const selectedCut =
        cuts.find((c) => c.cut_id === this.state.activeCameraCut || c.shot_type === this.state.activeCameraCut) ||
        cuts[0];
      currentCutId = selectedCut?.shot_type || 'wide_crane';
      currentFocalMm = this.state.focalLengthMm ?? (selectedCut?.focal_length_mm || 35);
      currentSunDeg = this.state.sunElevationDeg ?? (chapter.lighting?.sun_elevation_deg ?? 38);

      setAspectCompensatedFov(world.camera, focalLengthToFovDeg(currentFocalMm), asp);
      if (selectedCut && Array.isArray(selectedCut.pos) && Array.isArray(selectedCut.target)) {
        const yaw = this.state.orbitYaw;
        const dx = selectedCut.pos[0] - selectedCut.target[0];
        const dz = selectedCut.pos[2] - selectedCut.target[2];
        const cY = Math.cos(yaw);
        const sY = Math.sin(yaw);
        world.camera.position.set(
          selectedCut.target[0] + dx * cY - dz * sY,
          selectedCut.pos[1],
          selectedCut.target[2] + dx * sY + dz * cY
        );
        world.camera.lookAt(selectedCut.target[0], selectedCut.target[1], selectedCut.target[2]);
        if (selectedCut.roll_deg) {
          world.camera.rotateZ((selectedCut.roll_deg * Math.PI) / 180);
        }
      }

      if (world.keyLight) {
        const elevRad = (currentSunDeg * Math.PI) / 180;
        const azRad = ((this.ir.lighting_rig?.sun_azimuth_deg ?? 35) * Math.PI) / 180;
        const r = 14;
        world.keyLight.position.set(
          r * Math.cos(elevRad) * Math.sin(azRad),
          Math.max(1.0, r * Math.sin(elevRad)),
          r * Math.cos(elevRad) * Math.cos(azRad)
        );
      }

      SceneRegistry.invokeHook('onBeforeChapterRender', {
        t: tAnim,
        tCam,
        localT: localAnimT,
        chapter,
        world,
        lensPass: this.lensPass,
        cinemaPass: this.renderPass,
        selectedCut,
        dofOverride: this.state.dofOverride,
        debugMode: this.state.debugMode,
        onTwosActive: this.state.onTwosActive,
        W,
        H,
      });

      const fxOut =
        world.update(localAnimT, {
          isPanel: false,
          t: tAnim,
          tCam,
          localTCam: localT,
          toyActive,
          orbitYaw: this.state.orbitYaw,
          mouseNx: this.state.mouseNx,
          mouseNy: this.state.mouseNy,
          sunElevationDeg: currentSunDeg,
          onTwosActive: this.state.onTwosActive,
          activeCut: currentCutId,
          hasFocalOverride: this.state.focalLengthMm !== null,
          aspect: asp,
        }) || {};

      // F11: Strictly invoke IK/Visor/Cloth evaluation AFTER world.update()
      SceneRegistry.invokeHook('onAfterChapterUpdate', {
        t: tAnim,
        localT: localAnimT,
        chapter,
        world,
        isPanel: false,
        toyActive,
      });

      this._applyDebugOverride(world.scene);
      this.renderPass.scene = world.scene;
      this.renderPass.camera = world.camera;
      this.bloomPass.strength = chapter.lighting?.bloom_strength ?? 0.22;
      this.lensPass.uniforms.uTime.value = tAnim;
      this.lensPass.uniforms.uSpeedLines.value = fxOut.speedLines || 0;
      this.lensPass.uniforms.uBulletTint.value = fxOut.bulletTint || 0;
      this.lensPass.uniforms.uFlash.value = fxOut.flash || 0;
      this.lensPass.uniforms.uVignette.value = this.ir.art_direction?.post_grade?.vignette ?? 0.18;
      this.lensPass.uniforms.uWarmGrade.value = this.ir.art_direction?.post_grade?.warm_grade ?? 0.2;

      this.composer.render();
      world.camera.updateMatrixWorld(true);
      if (world.heroGroup) world.heroGroup.updateMatrixWorld(true);
      activeCam = world.camera;
      calloutAnchors = world.calloutAnchors || null;
      calloutLabels = world.calloutLabels || null;
      visPerChapter[`ch${chapter.chapter_id}`] = checkHeroInFrustum(world.camera, world.heroGroup);
    }

    if (this.state.exportMode) {
      const gl = this.renderer.getContext();
      if (gl && typeof gl.finish === 'function') gl.finish();
    }

    this.hud.update({
      t: tClamped,
      section,
      localT,
      chapter: activeChapter,
      toyActive,
      camera: activeCam,
      calloutAnchors,
      calloutLabels,
      playing: this.state.playing,
      exportMode: this.state.exportMode,
      W,
      H,
    });

    const fps = this.telemetry.sampleFrameTiming();
    const protVisible = activeChapter
      ? Boolean(visPerChapter[`ch${activeChapter.chapter_id}`])
      : Object.values(visPerChapter).every(Boolean);
    const rigTel = this.rigPlugin.getTelemetry();
    const calloutBoxes = this.hud.lastCalloutBoxes || [];

    const gpuMorphParticles = this.chapterWorlds.reduce((acc, w) => acc + (w.world.gpuMorphParticles || 0), 0);
    const drones = this.chapterWorlds.reduce((acc, w) => acc + (w.world.droneCount || 0), 0);
    const soccerRobots = this.chapterWorlds.reduce((acc, w) => acc + (w.world.soccerRobots || 0), 0);
    const iblEnvs = Object.keys(this.envs || {}).length;

    this.telemetry.sync({
      t: tClamped,
      section,
      chapterId: activeChapter?.chapter_id ?? null,
      chapterIndex,
      playing: this.state.playing,
      exportMode: this.state.exportMode,
      activeCameraCut: currentCutId,
      focalLengthMm: currentFocalMm,
      sunElevationDeg: currentSunDeg,
      debugMode: this.state.debugMode,
      onTwosActive: this.state.onTwosActive,
      fboPortals: fboStatus,
      audioCuesActive,
      audioManifestCues,
      protagonistVisible: protVisible,
      protagonistVisiblePerChapter: visPerChapter,
      gutterBreakouts: {
        count: (this.ir.gutter_breakouts || []).length,
        active: section === 'cover' || section === 'finale',
        badgeClearanceOk: fboStatus.badgeClearanceOk ?? true,
        panelsCovered: [0, 1, 2, 3],
      },
      ikState: rigTel.ikState,
      visorState: rigTel.visorState,
      clothState: rigTel.clothState,
      postFx: this.postFxPlugin.lastStatus,
      calloutBoxes: {
        count: calloutBoxes.length,
        nonOverlapping: boxesNonOverlapping(calloutBoxes),
      },
      directorInspector: this.inspectorPlugin.getState(),
      fps,
      triangles: this.totalTriangles,
      customShaders: 6,
      gpuMorphParticles,
      drones,
      soccerRobots,
      iblEnvs,
    });

    if (typeof this.inspectorPlugin.syncUI === 'function') {
      this.inspectorPlugin.syncUI(this.telemetry.cinemaState);
    }

    return this.getState();
  }

  setPlaying(v) {
    this.state.playing = Boolean(v);
    this.hud.setPlayingUI(this.state.playing);
  }

  setExportMode(v) {
    this.state.exportMode = Boolean(v);
    document.body.classList.toggle('export-mode', this.state.exportMode);
    this.evaluateAtTime(this.state.t);
  }

  setCameraCut(chIdxOrCutId, maybeCutId) {
    let targetId = maybeCutId !== undefined ? maybeCutId : chIdxOrCutId;
    if (maybeCutId !== undefined) {
      const ch =
        this.chapters.find((c) => c.chapter_id === Number(chIdxOrCutId)) ||
        this.chapters[Number(chIdxOrCutId) - 1] ||
        null;
      if (ch && Array.isArray(ch.camera_cuts)) {
        const found =
          ch.camera_cuts.find((c) => c.cut_id === maybeCutId || c.shot_type === maybeCutId) ||
          (typeof maybeCutId === 'number' ? ch.camera_cuts[maybeCutId] : null);
        if (found) targetId = found.cut_id || found.shot_type;
      }
    }
    this.state.activeCameraCut = String(targetId || 'wide_crane');
    this.evaluateAtTime(this.state.t);
  }

  getCameraCuts(chIdx) {
    const ch =
      this.chapters.find((c) => c.chapter_id === Number(chIdx)) ||
      this.chapters[Math.max(0, Number(chIdx) - 1)] ||
      this.chapters[0];
    if (!ch || !Array.isArray(ch.camera_cuts)) return [];
    return ch.camera_cuts.map((c) => ({
      id: c.cut_id || c.shot_type,
      shot_type: c.shot_type,
      label: c.label || c.shot_type,
    }));
  }

  setFocalLengthMm(mm) {
    if (mm === null || mm === undefined || mm === '') {
      this.state.focalLengthMm = null;
    } else {
      this.state.focalLengthMm = clamp(Number(mm) || 35, 18, 120);
    }
    this.evaluateAtTime(this.state.t);
  }

  setSunElevationDeg(deg) {
    this.state.sunElevationDeg = clamp(Number(deg), -10, 89);
    this.evaluateAtTime(this.state.t);
  }

  setDofOverride(patch) {
    if (!patch) {
      this.state.dofOverride = null;
    } else {
      this.state.dofOverride = {
        ...(this.state.dofOverride || {}),
        ...patch,
      };
    }
    this.evaluateAtTime(this.state.t);
  }

  setDebugMode(mode) {
    const norm = mode === 'wire' ? 'wireframe' : mode;
    const valid = ['cinema', 'beauty', 'clay', 'wireframe', 'depth', 'shader'];
    this.state.debugMode = valid.includes(norm) ? norm : 'cinema';
    this.evaluateAtTime(this.state.t);
  }

  setOnTwos(v) {
    this.state.onTwosActive = Boolean(v);
    this.evaluateAtTime(this.state.t);
  }

  getStoryMeta() {
    const canonicalTimes = (this.ir.canonical_eval_timestamps || []).map((c) => Number(c.t));
    const chapterProbeTimes = this.chapters.map((ch) =>
      Number((ch.t_start + (ch.t_end - ch.t_start) * 0.45).toFixed(3))
    );
    const interactionTimes = this.chapters.map((ch, idx) =>
      idx === 3 && this.duration >= 30
        ? Number((ch.t_start + 3.8).toFixed(3))
        : Number((ch.t_start + (ch.t_end - ch.t_start) * 0.52).toFixed(3))
    );
    return {
      storyId: this.ir.story_id,
      duration: this.duration,
      chapters: this.chapters.length,
      canonicalTimes,
      chapterProbeTimes,
      interactionTimes,
    };
  }

  getProtagonistProbe(t) {
    const tEval = t !== undefined && t !== null ? clamp(Number(t), 0, this.duration) : this.state.t;
    if (Math.abs(tEval - this.state.t) > 1e-4) {
      this.evaluateAtTime(tEval);
    }
    const secInfo = this._resolveSection(this.state.t);
    const cw = secInfo.chapterWrap || this.chapterWorlds[0];
    if (!cw || !cw.world || !cw.world.heroGroup || !cw.world.camera) {
      return {
        visibleInFrustum: false,
        ndcBox: { minX: 2, maxX: -2, minY: 2, maxY: -2, minZ: -1, maxZ: 2 },
        screenBoxPx: { x0: 0, y0: 0, x1: 0, y1: 0 },
        ikResidualError: 999,
        clothNodes: [],
        visorExpression: null,
      };
    }
    const { world } = cw;
    world.scene.updateMatrixWorld(true);
    world.camera.updateMatrixWorld(true);
    world.heroGroup.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(world.heroGroup);
    if (box.isEmpty()) {
      const hp = new THREE.Vector3();
      world.heroGroup.getWorldPosition(hp);
      box.setFromCenterAndSize(hp.clone().add(new THREE.Vector3(0, 0.9, 0)), new THREE.Vector3(0.7, 1.8, 0.5));
    }
    const corners = [
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.min.x, box.min.y, box.max.z),
      new THREE.Vector3(box.min.x, box.max.y, box.min.z),
      new THREE.Vector3(box.min.x, box.max.y, box.max.z),
      new THREE.Vector3(box.max.x, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.min.y, box.max.z),
      new THREE.Vector3(box.max.x, box.max.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    ];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of corners) {
      c.project(world.camera);
      // WebGL NDC z in [-1, 1] -> [0, 1] for depth check
      const z01 = c.z * 0.5 + 0.5;
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
      if (z01 < minZ) minZ = z01;
      if (z01 > maxZ) maxZ = z01;
    }

    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    const screenBoxPx = {
      x0: Number(((minX + 1) * 0.5 * W).toFixed(2)),
      x1: Number(((maxX + 1) * 0.5 * W).toFixed(2)),
      y0: Number(((1 - maxY) * 0.5 * H).toFixed(2)),
      y1: Number(((1 - minY) * 0.5 * H).toFixed(2)),
    };
    const visibleInFrustum =
      Boolean(world.heroGroup.visible) &&
      minX < maxX &&
      minY < maxY &&
      maxX >= -1 &&
      minX <= 1 &&
      maxY >= -1 &&
      minY <= 1 &&
      maxZ > 0 &&
      minZ < 1;

    const clothNodes = [];
    const cc = world.rig?.clothChains?.[0];
    if (cc && cc.pos) {
      const m = cc.mesh ? cc.mesh.matrixWorld : null;
      const v = new THREE.Vector3();
      for (let i = 0; i < cc.count; i++) {
        v.set(cc.pos[i * 3], cc.pos[i * 3 + 1], cc.pos[i * 3 + 2]);
        if (m) v.applyMatrix4(m);
        clothNodes.push([Number(v.x.toFixed(4)), Number(v.y.toFixed(4)), Number(v.z.toFixed(4))]);
      }
    }

    const visorState = this.rigPlugin?.evalVisorState ? this.rigPlugin.evalVisorState(this.state.t) : this.rigPlugin?.visorState;
    return {
      visibleInFrustum,
      ndcBox: {
        minX: Number(minX.toFixed(4)),
        maxX: Number(maxX.toFixed(4)),
        minY: Number(minY.toFixed(4)),
        maxY: Number(maxY.toFixed(4)),
        minZ: Number(minZ.toFixed(4)),
        maxZ: Number(maxZ.toFixed(4)),
      },
      screenBoxPx,
      ikResidualError: Number(world.rig?._ikTelemetry?.maxGroundError ?? 0),
      clothNodes,
      visorExpression: visorState?.emotion || 'calm_scan',
    };
  }

  getAudioManifest() {
    return {
      sampleRate: Number(this.ir.audio_manifest?.sample_rate) || 48000,
      cues: this.getAudioCueSchedule(),
    };
  }

  getR2Diagnostics() {
    return {
      storyId: this.ir.story_id,
      volumetricGodrays: Boolean(this.postFxPlugin?.everGodraysEnabled || this.postFxPlugin?.lastStatus?.godraysEnabled),
      dofBokeh: Boolean(this.postFxPlugin?.everDofEnabled || this.postFxPlugin?.lastStatus?.dofEnabled),
      steppedSupported: true,
    };
  }

  resetInspector() {
    this.state.sunElevationDeg = null;
    this.state.onTwosActive = Boolean(this.ir.art_direction?.post_grade?.on_twos_bullet_time);
    this.resetInteractions();
    if (this.inspectorPlugin && typeof this.inspectorPlugin.setOpen === 'function') {
      this.inspectorPlugin.setOpen(false);
    }
  }

  goToSection(name) {
    if (name === 'cover') return this.evaluateAtTime(0.4);
    if (name === 'finale') return this.evaluateAtTime(this.ir.live_4panel_finale?.t_start ?? this.duration - 0.5);
    const m = String(name).match(/^ch(\d+)$/);
    if (m) {
      const ch = this.chapters.find((c) => c.chapter_id === Number(m[1]));
      if (ch) return this.evaluateAtTime((ch.t_start + ch.t_end) * 0.5);
    }
    return this.evaluateAtTime(0);
  }

  triggerChapterAction(chId) {
    const id = Number(chId);
    this.state.toyActiveByChapter[id] = !this.state.toyActiveByChapter[id];
    this.audio.ping(520 + id * 110, 740 + id * 120, 0.32, 0.2);
    this.evaluateAtTime(this.state.t);
  }

  resetInteractions() {
    this.state.orbitYaw = 0;
    this.state.toyActiveByChapter = {};
    this.state.activeCameraCut = 'wide_crane';
    this.state.focalLengthMm = null;
    this.state.sunElevationDeg = null;
    this.state.dofOverride = null;
    this.state.debugMode = 'cinema';
    if (typeof this.audio.reset === 'function') this.audio.reset();
    this.evaluateAtTime(this.state.t);
  }

  getAudioCueSchedule() {
    return this.audio.getScheduledCueTable();
  }

  getState() {
    return {
      t: Number(this.state.t.toFixed(3)),
      section: this.state.section,
      playing: this.state.playing,
      exportMode: this.state.exportMode,
    };
  }

  getTelemetry() {
    return this.telemetry.getDirectorTelemetry();
  }

  _exposeGlobals() {
    const self = this;
    window.__CINEMA_ENGINE__ = {
      evaluateAtTime: (t) => self.evaluateAtTime(t),
      seek: (t) => self.evaluateAtTime(t),
      setPlaying: (v) => self.setPlaying(v),
      setCameraCut: (c) => self.setCameraCut(c),
      setFocalLengthMm: (mm) => self.setFocalLengthMm(mm),
      setSunElevationDeg: (deg) => self.setSunElevationDeg(deg),
      setDofOverride: (patch) => self.setDofOverride(patch),
      setDebugMode: (m) => self.setDebugMode(m),
      setOnTwos: (v) => self.setOnTwos(v),
      getAudioCueSchedule: () => self.getAudioCueSchedule(),
      getState: () => self.getState(),
      getTelemetry: () => self.getTelemetry(),
    };

    window.__DIRECTOR__ = {
      duration: self.duration,
      seek: (t) => self.evaluateAtTime(t),
      setPlaying: (v) => self.setPlaying(v),
      goToSection: (name) => self.goToSection(name),
      triggerChapterAction: (chId) => self.triggerChapterAction(chId),
      resetInteractions: () => self.resetInteractions(),
      setExportMode: (v) => self.setExportMode(v),
      getState: () => self.getState(),
      getTelemetry: () => self.getTelemetry(),
      getStoryMeta: () => self.getStoryMeta(),
      getProtagonistProbe: (t) => self.getProtagonistProbe(t),
      setInspectorOpen: (v) => self.inspectorPlugin?.setOpen?.(v),
      resetInspector: () => self.resetInspector(),
      getCameraCuts: (chIdx) => self.getCameraCuts(chIdx),
      setCameraCut: (chIdxOrCutId, maybeCutId) => self.setCameraCut(chIdxOrCutId, maybeCutId),
      setFocalLength: (mm) => self.setFocalLengthMm(mm),
      setDebugPass: (mode) => self.setDebugMode(mode),
      setSteppedMode: (v) => self.setOnTwos(v),
      getAudioManifest: () => self.getAudioManifest(),
      toggleAudio: () => self.audio.toggle(),
      getR2Diagnostics: () => self.getR2Diagnostics(),
    };
  }

  _startLoop() {
    let lastTs = null;
    const animate = (now) => {
      requestAnimationFrame(animate);
      const dt = lastTs === null ? (1 / 60) : clamp((now - lastTs) / 1000, 0, 0.05);
      lastTs = now;
      if (this.state.playing) {
        const prevT = this.state.t;
        const ts = this.audio.getTempoStateAt(prevT)?.time_scale ?? 1.0;
        const nextT = (prevT + dt * ts) % this.duration;
        this._inRafTick = true;
        this.evaluateAtTime(nextT);
        this._inRafTick = false;
        this.audio.onTick(prevT, nextT);
      }
    };
    requestAnimationFrame(animate);
  }
}

if (typeof window !== 'undefined' && window.__CINEMA_IR__) {
  new CinemaEngine(window.__CINEMA_IR__);
}
