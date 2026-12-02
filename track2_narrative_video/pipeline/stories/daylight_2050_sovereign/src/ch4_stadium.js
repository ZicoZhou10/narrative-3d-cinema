import * as THREE from 'three';
import { SceneRegistry, clamp, lerp, mulberry32, smoothstep } from '../../../runtime_v2/scene_registry.js';
import { applyTwoBoneIK, createClothChainState, createProtagonistRig, solveFootPlant } from '../../../runtime_v2/plugins/rig_ik_cloth.js';
import {
  applyWideCraneCamera,
  buildBaseStage,
  estimateTriangles,
  getSharedTextures,
  makeGaussianPointsMaterial,
  makeScoreboardTex,
  makeTwilightSkylineMaterial,
  mergeGeometries,
} from './shared_stage.js';

SceneRegistry.register('daylight_twilight_stadium', ({ ir, chapter }) => {
  const tex = getSharedTextures();
  const { scene, camera, keyLight, hero } = buildBaseStage(chapter, ir, {
    bgHex: '#0b1530',
    fogHex: '#101d42',
    fogDensity: 0.0020,
    hemiTop: '#78a8e2',
    hemiBot: '#183c26',
    hemiIntensity: 0.98,
    keyIntensity: 2.40,
    fov: 52,
    far: 320,
  });

  const sunsetRim = new THREE.DirectionalLight(0xff7e30, 1.55);
  sunsetRim.position.set(-18, 10, -24);
  scene.add(sunsetRim);

  // Twilight Indigo -> Burning Sunset Horizon Sky Dome
  const sky4 = new THREE.Mesh(
    new THREE.SphereGeometry(200, 20, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vD;
        void main(){
          vec3 d = normalize(vD);
          float e = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 horGold = vec3(0.84, 0.36, 0.14);
          vec3 midViolet = vec3(0.12, 0.18, 0.42);
          vec3 zenIndigo = vec3(0.03, 0.055, 0.16);
          vec3 c = mix(horGold, midViolet, smoothstep(0.47, 0.59, e));
          c = mix(c, zenIndigo, smoothstep(0.56, 0.86, e));
          float dusk = pow(max(dot(d, normalize(vec3(-0.34, 0.03, -0.94))), 0.0), 9.0);
          c += vec3(1.0, 0.50, 0.18) * dusk * 0.52;
          gl_FragColor = vec4(pow(max(c, 0.0), vec3(2.2)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  scene.add(sky4);

  // Dew-Wet Emerald Smart-Turf Pitch
  const turfU = { uTime: { value: 0 }, uBallXZ: { value: new THREE.Vector2(0, 0) }, uGoalBurst: { value: 0 } };
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 30),
    new THREE.ShaderMaterial({
      uniforms: turfU,
      vertexShader: `varying vec3 vWp; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime; uniform vec2 uBallXZ; uniform float uGoalBurst;
        varying vec3 vWp;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        void main(){
          vec2 xz = vWp.xz;
          float stripe = smoothstep(0.48, 0.52, fract(xz.y * 0.25));
          float blade = (h21(floor(xz * 16.0)) - 0.5) * 0.045;
          vec3 grass = mix(vec3(0.08, 0.42, 0.21), vec3(0.11, 0.52, 0.26), stripe) + blade;
          vec3 V = normalize(cameraPosition - vWp);
          vec3 L1 = normalize(vec3(12.0, 14.0, -14.0) - vWp);
          float dewSpec = pow(max(normalize(V + L1).y, 0.0), 22.0) * 0.28;
          grass += vec3(0.75, 0.94, 0.96) * dewSpec;

          float bx = abs(xz.x);
          float outerLine = step(9.8, bx) * step(bx, 10.05) + step(-6.6, xz.y) * step(xz.y, -6.38) * step(bx, 10.05);
          float penBox = (step(5.4, bx) * step(bx, 5.62) * step(-6.4, xz.y) * step(xz.y, -1.6)) + (step(-1.8, xz.y) * step(xz.y, -1.58) * step(bx, 5.6));
          float centerCirc = smoothstep(0.14, 0.04, abs(length(xz - vec2(0.0, 2.5)) - 2.6));
          float lines = clamp(outerLine + penBox + centerCirc, 0.0, 1.0);

          float db = length(xz - uBallXZ);
          float ripple = exp(-db * 0.48) * (0.5 + 0.5 * sin(db * 4.6 - uTime * 7.5));
          vec2 hexG = abs(fract(xz * 0.85) - 0.5);
          float grid = smoothstep(0.075, 0.014, min(hexG.x, hexG.y));
          vec3 smartCol = mix(vec3(0.14, 0.88, 1.0), vec3(1.0, 0.66, 0.18), uGoalBurst);
          float goalRing = uGoalBurst * exp(-abs(length(xz - vec2(0.4, -6.2)) - (fract(uTime * 0.9) * 14.0)) * 1.1);

          vec3 col = grass + smartCol * (ripple * (0.34 + grid * 0.72) + goalRing * 0.85);
          col = mix(col, vec3(0.96, 0.98, 1.0), lines * 0.94);
          gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.set(0, 0, -2.5);
  pitch.receiveShadow = true;
  scene.add(pitch);

  // Coastal Bay + Instanced Twilight Skyscrapers
  const bayWater = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 160),
    new THREE.MeshLambertMaterial({ color: 0x0d1b38 })
  );
  bayWater.rotation.x = -Math.PI / 2;
  bayWater.position.set(0, -0.35, -75);
  scene.add(bayWater);

  const rng4 = mulberry32(205054);
  const matBayTower = makeTwilightSkylineMaterial();
  const towerInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matBayTower, 24);
  const beaconInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.24, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xff8c32 }),
    24
  );
  const _dum = new THREE.Object3D();
  for (let b = 0; b < 24; b++) {
    const h = 16 + rng4() * 32;
    const w = 3.2 + rng4() * 3.8;
    const x = -48 + b * 4.3 + (rng4() - 0.5) * 1.2;
    const z = -54 - rng4() * 26;
    _dum.position.set(x, -0.5 + h * 0.5, z);
    _dum.scale.set(w, h, w * 0.85);
    _dum.rotation.set(0, 0, 0);
    _dum.updateMatrix();
    towerInst.setMatrixAt(b, _dum.matrix);

    _dum.position.set(x, h + 0.5, z);
    _dum.scale.setScalar(1);
    _dum.updateMatrix();
    beaconInst.setMatrixAt(b, _dum.matrix);
  }
  towerInst.instanceMatrix.needsUpdate = true;
  beaconInst.instanceMatrix.needsUpdate = true;
  scene.add(towerInst, beaconInst);

  // Banked Stands + Soft Gaussian Crowd Lights
  const standMat = new THREE.MeshStandardMaterial({ color: 0x212e46, roughness: 0.65 });
  const crCount = Number(chapter.scene_params?.crowd_lights) || 360;
  const crPos = new Float32Array(crCount * 3);
  const crCol = new Float32Array(crCount * 3);
  const crSc = new Float32Array(crCount);
  const crPal = [new THREE.Color(0xff9848), new THREE.Color(0x42e4ff), new THREE.Color(0xffe082), new THREE.Color(0xe6f0ff)];
  const standGeos = [];
  const perTier = Math.ceil(crCount / 4);
  let cIdx = 0;
  for (let tier = 0; tier < 4; tier++) {
    const tz = -11.4 - tier * 1.8;
    const ty = 0.65 + tier * 0.92;
    standGeos.push({ geo: new THREE.BoxGeometry(28, 0.9, 1.9), matrix: new THREE.Matrix4().makeTranslation(0, ty, tz) });
    for (let s = 0; s < perTier && cIdx < crCount; s++) {
      crPos[cIdx * 3] = -13.2 + (s / Math.max(1, perTier - 1)) * 26.4 + (rng4() - 0.5) * 0.14;
      crPos[cIdx * 3 + 1] = ty + 0.58 + (rng4() - 0.5) * 0.12;
      crPos[cIdx * 3 + 2] = tz + 0.38;
      const cc = crPal[(cIdx + tier) % crPal.length];
      crCol[cIdx * 3] = cc.r;
      crCol[cIdx * 3 + 1] = cc.g;
      crCol[cIdx * 3 + 2] = cc.b;
      crSc[cIdx] = 0.45 + rng4() * 0.55;
      cIdx++;
    }
  }
  scene.add(new THREE.Mesh(mergeGeometries(standGeos), standMat));
  const crGeo = new THREE.BufferGeometry();
  crGeo.setAttribute('position', new THREE.BufferAttribute(crPos, 3));
  crGeo.setAttribute('color', new THREE.BufferAttribute(crCol, 3));
  crGeo.setAttribute('aScale', new THREE.BufferAttribute(crSc, 1));
  const crPts = new THREE.Points(crGeo, makeGaussianPointsMaterial(2.4, 0.88, 6.2, 5.8));
  crPts.frustumCulled = false;
  scene.add(crPts);

  // Bio-Dome Arches + Digital Scoreboard + 6 Tall Floodlight Pylons w/ Intense Volumetric Cones + Corner Flags
  const matArchWhite = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.28, metalness: 0.45 });
  const archGeos = [
    {
      geo: new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([new THREE.Vector3(-14.5, 0.5, -13.5), new THREE.Vector3(-6.5, 11.8, -13.2), new THREE.Vector3(0, 13.6, -13.0), new THREE.Vector3(6.5, 11.8, -13.2), new THREE.Vector3(14.5, 0.5, -13.5)]),
        20, 0.30, 6, false
      ),
    },
  ];

  const texScoreTie = makeScoreboardTex('2  -  2', false);
  const texScoreGoal = makeScoreboardTex('3  -  2', true);
  const scoreMat = new THREE.MeshBasicMaterial({ map: texScoreTie });
  const scoreBoard = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.25, 0.35), [standMat, standMat, standMat, standMat, scoreMat, standMat]);
  scoreBoard.position.set(0.4, 5.45, -10.6);
  scene.add(scoreBoard);

  const matFloodLamp = new THREE.MeshBasicMaterial({ color: 0xfff8e8 });
  const floodConeGeo = new THREE.ConeGeometry(4.0, 18.5, 8, 1, true);
  floodConeGeo.translate(0, -9.25, 0);
  const floodConeMat = new THREE.MeshBasicMaterial({
    color: 0xaad8ff,
    transparent: true,
    opacity: 0.020,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headGeos = [];
  const coneGeos = [];
  const _lookDummy = new THREE.Object3D();
  for (const [fx, fz] of [[-12, -11], [12, -11], [-12, 4], [12, 4], [-14.5, -3.5], [14.5, -3.5]]) {
    archGeos.push({ geo: new THREE.CylinderGeometry(0.18, 0.30, 15.5, 8), matrix: new THREE.Matrix4().makeTranslation(fx, 7.75, fz) });
    _lookDummy.position.set(fx, 15.6, fz);
    _lookDummy.rotation.set(0, 0, 0);
    _lookDummy.lookAt(0, 0, -2.5);
    _lookDummy.updateMatrix();
    headGeos.push({ geo: new THREE.BoxGeometry(2.6, 1.1, 0.45), matrix: _lookDummy.matrix.clone() });
    if (Math.abs(fx) < 13.0) {
      _lookDummy.position.set(fx, 15.4, fz);
      _lookDummy.rotation.set(0, 0, 0);
      _lookDummy.lookAt(0, 0, -2.5);
      _lookDummy.rotateX(-Math.PI / 2);
      _lookDummy.updateMatrix();
      coneGeos.push({ geo: floodConeGeo, matrix: _lookDummy.matrix.clone() });
    }
  }
  const flagGeos = [];
  for (const [cx, cz] of [[-9.8, -6.5], [9.8, -6.5]]) {
    archGeos.push({ geo: new THREE.CylinderGeometry(0.04, 0.04, 1.5, 6), matrix: new THREE.Matrix4().makeTranslation(cx, 0.75, cz) });
    flagGeos.push({ geo: new THREE.BoxGeometry(0.44, 0.28, 0.04), matrix: new THREE.Matrix4().makeTranslation(cx + 0.22, 1.35, cz) });
  }
  const floodConesMesh = new THREE.Mesh(mergeGeometries(coneGeos), floodConeMat);
  scene.add(
    new THREE.Mesh(mergeGeometries(archGeos), matArchWhite),
    new THREE.Mesh(mergeGeometries(headGeos), matFloodLamp),
    floodConesMesh,
    new THREE.Mesh(mergeGeometries(flagGeos), new THREE.MeshBasicMaterial({ color: 0xf45228 }))
  );

  // Goalpost Frame + Verlet Goal Net + Glowing Holographic Goal Net Shockwave Shader!
  const goalGroup = new THREE.Group();
  goalGroup.position.set(0.4, 0, -6.4);
  scene.add(goalGroup);
  const matPost = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.20, metalness: 0.25 });
  goalGroup.add(
    new THREE.Mesh(
      mergeGeometries([
        { geo: new THREE.CylinderGeometry(0.09, 0.09, 2.5, 8), matrix: new THREE.Matrix4().makeTranslation(-2.0, 1.25, 0) },
        { geo: new THREE.CylinderGeometry(0.09, 0.09, 2.5, 8), matrix: new THREE.Matrix4().makeTranslation(2.0, 1.25, 0) },
        { geo: new THREE.CylinderGeometry(0.09, 0.09, 4.18, 8), matrix: new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 2.5, 0) },
        { geo: new THREE.CylinderGeometry(0.07, 0.07, 4.18, 8), matrix: new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 2.35, -1.25) },
      ]),
      matPost
    )
  );

  const netCfg = (ir.protagonist_rig?.cloth_chains || []).find((c) => c.chain_id === 'goal_net') || {
    chain_id: 'goal_net',
    rows: 5,
    cols: 8,
    segment_len: 0.56,
    damping: 0.94,
    stiffness: 0.88,
    gravity: -6.5,
    wind_amp: 0.45,
    color_hex: '#38bdf8',
    kind: 'goal_net',
  };
  const netState = createClothChainState(netCfg, 4040);
  netState.mesh.position.set(0, 0.05, -0.18);
  goalGroup.add(netState.mesh);

  // Holographic Goal Net Shockwave Mesh layered over goal mouth
  const netShockU = { uTime: { value: 0 }, uImpact: { value: 0 } };
  const netShockMat = new THREE.ShaderMaterial({
    uniforms: netShockU,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    vertexShader: `
      uniform float uTime; uniform float uImpact;
      varying vec2 vUv; varying float vRip;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float d = length(wp.xyz - vec3(1.05, 1.55, -6.55));
        float rip = uImpact * exp(-d * 0.62) * (0.85 + 0.35 * sin(d * 6.0 - uTime * 20.0));
        vRip = rip;
        wp.z -= rip * 0.65 * smoothstep(-6.45, -6.9, wp.z);
        wp.y += rip * 0.14;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uImpact; varying vec2 vUv; varying float vRip;
      void main(){
        vec2 g = abs(fract(vUv * vec2(18.0, 10.0)) - 0.5);
        float meshLine = smoothstep(0.12, 0.03, min(g.x, g.y));
        vec3 col = mix(vec3(0.18, 0.92, 1.0), vec3(1.0, 0.72, 0.22), clamp(vRip * 1.4, 0.0, 1.0));
        float a = (meshLine * (0.28 + uImpact * 0.65) + vRip * 0.55) * smoothstep(0.01, 0.12, uImpact);
        gl_FragColor = vec4(col * 1.25, clamp(a, 0.0, 0.85));
      }
    `,
  });
  const backShock = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 2.45, 18, 10), netShockMat);
  backShock.position.set(0, 1.25, -1.25);
  const topShock = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.25, 16, 6), netShockMat);
  topShock.rotation.x = Math.PI / 2;
  topShock.position.set(0, 2.42, -0.62);
  goalGroup.add(backShock, topShock);

  // Role-Differentiated Cast (#01 Keeper, #07 Winger, #04/#05 Defenders)
  const keeperSpec = (ir.cast || []).find((c) => c.actor_id === 'keeper_01') || { actor_id: 'keeper_01', role: 'goalie', badge_label: '#01', armor_hex: '#10b981', visor_hex: '#facc15' };
  const wingerSpec = (ir.cast || []).find((c) => c.actor_id === 'winger_07') || { actor_id: 'winger_07', role: 'teammate', badge_label: '#07', armor_hex: '#e87a1e', visor_hex: '#26eeff' };
  const def4Spec = (ir.cast || []).find((c) => c.actor_id === 'defender_04') || { actor_id: 'defender_04', role: 'defender', badge_label: '#04', armor_hex: '#0ea5e9', visor_hex: '#fbbf24' };
  const def5Spec = (ir.cast || []).find((c) => c.actor_id === 'defender_05') || { actor_id: 'defender_05', role: 'defender', badge_label: '#05', armor_hex: '#0ea5e9', visor_hex: '#fbbf24' };

  const keeper = createProtagonistRig(ir.protagonist_rig || {}, keeperSpec);
  const winger7 = createProtagonistRig(ir.protagonist_rig || {}, wingerSpec);
  const defender4 = createProtagonistRig(ir.protagonist_rig || {}, def4Spec);
  const defender5 = createProtagonistRig(ir.protagonist_rig || {}, def5Spec);
  scene.add(keeper.root, winger7.root, defender4.root, defender5.root);

  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 18, 14),
    new THREE.MeshStandardMaterial({ map: tex.soccerBall, roughness: 0.24, metalness: 0.08 })
  );
  ball.castShadow = true;
  scene.add(ball);

  // Razor-Sharp Fresnel Glass Shockwave + 14-Bin Radial Starburst Spikes!
  const kickHaloU = { uAlpha: { value: 0.0 }, uTime: { value: 0.0 } };
  const kickHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 3.6),
    new THREE.ShaderMaterial({
      uniforms: kickHaloU,
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uAlpha; uniform float uTime; varying vec2 vUv;
        float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
        void main(){
          vec2 p = vUv * 2.0 - 1.0;
          vec2 ep = vec2(p.x * 0.92 + p.y * 0.18, p.y * 1.06 - p.x * 0.18);
          float r = length(ep);
          float ang = atan(ep.y, ep.x);
          float rCyan = exp(-abs(r - 0.50) * 64.0);
          float rCore = exp(-abs(r - 0.64) * 54.0);
          float rGold = exp(-abs(r - 0.80) * 48.0);
          float shimmer = 0.65 + 0.35 * sin(ang * 12.0 - uTime * 6.0);
          float rayBin = floor((ang + 3.14159) * 14.0);
          float raySeed = h11(rayBin * 1.37);
          float rayAng = abs(fract((ang + 3.14159) * 14.0) - 0.5);
          float spike = smoothstep(0.14, 0.02, rayAng) * step(0.30, raySeed)
                      * smoothstep(0.30, 0.52, r) * smoothstep(0.98, 0.62, r);
          vec3 col = vec3(0.20, 0.94, 1.0) * (rCyan * 1.15 + spike * 0.22)
                   + vec3(0.98, 0.98, 1.0) * (rCore * 0.85 * shimmer)
                   + vec3(1.0, 0.68, 0.18) * (rGold * 1.10 + spike * 0.18 * step(0.60, raySeed));
          float a = clamp((rCyan * 0.64 + rCore * 0.48 + rGold * 0.64 + spike * 0.22) * smoothstep(1.0, 0.90, r), 0.0, 0.70) * uAlpha;
          gl_FragColor = vec4(col, a);
        }
      `,
    })
  );
  scene.add(kickHalo);

  const shotArcCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.35, 1.55, 0.25),
    new THREE.Vector3(0.25, 2.55, -3.1),
    new THREE.Vector3(1.15, 1.65, -6.35)
  );
  const arcLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(shotArcCurve.getPoints(32)),
    new THREE.LineDashedMaterial({ color: 0xffa638, dashSize: 0.42, gapSize: 0.26, transparent: true, opacity: 0.86 })
  );
  arcLine.computeLineDistances();
  scene.add(arcLine);

  const cometTrail = new THREE.Mesh(
    new THREE.TubeGeometry(shotArcCurve, 26, 0.12, 6, false),
    new THREE.MeshBasicMaterial({ color: 0xff8228, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  scene.add(cometTrail);

  const kickRibbonCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.1, 0.85, 0.75),
    new THREE.Vector3(-0.9, 1.65, 0.55),
    new THREE.Vector3(-0.55, 1.92, 0.38),
    new THREE.Vector3(-0.32, 1.55, 0.25),
  ]);
  const kickRibbonU = { uAlpha: { value: 0.0 } };
  const kickRibbon = new THREE.Mesh(
    new THREE.TubeGeometry(kickRibbonCurve, 22, 0.14, 6, false),
    new THREE.ShaderMaterial({
      uniforms: kickRibbonU,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uAlpha; varying vec2 vUv;
        void main(){
          float fade = smoothstep(0.0, 0.78, vUv.x) * smoothstep(1.0, 0.90, vUv.x);
          vec3 col = mix(vec3(0.18, 0.90, 1.0), vec3(1.0, 0.68, 0.18), vUv.x);
          gl_FragColor = vec4(col, fade * 0.74 * uAlpha);
        }
      `,
    })
  );
  scene.add(kickRibbon);

  // 6 Multi-Stage Volumetric Fireworks Positioned in Visible Upper Stadium Sky Framing Scoreboard!
  const fwCenters = [
    [-7.6, 8.0, -12.0],
    [-5.2, 10.4, -13.2],
    [5.2, 10.4, -13.2],
    [7.6, 8.0, -12.0],
    [0.4, 11.4, -13.8],
    [7.2, 5.8, -11.6],
  ];
  const fwCount = Number(chapter.scene_params?.fireworks) || 420;
  const fwPos = new Float32Array(fwCount * 3);
  const fwCol = new Float32Array(fwCount * 3);
  const fwSc = new Float32Array(fwCount);
  const tailSegs = 3;
  const tailPos = new Float32Array(fwCount * tailSegs * 2 * 3);
  const tailCol = new Float32Array(fwCount * tailSegs * 2 * 3);
  const fwMeta = [];
  const fwPal = [new THREE.Color(0xffcc36), new THREE.Color(0xff6222), new THREE.Color(0x28ebff), new THREE.Color(0xffe8a0), new THREE.Color(0xff6ca8)];
  for (let i = 0; i < fwCount; i++) {
    const burst = i % fwCenters.length;
    const [cx, cy, cz] = fwCenters[burst];
    const th = rng4() * Math.PI * 2;
    const ph = Math.acos(2 * rng4() - 1);
    const shell = i % 3 === 0 ? 1.0 : 0.56 + rng4() * 0.44;
    const spd = (2.1 + rng4() * 2.5) * shell;
    fwMeta.push({ cx, cy, cz, vx: Math.sin(ph) * Math.cos(th) * spd, vy: Math.cos(ph) * spd, vz: Math.sin(ph) * Math.sin(th) * spd });
    const cc = fwPal[(burst + (i % 2)) % fwPal.length];
    fwCol[i * 3] = cc.r;
    fwCol[i * 3 + 1] = cc.g;
    fwCol[i * 3 + 2] = cc.b;
    fwSc[i] = 0.70 + rng4() * 0.90;
    for (let seg = 0; seg < tailSegs; seg++) {
      const f0 = seg / tailSegs;
      const f1 = (seg + 1) / tailSegs;
      const base = (i * tailSegs + seg) * 6;
      tailCol[base] = cc.r * f0 * 0.85; tailCol[base + 1] = cc.g * f0 * 0.85; tailCol[base + 2] = cc.b * f0 * 0.85;
      tailCol[base + 3] = cc.r * f1; tailCol[base + 4] = cc.g * f1; tailCol[base + 5] = cc.b * f1;
    }
  }
  const fwGeo = new THREE.BufferGeometry();
  fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3));
  fwGeo.setAttribute('color', new THREE.BufferAttribute(fwCol, 3));
  fwGeo.setAttribute('aScale', new THREE.BufferAttribute(fwSc, 1));
  const fwMat = makeGaussianPointsMaterial(5.4, 0.0, 5.6, 13.5);
  const fwPoints = new THREE.Points(fwGeo, fwMat);
  fwPoints.frustumCulled = false;
  scene.add(fwPoints);

  const tailGeo = new THREE.BufferGeometry();
  tailGeo.setAttribute('position', new THREE.BufferAttribute(tailPos, 3));
  tailGeo.setAttribute('color', new THREE.BufferAttribute(tailCol, 3));
  const tailMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
  const tailLines = new THREE.LineSegments(tailGeo, tailMat);
  tailLines.frustumCulled = false;
  scene.add(tailLines);

  // NEW: 240 Rising Glowing Embers & Tumbling Metallic Team Confetti on Goal!
  const confCount = 240;
  const confInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.14, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0.82, side: THREE.DoubleSide }),
    confCount
  );
  confInst.frustumCulled = false;
  const confMeta = [];
  const confPal = [new THREE.Color(0xff9822), new THREE.Color(0x24e4ff), new THREE.Color(0xffe066), new THREE.Color(0xffffff)];
  for (let i = 0; i < confCount; i++) {
    confInst.setColorAt(i, confPal[i % confPal.length]);
    confMeta.push({
      x0: (rng4() - 0.5) * 14.0,
      y0: 0.4 + rng4() * 2.5,
      z0: -2.5 + (rng4() - 0.5) * 9.0,
      vx: (rng4() - 0.5) * 2.2,
      vy: 2.2 + rng4() * 3.4,
      vz: (rng4() - 0.5) * 1.8,
      spin: 3.0 + rng4() * 6.0,
      ph: rng4() * 6.28,
    });
  }
  confInst.instanceColor.needsUpdate = true;
  confInst.visible = false;
  scene.add(confInst);

  // Smooth internal bullet-time time-warp (keeps tempo_map.time_scale = 1.0)
  function warpLocalT(lt) {
    if (lt < 3.0) return lt;
    if (lt < 5.0) return 3.0 + (lt - 3.0) * 0.45;
    return 3.9 + (lt - 5.0) * 1.45;
  }

  const calloutAnchors = {
    hero_head: new THREE.Vector3(-0.55, 1.85, 0.55),
    prop_main: new THREE.Vector3(0.4, 1.45, -6.4),
  };
  const calloutLabels = {
    c4_b: '海岸生物穹顶 · 2-2',
  };

  const footLWorld = new THREE.Vector3();
  const footRWorld = new THREE.Vector3();
  const armLWorld = new THREE.Vector3();
  const armRWorld = new THREE.Vector3();

  return {
    scene,
    camera,
    keyLight,
    heroGroup: hero.root,
    rig: hero,
    windMul: 1.9,
    soccerRobots: 5,
    extraClothChains: [
      {
        state: netState,
        windMul: 0.85,
        impactFn: (tNow) => {
          const lt = clamp(tNow - chapter.t_start, 0, 8.0);
          if (lt >= 5.15 && lt <= 7.2) {
            return { x: 0.75, y: 1.55, z: -0.1, radius: 1.35, strength: 42.0 * Math.exp(-(lt - 5.15) * 1.1) };
          }
          return null;
        },
      },
    ],
    calloutAnchors,
    calloutLabels,
    getTriangleCount: () => estimateTriangles(scene),
    update(localT, ctx = {}) {
      const tEff = warpLocalT(localT);
      const baseBullet = localT >= 3.0 && localT <= 5.0 ? 0.55 : 0.0;
      const bulletAmt = ctx.isPanel ? 0.0 : ctx.toyActive ? 1.15 : baseBullet;

      let bx, by, bz;
      if (localT < 3.5) {
        const u = clamp(localT / 3.5, 0, 1);
        bx = lerp(-2.8, -0.35, u);
        by = 0.28 + Math.sin(u * Math.PI) * 1.9 + u * 1.25;
        bz = lerp(3.4, 0.25, u);
      } else if (localT < 5.3) {
        const u = clamp((localT - 3.5) / 1.8, 0, 1);
        const pt = shotArcCurve.getPoint(u);
        bx = pt.x;
        by = pt.y;
        bz = pt.z;
      } else {
        const settle = clamp((localT - 5.3) / 0.85, 0, 1);
        bx = lerp(1.15, 0.95, settle);
        by = lerp(1.65, 0.28, settle * settle);
        bz = -6.35;
      }
      ball.position.set(bx, by, bz);
      ball.rotation.set(tEff * 9, tEff * 6, 0);

      hero.resetRestPose();
      const jumpU = smoothstep(2.9, 3.85, localT) * (1.0 - smoothstep(4.65, 5.45, localT));
      const hx = lerp(-1.25, -0.55, smoothstep(0.0, 3.0, localT));
      const hz = lerp(1.65, 0.55, smoothstep(0.0, 3.0, localT));
      hero.root.position.set(hx, 0, hz);
      hero.root.rotation.y = Math.PI * 0.92;
      hero.pelvis.position.y = hero.restPelvisY + jumpU * 0.62;
      hero.pelvis.rotation.set(jumpU * 0.88, 0, jumpU * 0.42);
      hero.torso.rotation.x = -jumpU * 0.28;

      floodConesMesh.visible = !ctx.isPanel;
      winger7.root.visible = !ctx.isPanel;
      defender4.root.visible = !ctx.isPanel;
      defender5.root.visible = !ctx.isPanel;
      crGeo.setDrawRange(0, ctx.isPanel ? Math.min(120, crCount) : crCount);
      if (!ctx.isPanel) {
        winger7.resetRestPose();
        winger7.root.position.set(-4.4, 0, lerp(0.8, 0.2, smoothstep(0.0, 3.2, localT)));
        winger7.root.rotation.y = Math.PI * 0.78;
        defender4.resetRestPose();
        defender4.root.position.set(3.5, 0, lerp(-3.8, -2.6, smoothstep(0.4, 4.2, localT)));
        defender5.resetRestPose();
        defender5.root.position.set(-3.8, 0, lerp(-5.2, -4.4, smoothstep(0.4, 4.2, localT)));
      }

      keeper.resetRestPose();
      const diveU = smoothstep(4.2, 5.15, localT);
      const landU = smoothstep(5.15, 6.0, localT);
      keeper.root.position.set(lerp(-0.4, 1.35, diveU), 0, -5.85);
      keeper.pelvis.position.y = lerp(keeper.restPelvisY + diveU * 0.55, 0.38, landU);
      keeper.pelvis.rotation.set(0, 0, -diveU * 1.15);
      keeper.visorMat.uniforms.uTime.value = ctx.t ?? localT;
      keeper.visorMat.uniforms.uPatternId.value = 3;

      const isGoal = localT >= 5.15;
      const goalElapsed = Math.max(0, localT - 5.15);
      scoreMat.map = isGoal ? texScoreGoal : texScoreTie;
      calloutLabels.c4_b = isGoal ? '仿生球网 · 3-2 GOAL!' : '海岸生物穹顶 · 2-2';

      netShockU.uTime.value = tEff;
      netShockU.uImpact.value = isGoal ? Math.exp(-goalElapsed * 0.95) : 0.0;
      backShock.visible = isGoal;
      topShock.visible = isGoal;

      cometTrail.material.opacity = smoothstep(3.5, 4.2, localT) * (1.0 - smoothstep(5.3, 6.0, localT)) * 0.80;
      cometTrail.visible = cometTrail.material.opacity > 0.01;
      arcLine.visible = localT >= 2.6 && localT <= 5.5;

      turfU.uTime.value = tEff;
      turfU.uBallXZ.value.set(bx, bz);
      turfU.uGoalBurst.value = isGoal ? smoothstep(5.15, 5.6, localT) : 0.0;

      // Fireworks + Comet Tails + Rising Confetti/Embers
      const fwVis = isGoal ? clamp(1.0 - goalElapsed * 0.14, 0, 1.0) : 0.0;
      const activeFw = ctx.isPanel ? Math.min(160, fwCount) : fwCount;
      fwGeo.setDrawRange(0, activeFw);
      tailGeo.setDrawRange(0, activeFw * tailSegs * 2);
      fwMat.uniforms.uOpacity.value = fwVis;
      tailMat.opacity = fwVis * 0.92;
      fwPoints.visible = fwVis > 0.01;
      tailLines.visible = fwVis > 0.01;
      confInst.visible = isGoal && fwVis > 0.05;

      if (isGoal) {
        const pa = fwGeo.attributes.position.array;
        const ta = tailGeo.attributes.position.array;
        const ft = Math.min(goalElapsed * 0.85 + 0.38, 2.8);
        const grav = 1.05;
        for (let i = 0; i < activeFw; i++) {
          const m = fwMeta[i];
          pa[i * 3] = m.cx + m.vx * ft;
          pa[i * 3 + 1] = m.cy + m.vy * ft - grav * ft * ft;
          pa[i * 3 + 2] = m.cz + m.vz * ft;
          for (let seg = 0; seg < tailSegs; seg++) {
            const dtA = Math.max(0.02, ft - (tailSegs - seg) * 0.16);
            const dtB = Math.max(0.02, ft - (tailSegs - seg - 1) * 0.16);
            const base = (i * tailSegs + seg) * 6;
            ta[base] = m.cx + m.vx * dtA; ta[base + 1] = m.cy + m.vy * dtA - grav * dtA * dtA; ta[base + 2] = m.cz + m.vz * dtA;
            ta[base + 3] = m.cx + m.vx * dtB; ta[base + 4] = m.cy + m.vy * dtB - grav * dtB * dtB; ta[base + 5] = m.cz + m.vz * dtB;
          }
        }
        fwGeo.attributes.position.needsUpdate = true;
        tailGeo.attributes.position.needsUpdate = true;

        for (let i = 0; i < confCount; i++) {
          const cm = confMeta[i];
          const ct = goalElapsed + 0.15;
          _dum.position.set(
            cm.x0 + cm.vx * ct + Math.sin(ct * 3.0 + cm.ph) * 0.25,
            cm.y0 + cm.vy * ct - 0.55 * ct * ct,
            cm.z0 + cm.vz * ct
          );
          _dum.rotation.set(ct * cm.spin, ct * cm.spin * 0.7, cm.ph + ct * 2.0);
          _dum.scale.setScalar(1.0);
          _dum.updateMatrix();
          confInst.setMatrixAt(i, _dum.matrix);
        }
        confInst.instanceMatrix.needsUpdate = true;
      }

      // 3-Stage wide_crane Camera Rail (Buildup -> Bullet-Time Orbit -> Upward-Tilted Goal & Fireworks Crane)
      if (ctx.activeCut === 'wide_crane' || ctx.isPanel) {
        if (ctx.isPanel) {
          const pU = clamp(localT / 6.5, 0, 1);
          const gU = smoothstep(4.4, 6.2, localT);
          applyWideCraneCamera(
            camera,
            [lerp(-3.8, 2.6, pU), lerp(3.8, 2.3, pU), lerp(6.8, 8.2, pU)],
            [lerp(-0.5, 0.8, gU), lerp(1.2, 4.4, gU), lerp(-1.8, -9.8, gU)],
            ctx,
            lerp(50, 56, gU)
          );
        } else if (localT < 2.9) {
          const u1 = clamp(localT / 2.9, 0, 1);
          applyWideCraneCamera(
            camera,
            [lerp(-2.9, -1.5, u1) + (ctx.mouseNx || 0) * 0.8, lerp(3.8, 3.1, u1) - (ctx.mouseNy || 0) * 0.35, lerp(6.8, 5.9, u1)],
            [lerp(-0.2, -0.3, u1), 1.4, -2.0],
            ctx,
            50
          );
        } else if (localT < 5.0) {
          const orbU = smoothstep(2.9, 5.0, localT);
          const orbAng = lerp(-0.48, 0.06, orbU) + (ctx.mouseNx || 0) * 0.45;
          const rB = 6.2;
          applyWideCraneCamera(
            camera,
            [-0.3 + Math.sin(orbAng) * rB, 2.85 - (ctx.mouseNy || 0) * 0.45, -0.4 + Math.cos(orbAng) * rB],
            [-0.3, 1.45, -1.2],
            ctx,
            52
          );
        } else {
          const u3 = smoothstep(5.0, 6.3, localT);
          applyWideCraneCamera(
            camera,
            [lerp(0.07, -1.6, u3) + (ctx.mouseNx || 0) * 0.7, lerp(2.85, 2.65, u3) - (ctx.mouseNy || 0) * 0.35, lerp(5.79, 7.8, u3)],
            [lerp(-0.3, 0.4, u3), lerp(1.45, 3.95, u3), lerp(-1.2, -9.6, u3)],
            ctx,
            lerp(52, 56, u3)
          );
        }
      }

      kickHalo.position.set(bx, by, bz);
      kickHalo.lookAt(camera.position);
      kickHalo.scale.setScalar(0.85 + bulletAmt * 0.95);
      kickHalo.visible = bulletAmt > 0.01;
      kickRibbon.visible = bulletAmt > 0.01;
      kickHaloU.uAlpha.value = bulletAmt;
      kickHaloU.uTime.value = tEff;
      kickRibbonU.uAlpha.value = bulletAmt;

      calloutAnchors.hero_head.set(hx, 1.85 + jumpU * 0.5, hz);
      calloutAnchors.prop_main.set(2.5, isGoal ? 1.15 : 1.35, -6.4);
      return {
        speedLines: ctx.toyActive ? 1.0 : bulletAmt * 0.56,
        bulletTint: ctx.toyActive ? 1.0 : bulletAmt * 0.60,
        flash: ctx.toyActive && !ctx.isPanel ? 0.18 : 0.0,
        warmGrade: isGoal ? 0.52 : 0.15,
      };
    },
    solveRig(tEval, localT) {
      const jumpU = smoothstep(2.9, 3.85, localT) * (1.0 - smoothstep(4.65, 5.45, localT));
      const hx = hero.root.position.x;
      const hz = hero.root.position.z;

      if (jumpU > 0.25) {
        footLWorld.set(hx + 0.24, 0.75 + jumpU * 0.35, hz + 0.18);
        footRWorld.set(hx - 0.18, 1.15 + jumpU * 0.65, hz - 0.32 * jumpU);
        solveFootPlant(hero, {
          leftTargetWorld: footLWorld,
          rightTargetWorld: footRWorld,
          groundY: 0.0,
          plantL: 0.0,
          plantR: 0.0,
        });
      } else {
        const kickSwing = Math.sin(clamp((localT % 1.3) / 1.3, 0, 1) * Math.PI);
        footLWorld.set(hx + 0.19, 0.0, hz + 0.04);
        footRWorld.set(hx - 0.18, 0.06 + kickSwing * 0.42, hz - 0.36 * kickSwing);
        solveFootPlant(hero, {
          leftTargetWorld: footLWorld,
          rightTargetWorld: footRWorld,
          groundY: 0.0,
          plantL: 1.0,
          plantR: 0.0,
        });
      }

      armLWorld.set(hx + 0.52, 1.38 + jumpU * 0.48, hz + 0.22);
      armRWorld.set(hx - 0.52, 1.24 + jumpU * 0.36, hz - 0.15);
      applyTwoBoneIK(
        hero.armL,
        armLWorld,
        hero.ikLimbs.arm_L.upper_len,
        hero.ikLimbs.arm_L.lower_len,
        hero.ikLimbs.arm_L.pole_vec
      );
      applyTwoBoneIK(
        hero.armR,
        armRWorld,
        hero.ikLimbs.arm_R.upper_len,
        hero.ikLimbs.arm_R.lower_len,
        hero.ikLimbs.arm_R.pole_vec
      );
      hero.setHandGrip(-1, 0.65);
      hero.setHandGrip(1, 0.72);
    },
  };
});
