import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/Pass.js';

export const HdrSanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    float cleanChan(float x){ return (x >= 0.0 && x < 65000.0) ? min(x, 6.5) : (x >= 65000.0 ? 6.5 : 0.0); }
    void main(){ vec4 t = texture2D(tDiffuse, vUv); gl_FragColor = vec4(cleanChan(t.r), cleanChan(t.g), cleanChan(t.b), 1.0); }
  `,
};

const GodrayShader = {
  uniforms: {
    tScene: { value: null },
    tDepth: { value: null },
    uSunScreenPos: { value: new THREE.Vector2(0.62, 0.72) },
    uSunColor: { value: new THREE.Color('#fff0c2') },
    uDensity: { value: 0.72 },
    uDecay: { value: 0.94 },
    uWeight: { value: 0.32 },
    uExposure: { value: 0.45 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tScene;
    uniform sampler2D tDepth;
    uniform vec2 uSunScreenPos;
    uniform vec3 uSunColor;
    uniform float uDensity;
    uniform float uDecay;
    uniform float uWeight;
    uniform float uExposure;
    varying vec2 vUv;

    void main() {
      vec2 texCoord = vUv;
      vec2 deltaTexCoord = (texCoord - uSunScreenPos) * (uDensity / 10.0);
      float illuminationDecay = 1.0;
      vec3 accum = vec3(0.0);

      for (int i = 0; i < 10; i++) {
        texCoord -= deltaTexCoord;
        vec2 sc = clamp(texCoord, 0.001, 0.999);
        float d = texture2D(tDepth, sc).r;
        float isSky = smoothstep(0.955, 0.998, d);
        vec3 sCol = texture2D(tScene, sc).rgb;
        float lum = dot(sCol, vec3(0.299, 0.587, 0.114));
        vec3 sampleLight = mix(sCol * 0.15, sCol * 0.85 + uSunColor * 0.35, isSky) * smoothstep(0.25, 1.2, lum + isSky * 0.6);
        accum += sampleLight * illuminationDecay * (uWeight * 1.32);
        illuminationDecay *= uDecay;
      }

      float distToSun = length((vUv - uSunScreenPos) * vec2(1.777, 1.0));
      float sunFade = smoothstep(1.35, 0.08, distToSun);
      gl_FragColor = vec4(accum * uExposure * sunFade, 1.0);
    }
  `,
};

const SceneCompositeShader = {
  uniforms: {
    tScene: { value: null },
    tDepth: { value: null },
    tGodray: { value: null },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uNear: { value: 0.1 },
    uFar: { value: 160.0 },
    uGodraysEnabled: { value: 1.0 },
    uDofEnabled: { value: 0.0 },
    uFocusDist: { value: 4.5 },
    uFStop: { value: 2.8 },
    uDepthDebug: { value: 0.0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tScene;
    uniform sampler2D tDepth;
    uniform sampler2D tGodray;
    uniform vec2 uResolution;
    uniform float uNear;
    uniform float uFar;
    uniform float uGodraysEnabled;
    uniform float uDofEnabled;
    uniform float uFocusDist;
    uniform float uFStop;
    uniform float uDepthDebug;
    varying vec2 vUv;

    float linearizeDepth(float rawD) {
      float zNdc = rawD * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / max(1e-4, uFar + uNear - zNdc * (uFar - uNear));
    }

    void main() {
      float rawD = texture2D(tDepth, vUv).r;
      float viewZ = linearizeDepth(rawD);

      if (uDepthDebug > 0.5) {
        float vis = 1.0 - clamp((viewZ - 1.2) / 14.0, 0.0, 1.0);
        float contour = 0.88 + 0.12 * cos(viewZ * 4.5);
        vec3 depthCol = vec3(pow(vis, 1.25)) * contour;
        gl_FragColor = vec4(depthCol, 1.0);
        return;
      }

      vec3 col = texture2D(tScene, vUv).rgb;

      if (uDofEnabled > 0.5) {
        float aperture = 4.2 / max(1.0, uFStop);
        float coc = clamp(abs(viewZ - uFocusDist) / max(0.8, uFocusDist) * aperture, 0.0, 1.0);
        if (coc > 0.02) {
          vec2 texel = 1.0 / max(vec2(1.0), uResolution);
          float maxRad = coc * 8.5;
          vec3 acc = col;
          float wSum = 1.0;
          const float GOLDEN_ANGLE = 2.39996323;
          for (int i = 0; i < 8; i++) {
            float fi = float(i);
            float r = sqrt((fi + 0.5) / 8.0) * maxRad;
            float a = fi * GOLDEN_ANGLE;
            vec2 tapUv = clamp(vUv + vec2(cos(a), sin(a)) * texel * r, 0.001, 0.999);
            float tapZ = linearizeDepth(texture2D(tDepth, tapUv).r);
            float tapCoc = clamp(abs(tapZ - uFocusDist) / max(0.8, uFocusDist) * aperture, 0.0, 1.0);
            float w = mix(0.25, 1.0, smoothstep(0.0, 0.35, tapCoc + coc * 0.5));
            acc += texture2D(tScene, tapUv).rgb * w;
            wSum += w;
          }
          col = acc / max(1.0, wSum);
        }
      }

      if (uGodraysEnabled > 0.5) {
        col += texture2D(tGodray, vUv).rgb;
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class CinemaScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.isPortalStage = false;

    const w = Math.max(1, window.innerWidth || 1280);
    const h = Math.max(1, window.innerHeight || 720);

    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
    this.sceneRT.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.sceneRT.depthTexture.format = THREE.DepthFormat;

    this.godrayRT = new THREE.WebGLRenderTarget(Math.max(64, w >> 2), Math.max(64, h >> 2), {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });

    this.godrayMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(GodrayShader.uniforms),
      vertexShader: GodrayShader.vertexShader,
      fragmentShader: GodrayShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.godrayQuad = new FullScreenQuad(this.godrayMat);

    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SceneCompositeShader.uniforms),
      vertexShader: SceneCompositeShader.vertexShader,
      fragmentShader: SceneCompositeShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.compositeQuad = new FullScreenQuad(this.compositeMat);
  }

  setPortalStageMode(flag) {
    this.isPortalStage = Boolean(flag);
  }

  setGodrays(cfg = {}, sunScreenPos = null, sunColor = null) {
    const u = this.godrayMat.uniforms;
    const cu = this.compositeMat.uniforms;
    const enabled = Boolean(cfg.enabled) && !this.isPortalStage;
    cu.uGodraysEnabled.value = enabled ? 1.0 : 0.0;
    if (sunScreenPos) u.uSunScreenPos.value.copy(sunScreenPos);
    if (sunColor) u.uSunColor.value.copy(sunColor);
    if (cfg.density !== undefined) u.uDensity.value = cfg.density;
    if (cfg.decay !== undefined) u.uDecay.value = cfg.decay;
    if (cfg.weight !== undefined) u.uWeight.value = cfg.weight;
    if (cfg.exposure !== undefined) u.uExposure.value = cfg.exposure;
  }

  setDof(dof = {}) {
    const cu = this.compositeMat.uniforms;
    cu.uDofEnabled.value = dof.enabled && !this.isPortalStage ? 1.0 : 0.0;
    cu.uFocusDist.value = Number(dof.focus_dist ?? 4.5);
    cu.uFStop.value = Number(dof.f_stop ?? 4.0);
  }

  setDepthDebug(flag) {
    this.compositeMat.uniforms.uDepthDebug.value = flag ? 1.0 : 0.0;
  }

  setSize(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.sceneRT.setSize(w, h);
    this.godrayRT.setSize(Math.max(64, w >> 2), Math.max(64, h >> 2));
    this.compositeMat.uniforms.uResolution.value.set(w, h);
  }

  render(renderer, writeBuffer, readBuffer) {
    if (!this.scene || !this.camera) return;

    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    const cu = this.compositeMat.uniforms;
    const isDepth = cu.uDepthDebug.value > 0.5;
    const isGodrays = cu.uGodraysEnabled.value > 0.5 && !isDepth;
    const isDof = cu.uDofEnabled.value > 0.5 && !isDepth;

    // Fast bypass when neither depth debug nor godrays nor DoF need sceneRT composite
    if ((this.isPortalStage && !isDepth) || (!isDepth && !isGodrays && !isDof)) {
      renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
      renderer.clear(true, true, true);
      renderer.render(this.scene, this.camera);
      renderer.autoClear = oldAutoClear;
      return;
    }

    // 1. Render chapter 3D scene + DepthTexture into sceneRT
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear(true, true, true);
    renderer.render(this.scene, this.camera);

    cu.uNear.value = this.camera.near || 0.1;
    cu.uFar.value = this.camera.far || 160.0;
    cu.tScene.value = this.sceneRT.texture;
    cu.tDepth.value = this.sceneRT.depthTexture;

    // 2. Half-res 14-tap Volumetric Godrays
    if (isGodrays) {
      this.godrayMat.uniforms.tScene.value = this.sceneRT.texture;
      this.godrayMat.uniforms.tDepth.value = this.sceneRT.depthTexture;
      renderer.setRenderTarget(this.godrayRT);
      renderer.clear(true, false, false);
      this.godrayQuad.render(renderer);
      cu.tGodray.value = this.godrayRT.texture;
    }

    // 3. Composite DoF Bokeh + Volumetric Godrays (or Depth Debug) into readBuffer
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clear(true, false, false);
    this.compositeQuad.render(renderer);

    renderer.autoClear = oldAutoClear;
  }

  dispose() {
    this.sceneRT.dispose();
    this.godrayRT.dispose();
    this.godrayMat.dispose();
    this.compositeMat.dispose();
    this.godrayQuad.dispose();
    this.compositeQuad.dispose();
  }
}

export const CinemaLensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uTime: { value: 0 },
    uSpeedLines: { value: 0 },
    uBulletTint: { value: 0 },
    uFlash: { value: 0 },
    uVignette: { value: 0.18 },
    uWarmGrade: { value: 0.15 },
    uGrain: { value: 0.008 },
    uCaStrength: { value: 0.0007 },
    uInkEdgeStrength: { value: 0.40 },
    uHalftoneStrength: { value: 0.12 },
    uOnTwos: { value: 0.0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime; uniform float uSpeedLines; uniform float uBulletTint;
    uniform float uFlash; uniform float uVignette; uniform float uWarmGrade;
    uniform float uGrain; uniform float uCaStrength;
    uniform float uInkEdgeStrength; uniform float uHalftoneStrength; uniform float uOnTwos;
    varying vec2 vUv;

    float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
    float hash12(vec2 p){
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main(){
      vec2 d = vUv - 0.5;
      float r = length(d);
      float tQuant = uOnTwos > 0.5 ? floor(uTime * 12.0) / 12.0 : uTime;
      float effSpeed = max(uSpeedLines, uOnTwos > 0.5 ? 0.24 : 0.0);
      float ca = (uCaStrength + effSpeed * 0.0028 + uBulletTint * 0.004 + uOnTwos * 0.0012) * smoothstep(0.15, 0.78, r);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (ca > 0.0012) {
        vec2 off = d * ca;
        col.r = texture2D(tDiffuse, clamp(vUv + off, 0.001, 0.999)).r;
        col.b = texture2D(tDiffuse, clamp(vUv - off, 0.001, 0.999)).b;
      }

      // Subtle Comic Ink-Outline Edge Detection
      if (uInkEdgeStrength > 0.01) {
        vec2 px = 1.0 / max(vec2(1.0), uResolution);
        float lC = dot(col, vec3(0.299, 0.587, 0.114));
        float lR = dot(texture2D(tDiffuse, clamp(vUv + vec2(px.x, 0.0), 0.001, 0.999)).rgb, vec3(0.299, 0.587, 0.114));
        float lU = dot(texture2D(tDiffuse, clamp(vUv + vec2(0.0, px.y), 0.001, 0.999)).rgb, vec3(0.299, 0.587, 0.114));
        float edge = smoothstep(0.10, 0.36, abs(lC - lR) + abs(lC - lU));
        col = mix(col, vec3(0.067, 0.094, 0.153), edge * clamp(uInkEdgeStrength * 0.55, 0.0, 0.48));
      }

      float luma = dot(col, vec3(0.299, 0.587, 0.114));

      // Subtle Ben-Day Halftone Print Texture in Midtones/Shadows
      if (uHalftoneStrength > 0.01) {
        vec2 scPx = vUv * uResolution;
        float c45 = 0.70710678;
        vec2 rotPx = vec2(scPx.x * c45 - scPx.y * c45, scPx.x * c45 + scPx.y * c45) / 6.0;
        float dotDist = length(fract(rotPx) - 0.5);
        float dotMask = smoothstep(0.42, 0.24, dotDist);
        float toneMask = smoothstep(0.55, 0.14, luma);
        col *= 1.0 - dotMask * toneMask * clamp(uHalftoneStrength * 0.28, 0.0, 0.16);
      }

      col += mix(vec3(-0.005, 0.002, 0.010), vec3(0.012, 0.006, -0.005), smoothstep(0.22, 0.82, luma)) * (0.65 + uWarmGrade * 0.55);

      if (effSpeed > 0.01) {
        float ang = atan(d.y, d.x);
        float rayId = floor((ang + 3.14159) * 38.0);
        float h = hash11(rayId + floor(tQuant * 16.0) * 0.37);
        float ray = smoothstep(0.68, 0.96, h) * smoothstep(0.26, 0.65, r);
        vec3 lineCol = mix(vec3(1.0, 0.96, 0.88), vec3(0.32, 0.94, 1.0), max(uBulletTint, uOnTwos * 0.45));
        col = mix(col, lineCol, ray * effSpeed * 0.60);
      }

      float vig = smoothstep(0.95, 0.28, r);
      col *= mix(1.0 - (uVignette + uBulletTint * 0.2), 1.02, vig);
      col = mix(col, vec3(0.99, 0.93, 0.80), clamp(uFlash, 0.0, 0.64));
      float grain = (hash12(floor(vUv * vec2(640.0, 360.0)) + floor(tQuant * 24.0) * 0.17) - 0.5) * uGrain;
      col += grain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFxPlugin {
  constructor() {
    this.name = 'post_fx';
    this.grade = {};
    this.godrayCfg = {};
    this._sunView = new THREE.Vector3();
    this._sunProj = new THREE.Vector3();
    this._sunUv = new THREE.Vector2(0.62, 0.72);
    this._sunColor = new THREE.Color('#fff2cf');
    this.everGodraysEnabled = false;
    this.everDofEnabled = false;
    this.lastStatus = {
      godraysEnabled: false,
      dofEnabled: false,
      focusDist: 4.5,
      fStop: 5.6,
      inkEdgeStrength: 0.4,
      halftoneStrength: 0.12,
    };
  }

  onInit({ ir }) {
    this.grade = ir.art_direction?.post_grade || {};
    this.godrayCfg = ir.lighting_rig?.volumetric_godrays || { enabled: false };
    this.lastStatus.inkEdgeStrength = this.grade.ink_edge_strength ?? 0.4;
    this.lastStatus.halftoneStrength = this.grade.halftone_strength ?? 0.12;
  }

  syncCoverOrFinale() {
    this.lastStatus = {
      godraysEnabled: false,
      dofEnabled: false,
      focusDist: this.lastStatus.focusDist ?? 4.5,
      fStop: this.lastStatus.fStop ?? 5.6,
      inkEdgeStrength: (this.grade.ink_edge_strength ?? 0.4) * 0.45,
      halftoneStrength: this.grade.halftone_strength ?? 0.12,
    };
  }

  onBeforeChapterRender({
    lensPass,
    cinemaPass,
    world,
    selectedCut,
    dofOverride,
    debugMode,
    t,
    onTwosActive,
    W,
    H,
  }) {
    if (lensPass) {
      lensPass.uniforms.uTime.value = t;
      lensPass.uniforms.uResolution.value.set(W || window.innerWidth || 1920, H || window.innerHeight || 1080);
      lensPass.uniforms.uGrain.value = this.grade.grain ?? 0.008;
      lensPass.uniforms.uCaStrength.value = this.grade.chromatic_aberration ?? 0.0007;
      lensPass.uniforms.uInkEdgeStrength.value = this.grade.ink_edge_strength ?? 0.4;
      lensPass.uniforms.uHalftoneStrength.value = this.grade.halftone_strength ?? 0.12;
      lensPass.uniforms.uOnTwos.value = onTwosActive ? 1.0 : 0.0;
    }

    if (cinemaPass && world?.camera) {
      cinemaPass.setPortalStageMode(false);
      const isDepth = debugMode === 'depth' || debugMode === 'shader';
      cinemaPass.setDepthDebug(isDepth);

      let sunInFront = true;
      if (world.keyLight) {
        world.camera.updateMatrixWorld(true);
        this._sunView.copy(world.keyLight.position).applyMatrix4(world.camera.matrixWorldInverse);
        const forwardness = Math.max(0.0, Math.min(1.0, -this._sunView.z / 2.5));
        sunInFront = forwardness > 0.01;
        if (sunInFront) {
          this._sunProj.copy(world.keyLight.position).project(world.camera);
          this._sunUv.set(
            Math.max(-0.5, Math.min(1.5, this._sunProj.x * 0.5 + 0.5)),
            Math.max(-0.5, Math.min(1.5, this._sunProj.y * 0.5 + 0.5))
          );
          this._sunColor.copy(world.keyLight.color || '#fff2cf');
          cinemaPass.setGodrays(
            { ...this.godrayCfg, exposure: (this.godrayCfg.exposure ?? 0.45) * forwardness },
            this._sunUv,
            this._sunColor
          );
        } else {
          cinemaPass.setGodrays({ ...this.godrayCfg, enabled: false }, this._sunUv, this._sunColor);
        }
      } else {
        cinemaPass.setGodrays(this.godrayCfg, this._sunUv, this._sunColor);
      }

      const cutDof = selectedCut?.dof || { enabled: false, focus_dist: 5.0, f_stop: 5.6 };
      const effDof = dofOverride
        ? {
            enabled: dofOverride.enabled !== undefined ? dofOverride.enabled : cutDof.enabled,
            focus_dist: dofOverride.focus_dist !== undefined ? dofOverride.focus_dist : cutDof.focus_dist,
            f_stop: dofOverride.f_stop !== undefined ? dofOverride.f_stop : cutDof.f_stop,
          }
        : cutDof;
      cinemaPass.setDof(effDof);

      this.lastStatus = {
        godraysEnabled: Boolean(this.godrayCfg.enabled) && !isDepth && sunInFront,
        dofEnabled: Boolean(effDof.enabled) && !isDepth,
        focusDist: Number(effDof.focus_dist ?? 5.0),
        fStop: Number(effDof.f_stop ?? 5.6),
        inkEdgeStrength: this.grade.ink_edge_strength ?? 0.4,
        halftoneStrength: this.grade.halftone_strength ?? 0.12,
      };
      if (this.lastStatus.godraysEnabled) this.everGodraysEnabled = true;
      if (this.lastStatus.dofEnabled) this.everDofEnabled = true;
    }
  }
}
