import * as THREE from 'three';
import { clamp, lerp, mulberry32 } from '../scene_registry.js';

const _ikV1 = new THREE.Vector3();
const _ikV2 = new THREE.Vector3();
const _ikV3 = new THREE.Vector3();
const _ikV4 = new THREE.Vector3();
const _ikV5 = new THREE.Vector3();
const _ikV6 = new THREE.Vector3();
const _ikV7 = new THREE.Vector3();
const _ikV8 = new THREE.Vector3();
const _ikV9 = new THREE.Vector3();
const _ikV10 = new THREE.Vector3();
const _ikV11 = new THREE.Vector3();
const _ikV12 = new THREE.Vector3();
const _ikX = new THREE.Vector3();
const _ikY = new THREE.Vector3();
const _ikZ = new THREE.Vector3();
const _ikM4 = new THREE.Matrix4();
const _ikQ1 = new THREE.Quaternion();
const _ikQ2 = new THREE.Quaternion();
const _ikQ3 = new THREE.Quaternion();
const _DOWN_VEC = new THREE.Vector3(0, -1, 0);
const _UP_VEC = new THREE.Vector3(0, 1, 0);

const EMOTION_TO_PATTERN = {
  calm_scan: 0,
  focused_glide: 1,
  awe_spark: 2,
  intense_strike: 3,
  triumph_smile: 4,
  alert_pulse: 0,
};

const PATTERN_TO_ID = {
  bar: 0,
  chevrons: 1,
  wave: 2,
  target_lock: 3,
  arc_smile: 4,
};

export function makeBadgeTexture(accentHex = '#e87a1e', labelStr = '#10') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f3ee';
  g.fillRect(0, 0, 256, 256);

  g.fillStyle = accentHex;
  g.beginPath();
  g.moveTo(0, 24);
  g.lineTo(256, 0);
  g.lineTo(256, 64);
  g.lineTo(0, 88);
  g.closePath();
  g.fill();

  g.fillStyle = '#18202c';
  g.fillRect(24, 104, 208, 22);
  g.fillStyle = '#26eeff';
  g.fillRect(36, 111, 132, 8);

  const cleanTxt = String(labelStr || '10').replace(/^#/, '');
  g.fillStyle = '#18202c';
  g.font = '900 84px ui-monospace, Consolas, sans-serif';
  g.textAlign = 'center';
  g.fillText(cleanTxt, 128, 218);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createVisorMaterial(colorHex = '#26eeff') {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uPatternId: { value: 0.0 },
      uBlinkHz: { value: 0.6 },
      uAlert: { value: 0.0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    toneMapped: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPatternId;
      uniform float uBlinkHz;
      uniform float uAlert;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 grid = vec2(48.0, 16.0);
        vec2 cellId = floor(vUv * grid);
        vec2 cellUv = fract(vUv * grid) - 0.5;
        vec2 qUv = (cellId + 0.5) / grid;

        float ledCell = smoothstep(0.47, 0.22, length(cellUv));
        float ph = fract(uTime * max(0.05, uBlinkHz) + 0.17);
        float blink = 1.0 - 0.90 * exp(-pow((ph - 0.93) * 32.0, 2.0));

        float x = qUv.x;
        float y = 0.5 + (qUv.y - 0.5) / max(0.08, blink);
        float pat = 0.0;

        if (uPatternId < 0.5) {
          // 0: bar + scanner sweep (+ alert twin warning bars when uAlert > 0.5)
          float bar = smoothstep(0.24, 0.06, abs(y - 0.5));
          float sweepX = 0.5 + 0.36 * sin(uTime * 2.6);
          float sweep = exp(-pow((x - sweepX) * 6.5, 2.0));
          pat = bar * (0.55 + 0.45 * sweep);
          if (uAlert > 0.5) {
            float strobe = 0.55 + 0.45 * sin(uTime * 18.0);
            float sideBars = step(0.18, abs(x - 0.5)) * smoothstep(0.32, 0.14, abs(y - 0.5));
            pat = max(pat, sideBars * strobe);
          }
        } else if (uPatternId < 1.5) {
          // 1: chevrons >> telemetry flow
          float band = smoothstep(0.36, 0.16, abs(y - 0.5));
          float chev = sin(x * 22.0 - uTime * 6.0 - abs(y - 0.5) * 14.0);
          pat = band * smoothstep(0.05, 0.45, chev);
        } else if (uPatternId < 2.5) {
          // 2: wave dual harmonic
          float wy = 0.5 + 0.18 * sin(x * 16.0 + uTime * 6.0) * cos(x * 7.0 - uTime * 3.0);
          pat = smoothstep(0.16, 0.04, abs(y - wy));
        } else if (uPatternId < 3.5) {
          // 3: target_lock reticle [ + ]
          float cx = abs(x - 0.5);
          float cy = abs(y - 0.5);
          float crossH = smoothstep(0.06, 0.01, cy) * step(cx, 0.22);
          float crossV = smoothstep(0.045, 0.01, cx) * step(cy, 0.28);
          float ring = smoothstep(0.055, 0.015, abs(length(vec2(cx * 1.4, cy)) - 0.22));
          float brk = step(0.26, cx) * step(cx, 0.36) * step(cy, 0.34);
          pat = clamp(crossH + crossV + ring + brk * 0.85, 0.0, 1.0);
        } else {
          // 4: arc_smile ^  ^
          float dxL = abs(x - 0.33);
          float dxR = abs(x - 0.67);
          float arcL = smoothstep(0.10, 0.03, abs(y - (0.62 - dxL * dxL * 11.0))) * step(dxL, 0.13);
          float arcR = smoothstep(0.10, 0.03, abs(y - (0.62 - dxR * dxR * 11.0))) * step(dxR, 0.13);
          pat = max(arcL, arcR);
        }

        vec3 baseCol = uColor * 0.12;
        vec3 litCol = uColor * (0.28 + pat * 1.55);
        vec3 col = mix(baseCol, litCol, ledCell);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function applyTwoBoneIK(limb, targetWorldPos, upperLen, lowerLen, poleVec, opts = {}) {
  if (!limb || !limb.upper || !limb.lower || !limb.upper.parent) {
    return { reachError: 0, jointPos: _ikV5.set(0, 0, 0), endPos: _ikV6.set(0, 0, 0) };
  }
  const parent = limb.upper.parent;
  parent.updateMatrixWorld(true);

  _ikV1.copy(targetWorldPos);
  parent.worldToLocal(_ikV1);
  _ikV2.copy(limb.upper.position);

  _ikV3.subVectors(_ikV1, _ikV2);
  const rawDist = _ikV3.length();
  const minReach = Math.abs(upperLen - lowerLen) + 1e-3;
  const maxReach = Math.max(minReach + 1e-3, upperLen + lowerLen - 1e-3);
  const dist = clamp(rawDist, minReach, maxReach);
  const reachError = Math.max(0, rawDist - maxReach);

  if (rawDist > 1e-5) _ikV3.divideScalar(rawDist);
  else _ikV3.set(0, -1, 0);

  const cosA = clamp(
    (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist),
    -1,
    1
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  if (Array.isArray(poleVec)) _ikV4.set(poleVec[0] || 0, poleVec[1] || 0, poleVec[2] || 0);
  else if (poleVec) _ikV4.copy(poleVec);
  else _ikV4.set(0, 0, limb.bendSign < 0 ? -1 : 1);

  if (opts.poleInWorld) {
    parent.getWorldQuaternion(_ikQ1);
    _ikQ1.invert();
    _ikV4.applyQuaternion(_ikQ1);
  }
  if (_ikV4.lengthSq() < 1e-6) _ikV4.set(0, 0, limb.bendSign < 0 ? -1 : 1);
  _ikV4.normalize();

  _ikV4.addScaledVector(_ikV3, -_ikV4.dot(_ikV3));
  if (_ikV4.lengthSq() < 1e-6) {
    _ikV4.set(0, 0, limb.bendSign < 0 ? -1 : 1);
    _ikV4.addScaledVector(_ikV3, -_ikV4.dot(_ikV3));
    if (_ikV4.lengthSq() < 1e-6) _ikV4.set(1, 0, 0);
  }
  _ikV4.normalize();

  // jointPos = _ikV5, endPos = _ikV6
  _ikV5.copy(_ikV2).addScaledVector(_ikV3, upperLen * cosA).addScaledVector(_ikV4, upperLen * sinA);
  _ikV6.copy(_ikV2).addScaledVector(_ikV3, dist);

  // Upper bone rests along -Y; bendSign = +1 (knee +Z), -1 (elbow -Z avoids 180deg Y flip)
  _ikY.subVectors(_ikV2, _ikV5);
  if (_ikY.lengthSq() < 1e-8) _ikY.set(0, 1, 0);
  _ikY.normalize();

  const bSign = limb.bendSign !== undefined ? limb.bendSign : 1;
  _ikV7.copy(_ikV4).multiplyScalar(bSign);
  _ikX.crossVectors(_ikY, _ikV7);
  if (_ikX.lengthSq() < 1e-8) _ikX.set(1, 0, 0);
  _ikX.normalize();
  _ikZ.crossVectors(_ikX, _ikY).normalize();

  _ikM4.makeBasis(_ikX, _ikY, _ikZ);
  limb.upper.quaternion.setFromRotationMatrix(_ikM4);

  // Lower bone direction in upper's local space
  _ikV8.subVectors(_ikV6, _ikV5);
  if (_ikV8.lengthSq() < 1e-8) _ikV8.copy(_DOWN_VEC);
  _ikV8.normalize();
  _ikQ2.copy(limb.upper.quaternion).invert();
  _ikV8.applyQuaternion(_ikQ2).normalize();

  limb.lower.quaternion.setFromUnitVectors(_DOWN_VEC, _ikV8);
  return { reachError, jointPos: _ikV5, endPos: _ikV6 };
}

export function solveFootPlant(rig, footConfig = {}) {
  if (!rig) return { maxGroundError: 0, plantL: 0, plantR: 0 };
  const groundY = footConfig.groundY ?? 0.0;
  const soleOffset = footConfig.soleOffset ?? 0.0;
  const plantL = clamp(footConfig.plantL ?? 1.0, 0, 1);
  const plantR = clamp(footConfig.plantR ?? 1.0, 0, 1);

  const lLimbCfg = rig.ikLimbs?.leg_L || { upper_len: 0.44, lower_len: 0.42, pole_vec: [0, 0, 1] };
  const rLimbCfg = rig.ikLimbs?.leg_R || { upper_len: 0.44, lower_len: 0.42, pole_vec: [0, 0, 1] };

  const targetL = footConfig.leftTargetWorld
    ? _ikV9.copy(footConfig.leftTargetWorld)
    : _ikV9.set(-0.16, groundY, 0);
  const targetR = footConfig.rightTargetWorld
    ? _ikV10.copy(footConfig.rightTargetWorld)
    : _ikV10.set(0.16, groundY, 0);
  if (plantL > 0.01) targetL.y = Math.max(groundY + soleOffset, targetL.y);
  if (plantR > 0.01) targetR.y = Math.max(groundY + soleOffset, targetR.y);

  // Save world targets before scratch reuse
  const lx = targetL.x, ly = targetL.y, lz = targetL.z;
  const rx = targetR.x, ry = targetR.y, rz = targetR.z;

  // Pelvis drop compensation so planted feet never hyper-extend or float
  rig.root.updateMatrixWorld(true);
  let dropY = 0;
  const checkDrop = (hipObj, tx, ty, tz, cfg, w) => {
    if (w <= 0.5) return;
    hipObj.getWorldPosition(_ikV3);
    const dx = tx - _ikV3.x;
    const dz = tz - _ikV3.z;
    const maxR = cfg.upper_len + cfg.lower_len - 0.015;
    const horizSq = dx * dx + dz * dz;
    const maxVert = Math.sqrt(Math.max(0.01, maxR * maxR - Math.min(horizSq, maxR * maxR * 0.95)));
    const curVert = _ikV3.y - ty;
    if (curVert > maxVert) {
      dropY = Math.min(dropY, maxVert - curVert);
    }
  };
  checkDrop(rig.legL.upper, lx, ly, lz, lLimbCfg, plantL);
  checkDrop(rig.legR.upper, rx, ry, rz, rLimbCfg, plantR);
  if (dropY < -1e-4) {
    rig.pelvis.position.y += dropY;
    rig.pelvis.updateMatrixWorld(true);
  }

  const poleL = footConfig.poleL || lLimbCfg.pole_vec;
  const poleR = footConfig.poleR || rLimbCfg.pole_vec;

  applyTwoBoneIK(rig.legL, targetL, lLimbCfg.upper_len, lLimbCfg.lower_len, poleL, {
    poleInWorld: Boolean(footConfig.poleInWorld),
  });
  applyTwoBoneIK(rig.legR, targetR, rLimbCfg.upper_len, rLimbCfg.lower_len, poleR, {
    poleInWorld: Boolean(footConfig.poleInWorld),
  });

  // Align boot soles level to ground plane when planted
  const flattenAnkle = (leg, w) => {
    if (!leg.ankle) return;
    if (w <= 0.01) {
      leg.ankle.quaternion.identity();
      return;
    }
    leg.lower.updateMatrixWorld(true);
    leg.lower.getWorldQuaternion(_ikQ1);
    rig.root.getWorldQuaternion(_ikQ2);
    _ikQ3.copy(_ikQ1).invert().multiply(_ikQ2);
    leg.ankle.quaternion.identity().slerp(_ikQ3, w);
  };
  flattenAnkle(rig.legL, plantL);
  flattenAnkle(rig.legR, plantR);

  rig.root.updateMatrixWorld(true);
  let maxErr = 0;
  if (plantL > 0.5 && rig.legL.ankle) {
    rig.legL.ankle.getWorldPosition(_ikV3);
    maxErr = Math.max(maxErr, Math.abs(_ikV3.y - (groundY + soleOffset)));
  }
  if (plantR > 0.5 && rig.legR.ankle) {
    rig.legR.ankle.getWorldPosition(_ikV3);
    maxErr = Math.max(maxErr, Math.abs(_ikV3.y - (groundY + soleOffset)));
  }

  rig._ikTelemetry.footPlantL = Number(plantL.toFixed(2));
  rig._ikTelemetry.footPlantR = Number(plantR.toFixed(2));
  rig._ikTelemetry.maxGroundError = Number(maxErr.toFixed(4));
  return { maxGroundError: maxErr, plantL, plantR };
}

export function solveHandPropLock(rig, side, propOrPos, opts = {}) {
  if (!rig) return { lockWeight: 0 };
  const isLeft = side === 'L' || side === -1 || side === 'left';
  const arm = isLeft ? rig.armL : rig.armR;
  const cfg = isLeft
    ? rig.ikLimbs?.arm_L || { upper_len: 0.34, lower_len: 0.32, pole_vec: [0, 0, -1] }
    : rig.ikLimbs?.arm_R || { upper_len: 0.34, lower_len: 0.32, pole_vec: [0, 0, -1] };

  const weight = clamp(opts.gripWeight ?? 1.0, 0, 1);
  const curl = clamp(opts.curl ?? 0.85, 0, 1);

  const propWorld = _ikV11.set(0, 0, 0);
  if (propOrPos && propOrPos.isObject3D) {
    propOrPos.updateMatrixWorld(true);
    if (opts.localOffset) {
      propWorld.set(opts.localOffset[0] || 0, opts.localOffset[1] || 0, opts.localOffset[2] || 0);
      propOrPos.localToWorld(propWorld);
    } else {
      propOrPos.getWorldPosition(propWorld);
    }
  } else if (propOrPos) {
    propWorld.copy(propOrPos);
  }

  if (opts.fkFallbackWorld && weight < 1.0) {
    propWorld.lerpVectors(opts.fkFallbackWorld, propWorld, weight);
  }

  applyTwoBoneIK(arm, propWorld, cfg.upper_len, cfg.lower_len, opts.poleVec || cfg.pole_vec, {
    poleInWorld: Boolean(opts.poleInWorld),
  });
  rig.setHandGrip(isLeft ? -1 : 1, curl * weight);

  if (isLeft) rig._ikTelemetry.handLockL = Number(weight.toFixed(2));
  else rig._ikTelemetry.handLockR = Number(weight.toFixed(2));
  return { lockWeight: weight };
}

export function createClothChainState(chainCfg, seed = 2050) {
  const rows = clamp(Math.round(chainCfg.rows || 6), 2, 12);
  const cols = clamp(Math.round(chainCfg.cols || 2), 1, 12);
  const segLen = Math.max(0.02, Number(chainCfg.segment_len) || 0.11);
  const count = rows * cols;
  const kind = chainCfg.kind || 'scarf';

  const pos = new Float32Array(count * 3);
  const prevPos = new Float32Array(count * 3);
  const restPos = new Float32Array(count * 3);
  const posNext = new Float32Array(count * 3);

  const rng = mulberry32(seed);
  const turb = new Float32Array(64);
  for (let i = 0; i < 64; i++) turb[i] = rng() * 2.0 - 1.0;

  // Initialize analytical rest grid
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = (r * cols + c) * 3;
      if (kind === 'goal_net') {
        const spanW = (cols - 1) * segLen;
        restPos[idx] = -spanW * 0.5 + c * segLen;
        restPos[idx + 1] = (rows - 1 - r) * segLen;
        restPos[idx + 2] = -r * segLen * 0.18;
      } else {
        const spanW = Math.max(0, cols - 1) * segLen * 0.65;
        restPos[idx] = cols > 1 ? -spanW * 0.5 + c * (segLen * 0.65) : 0;
        restPos[idx + 1] = -r * segLen * 0.72;
        restPos[idx + 2] = -r * segLen * 0.68;
      }
    }
  }

  // Build renderable BufferGeometry (handle cols === 1 as thin 2-col ribbon)
  const renderCols = cols === 1 ? 2 : cols;
  const geo = new THREE.BufferGeometry();
  const vertPos = new Float32Array(rows * renderCols * 3);
  const indices = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < renderCols - 1; c++) {
      const a = r * renderCols + c;
      const b = a + 1;
      const d = (r + 1) * renderCols + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(vertPos, 3));
  geo.setIndex(indices);

  const isNet = kind === 'goal_net';
  const mat = new THREE.MeshStandardMaterial({
    color: chainCfg.color_hex || '#e87a1e',
    roughness: isNet ? 0.45 : 0.65,
    metalness: isNet ? 0.18 : 0.05,
    wireframe: isNet,
    side: THREE.DoubleSide,
    emissive: isNet ? chainCfg.color_hex || '#22d3ee' : '#000000',
    emissiveIntensity: isNet ? 0.28 : 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = !isNet;
  mesh.frustumCulled = false;

  const maxEdges = (rows - 1) * cols + rows * (cols - 1) + 2 * Math.max(0, rows - 1) * Math.max(0, cols - 1);
  const _pinMask = new Uint8Array(count);
  const _edgeA = new Int32Array(maxEdges);
  const _edgeB = new Int32Array(maxEdges);
  const _edgeLen = new Float64Array(maxEdges);
  const _edgeK = new Float64Array(maxEdges);
  const _edgeMode = new Uint8Array(maxEdges);

  return {
    cfg: chainCfg,
    kind,
    rows,
    cols,
    renderCols,
    segLen,
    count,
    pos,
    prevPos,
    restPos,
    posNext,
    vertPos,
    turb,
    geo,
    mesh,
    _pinMask,
    _edgeA,
    _edgeB,
    _edgeLen,
    _edgeK,
    _edgeMode,
    damping: clamp(Number(chainCfg.damping) || 0.96, 0.8, 0.999),
    stiffness: clamp(Number(chainCfg.stiffness) || 0.85, 0.1, 1.0),
    gravity: Number(chainCfg.gravity ?? -9.8),
    windAmp: Math.max(0, Number(chainCfg.wind_amp ?? 1.2)),
  };
}

export function solveDeterministicVerlet(
  chainState,
  tEval,
  windMul = 1.0,
  anchorOffsetFn = null,
  impactFn = null
) {
  const FIXED_DT = 1.0 / 32.0;
  const MAX_STEPS = 24; // W = 0.75s bounded lookback window -> MAD = 0.0 on any seek order!
  const CONSTRAINT_ITERS = 2;

  const {
    rows,
    cols,
    segLen,
    count,
    pos,
    prevPos,
    restPos,
    posNext,
    vertPos,
    turb,
    geo,
    damping,
    stiffness,
    gravity,
    windAmp,
    kind,
  } = chainState;

  const tSafe = Math.max(0, Number(tEval) || 0);
  const totalSteps = Math.floor(tSafe / FIXED_DT);
  const frac = clamp((tSafe - totalSteps * FIXED_DT) / FIXED_DT, 0, 1);
  const steps = Math.min(MAX_STEPS, totalSteps);
  const tGrid = totalSteps * FIXED_DT;
  const tStart = tGrid - steps * FIXED_DT;

  pos.set(restPos);
  prevPos.set(restPos);

  const dtSq = FIXED_DT * FIXED_DT;
  const effWind = windAmp * windMul;
  const diagLen = segLen * Math.SQRT2;
  const isNet = kind === 'goal_net';
  const isBodyCloth = kind === 'scarf' || kind === 'cape';
  const hasEndPin = (kind === 'banner' || kind === 'tether') && typeof anchorOffsetFn === 'function';
  const endPinned = hasEndPin && Boolean(anchorOffsetFn(tGrid, 1));
  const horizLen = segLen * (isNet ? 1.0 : 0.65);

  let pinMask = chainState._pinMask;
  if (!pinMask || pinMask.length !== count) {
    pinMask = new Uint8Array(count);
    chainState._pinMask = pinMask;
    chainState._cachedEndPinned = null;
  }

  let edgeA = chainState._edgeA;
  let edgeB = chainState._edgeB;
  let edgeLen = chainState._edgeLen;
  let edgeK = chainState._edgeK;
  let edgeMode = chainState._edgeMode;
  if (!edgeA) {
    const maxEdges = (rows - 1) * cols + rows * (cols - 1) + 2 * Math.max(0, rows - 1) * Math.max(0, cols - 1);
    edgeA = chainState._edgeA = new Int32Array(maxEdges);
    edgeB = chainState._edgeB = new Int32Array(maxEdges);
    edgeLen = chainState._edgeLen = new Float64Array(maxEdges);
    edgeK = chainState._edgeK = new Float64Array(maxEdges);
    edgeMode = chainState._edgeMode = new Uint8Array(maxEdges);
    chainState._cachedEndPinned = null;
  }

  let edgeCount = chainState._cachedEdgeCount || 0;
  if (chainState._cachedEndPinned !== endPinned) {
    chainState._cachedEndPinned = endPinned;
    for (let r = 0; r < rows; r++) {
      const rowBase = r * cols;
      const rowPinned = r === 0 || (endPinned && r === rows - 1);
      for (let c = 0; c < cols; c++) {
        pinMask[rowBase + c] = rowPinned || (isNet && (c === 0 || c === cols - 1)) ? 1 : 0;
      }
    }
    edgeCount = 0;
    const addEdge = (iA, iB, targetLen, kMul) => {
      const pA = pinMask[iA];
      const pB = pinMask[iB];
      if (pA && pB) return;
      edgeA[edgeCount] = iA * 3;
      edgeB[edgeCount] = iB * 3;
      edgeLen[edgeCount] = targetLen;
      edgeK[edgeCount] = kMul;
      edgeMode[edgeCount] = pA ? 1 : pB ? 2 : 0;
      edgeCount++;
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const iA = r * cols + c;
        if (r + 1 < rows) addEdge(iA, (r + 1) * cols + c, segLen, 1.0);
        if (c + 1 < cols) addEdge(iA, r * cols + c + 1, horizLen, 1.0);
        if (r + 1 < rows && c + 1 < cols) {
          addEdge(iA, (r + 1) * cols + c + 1, diagLen, 0.55);
          addEdge(r * cols + c + 1, (r + 1) * cols + c, diagLen, 0.55);
        }
      }
    }
    chainState._cachedEdgeCount = edgeCount;
  }

  const endRowBase = (rows - 1) * cols;
  const applyPin = (ox, oy, oz, endOff) => {
    for (let c = 0; c < cols; c++) {
      const idx = c * 3;
      const rx = restPos[idx] + ox;
      const ry = restPos[idx + 1] + oy;
      const rz = restPos[idx + 2] + oz;
      pos[idx] = rx;
      pos[idx + 1] = ry;
      pos[idx + 2] = rz;
      prevPos[idx] = rx;
      prevPos[idx + 1] = ry;
      prevPos[idx + 2] = rz;
    }
    if (isNet) {
      const lastCol = cols - 1;
      for (let r = 1; r < rows; r++) {
        const idx0 = (r * cols) * 3;
        const rx0 = restPos[idx0] + ox;
        const ry0 = restPos[idx0 + 1] + oy;
        const rz0 = restPos[idx0 + 2] + oz;
        pos[idx0] = rx0;
        pos[idx0 + 1] = ry0;
        pos[idx0 + 2] = rz0;
        prevPos[idx0] = rx0;
        prevPos[idx0 + 1] = ry0;
        prevPos[idx0 + 2] = rz0;

        const idx1 = (r * cols + lastCol) * 3;
        const rx1 = restPos[idx1] + ox;
        const ry1 = restPos[idx1 + 1] + oy;
        const rz1 = restPos[idx1 + 2] + oz;
        pos[idx1] = rx1;
        pos[idx1 + 1] = ry1;
        pos[idx1 + 2] = rz1;
        prevPos[idx1] = rx1;
        prevPos[idx1 + 1] = ry1;
        prevPos[idx1 + 2] = rz1;
      }
    }
    if (endOff) {
      const ex = endOff.x;
      const ey = endOff.y;
      const ez = endOff.z;
      for (let c = 0; c < cols; c++) {
        const idx = (endRowBase + c) * 3;
        const px = ex + (cols > 1 ? restPos[idx] : 0);
        pos[idx] = px;
        pos[idx + 1] = ey;
        pos[idx + 2] = ez;
        prevPos[idx] = px;
        prevPos[idx + 1] = ey;
        prevPos[idx + 2] = ez;
      }
    }
  };

  const stepOnce = (tNow) => {
    const imp = impactFn ? impactFn(tNow) : null;
    const off = anchorOffsetFn ? anchorOffsetFn(tNow, 0) : null;
    const ox = off ? off.x : 0;
    const oy = off ? off.y : 0;
    const oz = off ? off.z : 0;
    const endOff = hasEndPin ? anchorOffsetFn(tNow, 1) : null;
    const tTurb = Math.floor(tNow * 12);
    const impRad = imp ? (imp.radius || 0.65) : 0;
    const impRadSq = impRad * impRad;
    const impStr = imp ? (imp.strength || 28.0) : 0;

    for (let r = 0; r < rows; r++) {
      const rowBase = r * cols;
      const sinAx = Math.sin(tNow * 2.8 + r * 0.4);
      for (let c = 0; c < cols; c++) {
        const pIdx = rowBase + c;
        if (pinMask[pIdx]) continue;
        const idx = pIdx * 3;
        const px = pos[idx], py = pos[idx + 1], pz = pos[idx + 2];
        const vx = (px - prevPos[idx]) * damping;
        const vy = (py - prevPos[idx + 1]) * damping;
        const vz = (pz - prevPos[idx + 2]) * damping;
        prevPos[idx] = px;
        prevPos[idx + 1] = py;
        prevPos[idx + 2] = pz;

        const tn = turb[(r * 7 + c * 13 + tTurb) & 63];
        const gust = Math.sin(tNow * 4.4 + r * 0.55 + c * 0.8) + 0.45 * Math.cos(tNow * 8.1 - r * 0.9);
        const ax = effWind * (0.45 * sinAx + 0.22 * tn);
        let ay = gravity * 0.65;
        let az = -effWind * (1.2 + 0.65 * gust + 0.25 * tn);

        if (imp) {
          const dx = px - imp.x;
          const dy = py - imp.y;
          const dz = pz - imp.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < impRadSq) {
            const k = (1.0 - Math.sqrt(dSq) / impRad) * impStr;
            az += -k;
            ay += k * 0.2;
          }
        }

        pos[idx] = px + vx + ax * dtSq;
        pos[idx + 1] = py + vy + ay * dtSq;
        pos[idx + 2] = pz + vz + az * dtSq;
      }
    }

    for (let it = 0; it < CONSTRAINT_ITERS; it++) {
      applyPin(ox, oy, oz, endOff);
      for (let e = 0; e < edgeCount; e++) {
        const a = edgeA[e];
        const b = edgeB[e];
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        const diff = ((d - edgeLen[e]) / d) * stiffness * edgeK[e];
        const mode = edgeMode[e];
        if (mode === 1) {
          pos[b] -= dx * diff;
          pos[b + 1] -= dy * diff;
          pos[b + 2] -= dz * diff;
        } else if (mode === 2) {
          pos[a] += dx * diff;
          pos[a + 1] += dy * diff;
          pos[a + 2] += dz * diff;
        } else {
          const h = diff * 0.5;
          pos[a] += dx * h;
          pos[a + 1] += dy * h;
          pos[a + 2] += dz * h;
          pos[b] -= dx * h;
          pos[b + 1] -= dy * h;
          pos[b + 2] -= dz * h;
        }
      }
      // Head & torso sphere collision in torso-local space for scarf/cape
      if (isBodyCloth) {
        const r1 = 0.25, r1Sq = 0.25 * 0.25;
        const r2 = 0.22, r2Sq = 0.22 * 0.22;
        for (let r = 1; r < rows; r++) {
          const rowBase = r * cols;
          for (let c = 0; c < cols; c++) {
            const idx = (rowBase + c) * 3;
            {
              const dx = pos[idx];
              const dy = pos[idx + 1] - -0.26;
              const dz = pos[idx + 2] - 0.09;
              const dSq = dx * dx + dy * dy + dz * dz;
              if (dSq < r1Sq && dSq > 1e-8) {
                const s = r1 / Math.sqrt(dSq);
                pos[idx] = dx * s;
                pos[idx + 1] = -0.26 + dy * s;
                pos[idx + 2] = 0.09 + dz * s;
              }
            }
            {
              const dx = pos[idx];
              const dy = pos[idx + 1] - 0.19;
              const dz = pos[idx + 2] - 0.08;
              const dSq = dx * dx + dy * dy + dz * dz;
              if (dSq < r2Sq && dSq > 1e-8) {
                const s = r2 / Math.sqrt(dSq);
                pos[idx] = dx * s;
                pos[idx + 1] = 0.19 + dy * s;
                pos[idx + 2] = 0.08 + dz * s;
              }
            }
          }
        }
      }
    }
    applyPin(ox, oy, oz, endOff);
  };

  for (let s = 0; s < steps; s++) {
    stepOnce(tStart + (s + 1) * FIXED_DT);
  }
  posNext.set(pos);
  stepOnce(tGrid + FIXED_DT);

  // Interpolate into vertex buffer
  for (let r = 0; r < rows; r++) {
    if (cols === 1) {
      const sIdx = r * 3;
      const x = lerp(posNext[sIdx], pos[sIdx], frac);
      const y = lerp(posNext[sIdx + 1], pos[sIdx + 1], frac);
      const z = lerp(posNext[sIdx + 2], pos[sIdx + 2], frac);
      const d0 = (r * 2) * 3;
      const d1 = d0 + 3;
      vertPos[d0] = x - 0.016;
      vertPos[d0 + 1] = y;
      vertPos[d0 + 2] = z;
      vertPos[d1] = x + 0.016;
      vertPos[d1 + 1] = y;
      vertPos[d1 + 2] = z;
    } else {
      for (let c = 0; c < cols; c++) {
        const idx = (r * cols + c) * 3;
        vertPos[idx] = lerp(posNext[idx], pos[idx], frac);
        vertPos[idx + 1] = lerp(posNext[idx + 1], pos[idx + 1], frac);
        vertPos[idx + 2] = lerp(posNext[idx + 2], pos[idx + 2], frac);
      }
    }
  }

  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
}

function _mergeSimpleGeos(geos) {
  let vertCount = 0;
  let idxCount = 0;
  let hasUv = true;
  for (const g of geos) {
    vertCount += g.attributes.position.count;
    idxCount += g.index ? g.index.count : g.attributes.position.count;
    if (!g.attributes.uv) hasUv = false;
  }
  const pos = new Float32Array(vertCount * 3);
  const norm = new Float32Array(vertCount * 3);
  const uv = hasUv ? new Float32Array(vertCount * 2) : null;
  const idx = new Uint32Array(idxCount);
  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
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

const _bgCastMats = {
  porcelain: new Map(),
  carbon: new Map(),
  titanium: new Map(),
  armor: new Map(),
  visor: new Map(),
};

function _getBgCastMat(bucket, key, factory) {
  if (!bucket.has(key)) bucket.set(key, factory());
  return bucket.get(key);
}

export function createProtagonistRig(rigConfig = {}, actorOverride = null) {
  const mats = rigConfig.materials || {};
  const badgeLabel = actorOverride?.badge_label || rigConfig.badge_label || '#10';
  const armorHex = actorOverride?.armor_hex || mats.armor_hex || '#e87a1e';
  const visorHex = actorOverride?.visor_hex || mats.visor_hex || '#26eeff';
  const role = actorOverride?.role || 'protagonist';
  const isHero = role === 'protagonist';
  const isGoalie = role === 'goalie';

  const porcHex = mats.porcelain_hex || '#f5f0e6';
  const carbHex = mats.carbon_hex || '#1e293b';
  const tiHex = mats.titanium_hex || '#94a3b8';

  const matPorcelain = isHero
    ? new THREE.MeshStandardMaterial({ color: porcHex, roughness: 0.24, metalness: 0.15 })
    : _getBgCastMat(_bgCastMats.porcelain, porcHex, () => new THREE.MeshLambertMaterial({ color: porcHex }));
  const matCarbon = isHero
    ? new THREE.MeshStandardMaterial({ color: carbHex, roughness: 0.34, metalness: 0.82 })
    : _getBgCastMat(_bgCastMats.carbon, carbHex, () => new THREE.MeshLambertMaterial({ color: carbHex }));
  const matTitanium = isHero
    ? new THREE.MeshStandardMaterial({ color: tiHex, roughness: 0.24, metalness: 0.88 })
    : _getBgCastMat(_bgCastMats.titanium, tiHex, () => new THREE.MeshLambertMaterial({ color: tiHex }));
  const matArmor = isHero
    ? new THREE.MeshStandardMaterial({
        color: armorHex,
        roughness: 0.25,
        metalness: 0.36,
        emissive: armorHex,
        emissiveIntensity: isGoalie ? 0.28 : 0.20,
      })
    : _getBgCastMat(_bgCastMats.armor, `${armorHex}|${isGoalie}`, () =>
        new THREE.MeshLambertMaterial({
          color: armorHex,
          emissive: armorHex,
          emissiveIntensity: isGoalie ? 0.28 : 0.20,
        })
      );
  const visorMat = isHero
    ? createVisorMaterial(visorHex)
    : _getBgCastMat(_bgCastMats.visor, visorHex, () => {
        const m = new THREE.MeshBasicMaterial({ color: visorHex, toneMapped: false });
        m.uniforms = { uTime: { value: 0 }, uPatternId: { value: 0 } };
        return m;
      });
  const badgeTex = makeBadgeTexture(armorHex, badgeLabel);
  const matChestBadge = isHero
    ? new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.26, metalness: 0.16 })
    : new THREE.MeshLambertMaterial({ map: badgeTex });

  const ikLimbs = rigConfig.ik_limbs || {};
  const armLCfg = ikLimbs.arm_L || { upper_len: 0.34, lower_len: 0.32, pole_vec: [0, 0, -1] };
  const armRCfg = ikLimbs.arm_R || { upper_len: 0.34, lower_len: 0.32, pole_vec: [0, 0, -1] };
  const legLCfg = ikLimbs.leg_L || { upper_len: 0.44, lower_len: 0.42, pole_vec: [0, 0, 1] };
  const legRCfg = ikLimbs.leg_R || { upper_len: 0.44, lower_len: 0.42, pole_vec: [0, 0, 1] };

  const restPelvisY = 0.06 + legLCfg.upper_len + legLCfg.lower_len - 0.03;

  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.set(0, restPelvisY, 0);
  root.add(pelvis);

  const hipBlock = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.20, 8), matCarbon);
  hipBlock.scale.set(1.08, 1.0, 0.72);
  hipBlock.castShadow = false;
  pelvis.add(hipBlock);
  if (isHero) {
    const beltTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.215, 0.045, 8), matTitanium);
    beltTrim.scale.set(1.08, 1.0, 0.72);
    beltTrim.position.y = 0.09;
    pelvis.add(beltTrim);
  }

  const torso = new THREE.Group();
  torso.position.set(0, 0.12, 0);
  pelvis.add(torso);

  const spineGeo = new THREE.CylinderGeometry(0.145, 0.165, 0.28, 8);
  spineGeo.scale(1.05, 1.0, 0.74);
  spineGeo.translate(0, 0.13, 0);
  const collarGeo = new THREE.TorusGeometry(0.13, 0.028, 6, 14);
  collarGeo.rotateX(Math.PI / 2);
  collarGeo.translate(0, 0.65, 0);
  const neckGeo = new THREE.CylinderGeometry(0.068, 0.088, 0.15, 8);
  neckGeo.translate(0, 0.71, 0);
  const torsoCarbon = new THREE.Mesh(_mergeSimpleGeos([spineGeo, collarGeo, neckGeo]), matCarbon);
  torso.add(torsoCarbon);

  if (isHero) {
    const pistGeos = [];
    for (const sx of [-0.13, 0.13]) {
      const pg = new THREE.CylinderGeometry(0.024, 0.024, 0.24, 6);
      pg.rotateZ(-sx * 0.65);
      pg.translate(sx, 0.14, 0.02);
      pistGeos.push(pg);
    }
    torso.add(new THREE.Mesh(_mergeSimpleGeos(pistGeos), matTitanium));
  }

  const chestShell = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.185, 0.44, 8), matPorcelain);
  chestShell.scale.set(1.16, 1.0, 0.66);
  chestShell.position.y = 0.42;
  chestShell.castShadow = true;

  const chestFront = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.25), matChestBadge);
  chestFront.position.set(0, 0.44, 0.205);

  const shoulderSash = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.08, 0.29), matArmor);
  shoulderSash.position.set(0, 0.60, 0.0);
  shoulderSash.castShadow = isHero;

  torso.add(chestShell, chestFront, shoulderSash);
  if (isHero) {
    const chestBack = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.24), matChestBadge);
    chestBack.rotation.y = Math.PI;
    chestBack.position.set(0, 0.44, -0.205);
    torso.add(chestBack);
  }

  // Head + Curved LED Matrix Visor
  const head = new THREE.Group();
  head.position.set(0, 0.87, 0);
  torso.add(head);

  const skullCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.195, isHero ? 14 : 10, isHero ? 10 : 8, 0, Math.PI * 2, 0, Math.PI * 0.60),
    matPorcelain
  );
  skullCrown.scale.set(0.92, 1.05, 1.18);
  skullCrown.castShadow = isHero;

  const carbonJaw = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.122, 0.21, 10), matCarbon);
  carbonJaw.position.set(0, -0.05, 0.015);
  carbonJaw.scale.set(0.92, 1.0, 1.14);

  const visorWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.196, 0.192, 0.082, 16, 1, true, -1.18, 2.36),
    visorMat
  );
  visorWrap.position.set(0, 0.012, 0.036);

  const browGeo = new THREE.CylinderGeometry(0.208, 0.202, 0.036, 12, 1, true, -1.24, 2.48);
  browGeo.rotateX(0.06);
  browGeo.translate(0, 0.062, 0.044);
  const earLGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.045, 8);
  earLGeo.rotateZ(Math.PI / 2);
  earLGeo.translate(-0.192, 0.0, 0.0);
  const earRGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.045, 8);
  earRGeo.rotateZ(Math.PI / 2);
  earRGeo.translate(0.192, 0.0, 0.0);
  const headTi = new THREE.Mesh(_mergeSimpleGeos([browGeo, earLGeo, earRGeo]), matTitanium);

  const crest = new THREE.Mesh(
    new THREE.BoxGeometry(isHero ? 0.054 : 0.038, isHero ? 0.11 : 0.07, 0.33),
    matArmor
  );
  crest.position.set(0, 0.17, -0.02);

  head.add(skullCrown, carbonJaw, visorWrap, headTi, crest);

  // Articulated Arms + Palm + Thumb + Proximal/Distal Fingers
  function makeArm(side, cfg) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.36, 0.56, 0);

    const uLen = cfg.upper_len || 0.34;
    const lLen = cfg.lower_len || 0.32;

    const pauldronGeo = new THREE.SphereGeometry(0.125, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65);
    pauldronGeo.scale(1.12, 0.92, 1.05);
    pauldronGeo.rotateZ(-side * 0.42);

    if (isHero) {
      const pauldronStripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.18), matArmor);
      pauldronStripe.position.set(side * 0.03, 0.06, 0);
      pauldronStripe.rotation.z = -side * 0.42;
      const aeroFin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.22), matArmor);
      aeroFin.position.set(side * 0.10, 0.08, -0.04);
      aeroFin.rotation.set(-0.28, 0, -side * 0.45);
      sh.add(pauldronStripe, aeroFin);
      const upperGuardGeo = new THREE.CylinderGeometry(0.072, 0.060, uLen * 0.52, 8);
      upperGuardGeo.translate(side * 0.015, -uLen * 0.48, 0);
      sh.add(new THREE.Mesh(_mergeSimpleGeos([pauldronGeo, upperGuardGeo]), matPorcelain));
    } else {
      sh.add(new THREE.Mesh(pauldronGeo, matPorcelain));
    }

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.054, uLen * 0.88, 8), matCarbon);
    upper.position.y = -uLen * 0.5;
    upper.castShadow = isHero;

    const elbow = new THREE.Group();
    elbow.position.y = -uLen;

    const foreScale = isGoalie ? 1.24 : 1.0;
    const fore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064 * foreScale, 0.046 * foreScale, lLen * 0.86, 8),
      isGoalie ? matArmor : matPorcelain
    );
    fore.position.y = -lLen * 0.46;
    fore.castShadow = isHero;

    const hand = new THREE.Group();
    hand.position.y = -lLen;

    const palm = new THREE.Mesh(
      new THREE.BoxGeometry(0.082 * foreScale, 0.082, 0.044 * foreScale),
      isGoalie ? matArmor : matCarbon
    );
    palm.position.set(0, -0.022, 0);

    const thumb = new THREE.Group();
    thumb.position.set(-side * 0.044 * foreScale, -0.014, 0.015);
    thumb.rotation.z = -side * 0.38;

    const fingerProximal = new THREE.Group();
    fingerProximal.position.set(0, -0.056, 0.008);
    const fingerDistal = new THREE.Group();
    fingerDistal.position.set(0, -0.040, 0);
    fingerProximal.add(fingerDistal);

    if (isHero) {
      const elbowJ = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.11, 8), matTitanium);
      elbowJ.rotation.z = Math.PI / 2;
      const wristBand = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.048, 0.042, 8), matArmor);
      wristBand.position.y = -lLen * 0.88;
      const thumbMesh = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.052, 0.022), matTitanium);
      thumbMesh.position.set(0, -0.022, 0);
      thumb.add(thumbMesh);

      const fXs = [-0.027, -0.009, 0.009, 0.027];
      const proxGeos = fXs.map((fx) => {
        const g = new THREE.BoxGeometry(0.015, 0.040, 0.016);
        g.translate(fx, -0.020, 0);
        return g;
      });
      const distGeos = fXs.map((fx) => {
        const g = new THREE.BoxGeometry(0.013, 0.034, 0.014);
        g.translate(fx, -0.017, 0);
        return g;
      });
      fingerProximal.add(new THREE.Mesh(_mergeSimpleGeos(proxGeos), matTitanium));
      fingerDistal.add(new THREE.Mesh(_mergeSimpleGeos(distGeos), matPorcelain));
      elbow.add(elbowJ, wristBand);
    }

    hand.add(palm, thumb, fingerProximal);
    elbow.add(fore, hand);
    sh.add(upper, elbow);
    torso.add(sh);

    return {
      upper: sh,
      lower: elbow,
      sh,
      elbow,
      hand,
      thumb,
      fingerProximal,
      fingerDistal,
      bendSign: -1,
      side,
    };
  }

  const armL = makeArm(-1, armLCfg);
  const armR = makeArm(1, armRCfg);

  // Articulated Legs + Ankle End-Effector (sole bottom flush at ankle.y = 0)
  function makeLeg(side, cfg) {
    const uLen = cfg.upper_len || 0.44;
    const lLen = cfg.lower_len || 0.42;

    const hip = new THREE.Group();
    hip.position.set(side * 0.16, -0.06, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.074, uLen * 0.90, 8), matPorcelain);
    thigh.scale.set(0.95, 1.0, 1.12);
    thigh.position.y = -uLen * 0.48;
    thigh.castShadow = isHero;

    const thighTrim = isHero ? new THREE.Mesh(new THREE.BoxGeometry(0.035, uLen * 0.68, 0.10), matArmor) : null;
    if (thighTrim) thighTrim.position.set(side * 0.088, -uLen * 0.46, 0);

    const knee = new THREE.Group();
    knee.position.y = -uLen;

    const shinLen = Math.max(0.18, lLen - 0.07);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.052, shinLen, 8), matCarbon);
    shin.scale.set(0.92, 1.0, 1.10);
    shin.position.y = -shinLen * 0.52;
    shin.castShadow = isHero;

    const greave = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.056, shinLen * 0.72, 8, 1, false, -1.0, 2.0),
      matArmor
    );
    greave.position.set(0, -shinLen * 0.50, 0.025);

    const ankle = new THREE.Group();
    ankle.position.y = -lLen;

    const bootUpper = new THREE.Mesh(new THREE.BoxGeometry(0.135, isHero ? 0.075 : 0.092, 0.25), matPorcelain);
    bootUpper.position.set(0, isHero ? 0.055 : 0.046, 0.052);
    bootUpper.castShadow = isHero;

    ankle.add(bootUpper);
    if (isHero) {
      const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.144, 0.028, 0.28), matCarbon);
      bootSole.position.set(0, 0.014, 0.055);
      bootSole.castShadow = false;
      ankle.add(bootSole);
      const kneeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.12, 8), matCarbon);
      kneeCap.rotation.z = Math.PI / 2;
      const kneeShield = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.07), matTitanium);
      kneeShield.position.set(0, 0.01, 0.075);
      knee.add(kneeCap, kneeShield);
      if (thighTrim) hip.add(thighTrim);
    }
    knee.add(shin, greave, ankle);
    hip.add(thigh, knee);
    pelvis.add(hip);

    return { upper: hip, lower: knee, hip, knee, ankle, bendSign: 1, side };
  }

  const legL = makeLeg(-1, legLCfg);
  const legR = makeLeg(1, legRCfg);

  // Attach torso-local scarf / cape cloth chains for protagonist
  const clothChains = [];
  if (isHero && Array.isArray(rigConfig.cloth_chains)) {
    rigConfig.cloth_chains.forEach((cc, idx) => {
      if (cc.kind === 'scarf' || cc.kind === 'cape') {
        const st = createClothChainState(cc, 2050 + idx * 137);
        st.mesh.position.set(0, 0.68, -0.08);
        torso.add(st.mesh);
        clothChains.push(st);
      }
    });
  }

  const rig = {
    root,
    pelvis,
    torso,
    head,
    armL,
    armR,
    legL,
    legR,
    visorWrap,
    visorMat,
    ikLimbs: { arm_L: armLCfg, arm_R: armRCfg, leg_L: legLCfg, leg_R: legRCfg },
    clothChains,
    restPelvisY,
    _ikTelemetry: {
      enabled: true,
      footPlantL: 1.0,
      footPlantR: 1.0,
      handLockL: 0.0,
      handLockR: 0.0,
      maxGroundError: 0.0,
    },
    setHandGrip(side, curl01) {
      const arm = side < 0 ? armL : armR;
      const c = clamp(curl01, 0, 1);
      arm.fingerProximal.rotation.x = c * 1.15;
      arm.fingerDistal.rotation.x = c * 1.25;
      arm.thumb.rotation.z = -arm.side * (0.38 - c * 0.65);
    },
    resetRestPose() {
      pelvis.position.set(0, restPelvisY, 0);
      pelvis.rotation.set(0, 0, 0);
      torso.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);
      for (const limb of [armL, armR, legL, legR]) {
        limb.upper.quaternion.identity();
        limb.lower.quaternion.identity();
      }
      legL.ankle.quaternion.identity();
      legR.ankle.quaternion.identity();
      this.setHandGrip(-1, 0.25);
      this.setHandGrip(1, 0.25);
      this._ikTelemetry.handLockL = 0;
      this._ikTelemetry.handLockR = 0;
      this._ikTelemetry.footPlantL = 0;
      this._ikTelemetry.footPlantR = 0;
      this._ikTelemetry.maxGroundError = 0;
    },
  };

  rig.resetRestPose();
  return rig;
}

export class RigIkClothPlugin {
  constructor() {
    this.name = 'rig_ik_cloth';
    this.ir = null;
    this.visorState = { emotion: 'calm_scan', color_hex: '#26eeff', blink_hz: 0.5, pattern: 'bar' };
    this.ikTelemetry = {
      enabled: true,
      footPlantL: 1.0,
      footPlantR: 1.0,
      handLockL: 0.0,
      handLockR: 0.0,
      maxGroundError: 0.0,
    };
    this.clothTelemetry = {
      chainCount: 0,
      particleCount: 0,
      seekWindowSec: 0.75,
      deterministic: true,
    };
  }

  onInit({ ir }) {
    this.ir = ir;
  }

  _evalVisorAt(t) {
    const kfs = this.ir?.protagonist_rig?.visor_keyframes || [];
    if (!kfs.length) {
      return { emotion: 'calm_scan', color_hex: '#26eeff', blink_hz: 0.5, pattern: 'bar' };
    }
    let cur = kfs[0];
    for (const k of kfs) {
      if (k.t <= t + 1e-6) cur = k;
    }
    return cur;
  }

  evalVisorState(t) {
    this.visorState = this._evalVisorAt(t);
    return this.visorState;
  }

  applyVisorToRig(rig, t, visorKf) {
    if (!rig || !rig.visorMat) return;
    const kf = visorKf || this.visorState;
    const patId =
      PATTERN_TO_ID[kf.pattern] !== undefined
        ? PATTERN_TO_ID[kf.pattern]
        : EMOTION_TO_PATTERN[kf.emotion] ?? 0;
    rig.visorMat.uniforms.uTime.value = t;
    rig.visorMat.uniforms.uPatternId.value = patId;
    rig.visorMat.uniforms.uBlinkHz.value = Number(kf.blink_hz ?? 0.6);
    rig.visorMat.uniforms.uAlert.value = kf.emotion === 'alert_pulse' ? 1.0 : 0.0;
    rig.visorMat.uniforms.uColor.value.set(kf.color_hex || '#26eeff');
  }

  onBeforeChapterRender({ t }) {
    this.evalVisorState(t);
  }

  onAfterChapterUpdate({ t, localT, world, chapter, isPanel = false, toyActive = false }) {
    const tEval = t ?? 0;
    const visorKf = isPanel ? this._evalVisorAt(tEval) : this.evalVisorState(tEval);

    if (world && world.rig) {
      this.applyVisorToRig(world.rig, tEval, visorKf);

      if (typeof world.solveRig === 'function') {
        world.solveRig(tEval, localT ?? 0, { isPanel, toyActive, chapter });
      }

      // Update hero cloth chains deterministically
      let particles = 0;
      let chains = 0;
      const windMul = toyActive ? 2.1 : 1.0;
      for (const cc of world.rig.clothChains || []) {
        solveDeterministicVerlet(cc, tEval, windMul * (world.windMul ?? 1.0));
        chains += 1;
        particles += cc.count;
      }

      // Update any chapter-level cloth chains (e.g. lab tether, goal net)
      for (const ext of world.extraClothChains || []) {
        solveDeterministicVerlet(
          ext.state,
          tEval,
          ext.windMul ?? 1.0,
          ext.anchorFn || null,
          ext.impactFn || null
        );
        chains += 1;
        particles += ext.state.count;
      }

      if (!isPanel) {
        this.ikTelemetry = { ...world.rig._ikTelemetry };
        this.clothTelemetry = {
          chainCount: chains,
          particleCount: particles,
          seekWindowSec: 0.75,
          deterministic: true,
        };
      }
    }
  }

  getTelemetry() {
    return {
      ikState: this.ikTelemetry,
      visorState: {
        emotion: this.visorState.emotion,
        pattern: this.visorState.pattern,
        colorHex: this.visorState.color_hex,
        blinkHz: this.visorState.blink_hz,
      },
      clothState: this.clothTelemetry,
    };
  }
}
