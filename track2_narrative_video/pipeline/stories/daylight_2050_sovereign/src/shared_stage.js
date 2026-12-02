import * as THREE from 'three';
import { clamp, lerp, mulberry32, setAspectCompensatedFov, smoothstep } from '../../../runtime_v2/scene_registry.js';
import { createProtagonistRig } from '../../../runtime_v2/plugins/rig_ik_cloth.js';

let _sharedTexCache = null;

export function getSharedTextures() {
  if (_sharedTexCache) return _sharedTexCache;

  // 1. Tadao Ando Board-Formed Concrete PBR
  const cConc = document.createElement('canvas');
  cConc.width = 512;
  cConc.height = 512;
  const bConc = document.createElement('canvas');
  bConc.width = 512;
  bConc.height = 512;
  const gC = cConc.getContext('2d');
  const bgC = bConc.getContext('2d');
  const rngC = mulberry32(4001);
  gC.fillStyle = '#ddd7cc';
  gC.fillRect(0, 0, 512, 512);
  bgC.fillStyle = '#808080';
  bgC.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 650; i++) {
    const x = rngC() * 512;
    const y = rngC() * 512;
    const r = 6 + rngC() * 22;
    const v = Math.floor(205 + (rngC() - 0.5) * 26);
    gC.fillStyle = `rgba(${v},${v - 3},${v - 9},0.06)`;
    gC.beginPath();
    gC.arc(x, y, r, 0, Math.PI * 2);
    gC.fill();
    const bv = Math.floor(128 + (rngC() - 0.5) * 44);
    bgC.fillStyle = `rgba(${bv},${bv},${bv},0.09)`;
    bgC.beginPath();
    bgC.arc(x, y, r * 0.6, 0, Math.PI * 2);
    bgC.fill();
  }
  gC.strokeStyle = 'rgba(68, 64, 58, 0.72)';
  gC.lineWidth = 2.6;
  bgC.strokeStyle = 'rgba(42, 42, 42, 0.72)';
  bgC.lineWidth = 2.5;
  for (let y = 0; y < 512; y += 128) {
    gC.beginPath();
    gC.moveTo(0, y);
    gC.lineTo(512, y);
    gC.stroke();
    bgC.beginPath();
    bgC.moveTo(0, y);
    bgC.lineTo(512, y);
    bgC.stroke();
    for (let x = 0; x < 512; x += 256) {
      gC.beginPath();
      gC.moveTo(x, y);
      gC.lineTo(x, y + 128);
      gC.stroke();
      bgC.beginPath();
      bgC.moveTo(x, y);
      bgC.lineTo(x, y + 128);
      bgC.stroke();
      for (const tx of [x + 44, x + 128, x + 212]) {
        for (const ty of [y + 34, y + 94]) {
          gC.fillStyle = 'rgba(92, 86, 78, 0.55)';
          gC.beginPath();
          gC.arc(tx, ty, 4.2, 0, Math.PI * 2);
          gC.fill();
          gC.fillStyle = 'rgba(245, 240, 232, 0.45)';
          gC.beginPath();
          gC.arc(tx - 1, ty - 1, 2.0, 0, Math.PI * 2);
          gC.fill();
          bgC.fillStyle = '#262626';
          bgC.beginPath();
          bgC.arc(tx, ty, 4.8, 0, Math.PI * 2);
          bgC.fill();
        }
      }
    }
  }
  const concreteMap = new THREE.CanvasTexture(cConc);
  concreteMap.wrapS = concreteMap.wrapT = THREE.RepeatWrapping;
  concreteMap.repeat.set(3, 2);
  concreteMap.colorSpace = THREE.SRGBColorSpace;
  const concreteBump = new THREE.CanvasTexture(bConc);
  concreteBump.wrapS = concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.repeat.set(3, 2);

  // 2. Honed Oak Floor PBR
  const cOak = document.createElement('canvas');
  cOak.width = 512;
  cOak.height = 512;
  const bOak = document.createElement('canvas');
  bOak.width = 512;
  bOak.height = 512;
  const gO = cOak.getContext('2d');
  const bgO = bOak.getContext('2d');
  const rngO = mulberry32(4002);
  gO.fillStyle = '#c89660';
  gO.fillRect(0, 0, 512, 512);
  bgO.fillStyle = '#808080';
  bgO.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    const sh = Math.floor((rngO() - 0.5) * 26);
    gO.fillStyle = `rgb(${202 + sh},${152 + Math.floor(sh * 0.78)},${102 + Math.floor(sh * 0.56)})`;
    gO.fillRect(0, y, 512, 30);
    bgO.fillStyle = `rgb(${132 + Math.floor(sh * 0.5)},${132 + Math.floor(sh * 0.5)},${132 + Math.floor(sh * 0.5)})`;
    bgO.fillRect(0, y, 512, 30);
    for (let k = 0; k < 14; k++) {
      const gy = y + rngO() * 28;
      gO.fillStyle = `rgba(116, 72, 34, ${0.06 + rngO() * 0.08})`;
      gO.fillRect(0, gy, 512, 1.2);
      bgO.fillStyle = 'rgba(102,102,102,0.18)';
      bgO.fillRect(0, gy, 512, 1.2);
    }
    gO.fillStyle = 'rgba(52, 30, 14, 0.56)';
    gO.fillRect(0, y + 30, 512, 2);
    bgO.fillStyle = '#303030';
    bgO.fillRect(0, y + 30, 512, 2);
    const jx = Math.floor(rngO() * 512);
    gO.fillStyle = 'rgba(72, 44, 20, 0.32)';
    gO.fillRect(jx, y, 2, 32);
    bgO.fillStyle = '#363636';
    bgO.fillRect(jx, y, 2, 32);
  }
  const oakMap = new THREE.CanvasTexture(cOak);
  oakMap.wrapS = oakMap.wrapT = THREE.RepeatWrapping;
  oakMap.repeat.set(4, 4);
  oakMap.colorSpace = THREE.SRGBColorSpace;
  const oakBump = new THREE.CanvasTexture(bOak);
  oakBump.wrapS = oakBump.wrapT = THREE.RepeatWrapping;
  oakBump.repeat.set(4, 4);

  // 3. Linen PBR
  const cLin = document.createElement('canvas');
  cLin.width = 256;
  cLin.height = 256;
  const bLin = document.createElement('canvas');
  bLin.width = 256;
  bLin.height = 256;
  const gL = cLin.getContext('2d');
  const bgL = bLin.getContext('2d');
  gL.fillStyle = '#f3ede2';
  gL.fillRect(0, 0, 256, 256);
  bgL.fillStyle = '#808080';
  bgL.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 3) {
    gL.fillStyle = 'rgba(165, 148, 126, 0.09)';
    gL.fillRect(0, i, 256, 1);
    gL.fillRect(i, 0, 1, 256);
    bgL.fillStyle = 'rgba(155, 155, 155, 0.32)';
    bgL.fillRect(0, i, 256, 1);
    bgL.fillStyle = 'rgba(98, 98, 98, 0.28)';
    bgL.fillRect(i, 0, 1, 256);
  }
  const linenMap = new THREE.CanvasTexture(cLin);
  linenMap.wrapS = linenMap.wrapT = THREE.RepeatWrapping;
  linenMap.repeat.set(5, 6);
  linenMap.colorSpace = THREE.SRGBColorSpace;
  const linenBump = new THREE.CanvasTexture(bLin);
  linenBump.wrapS = linenBump.wrapT = THREE.RepeatWrapping;
  linenBump.repeat.set(5, 6);

  // 4. Terrazzo (light & dark)
  const mkTerrazzo = (baseHex, dark) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d');
    const rng = mulberry32(dark ? 4010 : 4009);
    g.fillStyle = baseHex;
    g.fillRect(0, 0, 512, 512);
    const flecks = dark
      ? ['#2c3748', '#425268', '#161f2c', '#586e88']
      : ['#eef1f5', '#b8c0cc', '#98a4b4', '#d8c8b4'];
    for (let i = 0; i < 850; i++) {
      g.fillStyle = flecks[Math.floor(rng() * flecks.length)];
      g.globalAlpha = 0.32 + rng() * 0.45;
      const x = rng() * 512;
      const y = rng() * 512;
      const r = 1.2 + rng() * 4.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + r, y + r * 0.4);
      g.lineTo(x + r * 0.3, y + r * 1.1);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1.0;
    g.strokeStyle = dark ? 'rgba(218, 168, 82, 0.22)' : 'rgba(150, 140, 128, 0.25)';
    g.lineWidth = 1.5;
    for (let k = 0; k < 512; k += 128) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k, 512);
      g.stroke();
      g.beginPath();
      g.moveTo(0, k);
      g.lineTo(512, k);
      g.stroke();
    }
    const m = new THREE.CanvasTexture(c);
    m.wrapS = m.wrapT = THREE.RepeatWrapping;
    m.repeat.set(5, 5);
    m.colorSpace = THREE.SRGBColorSpace;
    return m;
  };

  // 5. Soft shadow blob
  const cBlob = document.createElement('canvas');
  cBlob.width = 128;
  cBlob.height = 128;
  const gB = cBlob.getContext('2d');
  const rgB = gB.createRadialGradient(64, 64, 8, 64, 64, 62);
  rgB.addColorStop(0.0, 'rgba(18, 14, 10, 0.48)');
  rgB.addColorStop(0.55, 'rgba(18, 14, 10, 0.18)');
  rgB.addColorStop(1.0, 'rgba(18, 14, 10, 0.0)');
  gB.fillStyle = rgB;
  gB.fillRect(0, 0, 128, 128);
  const shadowBlobTex = new THREE.CanvasTexture(cBlob);

  // 6. Soccer ball geodesic texture
  const cBall = document.createElement('canvas');
  cBall.width = 512;
  cBall.height = 256;
  const gBall = cBall.getContext('2d');
  gBall.fillStyle = '#faf8f4';
  gBall.fillRect(0, 0, 512, 256);
  gBall.strokeStyle = '#1b2434';
  gBall.lineWidth = 3;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      const cx = x * 64 + 32;
      const cy = y * 64 + 32;
      if ((x + y) % 2 === 0) {
        gBall.fillStyle = x % 4 === 0 ? '#f06420' : '#1b2434';
        gBall.beginPath();
        for (let s = 0; s < 5; s++) {
          const a = (s / 5) * Math.PI * 2 - Math.PI / 2;
          const px = cx + Math.cos(a) * 19;
          const py = cy + Math.sin(a) * 19;
          if (s === 0) gBall.moveTo(px, py);
          else gBall.lineTo(px, py);
        }
        gBall.closePath();
        gBall.fill();
        gBall.stroke();
      }
    }
  }
  const soccerBallTex = new THREE.CanvasTexture(cBall);
  soccerBallTex.colorSpace = THREE.SRGBColorSpace;

  _sharedTexCache = {
    concrete: { map: concreteMap, bump: concreteBump },
    oak: { map: oakMap, bump: oakBump },
    linen: { map: linenMap, bump: linenBump },
    terrazzoLight: mkTerrazzo('#d8dce2', false),
    terrazzoDark: mkTerrazzo('#1d2634', true),
    shadowBlob: shadowBlobTex,
    soccerBall: soccerBallTex,
  };
  return _sharedTexCache;
}

export function buildBaseStage(chapter, ir, opts = {}) {
  const scene = new THREE.Scene();
  const lgt = chapter.lighting || {};
  scene.background = new THREE.Color(opts.bgHex || lgt.sky_horizon || '#e6dfd0');
  if (opts.fogDensity) {
    scene.fog = new THREE.FogExp2(opts.fogHex || lgt.sky_horizon || '#e6dfd0', opts.fogDensity);
  }

  const camera = new THREE.PerspectiveCamera(opts.fov || 45, 16 / 9, 0.1, opts.far || 320);
  camera.position.set(0, 2.5, 6.0);
  camera.lookAt(0, 1.2, 0);

  const hemi = new THREE.HemisphereLight(
    opts.hemiTop || lgt.sky_top || '#ffffff',
    opts.hemiBot || '#475569',
    opts.hemiIntensity ?? 0.92
  );
  const keyLight = new THREE.DirectionalLight(lgt.key_light || '#fff4d6', opts.keyIntensity ?? 2.3);
  keyLight.position.set(6, 9, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(256, 256);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 26;
  keyLight.shadow.camera.left = -4.6;
  keyLight.shadow.camera.right = 4.6;
  keyLight.shadow.camera.top = 4.6;
  keyLight.shadow.camera.bottom = -4.6;
  keyLight.shadow.bias = -0.001;
  scene.add(hemi, keyLight);

  const hero = createProtagonistRig(ir.protagonist_rig || {});
  scene.add(hero.root);

  return { scene, camera, hemi, keyLight, hero };
}

export function addContactAO(parent, x, y, z, sx, sz, opacity = 0.45) {
  const tex = getSharedTextures().shadowBlob;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(sx, sz),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export function makeCurtainWallMaterial(tintTop, tintBot, warmInterior = 0.20, hazeCol = '#e6c9a2', hazeDist = 180.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(tintTop) },
      uBot: { value: new THREE.Color(tintBot) },
      uWarm: { value: warmInterior },
      uHaze: { value: new THREE.Color(hazeCol) },
      uHazeDist: { value: hazeDist },
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vWp;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        #ifdef USE_INSTANCING
          w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vN = normalize(mat3(modelMatrix) * normal);
        #endif
        vWp = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uBot;
      uniform float uWarm;
      uniform vec3 uHaze;
      uniform float uHazeDist;
      varying vec3 vN;
      varying vec3 vWp;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec3 V = normalize(cameraPosition - vWp);
        float dist = length(cameraPosition - vWp);
        vec3 N = normalize(vN);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
        vec3 skyRefl = mix(uBot, uTop, clamp(N.y * 0.35 + 0.50 + fres * 0.42, 0.0, 1.0));
        vec2 cell = vec2((vWp.x + vWp.z) * 1.15, vWp.y * 0.95);
        vec2 g = abs(fract(cell) - 0.5);
        float vMullion = smoothstep(0.11, 0.025, g.x);
        float hSlab = smoothstep(0.16, 0.04, abs(fract(vWp.y * 0.32) - 0.5));
        float subtleTint = h21(floor(cell * vec2(0.5, 1.0)));
        vec3 interior = mix(vec3(0.008, 0.022, 0.052), vec3(0.76, 0.50, 0.24), step(0.76, subtleTint) * uWarm);
        vec3 glass = mix(interior, skyRefl, 0.66 + fres * 0.30);
        float spec = pow(max(dot(reflect(-V, N), normalize(vec3(0.35, 0.50, 0.78))), 0.0), 28.0);
        glass += vec3(1.0, 0.92, 0.74) * spec * 0.55;
        vec3 col = mix(glass, vec3(0.010, 0.018, 0.038), clamp(vMullion * 0.84 + hSlab * 0.86, 0.0, 0.94));
        float haze = clamp(1.0 - exp(-dist / uHazeDist), 0.0, 0.42);
        col = mix(col, uHaze, haze);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function makeTwilightSkylineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSkyZen: { value: new THREE.Color('#0c1738') },
      uSkyHor: { value: new THREE.Color('#28345c') },
      uMist: { value: new THREE.Color('#1c274a') },
    },
    vertexShader: `
      varying vec3 vWp;
      varying vec3 vN;
      void main() {
        #ifdef USE_INSTANCING
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 w = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
        #endif
        vWp = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: `
      uniform vec3 uSkyZen;
      uniform vec3 uSkyHor;
      uniform vec3 uMist;
      varying vec3 vWp;
      varying vec3 vN;
      float h21(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        float dist = length(cameraPosition - vWp);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 2.5);
        vec3 facade = mix(vec3(0.012, 0.020, 0.048), mix(uSkyHor, uSkyZen, clamp(vWp.y * 0.03, 0.0, 1.0)), 0.46 + fres * 0.35);
        float floorId = floor(vWp.y * 1.15);
        float winBand = smoothstep(0.32, 0.24, abs(fract(vWp.y * 1.15) - 0.5));
        float colId = floor((vWp.x + vWp.z) * 1.65);
        float vMul = smoothstep(0.08, 0.02, abs(fract((vWp.x + vWp.z) * 1.65) - 0.5));
        float litFloor = step(0.34, h21(vec2(floorId, floor(vWp.x * 0.12))));
        float litPane = step(0.42, h21(vec2(colId, floorId))) * litFloor;
        vec3 warmWin = mix(vec3(1.15, 0.62, 0.18), vec3(0.54, 0.82, 1.10), step(0.75, h21(vec2(colId * 3.1, floorId))));
        facade += warmWin * winBand * (1.0 - vMul) * litPane * 0.92 * smoothstep(2.0, 5.0, vWp.y);
        float rim = max(dot(N, normalize(vec3(-0.7, 0.15, -0.6))), 0.0);
        facade += vec3(0.42, 0.12, 0.03) * rim * 0.34;
        float mist = clamp(1.0 - exp(-max(dist - 42.0, 0.0) / 115.0), 0.0, 0.58);
        facade = mix(facade, uMist, mist);
        gl_FragColor = vec4(facade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function makeShinkaiCloudSkyMesh(radius, sunDirVec3, zenHex, midHex, horHex) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 20, 12),
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirVec3.clone().normalize() },
        uZen: { value: new THREE.Color(zenHex) },
        uMid: { value: new THREE.Color(midHex) },
        uHor: { value: new THREE.Color(horHex) },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uSunDir; uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHor;
        varying vec3 vD;
        float h21(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
        float vnoise(vec2 p){
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p){
          float v = 0.0, a = 0.56;
          mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
          for(int i = 0; i < 2; i++){ v += a * vnoise(p); p = m * p * 2.08 + vec2(13.2, 7.4); a *= 0.46; }
          return v;
        }
        void main(){
          vec3 d = normalize(vD);
          float e = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 sky = mix(uHor, uMid, smoothstep(0.46, 0.61, e));
          sky = mix(sky, uZen, smoothstep(0.58, 0.90, e));
          if (d.y > 0.01) {
            vec2 proj = d.xz / (d.y + 0.22);
            float cum = fbm(proj * 1.15 + vec2(2.4, -1.8));
            float cumShape = smoothstep(0.46, 0.74, cum) * smoothstep(0.02, 0.16, d.y) * smoothstep(0.82, 0.28, d.y);
            float shade = clamp(0.45 + 0.55 * cum, 0.20, 1.0);
            vec3 cloudCol = mix(vec3(0.42, 0.60, 0.86), vec3(1.0, 0.95, 0.88), shade);
            sky = mix(sky, cloudCol, cumShape * 0.86);
            float cirMask = smoothstep(0.55, 0.92, sin(proj.x * 2.4 + proj.y * 0.8) * cos(proj.y * 1.6)) * smoothstep(0.18, 0.45, d.y) * smoothstep(0.95, 0.48, d.y);
            sky = mix(sky, vec3(0.94, 0.97, 1.0), cirMask * 0.35);
          }
          float sd = max(dot(d, uSunDir), 0.0);
          sky += vec3(1.0, 0.76, 0.38) * (pow(sd, 10.0) * 0.42 + smoothstep(0.996, 0.9992, sd) * 0.95);
          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
}

export function makeGaussianPointsMaterial(sizePx, opacity = 1.0, softPow = 5.5, maxPx = 12.0) {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: sizePx }, uOpacity: { value: opacity }, uSoft: { value: softPow }, uMaxPx: { value: maxPx } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 color;
      attribute float aScale;
      uniform float uSize;
      uniform float uMaxPx;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * max(aScale, 0.45) * (36.0 / max(-mv.z, 2.2)), 1.8, uMaxPx);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uSoft;
      varying vec3 vColor;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float core = exp(-r2 * uSoft);
        float halo = exp(-r2 * 2.1) * 0.28;
        float a = clamp(core + halo, 0.0, 1.0) * uOpacity;
        gl_FragColor = vec4(vColor * (1.0 + core * 0.55), a);
      }
    `,
  });
}

export function makePodSideHudTex(bigVal, subTxt, accentHex, barFill) {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 136;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(12, 20, 32, 0.92)';
  g.fillRect(0, 0, 384, 136);
  g.strokeStyle = accentHex;
  g.lineWidth = 3.5;
  g.strokeRect(6, 6, 372, 124);
  g.fillStyle = accentHex;
  g.fillRect(6, 6, 10, 124);
  g.fillStyle = '#ffffff';
  g.font = '800 40px ui-monospace, Consolas, monospace';
  g.fillText(bigVal, 30, 62);
  g.fillStyle = accentHex;
  g.font = '700 17px "Segoe UI", sans-serif';
  g.fillText(subTxt, 30, 92);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(30, 105, 324, 9);
  g.fillStyle = accentHex;
  g.fillRect(30, 105, Math.round(324 * barFill), 9);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeScoreboardTex(scoreStr, isGoal) {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 220;
  const g = c.getContext('2d');
  g.fillStyle = isGoal ? '#1f1208' : '#0b1426';
  g.fillRect(0, 0, 640, 220);
  g.strokeStyle = isGoal ? '#ffae38' : '#32d4f0';
  g.lineWidth = 7;
  g.strokeRect(8, 8, 624, 204);
  g.fillStyle = '#9ccbe8';
  g.font = '700 24px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.fillText('2050 SOLAR LEAGUE  ·  COASTAL BIO-DOME', 320, 50);
  g.fillStyle = isGoal ? '#ffcb48' : '#ffffff';
  g.font = '800 88px ui-monospace, Consolas, monospace';
  g.fillText(scoreStr, 320, 148);
  if (isGoal) {
    g.fillStyle = '#ff6d2e';
    g.font = '800 30px "Segoe UI", "PingFang SC", sans-serif';
    g.fillText('★  GOAL! 倒钩绝杀  ★', 320, 192);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeLabWallHoloTex(title, accent) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10, 22, 38, 0.86)';
  g.fillRect(0, 0, 512, 320);
  g.strokeStyle = accent;
  g.lineWidth = 3;
  g.strokeRect(8, 8, 496, 304);
  g.fillStyle = accent;
  g.font = '700 21px ui-monospace, Consolas, monospace';
  g.fillText(title, 26, 42);
  g.strokeStyle = 'rgba(120, 224, 248, 0.65)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(155, 185, 84, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(155, 185, 50, 0, Math.PI * 2);
  g.stroke();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    g.fillStyle = '#f5b238';
    g.beginPath();
    for (let s = 0; s < 6; s++) {
      const ha = (s / 6) * Math.PI * 2;
      const hx = 155 + Math.cos(a) * 68 + Math.cos(ha) * 14;
      const hy = 185 + Math.sin(a) * 68 + Math.sin(ha) * 14;
      if (s === 0) g.moveTo(hx, hy);
      else g.lineTo(hx, hy);
    }
    g.closePath();
    g.fill();
  }
  for (let b = 0; b < 6; b++) {
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.fillRect(285, 88 + b * 34, 192, 14);
    g.fillStyle = b % 2 === 0 ? '#24dcf5' : '#f5a832';
    g.fillRect(285, 88 + b * 34, 80 + ((b * 43) % 108), 14);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function mergeGeometries(items) {
  const prepared = [];
  let totalVerts = 0;
  let totalIdx = 0;
  let hasUv = true;
  for (const item of items) {
    const src = item.geo || item;
    const g = src.clone();
    if (item.matrix) g.applyMatrix4(item.matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) hasUv = false;
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
    prepared.push(g);
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = hasUv ? new Float32Array(totalVerts * 2) : null;
  const idx = new Uint32Array(totalIdx);
  let vOff = 0;
  let iOff = 0;
  for (const g of prepared) {
    const gp = g.attributes.position;
    const gn = g.attributes.normal;
    pos.set(gp.array, vOff * 3);
    if (gn) norm.set(gn.array, vOff * 3);
    if (uv && g.attributes.uv) uv.set(g.attributes.uv.array, vOff * 2);
    if (g.index) {
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) idx[iOff + k] = gi[k] + vOff;
      iOff += gi.length;
    } else {
      for (let k = 0; k < gp.count; k++) idx[iOff + k] = k + vOff;
      iOff += gp.count;
    }
    vOff += gp.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export function applyWideCraneCamera(camera, pos, target, ctx = {}, fovDeg = null, rollDeg = 0) {
  if (!camera) return;
  if (fovDeg !== null && !ctx.hasFocalOverride) {
    setAspectCompensatedFov(camera, fovDeg, ctx.aspect || camera.aspect || 16 / 9);
  }
  const yaw = !ctx.isPanel ? (ctx.orbitYaw || 0) : 0;
  if (Math.abs(yaw) > 1e-5) {
    const dx = pos[0] - target[0];
    const dz = pos[2] - target[2];
    const cY = Math.cos(yaw);
    const sY = Math.sin(yaw);
    camera.position.set(target[0] + dx * cY - dz * sY, pos[1], target[2] + dx * sY + dz * cY);
  } else {
    camera.position.set(pos[0], pos[1], pos[2]);
  }
  camera.lookAt(target[0], target[1], target[2]);
  if (rollDeg) {
    camera.rotateZ((rollDeg * Math.PI) / 180);
  }
}

export function makeExteriorSpeedArcTex(speedStr, tagStr, accentHex, fillRatio) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 176;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 176);
  g.fillStyle = 'rgba(10, 18, 30, 0.84)';
  g.strokeStyle = accentHex;
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(8, 12, 496, 152, 16);
  g.fill();
  g.stroke();

  g.fillStyle = accentHex;
  g.fillRect(14, 20, 12, 136);

  g.fillStyle = '#ffffff';
  g.font = '900 58px ui-monospace, Consolas, monospace';
  g.fillText(speedStr, 42, 82);

  g.fillStyle = accentHex;
  g.font = '800 22px ui-monospace, Consolas, sans-serif';
  g.fillText(tagStr, 44, 118);

  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillRect(42, 132, 434, 14);
  g.fillStyle = accentHex;
  g.fillRect(42, 132, Math.round(434 * clamp(fillRatio, 0, 1)), 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeCh3ChartCardTex() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 300;
  const g = c.getContext('2d');
  g.fillStyle = '#f4efe5';
  g.fillRect(0, 0, 512, 300);
  g.strokeStyle = '#111827';
  g.lineWidth = 6;
  g.strokeRect(4, 4, 504, 292);
  g.fillStyle = '#e87a1e';
  g.fillRect(18, 18, 12, 36);
  g.fillStyle = '#111827';
  g.font = '800 20px ui-monospace, Consolas, monospace';
  g.fillText('ORBITAL ARRAY // 24x TELEMETRY', 40, 42);
  g.fillStyle = '#0c6f8c';
  g.font = '700 13px ui-monospace, Consolas, monospace';
  g.fillText('2D SCHEMATIC -> 3D DEPTH EXTRUSION', 40, 62);
  g.strokeStyle = 'rgba(17,24,39,0.14)';
  g.lineWidth = 1.5;
  for (let x = 28; x <= 484; x += 38) {
    g.beginPath(); g.moveTo(x, 82); g.lineTo(x, 274); g.stroke();
  }
  for (let y = 82; y <= 274; y += 32) {
    g.beginPath(); g.moveTo(28, y); g.lineTo(484, y); g.stroke();
  }
  g.strokeStyle = '#0c6f8c';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(128, 178, 56, 0, Math.PI * 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function estimateTriangles(scene) {
  let tris = 0;
  scene.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      const idx = obj.geometry.index;
      const pos = obj.geometry.attributes.position;
      const perMesh = idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
      tris += obj.isInstancedMesh ? perMesh * obj.count : perMesh;
    }
  });
  return Math.round(tris);
}
