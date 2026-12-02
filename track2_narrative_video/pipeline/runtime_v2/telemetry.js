export class TelemetryManager {
  constructor(ir) {
    this.ir = ir;
    this._fpsSamples = [];
    this._lastFpsTs = performance.now();
    this._currentFps = 0;

    this.videoState = {
      story_id: ir.story_id,
      t: 0,
      duration: ir.duration_sec,
      section: 'cover',
      playing: true,
      exportMode: false,
    };

    this.cinemaState = {
      story_id: ir.story_id,
      art_direction: ir.art_direction?.preset_id || 'solar_futurism',
      t: 0,
      duration: ir.duration_sec,
      section: 'cover',
      chapter: null,
      chapterIndex: 0,
      chapterCount: (ir.chapters || []).length,
      playing: true,
      exportMode: false,
      activeCameraCut: 'wide_crane',
      focalLengthMm: 35,
      sunElevationDeg: ir.lighting_rig?.default_sun_elevation_deg ?? 38,
      debugMode: 'cinema',
      onTwosActive: Boolean(ir.art_direction?.post_grade?.on_twos_bullet_time),
      fboPortals: { active: false, count: 4, scissorBypass: false, roundRobinLag: false },
      audioCuesActive: [],
      audioManifestCues: 0,
      protagonistVisible: true,
      protagonistVisiblePerChapter: {},
      gutterBreakouts: {
        count: (ir.gutter_breakouts || []).length,
        active: false,
        badgeClearanceOk: true,
        panelsCovered: [0, 1, 2, 3],
      },
      ikState: {
        enabled: true,
        footPlantL: 1.0,
        footPlantR: 1.0,
        handLockL: 0.0,
        handLockR: 0.0,
        maxGroundError: 0.0,
      },
      visorState: {
        emotion: 'calm_scan',
        pattern: 'bar',
        colorHex: ir.protagonist_rig?.materials?.visor_hex || '#26eeff',
        blinkHz: 0.5,
      },
      clothState: {
        chainCount: (ir.protagonist_rig?.cloth_chains || []).length,
        particleCount: 0,
        seekWindowSec: 0.75,
        deterministic: true,
      },
      postFx: {
        godraysEnabled: Boolean(ir.lighting_rig?.volumetric_godrays?.enabled),
        dofEnabled: false,
        focusDist: 4.5,
        fStop: 5.6,
        inkEdgeStrength: ir.art_direction?.post_grade?.ink_edge_strength ?? 0.4,
        halftoneStrength: ir.art_direction?.post_grade?.halftone_strength ?? 0.12,
      },
      calloutBoxes: { count: 0, nonOverlapping: true },
      directorInspector: { open: false },
      fps: 0,
      triangles: 0,
      customShaders: 6,
    };

    window.__VIDEO_STATE__ = this.videoState;
    window.__CINEMA_STATE__ = this.cinemaState;
  }

  sampleFrameTiming() {
    const now = performance.now();
    const dt = now - this._lastFpsTs;
    this._lastFpsTs = now;
    if (dt > 0 && dt < 1000) {
      this._fpsSamples.push(1000 / dt);
      if (this._fpsSamples.length > 30) this._fpsSamples.shift();
      const sum = this._fpsSamples.reduce((a, b) => a + b, 0);
      this._currentFps = Number((sum / this._fpsSamples.length).toFixed(1));
    }
    return this._currentFps;
  }

  sync(snap) {
    Object.assign(this.videoState, {
      story_id: this.ir.story_id,
      t: Number((snap.t || 0).toFixed(3)),
      duration: this.ir.duration_sec,
      section: snap.section,
      playing: Boolean(snap.playing),
      exportMode: Boolean(snap.exportMode),
    });

    Object.assign(this.cinemaState, {
      story_id: this.ir.story_id,
      art_direction: this.ir.art_direction?.preset_id || 'solar_futurism',
      t: Number((snap.t || 0).toFixed(3)),
      duration: this.ir.duration_sec,
      section: snap.section,
      chapter: snap.chapterId ?? null,
      chapterIndex: snap.chapterIndex ?? 0,
      chapterCount: (this.ir.chapters || []).length,
      playing: Boolean(snap.playing),
      exportMode: Boolean(snap.exportMode),
      activeCameraCut: snap.activeCameraCut || 'wide_crane',
      focalLengthMm: snap.focalLengthMm ?? 35,
      sunElevationDeg: snap.sunElevationDeg ?? 38,
      debugMode: snap.debugMode || 'cinema',
      onTwosActive: Boolean(snap.onTwosActive),
      fboPortals: snap.fboPortals || this.cinemaState.fboPortals,
      audioCuesActive: snap.audioCuesActive || [],
      audioManifestCues: snap.audioManifestCues ?? 0,
      protagonistVisible: Boolean(snap.protagonistVisible),
      protagonistVisiblePerChapter: snap.protagonistVisiblePerChapter || {},
      gutterBreakouts: snap.gutterBreakouts || this.cinemaState.gutterBreakouts,
      ikState: snap.ikState || this.cinemaState.ikState,
      visorState: snap.visorState || this.cinemaState.visorState,
      clothState: snap.clothState || this.cinemaState.clothState,
      postFx: snap.postFx || this.cinemaState.postFx,
      calloutBoxes: snap.calloutBoxes || this.cinemaState.calloutBoxes,
      directorInspector: snap.directorInspector || this.cinemaState.directorInspector,
      fps: this._currentFps || snap.fps || 0,
      triangles: snap.triangles ?? 0,
      customShaders: snap.customShaders ?? 6,
      gpuMorphParticles: snap.gpuMorphParticles ?? 0,
      drones: snap.drones ?? 0,
      soccerRobots: snap.soccerRobots ?? 0,
      iblEnvs: snap.iblEnvs ?? 0,
    });
  }

  getDirectorTelemetry() {
    return {
      triangles: this.cinemaState.triangles,
      duration: this.ir.duration_sec,
      chapters: (this.ir.chapters || []).length,
      simultaneousViewports: 4,
      customShaders: this.cinemaState.customShaders,
      gpuMorphParticles: this.cinemaState.gpuMorphParticles ?? 0,
      drones: this.cinemaState.drones ?? 0,
      soccerRobots: this.cinemaState.soccerRobots ?? 0,
      iblEnvs: this.cinemaState.iblEnvs ?? 0,
      storyId: this.ir.story_id,
      artDirection: this.cinemaState.art_direction,
      fps: this.cinemaState.fps,
      fboPortals: this.cinemaState.fboPortals,
      protagonistVisible: this.cinemaState.protagonistVisible,
      protagonistVisiblePerChapter: this.cinemaState.protagonistVisiblePerChapter,
      gutterBreakouts: this.cinemaState.gutterBreakouts,
      ikState: this.cinemaState.ikState,
      visorState: this.cinemaState.visorState,
      clothState: this.cinemaState.clothState,
      postFx: this.cinemaState.postFx,
      calloutBoxes: this.cinemaState.calloutBoxes,
      audioCuesActive: this.cinemaState.audioCuesActive,
      audioManifestCues: this.cinemaState.audioManifestCues,
      directorInspector: this.cinemaState.directorInspector,
      activeCameraCut: this.cinemaState.activeCameraCut,
      focalLengthMm: this.cinemaState.focalLengthMm,
      sunElevationDeg: this.cinemaState.sunElevationDeg,
      debugMode: this.cinemaState.debugMode,
      onTwosActive: this.cinemaState.onTwosActive,
    };
  }
}
