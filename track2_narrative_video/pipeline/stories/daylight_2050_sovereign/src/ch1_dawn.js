import * as THREE from 'three';
import { SceneRegistry, clamp, lerp, mulberry32, smoothstep } from '../../../runtime_v2/scene_registry.js';
import { applyTwoBoneIK, solveFootPlant, solveHandPropLock } from '../../../runtime_v2/plugins/rig_ik_cloth.js';
import {
  addContactAO,
  applyWideCraneCamera,
  buildBaseStage,
  estimateTriangles,
  getSharedTextures,
  makeCurtainWallMaterial,
  makeGaussianPointsMaterial,
  mergeGeometries,
} from './shared_stage.js';

SceneRegistry.register('daylight_dawn_apartment', ({ ir, chapter }) => {
  const tex = getSharedTextures();
  const { scene, camera, hemi, keyLight, hero } = buildBaseStage(chapter, ir, {
    bgHex: '#ebc694',
    hemiTop: '#ffe9c8',
    hemiBot: '#7c6248',
    hemiIntensity: 1.18,
    keyIntensity: 2.25,
    fov: 46,
    far: 320,
  });

  // Rayleigh Golden Sunrise -> Crisp Morning Azure Sky Dome
  const skyU = { uSunMix: { value: 0.85 }, uTime: { value: 0 } };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(200, 20, 12),
    new THREE.ShaderMaterial({
      uniforms: skyU,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uSunMix; uniform float uTime; varying vec3 vDir;
        float h3(vec3 p){ p = fract(p*0.1031); p += dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }
        void main(){
          vec3 d = normalize(vDir);
          float e = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 nightCol = mix(vec3(0.14, 0.22, 0.42), vec3(0.04, 0.08, 0.20), smoothstep(0.45, 0.85, e));
          float st = step(0.994, h3(floor(d * 220.0))) * smoothstep(0.50, 0.78, e);
          nightCol += vec3(0.92, 0.96, 1.0) * st * (1.0 - uSunMix);
          vec3 dayCol = mix(vec3(0.99, 0.70, 0.34), vec3(0.98, 0.48, 0.24), smoothstep(0.46, 0.54, e));
          dayCol = mix(dayCol, vec3(0.44, 0.72, 0.95), smoothstep(0.53, 0.69, e));
          dayCol = mix(dayCol, vec3(0.12, 0.44, 0.86), smoothstep(0.66, 0.92, e));
          float cw = sin(d.x * 10.0 + uTime * 0.05) * cos(d.y * 18.0 + d.z * 4.0);
          dayCol = mix(dayCol, vec3(1.0, 0.86, 0.68), smoothstep(0.45, 0.92, cw) * smoothstep(0.50, 0.62, e) * 0.28);
          vec3 sunDir = normalize(vec3(0.08, mix(0.03, 0.14, uSunMix), -0.99));
          float sd = max(dot(d, sunDir), 0.0);
          dayCol += vec3(1.0, 0.64, 0.24) * pow(sd, 9.0) * 0.46
                  + vec3(1.0, 0.88, 0.56) * pow(sd, 52.0) * 0.52
                  + vec3(1.0, 0.96, 0.82) * smoothstep(0.9972, 0.9994, sd) * 0.82;
          vec3 col = mix(nightCol, dayCol, uSunMix);
          gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  scene.add(skyDome);

  // World-Space 3D Volumetric LiDAR Contour Wave Hook
  const lidarU = { uLidarR: { value: -5.0 }, uLidarStr: { value: 0.0 } };
  function applyLidarHook(mat) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uLidarR = lidarU.uLidarR;
      shader.uniforms.uLidarStr = lidarU.uLidarStr;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLidarWp;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLidarWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLidarR;\nuniform float uLidarStr;\nvarying vec3 vLidarWp;')
        .replace(
          '#include <dithering_fragment>',
          `
          if (uLidarStr > 0.01) {
            float distL = length(vLidarWp - vec3(0.45, 0.65, -0.35));
            float ring = exp(-abs(distL - uLidarR) * 3.4);
            float trail = smoothstep(uLidarR - 2.4, uLidarR, distL) * step(distL, uLidarR + 0.30);
            vec3 g = abs(fract(vLidarWp * 2.4) - 0.5);
            float gridLine = smoothstep(0.05, 0.008, min(min(g.x, g.y), g.z));
            vec3 scanCol = mix(vec3(0.08, 0.86, 1.0), vec3(1.0, 0.72, 0.24), ring);
            gl_FragColor.rgb += scanCol * (ring * 0.72 + trail * gridLine * 0.48) * uLidarStr;
          }
          #include <dithering_fragment>
          `
        );
    };
    return mat;
  }

  const matConcrete = new THREE.MeshStandardMaterial({ map: tex.concrete.map, roughness: 0.78, metalness: 0.04 });
  const matOak = applyLidarHook(new THREE.MeshStandardMaterial({ map: tex.oak.map, roughness: 0.54, metalness: 0.02 }));
  const matWalnut = new THREE.MeshStandardMaterial({ color: 0x3b2412, roughness: 0.38, metalness: 0.06 });
  const matTravertine = new THREE.MeshStandardMaterial({ map: tex.terrazzoLight, color: 0xede5d6, roughness: 0.34, metalness: 0.06 });
  const matLinen = new THREE.MeshStandardMaterial({ map: tex.linen.map, roughness: 0.88 });
  const matTerracotta = new THREE.MeshStandardMaterial({ map: tex.linen.map, color: 0xd96b38, roughness: 0.82 });
  const matBronze = new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.26, metalness: 0.88 });
  const matBrass = new THREE.MeshStandardMaterial({ color: 0xd8a146, roughness: 0.22, metalness: 0.92 });

  // Penthouse Architecture (merged static concrete enclosure)
  const floor = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.3, 12.6), matOak);
  floor.position.set(0, -0.15, 0);
  floor.receiveShadow = true;
  const wallGeos = [
    { geo: new THREE.BoxGeometry(0.4, 5.4, 12.6), matrix: new THREE.Matrix4().makeTranslation(-6.1, 2.7, 0) },
    { geo: new THREE.BoxGeometry(0.4, 5.4, 12.6), matrix: new THREE.Matrix4().makeTranslation(6.1, 2.7, 0) },
    { geo: new THREE.BoxGeometry(13.0, 0.35, 12.6), matrix: new THREE.Matrix4().makeTranslation(0, 5.25, 0) },
  ];
  const wallsMerged = new THREE.Mesh(mergeGeometries(wallGeos), matConcrete);
  wallsMerged.receiveShadow = true;
  scene.add(floor, wallsMerged);

  // Instanced Ceiling Baffles & Lower Timber Wainscoting Louvers (keeps upper-left badge zone calm & stripe-free)
  const _dum = new THREE.Object3D();
  const bafCount = 14;
  const bafInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.10, 0.18, 11.2), matWalnut, bafCount);
  for (let i = 0; i < bafCount; i++) {
    _dum.position.set(-3.4 + i * 0.68, 5.06, -0.2);
    _dum.rotation.set(0, 0, 0);
    _dum.scale.set(1, 1, 1);
    _dum.updateMatrix();
    bafInst.setMatrixAt(i, _dum.matrix);
  }
  bafInst.instanceMatrix.needsUpdate = true;

  const slatCount = 15;
  const slatInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.10, 2.05, 0.14), matWalnut, slatCount);
  for (let i = 0; i < slatCount; i++) {
    _dum.position.set(-5.82, 1.02, -4.5 + i * 0.54);
    _dum.updateMatrix();
    slatInst.setMatrixAt(i, _dum.matrix);
  }
  slatInst.instanceMatrix.needsUpdate = true;

  const coveStrip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 4.6, 0.08), new THREE.MeshBasicMaterial({ color: 0xffc472 }));
  coveStrip.position.set(-5.86, 2.5, -5.1);
  scene.add(bafInst, slatInst, coveStrip);

  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 0.035, 5.0),
    applyLidarHook(new THREE.MeshStandardMaterial({ map: tex.linen.map, color: 0xe2d5be, roughness: 0.94 }))
  );
  rug.position.set(-2.35, 0.018, -0.35);
  rug.receiveShadow = true;
  scene.add(rug);
  addContactAO(scene, -2.35, 0.04, -0.35, 4.2, 4.8, 0.45);
  addContactAO(scene, 3.45, 0.02, -0.85, 2.5, 3.6, 0.45);
  addContactAO(scene, 3.75, 0.02, -3.75, 2.1, 2.1, 0.50);

  // Noguchi Washi-Paper Ribbed Floor Lantern
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(-4.65, 0, -1.85);
  const lanternLegGeos = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const lg = new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6);
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.sin(a) * 0.22, 0, Math.cos(a) * 0.22));
    m.setPosition(Math.cos(a) * 0.22, 0.26, Math.sin(a) * 0.22);
    lanternLegGeos.push({ geo: lg, matrix: m });
  }
  lanternGroup.add(new THREE.Mesh(mergeGeometries(lanternLegGeos), matBronze));
  const lanternShade = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xfff3de, emissive: 0xffb85e, emissiveIntensity: 0.90, roughness: 0.82 })
  );
  lanternShade.scale.set(1.0, 1.12, 1.0);
  lanternShade.position.y = 0.72;
  lanternGroup.add(lanternShade);
  const ribGeos = [];
  for (let r = -2; r <= 2; r++) {
    const rg = new THREE.TorusGeometry(0.385 * Math.cos(r * 0.36), 0.007, 6, 20);
    const rm = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    rm.setPosition(0, 0.72 + r * 0.14, 0);
    ribGeos.push({ geo: rg, matrix: rm });
  }
  lanternGroup.add(new THREE.Mesh(mergeGeometries(ribGeos), matWalnut));
  scene.add(lanternGroup);

  // Curtain-Wall Frame (merged static bronze) + Electrochromic Glass
  const frameGeos = [
    { geo: new THREE.BoxGeometry(12.4, 0.28, 0.36), matrix: new THREE.Matrix4().makeTranslation(0, 4.92, -5.65) },
    { geo: new THREE.BoxGeometry(12.4, 0.22, 0.44), matrix: new THREE.Matrix4().makeTranslation(0, 0.11, -5.65) },
  ];
  for (const mx of [-5.85, -2.05, 2.05, 5.85]) {
    frameGeos.push({ geo: new THREE.BoxGeometry(0.11, 4.95, 0.24), matrix: new THREE.Matrix4().makeTranslation(mx, 2.5, -5.65) });
  }
  scene.add(new THREE.Mesh(mergeGeometries(frameGeos), matBronze));
  const electroGlassMat = new THREE.MeshStandardMaterial({ color: 0x162b4a, transparent: true, opacity: 0.40, roughness: 0.08, metalness: 0.28 });
  const electroGlass = new THREE.Mesh(new THREE.PlaneGeometry(11.8, 4.75), electroGlassMat);
  electroGlass.position.set(0, 2.52, -5.62);
  scene.add(electroGlass);

  // Kyoto-2050 Distant Skyline (Instanced) + Skybridge + Pod
  const matSkyTravertine = new THREE.MeshStandardMaterial({ color: 0xf7eee0, roughness: 0.46, emissive: 0x6e4e2e, emissiveIntensity: 0.20 });
  const matSkyCurtain = makeCurtainWallMaterial('#4c9ce0', '#ffd092', 0.35, '#f6cca0', 110.0);
  const skylinePositions = [
    [-42, -72, 6.5, 52], [-27, -84, 7.4, 66], [-15, -102, 6.0, 74], [16, -96, 6.6, 78],
    [28, -78, 7.8, 62], [43, -70, 6.8, 54], [-34, -128, 9.0, 86], [-5, -138, 7.2, 70],
    [9, -132, 8.2, 82], [36, -122, 9.2, 80],
  ];
  const skyTowersInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.72, 1.0, 6), matSkyCurtain, skylinePositions.length);
  const skySpiresInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.24, 1.0, 6), matSkyTravertine, skylinePositions.length);
  skylinePositions.forEach(([sx, sz, sw, sh], idx) => {
    _dum.position.set(sx, -22 + sh * 0.5, sz);
    _dum.scale.set(sw, sh, sw * 0.85);
    _dum.rotation.set(0, idx * 0.4, 0);
    _dum.updateMatrix();
    skyTowersInst.setMatrixAt(idx, _dum.matrix);

    _dum.position.set(sx, -22 + sh + 7, sz);
    _dum.scale.set(1.5, 14, 1.5);
    _dum.updateMatrix();
    skySpiresInst.setMatrixAt(idx, _dum.matrix);
  });
  skyTowersInst.instanceMatrix.needsUpdate = true;
  skySpiresInst.instanceMatrix.needsUpdate = true;
  scene.add(skyTowersInst, skySpiresInst);

  const bridgeGeo = new THREE.TubeGeometry(
    new THREE.QuadraticBezierCurve3(new THREE.Vector3(-42, -9, -66), new THREE.Vector3(0, 5.2, -66), new THREE.Vector3(42, -9, -66)),
    16, 0.42, 6, false
  );
  const viaductGeo = new THREE.BoxGeometry(118, 0.62, 1.6);
  viaductGeo.translate(0, 0.6, -66);
  const viaductGlow = new THREE.Mesh(new THREE.BoxGeometry(118, 0.14, 1.7), new THREE.MeshBasicMaterial({ color: 0x38e4ff }));
  viaductGlow.position.set(0, 0.98, -66);
  scene.add(new THREE.Mesh(mergeGeometries([bridgeGeo, viaductGeo]), matSkyTravertine), viaductGlow);

  const windowPod = new THREE.Group();
  const wpHull = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 3.4, 6, 12), matSkyTravertine);
  wpHull.rotation.z = Math.PI / 2;
  const wpRibbon = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.12, 0.14), new THREE.MeshBasicMaterial({ color: 0xffa634, transparent: true, opacity: 0.85 }));
  wpRibbon.position.set(-5.8, 0.0, 0.4);
  windowPod.add(wpHull, wpRibbon);
  windowPod.position.set(0, 1.55, -66);
  scene.add(windowPod);

  // Horizontal Anamorphic Sunrise Streak
  const anamorphicFlareMat = new THREE.ShaderMaterial({
    uniforms: { uSunMix: skyU.uSunMix },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uSunMix; varying vec2 vUv;
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float streak = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 2.4);
        float core = exp(-dot(p * vec2(1.4, 4.5), p * vec2(1.4, 4.5)) * 1.8);
        vec3 col = mix(vec3(1.0, 0.62, 0.22), vec3(1.0, 0.90, 0.64), core);
        gl_FragColor = vec4(col, (streak * 0.30 + core * 0.32) * smoothstep(0.25, 0.9, uSunMix));
      }
    `,
  });
  const anamorphicFlare = new THREE.Mesh(new THREE.PlaneGeometry(46, 8), anamorphicFlareMat);
  anamorphicFlare.position.set(2.2, 7.6, -48);
  scene.add(anamorphicFlare);

  // Kinetic Folding Bed (merged static matWalnut + matLinen parts) + Hydraulic Scissor Rails
  const bedGroup = new THREE.Group();
  bedGroup.position.set(-2.35, 0, -0.45);
  bedGroup.scale.set(0.84, 1.0, 0.84);
  const bedWalnut = new THREE.Mesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(3.38, 0.28, 4.35), matrix: new THREE.Matrix4().makeTranslation(0, 0.20, 0) },
      { geo: new THREE.BoxGeometry(3.48, 1.15, 0.12), matrix: new THREE.Matrix4().makeTranslation(0, 0.82, -2.06) },
    ]),
    matWalnut
  );
  bedWalnut.castShadow = true;
  const underGlow = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.05, 4.18), new THREE.MeshBasicMaterial({ color: 0xffb85e }));
  underGlow.position.y = 0.04;

  const duvetGeo = new THREE.PlaneGeometry(3.24, 2.85, 14, 12);
  duvetGeo.rotateX(-Math.PI / 2);
  const dPos = duvetGeo.attributes.position;
  for (let i = 0; i < dPos.count; i++) {
    const vx = dPos.getX(i);
    const vz = dPos.getZ(i);
    const edgeX = smoothstep(1.38, 1.62, Math.abs(vx));
    const edgeZ = smoothstep(1.18, 1.42, vz);
    const fold = Math.sin(vx * 3.8 + vz * 1.4) * 0.032 + Math.cos(vx * 7.2 - vz * 2.8) * 0.014;
    const crown = (1.0 - edgeX) * (1.0 - edgeZ) * 0.12;
    const drape = -(edgeX * 0.26 + edgeZ * 0.22);
    dPos.setY(i, 0.64 + crown + fold + drape);
  }
  duvetGeo.computeVertexNormals();

  const throwGeo = new THREE.PlaneGeometry(3.28, 1.25, 12, 6);
  throwGeo.rotateX(-Math.PI / 2);
  const tPos = throwGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    const edgeX = smoothstep(1.40, 1.64, Math.abs(vx));
    const fold = Math.sin(vx * 5.2 + vz * 3.6) * 0.026;
    tPos.setY(i, 0.78 + fold - edgeX * 0.30);
  }
  throwGeo.computeVertexNormals();
  const throwMesh = new THREE.Mesh(throwGeo, matTerracotta);
  throwMesh.position.set(0, 0, 1.22);

  function makeSculptedPillowGeo() {
    const g = new THREE.SphereGeometry(0.62, 12, 8);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * 1.12;
      const y = p.getY(i) * 0.26;
      const z = p.getZ(i) * 0.62;
      const pinch = Math.exp(-(x * x + z * z) * 2.8) * 0.04;
      p.setXYZ(i, x, y - pinch, z);
    }
    g.computeVertexNormals();
    return g;
  }
  const p1Mat = new THREE.Matrix4().makeRotationX(0.16).setPosition(-0.72, 0.76, -1.35);
  const p2Mat = new THREE.Matrix4().makeRotationX(0.14).setPosition(0.72, 0.76, -1.35);
  const bedLinenMerged = new THREE.Mesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(3.04, 0.30, 3.96), matrix: new THREE.Matrix4().makeTranslation(0, 0.48, 0) },
      { geo: duvetGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0, 0.48) },
      { geo: makeSculptedPillowGeo(), matrix: p1Mat },
      { geo: makeSculptedPillowGeo(), matrix: p2Mat },
    ]),
    matLinen
  );
  bedGroup.add(bedWalnut, underGlow, bedLinenMerged, throwMesh);
  scene.add(bedGroup);

  const matMechTi = new THREE.MeshStandardMaterial({ color: 0xb4c0ce, roughness: 0.22, metalness: 0.92 });
  const pocketGroup = new THREE.Group();
  pocketGroup.position.set(-2.35, 0.025, -0.45);
  pocketGroup.scale.set(0.84, 1.0, 0.84);
  const railMerged = new THREE.Mesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(0.11, 0.045, 4.46), matrix: new THREE.Matrix4().makeTranslation(-1.78, 0.01, 0) },
      { geo: new THREE.BoxGeometry(0.11, 0.045, 4.46), matrix: new THREE.Matrix4().makeTranslation(1.78, 0.01, 0) },
    ]),
    matMechTi
  );
  const railGlowMat = new THREE.MeshBasicMaterial({ color: 0x26eeff, transparent: true, opacity: 0.85 });
  const railGlowMerged = new THREE.Mesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(0.035, 0.052, 4.38), matrix: new THREE.Matrix4().makeTranslation(-1.72, 0.015, 0) },
      { geo: new THREE.BoxGeometry(0.035, 0.052, 4.38), matrix: new THREE.Matrix4().makeTranslation(1.72, 0.015, 0) },
    ]),
    railGlowMat
  );
  pocketGroup.add(railMerged, railGlowMerged);

  const scissorArms = [];
  for (const side of [-1, 1]) {
    for (const zPos of [-1.15, 1.15]) {
      const armA = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.075, 1.48), matMechTi);
      armA.position.set(side * 1.66, 0.26, zPos);
      const armB = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.065, 1.48), matBronze);
      armB.position.set(side * 1.61, 0.26, zPos);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8), matBrass);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 1.66, 0.26, zPos);
      pocketGroup.add(armA, armB, hub);
      scissorArms.push({ armA, armB, hub });
    }
  }
  scene.add(pocketGroup);

  const lowTable = new THREE.Group();
  lowTable.position.set(-2.35, -0.82, -0.45);
  const ltTop = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.12, 0.11, 28), matTravertine);
  ltTop.position.y = 0.58;
  ltTop.castShadow = true;
  const ltCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 18), matBrass);
  ltCollar.position.y = 0.44;
  const ltBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 0.46, 18), matWalnut);
  ltBase.position.y = 0.22;
  const ltTeapot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), matBronze);
  ltTeapot.scale.set(1.1, 0.75, 1.1);
  ltTeapot.position.set(0.18, 0.72, -0.1);
  lowTable.add(ltTop, ltCollar, ltBase, ltTeapot);
  scene.add(lowTable);

  // Travertine & Walnut Tea Bar + Fluted Timber Slats + Mug + Rising Steam + Smart Halo Dial
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(3.15, 0, -0.85);
  const cBody = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.92, 2.95), matWalnut);
  cBody.position.y = 0.46;
  cBody.castShadow = true;
  const slatBarGeos = [];
  for (let cz = -1.35; cz <= 1.35; cz += 0.18) {
    slatBarGeos.push({
      geo: new THREE.BoxGeometry(0.05, 0.88, 0.08),
      matrix: new THREE.Matrix4().makeTranslation(-0.69, 0.46, cz),
    });
  }
  const cFlutes = new THREE.Mesh(mergeGeometries(slatBarGeos), matOak);
  const cTop = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.09, 3.05), matTravertine);
  cTop.position.y = 0.96;
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.025, 16), matTravertine);
  saucer.position.set(-0.15, 1.02, 0.58);
  const cMug = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.105, 0.22, 16), matTerracotta);
  cMug.position.set(-0.15, 1.14, 0.58);
  const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.17, 0.34, 16), matBrass);
  kettle.position.set(0.16, 1.18, 0.05);
  const haloBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.08, 16), matBrass);
  haloBase.position.set(0.05, 1.04, -0.68);
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 10, 28), matBronze);
  haloRing.position.set(0.05, 1.34, -0.68);
  haloRing.rotation.y = Math.PI * 0.36;
  const haloGlow = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.016, 8, 28), new THREE.MeshBasicMaterial({ color: 0x34e8ff }));
  haloGlow.position.copy(haloRing.position);
  haloGlow.rotation.copy(haloRing.rotation);
  const steamGroup = new THREE.Group();
  steamGroup.position.set(-0.15, 1.28, 0.58);
  const softSteamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vUv; void main(){ float r = length(vUv - 0.5) * 2.0; float a = exp(-r * r * 3.8) * 0.36; gl_FragColor = vec4(1.0, 0.96, 0.90, a); }`,
  });
  const steamWisps = [];
  for (let s = 0; s < 6; s++) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.44), softSteamMat);
    steamGroup.add(w);
    steamWisps.push(w);
  }
  consoleGroup.add(cBody, cFlutes, cTop, saucer, cMug, kettle, haloBase, haloRing, haloGlow, steamGroup);
  scene.add(consoleGroup);

  // Interactive Architectural Travertine & Brass Smart Pedestal beside #10 for real hand-prop IK lock
  const dialPedestal = new THREE.Group();
  dialPedestal.position.set(1.12, 0, -0.18);
  const dpBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.06, 20), matBrass);
  dpBase.position.y = 0.03;
  const dpCol = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.095, 0.80, 16), matWalnut);
  dpCol.position.y = 0.46;
  dpCol.castShadow = true;
  const dpCap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.06, 20), matTravertine);
  dpCap.position.y = 0.89;
  dpCap.castShadow = true;
  const dpGlowRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.12, 0.012, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x34e8ff })
  );
  dpGlowRing.rotation.x = Math.PI / 2;
  dpGlowRing.position.y = 0.925;
  dialPedestal.add(dpBase, dpCol, dpCap, dpGlowRing);
  const dialKnob = new THREE.Mesh(
    new THREE.SphereGeometry(0.048, 12, 10),
    new THREE.MeshStandardMaterial({ color: '#e87a1e', emissive: '#e87a1e', emissiveIntensity: 0.48 })
  );
  dialKnob.position.set(1.12, 0.96, -0.18);
  scene.add(dialPedestal, dialKnob);

  // Morning ceramic mug in #10's left hand
  const heroMug = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.054, 0.135, 14), matTerracotta);
  heroMug.position.set(0, -0.055, 0.068);
  heroMug.rotation.x = Math.PI * 0.42;
  hero.armL.hand.add(heroMug);

  // Branching Olive Tree (TubeGeometry + 240 InstancedMesh Leaves)
  const plantGroup = new THREE.Group();
  plantGroup.position.set(3.95, 0, -3.95);
  plantGroup.scale.setScalar(0.82);
  const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.52, 0.88, 20), matTravertine);
  planter.position.y = 0.44;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.06, 16), new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.95 }));
  soil.position.y = 0.86;
  const matBark = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.85 });
  plantGroup.add(planter, soil);

  const branchCurves = [
    new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.85, 0), new THREE.Vector3(0.06, 1.45, -0.04), new THREE.Vector3(-0.08, 2.05, 0.05), new THREE.Vector3(0.04, 2.65, -0.06)]),
    new THREE.CatmullRomCurve3([new THREE.Vector3(0.04, 1.55, -0.02), new THREE.Vector3(0.42, 1.95, 0.22), new THREE.Vector3(0.76, 2.38, 0.36)]),
    new THREE.CatmullRomCurve3([new THREE.Vector3(-0.02, 1.68, 0.02), new THREE.Vector3(-0.46, 2.02, 0.28), new THREE.Vector3(-0.82, 2.32, 0.48)]),
    new THREE.CatmullRomCurve3([new THREE.Vector3(-0.04, 1.85, 0.03), new THREE.Vector3(-0.36, 2.35, -0.32), new THREE.Vector3(-0.68, 2.75, -0.52)]),
    new THREE.CatmullRomCurve3([new THREE.Vector3(0.02, 1.92, -0.02), new THREE.Vector3(0.38, 2.42, -0.34), new THREE.Vector3(0.65, 2.86, -0.48)]),
  ];
  const branchTips = [];
  const branchGeos = [];
  branchCurves.forEach((crv, idx) => {
    const rad = idx === 0 ? 0.068 : 0.034;
    branchGeos.push(new THREE.TubeGeometry(crv, 10, rad, 5, false));
    for (const u of [0.55, 0.78, 0.96]) branchTips.push(crv.getPoint(u));
  });
  plantGroup.add(new THREE.Mesh(mergeGeometries(branchGeos), matBark));

  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.quadraticCurveTo(0.085, 0.14, 0, 0.32);
  leafShape.quadraticCurveTo(-0.085, 0.14, 0, 0);
  const leafCount = Number(chapter.scene_params?.leaf_count) || 240;
  const leafInst = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(leafShape, 4),
    new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    leafCount
  );
  const lRng = mulberry32(4111);
  const lPalette = [new THREE.Color(0x3a8c4e), new THREE.Color(0x52a65c), new THREE.Color(0x70b868), new THREE.Color(0x2d7442)];
  for (let i = 0; i < leafCount; i++) {
    const tip = branchTips[i % branchTips.length];
    const r = 0.10 + lRng() * 0.42;
    const th = lRng() * Math.PI * 2;
    const ph = (lRng() - 0.5) * Math.PI * 0.8;
    _dum.position.set(tip.x + Math.cos(th) * Math.cos(ph) * r, tip.y + Math.sin(ph) * r * 0.72, tip.z + Math.sin(th) * Math.cos(ph) * r);
    _dum.rotation.set((lRng() - 0.5) * 1.4, lRng() * Math.PI * 2, (lRng() - 0.5) * 1.1);
    _dum.scale.setScalar(0.82 + lRng() * 0.65);
    _dum.updateMatrix();
    leafInst.setMatrixAt(i, _dum.matrix);
    leafInst.setColorAt(i, lPalette[i % 4]);
  }
  leafInst.instanceMatrix.needsUpdate = true;
  leafInst.instanceColor.needsUpdate = true;
  plantGroup.add(leafInst);
  scene.add(plantGroup);

  // Sunbeam Shafts + Dust Motes
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uSunMix: skyU.uSunMix },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uSunMix; varying vec2 vUv;
      void main(){
        float edge = sin(vUv.x * 3.14159);
        float rays = 0.72 + 0.28 * sin(vUv.x * 18.0);
        float fade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.06, vUv.y);
        gl_FragColor = vec4(1.0, 0.72, 0.28, pow(edge, 1.6) * rays * fade * 0.13 * smoothstep(0.15, 0.85, uSunMix));
      }
    `,
  });
  const beamGeos = [];
  for (const [bx, rotY] of [[-3.4, 0.16], [-0.4, 0.08], [2.4, -0.06]]) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.56, rotY, 0.20));
    m.setPosition(bx, 2.3, -2.5);
    beamGeos.push({ geo: new THREE.PlaneGeometry(3.2, 9.8), matrix: m });
  }
  scene.add(new THREE.Mesh(mergeGeometries(beamGeos), beamMat));

  const moteRng = mulberry32(4122);
  const mCount = Number(chapter.scene_params?.dust_motes) || 120;
  const mPos = new Float32Array(mCount * 3);
  const mCol = new Float32Array(mCount * 3);
  const mSc = new Float32Array(mCount);
  const mSeed = [];
  for (let i = 0; i < mCount; i++) {
    mSeed.push({ x: (moteRng() - 0.5) * 9.5, y: 0.4 + moteRng() * 4.2, z: -4.8 + moteRng() * 7.0, ph: moteRng() * 6.28 });
    mCol[i * 3] = 1.0;
    mCol[i * 3 + 1] = 0.85;
    mCol[i * 3 + 2] = 0.52;
    mSc[i] = 0.45 + moteRng() * 0.65;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeo.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
  moteGeo.setAttribute('aScale', new THREE.BufferAttribute(mSc, 1));
  const moteMat = makeGaussianPointsMaterial(0.85, 0.36, 7.0, 5.5);
  const motePts = new THREE.Points(moteGeo, moteMat);
  motePts.frustumCulled = false;
  scene.add(motePts);

  const calloutAnchors = {
    hero_head: new THREE.Vector3(0.48, 1.82, -0.35),
    prop_main: new THREE.Vector3(-2.35, 0.72, -0.45),
  };
  const calloutLabels = {
    c1_b: '液压折叠床 · KINETIC BED',
  };

  const footLWorld = new THREE.Vector3();
  const footRWorld = new THREE.Vector3();
  const armLTarget = new THREE.Vector3();

  return {
    scene,
    camera,
    keyLight,
    heroGroup: hero.root,
    rig: hero,
    windMul: 0.95,
    calloutAnchors,
    calloutLabels,
    getTriangleCount: () => estimateTriangles(scene),
    update(localT, ctx = {}) {
      const sunMix = clamp(smoothstep(0.0, 2.7, localT) + (ctx.toyActive ? 0.2 : 0), 0, 1);
      skyU.uSunMix.value = sunMix;
      skyU.uTime.value = localT;

      electroGlassMat.opacity = lerp(0.46, 0.04, sunMix);
      keyLight.intensity = lerp(0.65, 2.25, sunMix);
      hemi.intensity = lerp(0.65, 1.18, sunMix);
      moteMat.uniforms.uOpacity.value = 0.18 + sunMix * 0.52;

      const autoWaveU = clamp((localT - 1.0) / 2.8, 0, 1);
      if (ctx.toyActive) {
        lidarU.uLidarR.value = 1.2 + ((localT * 3.6) % 9.0);
        lidarU.uLidarStr.value = 1.25;
      } else if (localT >= 1.0 && localT <= 4.2) {
        lidarU.uLidarR.value = autoWaveU * 10.6;
        lidarU.uLidarStr.value = Math.sin(autoWaveU * Math.PI) * 1.05;
      } else {
        lidarU.uLidarStr.value = 0.0;
      }

      // Hydraulic Scissor-Hinge Bed Folding & Tea Table Rise
      const foldU = smoothstep(1.10, 4.95, localT);
      const liftArc = Math.sin(clamp(foldU, 0, 1) * Math.PI);
      const flushHide = 1.0 - smoothstep(0.84, 0.99, foldU);
      bedGroup.position.y = lerp(0.0, -1.06, smoothstep(0.18, 1.0, foldU)) + liftArc * 0.30;
      bedGroup.rotation.x = -liftArc * 0.22;
      bedGroup.scale.y = lerp(1.0, 0.14, smoothstep(0.30, 1.0, foldU));
      railGlowMat.opacity = 0.24 + liftArc * 0.76 + (foldU > 0.02 && foldU < 0.96 ? 0.24 : 0.0);
      for (const sa of scissorArms) {
        const hY = (0.04 + liftArc * 0.42 + (1.0 - foldU) * 0.14) * flushHide;
        sa.armA.visible = flushHide > 0.04;
        sa.armB.visible = flushHide > 0.04;
        sa.hub.visible = flushHide > 0.04;
        sa.armA.position.y = hY;
        sa.armB.position.y = hY;
        sa.hub.position.y = hY;
        const angS = (0.12 + liftArc * 0.68) * flushHide;
        sa.armA.rotation.x = angS;
        sa.armB.rotation.x = -angS;
      }
      lowTable.position.y = lerp(-0.84, 0.0, smoothstep(3.75, 5.35, localT));

      // Motes & passing skybridge pod
      const ma = moteGeo.attributes.position.array;
      for (let i = 0; i < mCount; i++) {
        const m = mSeed[i];
        ma[i * 3] = m.x + Math.sin(localT * 0.45 + m.ph) * 0.22;
        ma[i * 3 + 1] = m.y + Math.cos(localT * 0.35 + m.ph) * 0.18;
        ma[i * 3 + 2] = m.z;
      }
      moteGeo.attributes.position.needsUpdate = true;
      windowPod.position.x = ((localT * 9.0 + 20) % 72) - 36;

      pocketGroup.visible = !ctx.isPanel;
      steamGroup.visible = !ctx.isPanel;
      if (!ctx.isPanel) {
        for (let s = 0; s < steamWisps.length; s++) {
          const ph = (localT * 0.46 + s / steamWisps.length) % 1.0;
          steamWisps[s].position.set(Math.sin(ph * 6.2 + s) * 0.075, ph * 0.76, Math.cos(ph * 5.0 + s) * 0.045);
          steamWisps[s].scale.setScalar(0.55 + ph * 0.85);
        }
      }

      if (ctx.activeCut === 'wide_crane' || ctx.isPanel) {
        const panU = clamp((localT * (ctx.isPanel ? 1.16 : 1.0)) / 6.75, 0, 1);
        const diveWin = ctx.isPanel ? 0.0 : smoothstep(6.75, 8.0, localT);
        const camX = ctx.isPanel
          ? lerp(-3.45, 3.15, panU)
          : lerp(lerp(-2.45, 1.30, panU), 0.0, diveWin) + (ctx.mouseNx || 0) * 0.65;
        const camY = ctx.isPanel
          ? lerp(2.22, 2.52, panU)
          : lerp(2.25, 2.38, panU) - (ctx.mouseNy || 0) * 0.25;
        const camZ = ctx.isPanel
          ? lerp(5.35, 2.35, panU)
          : lerp(lerp(4.75, 3.45, panU), -11.5, diveWin);
        const tgtX = ctx.isPanel
          ? lerp(-1.25, 1.20, panU)
          : lerp(lerp(-0.60, 0.30, panU), 0.0, diveWin);
        const tgtY = lerp(1.18, 2.05, diveWin);
        const tgtZ = lerp(lerp(-1.10, -0.95, panU), -26.0, diveWin);
        applyWideCraneCamera(camera, [camX, camY, camZ], [tgtX, tgtY, tgtZ], ctx, 46);
      }

      // Protagonist #10 grounded pose & gentle morning sway
      hero.resetRestPose();
      const hx = 0.48 + Math.sin(localT * 1.1) * 0.08;
      const hz = -0.35;
      hero.root.position.set(hx, 0.0, hz);
      hero.root.rotation.y = lerp(-0.55, -0.22, smoothstep(2.8, 5.8, localT));
      hero.pelvis.position.y = hero.restPelvisY + Math.sin(localT * 2.1) * 0.022;
      hero.torso.rotation.x = Math.sin(localT * 1.1) * 0.03;
      hero.head.rotation.y = lerp(-0.14, 0.18, smoothstep(2.8, 5.8, localT)) + Math.sin(localT * 0.9) * 0.08;

      calloutAnchors.hero_head.set(hx, 1.85, hz);
      calloutAnchors.prop_main.set(-2.35, localT < 5.0 ? 0.68 : 0.72, -0.45);
      calloutLabels.c1_b = localT < 5.0 ? '液压折叠床 · KINETIC BED' : '升降茶几 · LOUNGE';
      return {
        flash: ctx.isPanel ? 0 : smoothstep(7.65, 8.0, localT) * 0.42 + (ctx.toyActive ? 0.08 : 0),
        warmGrade: 0.45,
      };
    },
    solveRig(tEval, localT, ctx) {
      const hx = hero.root.position.x;
      const hz = hero.root.position.z;
      footLWorld.set(hx - 0.19, 0.0, hz + 0.05);
      footRWorld.set(hx + 0.19, 0.0, hz - 0.04);
      solveFootPlant(hero, {
        leftTargetWorld: footLWorld,
        rightTargetWorld: footRWorld,
        groundY: 0.0,
        plantL: 1.0,
        plantR: 1.0,
      });

      // Right hand locks onto smart room-folding dial
      solveHandPropLock(hero, 'R', dialKnob, {
        gripWeight: 1.0,
        curl: 0.80,
        poleVec: [0.3, 0, -1],
      });

      // Left arm lifts warm ceramic mug smoothly
      armLTarget.set(
        hx - 0.34 - Math.sin(localT * 1.6) * 0.06,
        1.32 + Math.cos(localT * 2.1) * 0.08,
        hz + 0.24
      );
      applyTwoBoneIK(
        hero.armL,
        armLTarget,
        hero.ikLimbs.arm_L.upper_len,
        hero.ikLimbs.arm_L.lower_len,
        hero.ikLimbs.arm_L.pole_vec
      );
      hero.setHandGrip(-1, ctx.toyActive ? 0.65 : 0.82);
    },
  };
});
