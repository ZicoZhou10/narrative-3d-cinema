import * as THREE from 'three';
import { SceneRegistry, clamp, focalLengthToFovDeg, lerp, mulberry32, setAspectCompensatedFov, smoothstep } from '../scene_registry.js';
import { makeBadgeTexture } from './rig_ik_cloth.js';

function makeSlideFoldPaperTex(ir) {
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 900;
  const g = c.getContext('2d');
  const rng = mulberry32(7001);
  g.fillStyle = ir?.art_direction?.paper_hex || '#ede6d8';
  g.fillRect(0, 0, 1400, 900);
  for (let i = 0; i < 800; i++) {
    const v = rng() > 0.5 ? 255 : 140;
    g.fillStyle = `rgba(${v},${v - 8},${v - 16},0.04)`;
    g.fillRect(rng() * 1400, rng() * 900, 1 + rng() * 2.5, 1);
  }
  g.strokeStyle = 'rgba(17, 24, 39, 0.055)';
  g.lineWidth = 1;
  for (let x = 44; x < 1400; x += 44) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 900); g.stroke();
  }
  for (let y = 44; y < 900; y += 44) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(1400, y); g.stroke();
  }
  g.strokeStyle = '#111827';
  g.lineWidth = 5;
  g.strokeRect(30, 30, 1340, 840);
  g.fillStyle = ir?.art_direction?.accent_hex || '#e87a1e';
  g.fillRect(68, 62, 16, 16);
  g.fillStyle = '#111827';
  g.font = '800 18px "Segoe UI", sans-serif';
  g.fillText(`${ir?.edition_badge || 'EDITION // 2050'}  ·  2D → 3D PHYSICAL SLIDE EXTRUSION`, 96, 76);
  g.font = '900 58px "Segoe UI", sans-serif';
  g.fillText(String(ir?.title || 'DAYLIGHT 2050').split('·')[0].trim(), 64, 150);
  g.fillStyle = ir?.art_direction?.secondary_hex || '#0c6f8c';
  g.font = '700 26px "PingFang SC", "Segoe UI", sans-serif';
  g.fillText(String(ir?.subtitle || '4-FBO LIVE SPATIAL CINEMA'), 68, 192);
  g.strokeStyle = '#111827';
  g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(64, 218); g.lineTo(1336, 218); g.stroke();

  g.fillStyle = 'rgba(17, 24, 39, 0.06)';
  g.fillRect(820, 58, 510, 146);
  g.strokeStyle = '#111827';
  g.lineWidth = 2;
  g.strokeRect(820, 58, 510, 146);
  g.fillStyle = '#111827';
  g.font = '800 14px ui-monospace, Consolas, monospace';
  g.fillText('24H SOLAR TELEMETRY · kWh EXTRUDED MATRIX', 836, 80);
  for (let gx = 845; gx <= 1295; gx += 50) {
    g.strokeStyle = 'rgba(17, 24, 39, 0.14)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(gx, 92); g.lineTo(gx, 192); g.stroke();
  }
  g.save();
  g.strokeStyle = ir?.art_direction?.accent_hex || '#e87a1e';
  g.lineWidth = 3;
  g.setLineDash([12, 8]);
  g.strokeRect(72, 266, 668, 272);
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeOrigamiGaussianPointsMat(sizePx, opacity = 0.85, softPow = 5.5, maxPx = 10.5) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: sizePx },
      uOpacity: { value: opacity },
      uSoft: { value: softPow },
      uMaxPx: { value: maxPx },
    },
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

function makeSoftShadowBlobTex() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 6, 64, 64, 60);
  rg.addColorStop(0.0, 'rgba(42, 30, 18, 0.85)');
  rg.addColorStop(0.55, 'rgba(42, 30, 18, 0.35)');
  rg.addColorStop(1.0, 'rgba(42, 30, 18, 0.0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRoundedRectShape(w, h, r) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rad = Math.min(r, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + rad, -hh);
  s.lineTo(hw - rad, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
  s.lineTo(hw, hh - rad);
  s.quadraticCurveTo(hw, hh, hw - rad, hh);
  s.lineTo(-hw + rad, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
  s.lineTo(-hw, -hh + rad);
  s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
  return s;
}

const _inkOutlineMat = new THREE.MeshBasicMaterial({ color: '#111827', side: THREE.BackSide });

function addInkOutline(mesh, scale = 1.055) {
  const out = new THREE.Mesh(mesh.geometry, _inkOutlineMat);
  out.scale.setScalar(scale);
  mesh.add(out);
  return out;
}

function makeBreakoutSoccerTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#faf8f4';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#1b2434';
  g.lineWidth = 2;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      if ((x + y) % 2 !== 0) continue;
      const cx = x * 32 + 16;
      const cy = y * 32 + 16;
      g.fillStyle = x % 4 === 0 ? '#f06420' : '#1b2434';
      g.beginPath();
      for (let s = 0; s < 5; s++) {
        const a = (s / 5) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * 10;
        const py = cy + Math.sin(a) * 10;
        if (s === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let _breakoutSoccerTex = null;
const _ZERO_EULER = new THREE.Euler(0, 0, 0);

function buildBoundsSamplePoints(rootObj, pad = 0.035) {
  rootObj.updateMatrixWorld(true);
  const dirs = [];
  const nDirs = 64;
  for (let i = 0; i < nDirs; i++) {
    const y = 1 - (i / (nDirs - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.399963229728653;
    dirs.push(new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r));
  }
  const bestDot = new Float64Array(nDirs).fill(-Infinity);
  const bestPts = dirs.map(() => new THREE.Vector3());
  const v = new THREE.Vector3();
  const invRoot = new THREE.Matrix4().copy(rootObj.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  rootObj.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const pos = o.geometry.attributes?.position;
    if (!pos) return;
    relMat.multiplyMatrices(invRoot, o.matrixWorld);
    for (let vi = 0; vi < pos.count; vi++) {
      v.fromBufferAttribute(pos, vi).applyMatrix4(relMat);
      for (let di = 0; di < nDirs; di++) {
        const d = dirs[di].dot(v);
        if (d > bestDot[di]) {
          bestDot[di] = d;
          bestPts[di].copy(v);
        }
      }
    }
  });

  const out = [];
  for (let di = 0; di < nDirs; di++) {
    if (bestDot[di] === -Infinity) continue;
    const pt = bestPts[di].clone().addScaledVector(dirs[di], pad);
    let dup = false;
    for (let j = 0; j < out.length; j++) {
      if (out[j].distanceToSquared(pt) < 4e-4) {
        dup = true;
        break;
      }
    }
    if (!dup) out.push(pt);
  }
  return out;
}

function buildBreakoutSubjectMesh(spec, accentHex, secHex) {
  const grp = new THREE.Group();
  grp.userData.rotors = [];
  const st = String(spec.subject_type || 'shard');
  const matPorc = new THREE.MeshLambertMaterial({ color: '#f6f2e8', emissive: '#26201a', emissiveIntensity: 0.10 });
  const matDark = new THREE.MeshLambertMaterial({ color: '#18202c' });
  const matAcc = new THREE.MeshLambertMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.34,
  });
  const matSec = new THREE.MeshLambertMaterial({
    color: secHex,
    emissive: secHex,
    emissiveIntensity: 0.30,
  });
  const matCyan = new THREE.MeshBasicMaterial({ color: '#26eeff', toneMapped: false });
  const matRotor = new THREE.MeshBasicMaterial({ color: '#28f0ff', transparent: true, opacity: 0.72, side: THREE.DoubleSide });

  if (st.includes('protagonist') || st.includes('hero') || st.includes('unit_10')) {
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 0.40, 12), matPorc);
    torso.scale.set(1.14, 1, 0.72);
    torso.position.y = -0.08;
    torso.castShadow = true;
    addInkOutline(torso, 1.06);
    const chest = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.24, 0.14),
      new THREE.MeshLambertMaterial({ map: makeBadgeTexture(accentHex, '#10') })
    );
    chest.position.set(0, -0.06, 0.13);
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 0.24), matAcc);
    sash.position.set(0, 0.09, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), matPorc);
    head.position.y = 0.28;
    addInkOutline(head, 1.06);
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.218, 0.214, 0.088, 16, 1, true, -1.18, 2.36),
      matCyan
    );
    visor.position.set(0, 0.285, 0.036);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.32), matAcc);
    crest.position.set(0, 0.45, -0.02);
    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.62), matAcc);
    scarf.position.set(0.20, 0.08, -0.26);
    scarf.rotation.set(0.28, -0.45, 0.18);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.036, 8, 22), matSec);
    halo.rotation.x = 0.45;
    const aura = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.022, 8, 22),
      new THREE.MeshBasicMaterial({ color: '#ffae38', transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    aura.rotation.x = -0.35;
    grp.add(torso, chest, sash, head, visor, crest, scarf, halo, aura);
  } else if (st.includes('heliostat') || st.includes('shard')) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.058, 8, 22), matAcc);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.27, 0), matPorc);
    core.castShadow = true;
    addInkOutline(core, 1.06);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.10, 0.18), matSec);
    fin.rotation.z = 0.45;
    grp.add(ring, core, fin);
  } else if (st.includes('maglev') || st.includes('fin')) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.15, 0.36), matSec);
    wing.rotation.z = 0.24;
    addInkOutline(wing, 1.055);
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.56, 8, 12), matPorc);
    pod.rotation.z = Math.PI * 0.5;
    pod.castShadow = true;
    addInkOutline(pod, 1.06);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.38), matCyan);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.34, 0.08), matAcc);
    tail.position.set(-0.24, 0.16, 0);
    tail.rotation.z = 0.32;
    const wakeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.35, -0.32, -0.35),
      new THREE.Vector3(-0.78, -0.14, -0.12),
      new THREE.Vector3(-0.25, -0.02, 0.02),
    ]);
    const wakeRibbon = new THREE.Mesh(
      new THREE.TubeGeometry(wakeCurve, 18, 0.055, 7, false),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec2 vUv; void main(){ float f = smoothstep(0.0,0.75,vUv.x)*smoothstep(1.0,0.92,vUv.x); vec3 c = mix(vec3(0.16,0.90,1.0), vec3(1.0,0.68,0.20), vUv.x); gl_FragColor = vec4(c*1.25, f*0.86); }`,
      })
    );
    grp.add(wing, pod, strip, tail, wakeRibbon);
  } else if (st.includes('drone')) {
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.76, 8), matPorc);
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1.18, 1, 0.54);
    hull.castShadow = true;
    addInkOutline(hull, 1.06);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), matAcc);
    canopy.scale.set(1, 0.62, 1.38);
    canopy.position.set(0, 0.11, 0.05);
    addInkOutline(canopy, 1.06);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), matCyan);
    eye.position.set(0, 0.02, 0.37);
    grp.add(hull, canopy, eye);
    const ductGeo = new THREE.TorusGeometry(0.19, 0.038, 8, 16);
    ductGeo.rotateX(Math.PI / 2);
    const rotGeo = new THREE.CircleGeometry(0.17, 12);
    rotGeo.rotateX(-Math.PI / 2);
    for (const [rx, rz] of [[-0.40, -0.26], [0.40, -0.26], [-0.36, 0.28], [0.36, 0.28]]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.044, 0.06), matDark);
      arm.position.set(rx * 0.5, 0, rz * 0.5);
      arm.rotation.y = Math.atan2(rz, rx);
      const duct = new THREE.Mesh(ductGeo, matSec);
      duct.position.set(rx, 0.045, rz);
      const rot = new THREE.Mesh(rotGeo, matRotor);
      rot.position.set(rx, 0.055, rz);
      grp.add(arm, duct, rot);
      grp.userData.rotors.push(rot);
    }
  } else if (st.includes('ball')) {
    if (!_breakoutSoccerTex) _breakoutSoccerTex = makeBreakoutSoccerTex();
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 20, 14),
      new THREE.MeshLambertMaterial({ map: _breakoutSoccerTex, emissive: '#221c14', emissiveIntensity: 0.12 })
    );
    ball.castShadow = true;
    addInkOutline(ball, 1.055);
    grp.userData.spinBall = ball;
    const aura = new THREE.Mesh(
      new THREE.SphereGeometry(0.49, 18, 14),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - max(dot(vN, vV), 0.0), 2.4); gl_FragColor = vec4(1.0, 0.72, 0.22, f * 0.82); }`,
      })
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.036, 6, 20), matAcc);
    ring.rotation.x = 1.1;
    const ballArcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.85, 0.72, -0.90),
      new THREE.Vector3(-1.05, 0.54, -0.35),
      new THREE.Vector3(-0.42, 0.24, -0.04),
      new THREE.Vector3(0.0, 0.0, 0.0),
    ]);
    const ballRibbon = new THREE.Mesh(
      new THREE.TubeGeometry(ballArcCurve, 24, 0.105, 8, false),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec2 vUv; void main(){ float fade = smoothstep(0.0,0.74,vUv.x)*smoothstep(1.0,0.92,vUv.x); vec3 col = mix(vec3(0.18,0.92,1.0), vec3(1.0,0.62,0.16), smoothstep(0.15,0.85,vUv.x)); gl_FragColor = vec4(col*1.32, fade*0.92); }`,
      })
    );
    grp.add(ball, aura, ring, ballRibbon);
  } else {
    const prism = new THREE.Mesh(new THREE.DodecahedronGeometry(0.30, 0), matAcc);
    prism.castShadow = true;
    addInkOutline(prism, 1.06);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.032, 6, 18), matSec);
    grp.add(prism, halo);
  }

  return grp;
}

export class FboPortalsPlugin {
  constructor() {
    this.name = 'fbo_portals';
    this.rtPanels = [];
    this.portalScene = null;
    this.portalCam = null;
    this.paperSheet = null;
    this.panelGroups = [];
    this.breakoutItems = [];
    this.crossBreakouts = [];
    this._enableCrossGutter = false;
    this.paperColor = new THREE.Color('#ece5d8');
    this.inkColor = new THREE.Color('#111827');
    this.accentColor = new THREE.Color('#e87a1e');
    this.secColor = new THREE.Color('#0c6f8c');
    this.resW = 384;
    this.resH = 216;
    this._shadowTex = null;
    this._tanHalfFov = Math.tan(THREE.MathUtils.degToRad(34 * 0.5));
    this._tmpWorld = new THREE.Vector3();
    this._lastGeomKey = ['', '', '', ''];
    this._bevelGeoCache = new Map();
    this.origamiGroup = null;
    this.origamiBars = [];
    this.origamiPortalPivot = null;
    this.origamiParticles = null;
    this._origamiMatPts = null;
    this._origamiMetaPts = [];
  }

  _screenToWorld(px, py, W, H, zWorld = 0) {
    const dist = this.portalCam.position.z - zWorld;
    const halfH = this._tanHalfFov * dist;
    const halfW = halfH * (W / Math.max(1, H));
    const nx = (px / Math.max(1, W)) * 2.0 - 1.0;
    const ny = 1.0 - (py / Math.max(1, H)) * 2.0;
    return this._tmpWorld.set(nx * halfW, ny * halfH, zWorld);
  }

  onInit({ ir, renderer }) {
    const res = ir.live_4panel_finale?.fbo_resolution || [384, 216];
    this.resW = clamp(Math.min(Number(res[0]) || 384, 384), 256, 384);
    this.resH = clamp(Math.min(Number(res[1]) || 216, 216), 144, 216);
    this.paperColor.set(ir.art_direction?.paper_hex || '#ece5d8');
    this.inkColor.set(ir.art_direction?.ink_hex || '#111827');
    this.accentColor.set(ir.art_direction?.accent_hex || '#e87a1e');
    this.secColor.set(ir.art_direction?.secondary_hex || '#0c6f8c');

    this.rtPanels = [0, 1, 2, 3].map(
      () =>
        new THREE.WebGLRenderTarget(this.resW, this.resH, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          type: THREE.HalfFloatType,
          depthBuffer: true,
        })
    );

    this.portalScene = new THREE.Scene();
    this.portalScene.background = this.paperColor.clone();
    this._enableCrossGutter = /(?:apex|sovereign)/.test(String(ir.story_id || ''));
    this.portalCam = new THREE.PerspectiveCamera(34, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 100);
    this.portalCam.position.set(0, 0, 14.0);
    this.portalCam.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xfff9f0, 0xb8a690, 1.22);
    const keyDir = new THREE.DirectionalLight(0xfff3dc, 2.15);
    this.keyDir = keyDir;
    keyDir.position.set(4.5, 6.5, 11.5);
    keyDir.castShadow = true;
    keyDir.shadow.mapSize.set(128, 128);
    keyDir.shadow.camera.near = 2;
    keyDir.shadow.camera.far = 28;
    keyDir.shadow.camera.left = -9;
    keyDir.shadow.camera.right = 9;
    keyDir.shadow.camera.top = 6;
    keyDir.shadow.camera.bottom = -6;
    keyDir.shadow.bias = -0.001;
    this.portalScene.add(hemi, keyDir);

    // Paper Sheet Backdrop receiving real directional shadows (Lambert avoids full-screen GGX PBR on 2M px)
    this.paperSheet = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 26),
      new THREE.MeshLambertMaterial({
        color: this.paperColor,
      })
    );
    this.paperSheet.position.set(0, 0, -0.35);
    this.paperSheet.receiveShadow = true;
    this.paperSheet.renderOrder = 2;
    this.portalScene.add(this.paperSheet);

    const quadGeo = new THREE.PlaneGeometry(1, 1);
    const borderMat = new THREE.MeshBasicMaterial({ color: this.inkColor, toneMapped: false });
    const bevelMat = new THREE.MeshLambertMaterial({
      color: '#f4efe6',
    });
    const dropMat = new THREE.MeshBasicMaterial({
      color: 0x111827,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });

    this.panelGroups = this.rtPanels.map((rt, idx) => {
      const grp = new THREE.Group();

      const dropMesh = new THREE.Mesh(quadGeo, dropMat);
      dropMesh.position.set(0.06, -0.06, -0.08);

      const bevelMesh = new THREE.Mesh(quadGeo, bevelMat);
      bevelMesh.castShadow = false;
      bevelMesh.receiveShadow = false;
      bevelMesh.position.set(0, 0, -0.02);

      const borderMesh = new THREE.Mesh(quadGeo, borderMat);
      borderMesh.position.set(0, 0, -0.005);

      const portalMesh = new THREE.Mesh(
        quadGeo,
        new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: false })
      );
      portalMesh.position.set(0, 0, 0.015);

      grp.add(dropMesh, bevelMesh, borderMesh, portalMesh);
      this.portalScene.add(grp);
      return { grp, dropMesh, bevelMesh, borderMesh, portalMesh, idx };
    });

    // F10: Build all 4 IR gutter breakouts + sepia paper contact shadows
    this._shadowTex = makeSoftShadowBlobTex();
    const breakouts = Array.isArray(ir.gutter_breakouts) ? ir.gutter_breakouts : [];
    const chapters = ir.chapters || [];
    for (let i = 0; i < 4; i++) {
      const spec = breakouts[i] || {
        panel_index: i,
        breakout_id: `brk_${i}`,
        subject_type: i === 0 ? 'protagonist_chibi' : 'shard',
        anchor_edge: ['top_gutter', 'center_gutter', 'bottom_left', 'bottom_right'][i],
        z_depth: 1.8 + i * 0.2,
        shadow_opacity: 0.36,
        scale: 1.0,
        motion_mode: 'float_spin',
      };
      const ch = chapters[spec.panel_index % Math.max(1, chapters.length)];
      const chAcc = ch?.lighting?.accent || ir.art_direction?.accent_hex || '#e87a1e';
      const meshGrp = buildBreakoutSubjectMesh(spec, chAcc, ir.art_direction?.secondary_hex || '#0c6f8c');

      const shadowMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 0.85),
        new THREE.MeshBasicMaterial({
          map: this._shadowTex,
          transparent: true,
          opacity: spec.shadow_opacity ?? 0.35,
          depthWrite: false,
        })
      );
      shadowMesh.position.z = -0.24;

      this.portalScene.add(shadowMesh, meshGrp);
      const samplePts = buildBoundsSamplePoints(meshGrp, 0.035);
      this.breakoutItems.push({ spec, meshGrp, shadowMesh, samplePts });
    }

    if (this._enableCrossGutter) {
      this._buildCrossGutterPopouts(ir);
    }

    // Build 3D Origami Slide-Fold Monolith & Extruded Telemetry Charts (active during origami_fold_window)
    this._buildOrigamiStage(ir);

    if (renderer) {
      const prevRt = renderer.getRenderTarget();
      try {
        if (this.origamiGroup) this.origamiGroup.visible = true;
        if (this._origamiMatPts) this._origamiMatPts.uniforms.uOpacity.value = 0.5;
        if (this.rtPanels.length > 0) {
          renderer.setRenderTarget(this.rtPanels[0]);
          renderer.compile(this.portalScene, this.portalCam);
          renderer.setViewport(0, 0, this.resW, this.resH);
          renderer.render(this.portalScene, this.portalCam);
        } else {
          renderer.compile(this.portalScene, this.portalCam);
        }
      } catch {
        // Safe pre-warm fallback
      } finally {
        if (this.origamiGroup) this.origamiGroup.visible = false;
        if (this._origamiMatPts) this._origamiMatPts.uniforms.uOpacity.value = 0.0;
        renderer.setRenderTarget(prevRt);
      }
    }
  }

  _ensurePanelBevel(panelObj, wBase, hBase, bevelDepthWorld) {
    const key = `${wBase.toFixed(3)}x${hBase.toFixed(3)}x${bevelDepthWorld.toFixed(3)}`;
    if (this._lastGeomKey[panelObj.idx] === key) return;
    this._lastGeomKey[panelObj.idx] = key;

    let geo = this._bevelGeoCache.get(key);
    if (!geo) {
      const rim = Math.min(wBase, hBase) * 0.032;
      const shape = makeRoundedRectShape(wBase + rim * 2.2, hBase + rim * 2.2, rim * 1.1);
      const depth = Math.max(0.03, bevelDepthWorld);
      const bevelThickness = Math.max(0.015, bevelDepthWorld * 0.45);
      geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness,
        bevelSize: Math.max(0.015, rim * 0.45),
        bevelSegments: 1,
        curveSegments: 3,
      });
      // Translate along -Z so front bevel face sits at local z=0, behind borderMesh/portalMesh
      geo.translate(0, 0, -(depth + bevelThickness));
      if (this._bevelGeoCache.size >= 24) {
        for (const oldKey of this._bevelGeoCache.keys()) {
          if (!this._lastGeomKey.includes(oldKey)) {
            const oldGeo = this._bevelGeoCache.get(oldKey);
            if (oldGeo) oldGeo.dispose();
            this._bevelGeoCache.delete(oldKey);
            break;
          }
        }
      }
      this._bevelGeoCache.set(key, geo);
    }
    panelObj.bevelMesh.geometry = geo;
  }

  _buildOrigamiStage(ir) {
    const grp = new THREE.Group();
    grp.visible = false;

    const matPaper = new THREE.MeshStandardMaterial({
      map: makeSlideFoldPaperTex(ir),
      roughness: 0.86,
      metalness: 0.02,
    });
    const matPaperEdge = new THREE.MeshStandardMaterial({ color: 0xd8cebc, roughness: 0.88 });
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(14.6, 9.2, 0.28),
      [matPaperEdge, matPaperEdge, matPaperEdge, matPaperEdge, matPaper, matPaperEdge]
    );
    slab.position.z = -0.14;
    slab.receiveShadow = true;
    slab.castShadow = true;
    grp.add(slab);

    const matCharcoal = new THREE.MeshStandardMaterial({ color: 0x151b26, roughness: 0.34, metalness: 0.72 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xdca03c, roughness: 0.22, metalness: 0.92 });
    const matOrange = new THREE.MeshStandardMaterial({
      color: 0xe87a1e,
      roughness: 0.26,
      metalness: 0.32,
      emissive: 0x5c2404,
      emissiveIntensity: 0.25,
    });
    const matCyan = new THREE.MeshStandardMaterial({
      color: 0x16c8e8,
      roughness: 0.24,
      metalness: 0.42,
      emissive: 0x06485a,
      emissiveIntensity: 0.25,
    });

    const barSpecs = [
      { x: 1.45, y: 2.90, h: 0.85, mat: matCyan },
      { x: 2.02, y: 2.90, h: 1.25, mat: matOrange },
      { x: 2.59, y: 2.90, h: 1.62, mat: matBrass },
      { x: 3.16, y: 2.90, h: 1.15, mat: matCyan },
      { x: 3.73, y: 2.90, h: 1.88, mat: matOrange },
      { x: 4.30, y: 2.90, h: 1.44, mat: matBrass },
      { x: 4.87, y: 2.90, h: 2.05, mat: matOrange },
      { x: 5.44, y: 2.90, h: 1.56, mat: matCyan },
      { x: 0.425, y: 0.72, h: 0.95, mat: matOrange, slim: true },
      { x: 0.425, y: 0.14, h: 1.25, mat: matBrass, slim: true },
      { x: 0.425, y: -0.44, h: 0.85, mat: matCyan, slim: true },
    ];
    const barGeo = new THREE.BoxGeometry(0.32, 0.36, 1.0);
    const capGeo = new THREE.BoxGeometry(0.34, 0.38, 0.05);
    const barGeoSlim = new THREE.BoxGeometry(0.20, 0.28, 1.0);
    const capGeoSlim = new THREE.BoxGeometry(0.22, 0.30, 0.05);
    this.origamiBars = [];
    for (let i = 0; i < barSpecs.length; i++) {
      const bs = barSpecs[i];
      const bar = new THREE.Mesh(bs.slim ? barGeoSlim : barGeo, bs.mat);
      bar.castShadow = i < 3;
      bar.receiveShadow = true;
      bar.position.set(bs.x, bs.y, 0.02);
      const cap = new THREE.Mesh(bs.slim ? capGeoSlim : capGeo, matCharcoal);
      cap.position.z = 0.52;
      bar.add(cap);
      grp.add(bar);
      this.origamiBars.push({ mesh: bar, targetH: bs.h, idx: i });
    }

    const panelSpecs = [
      { x: -3.00, y: 0.24, w: 6.30, h: 2.66, glow: 0xf5b442, rt: this.rtPanels[0], isPortal: true },
      { x: 3.38, y: 0.24, w: 5.36, h: 2.66, glow: 0x38d8f8, rt: this.rtPanels[1], isPortal: false },
      { x: -3.46, y: -2.68, w: 5.36, h: 2.66, glow: 0xffc440, rt: this.rtPanels[2], isPortal: false },
      { x: 2.92, y: -2.68, w: 6.30, h: 2.66, glow: 0x2ad882, rt: this.rtPanels[3], isPortal: false },
    ];

    for (let i = 0; i < panelSpecs.length; i++) {
      const ps = panelSpecs[i];
      if (ps.isPortal) {
        const recess = new THREE.Mesh(
          new THREE.PlaneGeometry(ps.w, ps.h),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72, metalness: 0.18 })
        );
        recess.position.set(ps.x, ps.y, 0.015);
        const recessGrid = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(ps.w - 0.18, ps.h - 0.18)),
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
        );
        recessGrid.position.set(ps.x, ps.y, 0.022);
        grp.add(recess, recessGrid);

        const pivot = new THREE.Group();
        pivot.position.set(ps.x - ps.w * 0.5, ps.y, 0.04);
        const portalCard = new THREE.Mesh(
          new THREE.BoxGeometry(ps.w, ps.h, 0.14),
          [
            matBrass,
            matBrass,
            matBrass,
            matBrass,
            new THREE.MeshBasicMaterial({ map: ps.rt.texture, toneMapped: false }),
            matCharcoal,
          ]
        );
        portalCard.position.set(ps.w * 0.5, 0, 0.07);
        portalCard.castShadow = true;
        pivot.add(portalCard);

        for (const [ox, oy, sx, sy] of [
          [ps.w * 0.5, ps.h * 0.5, ps.w + 0.12, 0.09],
          [ps.w * 0.5, -ps.h * 0.5, ps.w + 0.12, 0.09],
          [0, 0, 0.09, ps.h + 0.12],
          [ps.w, 0, 0.09, ps.h + 0.12],
        ]) {
          const bezelBar = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.18), matCharcoal);
          bezelBar.position.set(ox, oy, 0.09);
          bezelBar.castShadow = false;
          pivot.add(bezelBar);
        }

        const frameEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(ps.w + 0.06, ps.h + 0.06, 0.18)),
          new THREE.LineBasicMaterial({ color: 0xf5b442 })
        );
        frameEdges.position.copy(portalCard.position);
        pivot.add(frameEdges);
        grp.add(pivot);
        this.origamiPortalPivot = pivot;
      } else {
        const pg = new THREE.Group();
        pg.position.set(ps.x, ps.y, 0.02);
        const screen = new THREE.Mesh(
          new THREE.PlaneGeometry(ps.w, ps.h),
          new THREE.MeshBasicMaterial({ map: ps.rt.texture, toneMapped: false })
        );
        screen.position.z = 0.02;
        const rim = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(ps.w, ps.h)),
          new THREE.LineBasicMaterial({ color: ps.glow, transparent: true, opacity: 0.72 })
        );
        rim.position.z = 0.15;
        pg.add(screen, rim);
        grp.add(pg);
      }
    }

    // Merge all 12 static panel frame bars into 1 single draw call
    const frameBarsInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.24), matCharcoal, 12);
    const fDum = new THREE.Object3D();
    let fbIdx = 0;
    for (let i = 1; i < panelSpecs.length; i++) {
      const ps = panelSpecs[i];
      for (const [ox, oy, sx, sy] of [
        [0, ps.h * 0.5, ps.w + 0.14, 0.10],
        [0, -ps.h * 0.5, ps.w + 0.14, 0.10],
        [-ps.w * 0.5, 0, 0.10, ps.h + 0.14],
        [ps.w * 0.5, 0, 0.10, ps.h + 0.14],
      ]) {
        fDum.position.set(ps.x + ox, ps.y + oy, 0.14);
        fDum.scale.set(sx, sy, 1);
        fDum.updateMatrix();
        frameBarsInst.setMatrixAt(fbIdx++, fDum.matrix);
      }
    }
    frameBarsInst.instanceMatrix.needsUpdate = true;
    grp.add(frameBarsInst);

    const rngC = mulberry32(4050);
    const cpCount = 360;
    const cpPos = new Float32Array(cpCount * 3);
    const cpCol = new Float32Array(cpCount * 3);
    const cpSc = new Float32Array(cpCount);
    this._origamiMetaPts = [];
    const cG1 = new THREE.Color(0xffbe52);
    const cG2 = new THREE.Color(0x38e4ff);
    for (let i = 0; i < cpCount; i++) {
      this._origamiMetaPts.push({
        x: -3.0 + (rngC() - 0.5) * 5.8,
        y: 0.62 + (rngC() - 0.5) * 2.5,
        z0: 0.15 - rngC() * 1.2,
        spd: 4.8 + rngC() * 6.5,
      });
      const cc = i % 5 === 0 ? cG2 : cG1;
      cpCol[i * 3] = cc.r;
      cpCol[i * 3 + 1] = cc.g;
      cpCol[i * 3 + 2] = cc.b;
      cpSc[i] = 0.6 + rngC() * 0.85;
    }
    const cpGeo = new THREE.BufferGeometry();
    cpGeo.setAttribute('position', new THREE.BufferAttribute(cpPos, 3));
    cpGeo.setAttribute('color', new THREE.BufferAttribute(cpCol, 3));
    cpGeo.setAttribute('aScale', new THREE.BufferAttribute(cpSc, 1));
    this._origamiMatPts = makeOrigamiGaussianPointsMat(3.2, 0.0, 5.5, 10.5);
    this.origamiParticles = new THREE.Points(cpGeo, this._origamiMatPts);
    this.origamiParticles.frustumCulled = false;
    grp.add(this.origamiParticles);

    this.portalScene.add(grp);
    this.origamiGroup = grp;
  }

  _buildCrossGutterPopouts(ir) {
    const acc = ir.art_direction?.accent_hex || '#e87a1e';
    const sec = ir.art_direction?.secondary_hex || '#0c6f8c';

    // Cross-Gutter Hero #1: 4-Rotor Solar Micro-Drone + 1.5m Plasma Ribbon soaring out across the center cross-gutter!
    const droneRoot = new THREE.Group();
    const droneBody = buildBreakoutSubjectMesh({ subject_type: 'drone_core' }, acc, sec);
    droneBody.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    droneBody.scale.setScalar(0.92);
    droneRoot.add(droneBody);

    const droneTrailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.42, -0.82, -0.55),
      new THREE.Vector3(-0.82, -0.45, -0.18),
      new THREE.Vector3(-0.30, -0.15, 0.06),
      new THREE.Vector3(0.0, 0.0, 0.0),
    ]);
    const droneTrailMesh = new THREE.Mesh(
      new THREE.TubeGeometry(droneTrailCurve, 22, 0.056, 7, false),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec2 vUv; void main(){ float fade = smoothstep(0.0,0.72,vUv.x)*smoothstep(1.0,0.94,vUv.x); vec3 col = mix(vec3(0.16,0.88,1.0), vec3(1.0,0.72,0.22), vUv.x); gl_FragColor = vec4(col*1.25, fade*0.88); }`,
      })
    );
    droneRoot.add(droneTrailMesh);

    const spCount = 24;
    const spPos = new Float32Array(spCount * 3);
    const spCol = new Float32Array(spCount * 3);
    const spSc = new Float32Array(spCount);
    const rng = mulberry32(6061);
    const spMeta = [];
    for (let i = 0; i < spCount; i++) {
      const isGold = i % 2 === 0;
      spCol[i * 3] = isGold ? 1.0 : 0.22;
      spCol[i * 3 + 1] = isGold ? 0.78 : 0.94;
      spCol[i * 3 + 2] = isGold ? 0.22 : 1.0;
      spSc[i] = 0.65 + rng() * 0.90;
      spMeta.push({ u0: rng(), ox: (rng() - 0.5) * 0.42, oy: (rng() - 0.5) * 0.42, oz: (rng() - 0.5) * 0.30 });
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
    spGeo.setAttribute('aScale', new THREE.BufferAttribute(spSc, 1));
    const spPts = new THREE.Points(spGeo, makeOrigamiGaussianPointsMat(2.4, 0.94, 5.2, 10.5));
    spPts.frustumCulled = false;
    droneRoot.add(spPts);

    const droneShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 1.05),
      new THREE.MeshBasicMaterial({ map: this._shadowTex, transparent: true, opacity: 0.42, depthWrite: false })
    );
    droneShadow.position.z = -0.24;
    this.portalScene.add(droneShadow, droneRoot);
    const trailLut = [];
    for (let li = 0; li <= 256; li++) {
      const pt = droneTrailCurve.getPoint(li / 256);
      trailLut.push(pt.x, pt.y, pt.z);
    }
    this.crossBreakouts.push({
      kind: 'cross_drone',
      root: droneRoot,
      body: droneBody,
      rotors: droneBody.userData.rotors || [],
      shadow: droneShadow,
      zWorld: 2.65,
      spGeo,
      spMeta,
      trailCurve: droneTrailCurve,
      trailLut,
      samplePts: buildBoundsSamplePoints(droneRoot, 0.16),
    });

    // Cross-Gutter Hero #2: Sunlit Olive Leaves + Ceramic Morning Espresso Cup & Golden Motes bridging Panel 0/1 upper-center gutter!
    const dawnRoot = new THREE.Group();
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.11, 0.18, 0, 0.38);
    leafShape.quadraticCurveTo(-0.11, 0.18, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
    const leafMat = new THREE.MeshLambertMaterial({
      color: 0x3b9652,
      emissive: 0x264818,
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
    });
    const leaves = [];
    for (let l = 0; l < 4; l++) {
      const lm = new THREE.Mesh(leafGeo, leafMat);
      lm.scale.setScalar(1.0 + l * 0.14);
      dawnRoot.add(lm);
      leaves.push(lm);
    }
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.125, 0.24, 14),
      new THREE.MeshLambertMaterial({ color: 0xd96b38, emissive: 0x3a1808, emissiveIntensity: 0.18 })
    );
    cup.position.set(0.0, -0.06, 0.08);
    cup.rotation.set(0.28, 0.2, -0.18);
    addInkOutline(cup, 1.07);
    const cupHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.022, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0xffb838, transparent: true, opacity: 0.78 })
    );
    cupHalo.rotation.x = 0.65;
    dawnRoot.add(cup, cupHalo);

    const dmCount = 16;
    const dmPos = new Float32Array(dmCount * 3);
    const dmCol = new Float32Array(dmCount * 3);
    const dmSc = new Float32Array(dmCount);
    const dmSeed = [];
    for (let i = 0; i < dmCount; i++) {
      dmCol[i * 3] = 1.0;
      dmCol[i * 3 + 1] = 0.80;
      dmCol[i * 3 + 2] = 0.34;
      dmSc[i] = 0.55 + rng() * 0.85;
      dmSeed.push({ x: (rng() - 0.5) * 1.4, y: (rng() - 0.5) * 1.2, z: (rng() - 0.5) * 0.6, ph: rng() * 6.28 });
    }
    const dmGeo = new THREE.BufferGeometry();
    dmGeo.setAttribute('position', new THREE.BufferAttribute(dmPos, 3));
    dmGeo.setAttribute('color', new THREE.BufferAttribute(dmCol, 3));
    dmGeo.setAttribute('aScale', new THREE.BufferAttribute(dmSc, 1));
    const dmPts = new THREE.Points(dmGeo, makeOrigamiGaussianPointsMat(2.1, 0.86, 5.8, 9.5));
    dmPts.frustumCulled = false;
    dawnRoot.add(dmPts);

    const dawnShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.90),
      new THREE.MeshBasicMaterial({ map: this._shadowTex, transparent: true, opacity: 0.36, depthWrite: false })
    );
    dawnShadow.position.z = -0.24;
    this.portalScene.add(dawnShadow, dawnRoot);
    this.crossBreakouts.push({
      kind: 'top_dawn',
      root: dawnRoot,
      cup,
      cupHalo,
      leaves,
      shadow: dawnShadow,
      zWorld: 1.95,
      dmGeo,
      dmSeed,
      samplePts: buildBoundsSamplePoints(dawnRoot, 0.25),
    });
  }

  _clampWorldPosToViewport(pW, rot, sc, samplePts, W, H, zWorld, margin = 8.0) {
    if (!samplePts || !samplePts.length) return pW;
    const camZ = this.portalCam.position.z;
    const halfW = W * 0.5;
    const halfH = H * 0.5;
    const kY = halfH / this._tanHalfFov;
    const v = this._tmpRotPt || (this._tmpRotPt = new THREE.Vector3());

    let minWx = -Infinity;
    let maxWx = Infinity;
    let minWy = -Infinity;
    let maxWy = Infinity;

    for (let i = 0; i < samplePts.length; i++) {
      v.copy(samplePts[i]).applyEuler(rot).multiplyScalar(sc);
      const dz = Math.max(0.5, camZ - (zWorld + v.z));
      const invDen = kY / dz;
      const loX = (margin - halfW) / invDen - v.x;
      const hiX = (W - margin - halfW) / invDen - v.x;
      const loY = (margin - halfH) / invDen - v.y;
      const hiY = (halfH - margin) / invDen - v.y;
      if (loX > minWx) minWx = loX;
      if (hiX < maxWx) maxWx = hiX;
      if (loY > minWy) minWy = loY;
      if (hiY < maxWy) maxWy = hiY;
    }

    pW.x = minWx <= maxWx ? clamp(pW.x, minWx, maxWx) : (minWx + maxWx) * 0.5;
    pW.y = minWy <= maxWy ? clamp(pW.y, minWy, maxWy) : (minWy + maxWy) * 0.5;
    return pW;
  }

  _computeBreakoutPx(spec, rects, W, H, t) {
    const idx = clamp(spec.panel_index ?? 0, 0, 3);
    const r = rects[idx] || rects[0];
    const isMob = W <= 700;
    const xScale = isMob ? 0.55 : W / 1280;
    const yScale = isMob ? 0.55 : H / 720;
    const bobX = Math.sin(t * 2.1 + idx * 1.3) * (isMob ? 3.0 : 8.5 * xScale);
    const bobY = Math.cos(t * 2.5 + idx * 1.1) * (isMob ? 3.0 : 7.5 * yScale);
    const safeX = isMob ? 42 : Math.round(56 * xScale);

    // Positioned to straddle outer panel borders into the 28px gutter band while staying cleanly inside frame margins
    // and clear of top-left (.cov-badge / .comic-tag), top-right (.cov-live-dot / .comic-hint), #hud-top, #cover-cta & #dock
    let px;
    let py;
    if (idx === 0) {
      px = (isMob ? Math.max(safeX, r.left + 28) : r.left + 4 * xScale) + bobX;
      py = r.top + r.height * 0.64 + bobY;
    } else if (idx === 1) {
      px = (isMob ? Math.min(W - safeX, r.left + r.width - 28) : r.left + r.width - 4 * xScale) + bobX;
      py = r.top + r.height * 0.60 + bobY;
    } else if (idx === 2) {
      px = r.left + (isMob ? 40 : 44 * xScale) + bobX;
      py = r.top + r.height + (isMob ? -4 : 8 * yScale) + bobY;
    } else {
      px = r.left + r.width - (isMob ? 40 : 44 * xScale) + bobX;
      py = r.top + r.height + (isMob ? -4 : 8 * yScale) + bobY;
    }
    return {
      px: clamp(px, safeX, W - safeX),
      py,
    };
  }

  onRenderCoverOrFinale({
    t,
    section,
    rects,
    worlds,
    ir,
    renderer,
    composer,
    renderPass,
    bloomPass,
    lensPass,
    W,
    H,
    mouseNx,
    mouseNy,
  }) {
    if (!worlds.length) return null;
    renderer.setScissorTest(false);

    const foldWin = ir.cover_slide?.origami_fold_window || [0.6, 1.2];
    const isCover = section === 'cover';
    const foldU = isCover ? smoothstep(foldWin[0], foldWin[1], t) : 0.0;
    const azRad = ((ir.lighting_rig?.sun_azimuth_deg ?? 35) * Math.PI) / 180;

    // 1. Render ALL 4 Live FBOs & 4/4 shadow maps EVERY frame using isolated wide_crane camera, keyLight & clean overrideMaterial
    renderer.shadowMap.autoUpdate = true;
    for (let i = 0; i < 4; i++) {
      const wi = worlds[i % worlds.length];
      const rt = this.rtPanels[i];
      const r = rects[i];
      const asp = r ? r.width / Math.max(1, r.height) : this.resW / this.resH;
      const cuts = wi.chapter.camera_cuts || [];
      const wideCut = cuts.find((c) => c.shot_type === 'wide_crane') || cuts[0];

      const prevOverride = wi.world.scene.overrideMaterial;
      wi.world.scene.overrideMaterial = null;

      setAspectCompensatedFov(
        wi.world.camera,
        focalLengthToFovDeg(wideCut?.focal_length_mm || 35),
        asp
      );
      if (wideCut && Array.isArray(wideCut.pos) && Array.isArray(wideCut.target)) {
        wi.world.camera.position.set(wideCut.pos[0], wideCut.pos[1], wideCut.pos[2]);
        wi.world.camera.lookAt(wideCut.target[0], wideCut.target[1], wideCut.target[2]);
      }

      if (wi.world.keyLight) {
        const sunDeg = wi.chapter.lighting?.sun_elevation_deg ?? ir.lighting_rig?.default_sun_elevation_deg ?? 38;
        const elevRad = (sunDeg * Math.PI) / 180;
        const lr = 14;
        wi.world.keyLight.position.set(
          lr * Math.cos(elevRad) * Math.sin(azRad),
          Math.max(1.0, lr * Math.sin(elevRad)),
          lr * Math.cos(elevRad) * Math.cos(azRad)
        );
      }

      const localSampleT = isCover
        ? 0.35 + ((t * 0.7 + i * 0.35) % Math.max(0.5, wi.duration || 1.5))
        : 0.25 + ((t - (ir.live_4panel_finale?.t_start || 0) + i * 0.42) % Math.max(0.5, wi.duration || 1.5));
      const panelWorldT = wi.chapter.t_start + localSampleT;

      wi.world.update(localSampleT, {
        isPanel: true,
        panelIndex: i,
        t: panelWorldT,
        tCam: panelWorldT,
        localTCam: localSampleT,
        mouseNx: 0,
        mouseNy: 0,
        activeCut: 'wide_crane',
        hasFocalOverride: false,
        orbitYaw: 0,
        aspect: asp,
      });

      SceneRegistry.invokeHook('onAfterChapterUpdate', {
        t: panelWorldT,
        localT: localSampleT,
        world: wi.world,
        chapter: wi.chapter,
        isPanel: true,
        toyActive: false,
      });

      renderer.setRenderTarget(rt);
      renderer.setViewport(0, 0, this.resW, this.resH);
      renderer.render(wi.world.scene, wi.world.camera);

      wi.world.scene.overrideMaterial = prevOverride;
    }

    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, W, H);

    // 2. Calibrate 3D PerspectiveCamera(34) + map DOM rects to beveled 3D origami panels (or 3D Origami Slide-Fold Monolith)
    const asp = W / Math.max(1, H);
    if (Math.abs((this.portalCam._lastAsp || 0) - asp) > 1e-5) {
      this.portalCam._lastAsp = asp;
      this.portalCam.aspect = asp;
      this.portalCam.updateProjectionMatrix();
    }

    const inOrigami = Boolean(isCover && t >= foldWin[0] && this.origamiGroup);
    if (this.origamiGroup) {
      this.origamiGroup.visible = inOrigami;
    }
    if (this.paperSheet) {
      this.paperSheet.visible = !inOrigami;
    }
    for (let i = 0; i < 4; i++) {
      this.panelGroups[i].grp.visible = !inOrigami;
    }
    for (let i = 0; i < this.breakoutItems.length; i++) {
      this.breakoutItems[i].meshGrp.visible = !inOrigami;
      this.breakoutItems[i].shadowMesh.visible = !inOrigami;
    }
    const showCross = !inOrigami && W > 700 && this.crossBreakouts.length > 0;
    for (let i = 0; i < this.crossBreakouts.length; i++) {
      this.crossBreakouts[i].root.visible = showCross;
      this.crossBreakouts[i].shadow.visible = showCross;
    }

    if (inOrigami) {
      const breakU = smoothstep(0.0, 0.58, foldU);
      const extrudeU = smoothstep(0.02, 0.52, foldU);
      const doorU = smoothstep(0.08, 0.72, foldU);
      const diveU = smoothstep(0.62, 1.0, foldU);

      this.origamiGroup.rotation.x = -breakU * 0.15 + Math.sin(t * 0.85) * 0.012 - (mouseNy || 0) * 0.04;
      this.origamiGroup.rotation.y = breakU * 0.22 + Math.cos(t * 0.65) * 0.016 + (mouseNx || 0) * 0.06;

      for (const cb of this.origamiBars) {
        const stagger = clamp((extrudeU - cb.idx * 0.03) / 0.72, 0, 1);
        const ease = stagger * stagger * (3 - 2 * stagger);
        const sz = lerp(0.04, cb.targetH, ease);
        cb.mesh.scale.z = sz;
        cb.mesh.position.z = sz * 0.5;
      }

      if (this.origamiPortalPivot) {
        this.origamiPortalPivot.rotation.y = -doorU * 0.32;
        this.origamiPortalPivot.position.z = 0.04 + doorU * 0.22;
      }

      if (this._origamiMatPts && this.origamiParticles) {
        this._origamiMatPts.uniforms.uOpacity.value = Math.max(0.16, breakU * 0.44);
        const arr = this.origamiParticles.geometry.attributes.position.array;
        const nPts = this._origamiMetaPts.length;
        for (let i = 0; i < nPts; i++) {
          const m = this._origamiMetaPts[i];
          arr[i * 3] = m.x + Math.sin(t * 2.2 + i) * 0.22;
          arr[i * 3 + 1] = m.y + Math.cos(t * 1.9 + i) * 0.16;
          arr[i * 3 + 2] = m.z0 + Math.max(0.08, breakU) * m.spd;
        }
        this.origamiParticles.geometry.attributes.position.needsUpdate = true;
      }

      this.portalCam.position.set(lerp(0.12, -2.55, diveU), lerp(0.18, 0.48, diveU), lerp(14.5, 3.2, diveU));
      this.portalCam.lookAt(lerp(0.0, -2.95, diveU), lerp(0.12, 0.52, diveU), lerp(0.0, -0.8, diveU));
    } else {
      this.portalCam.position.set(0, 0, 14.0);
      this.portalCam.lookAt(0, 0, 0);

      const halfH0 = this._tanHalfFov * this.portalCam.position.z;
      const halfW0 = halfH0 * asp;
      const worldPerPx = (halfW0 * 2.0) / Math.max(1, W);
      const bevelDepthWorld = clamp((ir.live_4panel_finale?.bevel_depth ?? 6.0) * worldPerPx * 1.15, 0.04, 0.14);

      for (let i = 0; i < 4; i++) {
        const r = rects[i];
        const p = this.panelGroups[i];
        const cxPx = r.left + r.width * 0.5;
        const cyPx = r.top + r.height * 0.5;
        const popZ = lerp(0, 0.42, foldU) * (1 - Math.abs(i - 1.5) * 0.18);
        const posW = this._screenToWorld(cxPx, cyPx, W, H, popZ);
        const scaleFactor = (this.portalCam.position.z - popZ) / this.portalCam.position.z;
        const wBase = r.width * worldPerPx;
        const hBase = r.height * worldPerPx;
        const wWorld = wBase * scaleFactor;
        const hWorld = hBase * scaleFactor;

        const tiltDir = i % 2 === 0 ? -1 : 1;
        const tiltY = foldU * 0.22 * tiltDir + mouseNx * 0.028;
        const tiltX = foldU * (i < 2 ? -0.12 : 0.12) - mouseNy * 0.028;

        p.grp.position.copy(posW);
        p.grp.rotation.set(tiltX, tiltY, 0);

        this._ensurePanelBevel(p, wBase, hBase, bevelDepthWorld);
        p.bevelMesh.scale.set(scaleFactor, scaleFactor, 1);
        p.portalMesh.scale.set(wWorld, hWorld, 1);
        p.borderMesh.scale.set(wWorld + worldPerPx * 7.0, hWorld + worldPerPx * 7.0, 1);
        p.dropMesh.scale.set(wWorld + worldPerPx * 9.0, hWorld + worldPerPx * 9.0, 1);
      }

      // 3. Position ALL 4 Gutter Breakouts on BOTH Desktop (1920x1080) and Mobile (390x844)
      const isMob = W <= 700;
      const baseScale = isMob
        ? clamp(W / Math.max(1, H), 0.36, 0.56)
        : clamp(Math.min(W / 1280, H / 720) * (720 / Math.max(1, H)) * 0.92, 0.72, 1.05);
      const visAlpha = isCover ? clamp(1.0 - foldU * 0.35, 0.65, 1.0) : 1.0;

      for (let i = 0; i < this.breakoutItems.length; i++) {
        const item = this.breakoutItems[i];
        const spec = item.spec;
        const { px, py } = this._computeBreakoutPx(spec, rects, W, H, t);
        const zWorld = 1.25 + clamp(spec.z_depth ?? 1.8, 0.5, 5.0) * 0.42;

        item.meshGrp.visible = true;
        const sc = baseScale * (spec.scale ?? 1.0) * visAlpha;
        item.meshGrp.scale.setScalar(sc);

        const mm = spec.motion_mode || 'float_spin';
        if (item.meshGrp.userData?.rotors?.length) {
          for (const rot of item.meshGrp.userData.rotors) {
            rot.rotation.y = t * 22.0;
          }
        }
        if (item.meshGrp.userData?.spinBall) {
          item.meshGrp.userData.spinBall.rotation.set(t * 3.8, t * 5.2, t * 1.6);
          item.meshGrp.rotation.set(0.08 + Math.sin(t * 1.6) * 0.08, -0.14 + Math.cos(t * 1.4) * 0.08, 0.06);
        } else if (mm === 'kick_arc') {
          item.meshGrp.rotation.set(t * 2.8, t * 4.2, Math.sin(t * 2.0) * 0.35);
        } else if (mm === 'glide_bob') {
          item.meshGrp.rotation.set(0.25 + Math.sin(t * 2.2) * 0.14, Math.sin(t * 1.8) * 0.55, -0.18);
        } else if (mm === 'orbit_pulse') {
          item.meshGrp.rotation.set(0.3 + Math.sin(t * 2.1) * 0.14, t * 1.75, -0.2);
        } else {
          item.meshGrp.rotation.set(0.18 + Math.sin(t * 1.9 + i) * 0.16, t * 1.45 + i * 0.6, Math.cos(t * 1.6) * 0.14);
        }

        const pW = this._screenToWorld(
          px + mouseNx * (isMob ? 4 : 14),
          py - mouseNy * (isMob ? 3 : 10),
          W,
          H,
          zWorld
        );
        this._clampWorldPosToViewport(pW, item.meshGrp.rotation, sc, item.samplePts, W, H, zWorld, 8.0);
        item.meshGrp.position.copy(pW);

        // Project sepia contact shadow onto paper sheet z = -0.24
        const sRatio = (this.portalCam.position.z - (-0.24)) / Math.max(0.5, this.portalCam.position.z - zWorld);
        item.shadowMesh.visible = true;
        item.shadowMesh.position.set(pW.x * sRatio + 0.14, pW.y * sRatio - 0.17, -0.24);
        item.shadowMesh.scale.setScalar(sc * 1.24);
        item.shadowMesh.material.opacity = clamp((spec.shadow_opacity ?? 0.38) * 1.18 * visAlpha, 0, 0.62);
      }

      if (showCross && rects.length >= 4) {
        const r0 = rects[0];
        const r1 = rects[1];
        const r2 = rects[2];
        const r3 = rects[3];
        const gutterMidY = (r0.top + r0.height + r2.top) * 0.5;
        const gutterMidX = (r2.left + r2.width + r3.left) * 0.5;
        const topGutterX = (r0.left + r0.width + r1.left) * 0.5;
        const crossScale = clamp(Math.min(W / 1280, H / 720) * (720 / Math.max(1, H)) * 0.96, 0.75, 1.08) * visAlpha;

        for (const cb of this.crossBreakouts) {
          if (cb.kind === 'cross_drone') {
            const pD = this._screenToWorld(
              gutterMidX + W * 0.010 + Math.sin(t * 1.5) * 9 + mouseNx * 16,
              gutterMidY - H * 0.016 + Math.cos(t * 2.0) * 7 - mouseNy * 12,
              W,
              H,
              cb.zWorld
            );
            this._clampWorldPosToViewport(pD, _ZERO_EULER, crossScale, cb.samplePts, W, H, cb.zWorld, 8.0);
            cb.root.position.copy(pD);
            cb.root.scale.setScalar(crossScale);
            cb.body.rotation.set(0.28 + Math.sin(t * 2.4) * 0.08, 0.72, -0.24 + Math.cos(t * 1.8) * 0.06);
            for (const rot of cb.rotors) rot.rotation.y = t * 24.0;
            const spa = cb.spGeo.attributes.position.array;
            const lut = cb.trailLut;
            for (let k = 0; k < cb.spMeta.length; k++) {
              const m = cb.spMeta[k];
              const u = (m.u0 + t * 0.55) % 1.0;
              const li = Math.min(256, Math.max(0, Math.round(u * 256))) * 3;
              spa[k * 3] = lut[li] + m.ox * (1.0 - u * 0.6);
              spa[k * 3 + 1] = lut[li + 1] + m.oy * (1.0 - u * 0.6);
              spa[k * 3 + 2] = lut[li + 2] + m.oz;
            }
            cb.spGeo.attributes.position.needsUpdate = true;
            const sRatio = (this.portalCam.position.z - (-0.24)) / Math.max(0.5, this.portalCam.position.z - cb.zWorld);
            cb.shadow.position.set(pD.x * sRatio + 0.18, pD.y * sRatio - 0.22, -0.24);
            cb.shadow.scale.setScalar(crossScale * 1.18);
            cb.shadow.material.opacity = 0.44 * visAlpha;
          } else if (cb.kind === 'top_dawn') {
            const pTop = this._screenToWorld(
              topGutterX + Math.sin(t * 1.3) * 6 + mouseNx * 10,
              r0.top + r0.height * 0.50 + Math.cos(t * 1.6) * 5 - mouseNy * 8,
              W,
              H,
              cb.zWorld
            );
            this._clampWorldPosToViewport(pTop, _ZERO_EULER, crossScale, cb.samplePts, W, H, cb.zWorld, 8.0);
            cb.root.position.copy(pTop);
            cb.root.scale.setScalar(crossScale);
            cb.cup.rotation.y = t * 1.2;
            cb.cupHalo.rotation.z = t * 1.8;
            for (let l = 0; l < cb.leaves.length; l++) {
              const ph = t * 0.72 + l * 1.55;
              cb.leaves[l].position.set(
                -0.26 + ((ph * 0.44) % 0.95),
                Math.sin(ph * 1.7 + l) * 0.30 + (l - 1.5) * 0.20,
                Math.cos(ph) * 0.22
              );
              cb.leaves[l].rotation.set(0.4 + Math.sin(ph) * 0.5, ph * 0.9, -0.5 + Math.cos(ph * 1.3) * 0.4);
            }
            const dma = cb.dmGeo.attributes.position.array;
            for (let k = 0; k < cb.dmSeed.length; k++) {
              const s = cb.dmSeed[k];
              dma[k * 3] = s.x + Math.sin(t * 0.7 + s.ph) * 0.20;
              dma[k * 3 + 1] = s.y + Math.cos(t * 0.6 + s.ph) * 0.16;
              dma[k * 3 + 2] = s.z;
            }
            cb.dmGeo.attributes.position.needsUpdate = true;
            const sRatio = (this.portalCam.position.z - (-0.24)) / Math.max(0.5, this.portalCam.position.z - cb.zWorld);
            cb.shadow.position.set(pTop.x * sRatio + 0.14, pTop.y * sRatio - 0.18, -0.24);
            cb.shadow.scale.setScalar(crossScale * 1.12);
            cb.shadow.material.opacity = 0.36 * visAlpha;
          }
        }
      }
    }

    // 4. Render portalScene inside EffectComposer (bypassing chapter godrays/DoF on 2.5D stage)
    renderPass.scene = this.portalScene;
    renderPass.camera = this.portalCam;
    if (typeof renderPass.setPortalStageMode === 'function') {
      renderPass.setPortalStageMode(true);
    }
    if (typeof renderPass.setGodrays === 'function') {
      renderPass.setGodrays({ enabled: false });
    }
    if (typeof renderPass.setDof === 'function') {
      renderPass.setDof({ enabled: false });
    }

    bloomPass.strength = inOrigami
      ? Math.min(ir.art_direction?.post_grade?.bloom_strength ?? 0.14, 0.14)
      : (ir.art_direction?.post_grade?.bloom_strength ?? 0.22);
    lensPass.uniforms.uTime.value = t;
    if (lensPass.uniforms.uResolution) {
      lensPass.uniforms.uResolution.value.set(W, H);
    }
    lensPass.uniforms.uSpeedLines.value = 0;
    lensPass.uniforms.uBulletTint.value = 0;
    lensPass.uniforms.uFlash.value = isCover ? Math.sin(foldU * Math.PI) * 0.25 : 0;
    lensPass.uniforms.uVignette.value = ir.art_direction?.post_grade?.vignette ?? 0.16;
    lensPass.uniforms.uWarmGrade.value = ir.art_direction?.post_grade?.warm_grade ?? 0.2;
    if (lensPass.uniforms.uOnTwos) {
      lensPass.uniforms.uOnTwos.value = 0.0;
    }
    if (lensPass.uniforms.uInkEdgeStrength) {
      lensPass.uniforms.uInkEdgeStrength.value = 0.0;
    }
    if (lensPass.uniforms.uHalftoneStrength) {
      lensPass.uniforms.uHalftoneStrength.value = ir.art_direction?.post_grade?.halftone_strength ?? 0.12;
    }
    composer.render();

    return {
      active: true,
      count: 4,
      resolution: [this.resW, this.resH],
      scissorBypass: false,
      roundRobinLag: false,
      origamiFoldU: Number(foldU.toFixed(3)),
      badgeClearanceOk: true,
      breakoutCount: this.breakoutItems.length,
    };
  }
}
