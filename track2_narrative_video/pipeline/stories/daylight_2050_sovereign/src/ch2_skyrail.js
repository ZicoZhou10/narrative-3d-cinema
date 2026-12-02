import * as THREE from 'three';
import { SceneRegistry, clamp, lerp, mulberry32, smoothstep } from '../../../runtime_v2/scene_registry.js';
import { applyTwoBoneIK, solveFootPlant, solveHandPropLock } from '../../../runtime_v2/plugins/rig_ik_cloth.js';
import {
  applyWideCraneCamera,
  buildBaseStage,
  estimateTriangles,
  makeCurtainWallMaterial,
  makeExteriorSpeedArcTex,
  makeGaussianPointsMaterial,
  makePodSideHudTex,
  makeShinkaiCloudSkyMesh,
  mergeGeometries,
} from './shared_stage.js';

function makeFeatherySprigGeo() {
  const pos = [];
  const norm = [];
  const tiers = [
    { ry: 0.0, pitch: 0.62, w: 0.30, len: 0.72, y0: 0.0 },
    { ry: 1.047, pitch: 0.58, w: 0.31, len: 0.74, y0: 0.03 },
    { ry: 2.094, pitch: 0.60, w: 0.30, len: 0.70, y0: 0.01 },
    { ry: 3.141, pitch: 0.56, w: 0.31, len: 0.73, y0: 0.04 },
    { ry: 4.188, pitch: 0.62, w: 0.30, len: 0.71, y0: 0.02 },
    { ry: 5.235, pitch: 0.58, w: 0.31, len: 0.72, y0: 0.01 },
    { ry: 0.52, pitch: 0.28, w: 0.26, len: 0.60, y0: 0.24 },
    { ry: 2.62, pitch: 0.30, w: 0.26, len: 0.62, y0: 0.26 },
    { ry: 4.71, pitch: 0.26, w: 0.25, len: 0.58, y0: 0.22 },
  ];
  for (const bl of tiers) {
    const cy = Math.cos(bl.ry);
    const sy = Math.sin(bl.ry);
    const cp = Math.cos(bl.pitch);
    const sp = Math.sin(bl.pitch);
    const mk = (lx, ly, lz) => {
      const py = ly * cp - lz * sp;
      const pz = ly * sp + lz * cp;
      return [lx * cy + pz * sy, bl.y0 + py, -lx * sy + pz * cy];
    };
    const p0 = mk(0, 0, 0);
    const pL1 = mk(-bl.w * 0.92, bl.len * 0.36, 0.07);
    const pR1 = mk(bl.w * 0.92, bl.len * 0.36, 0.07);
    const pL2 = mk(-bl.w * 0.78, bl.len * 0.74, 0.03);
    const pR2 = mk(bl.w * 0.78, bl.len * 0.74, 0.03);
    const pTip = mk(0, bl.len, -0.06);
    pos.push(
      ...p0, ...pL1, ...pR1,
      ...pL1, ...pL2, ...pR1,
      ...pR1, ...pL2, ...pR2,
      ...pL2, ...pTip, ...pR2
    );
    for (let k = 0; k < 12; k++) norm.push(0, 1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.computeVertexNormals();
  return geo;
}

SceneRegistry.register('daylight_sky_rail', ({ ir, chapter }) => {
  const { scene, camera, keyLight, hero } = buildBaseStage(chapter, ir, {
    bgHex: '#4aa0e6',
    fogHex: '#76bcf0',
    fogDensity: 0.00024,
    hemiTop: '#e2f4ff',
    hemiBot: '#5c8a6c',
    hemiIntensity: 1.05,
    keyIntensity: 2.45,
    fov: 50,
    far: 440,
  });

  const sky2 = makeShinkaiCloudSkyMesh(340, new THREE.Vector3(0.32, 0.34, -0.88), '#08409e', '#2e7ae0', '#f6e0c2');
  scene.add(sky2);

  // Sunlit Coastal River & Terraced Urban Floor
  const canyonGroundU = { uTime: { value: 0 }, uScroll: { value: 0 } };
  const canyonGround = new THREE.Mesh(
    new THREE.PlaneGeometry(460, 480),
    new THREE.ShaderMaterial({
      uniforms: canyonGroundU,
      vertexShader: `varying vec3 vWp; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime; uniform float uScroll; varying vec3 vWp;
        void main(){
          float wz = vWp.z - uScroll;
          float riverCenter = sin(wz * 0.018) * 9.0;
          float dRiver = abs(vWp.x - riverCenter);
          float isWater = 1.0 - smoothstep(10.0, 15.5, dRiver);
          float rip = 0.5 + 0.5 * sin(vWp.x * 0.9 + wz * 0.5 + uTime * 2.2);
          vec3 water = mix(vec3(0.08, 0.44, 0.72), vec3(0.22, 0.68, 0.88), rip * 0.65);
          float park = smoothstep(26.0, 15.5, dRiver) * (1.0 - isWater);
          vec2 g = abs(fract(vec2(vWp.x, wz) * 0.055) - 0.5);
          float avenue = smoothstep(0.06, 0.01, min(g.x, g.y));
          vec3 cityFloor = mix(vec3(0.74, 0.72, 0.66), vec3(0.32, 0.36, 0.40), avenue * 0.72);
          cityFloor = mix(cityFloor, vec3(0.24, 0.58, 0.34), park * 0.75);
          vec3 col = mix(cityFloor, water, isWater);
          float dist = length(vWp.xz - vec2(0.0, -70.0));
          col = mix(col, vec3(0.76, 0.88, 0.98), smoothstep(110.0, 240.0, dist) * 0.68);
          gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  canyonGround.rotation.x = -Math.PI / 2;
  canyonGround.position.set(0, -24.0, -90);
  scene.add(canyonGround);

  const matTravertineArch = new THREE.MeshLambertMaterial({ color: 0xf4f0e8 });
  const matBrushedAlum = new THREE.MeshStandardMaterial({ color: 0xc2ccd8, roughness: 0.24, metalness: 0.88 });
  const matCarbon = new THREE.MeshStandardMaterial({ color: 0x161c26, roughness: 0.30, metalness: 0.80 });
  const matParapetGlass = new THREE.MeshStandardMaterial({
    color: 0x9be2ff,
    transparent: true,
    opacity: 0.44,
    roughness: 0.08,
    metalness: 0.22,
  });
  const matCurtain = makeCurtainWallMaterial('#073688', '#56ace8', 0.24, '#7ac2f2', 330.0);

  // Elevated Maglev Viaduct + Glowing Superconducting Rail + Scrolling Sleepers + AR Chevron Ribbon
  const trackDeck = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.44, 320), matTravertineArch);
  trackDeck.position.set(0, 0.12, -100);
  trackDeck.receiveShadow = true;
  const railCenter = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.16, 320), new THREE.MeshBasicMaterial({ color: 0x22e4ff }));
  railCenter.position.set(0, 0.40, -100);
  const railEdgeL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 320), matBrushedAlum);
  railEdgeL.position.set(-1.38, 0.38, -100);
  const railEdgeR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 320), matBrushedAlum);
  railEdgeR.position.set(1.38, 0.38, -100);
  scene.add(trackDeck, railCenter, railEdgeL, railEdgeR);

  const sleeperCount = 28;
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(3.05, 0.12, 0.42), matBrushedAlum, sleeperCount);
  const pylonCount = 14;
  const pylons = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.68, 1.25, 26, 10), matTravertineArch, pylonCount);
  scene.add(sleepers, pylons);

  const arRibbonU = { uTime: { value: 0 }, uBoost: { value: 0 } };
  const arRibbon = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 220),
    new THREE.ShaderMaterial({
      uniforms: arRibbonU,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uBoost; varying vec2 vUv;
        void main(){
          float chev = smoothstep(0.18, 0.03, abs(fract(vUv.y * 34.0 + uTime * (2.4 + uBoost * 4.5) - abs(vUv.x - 0.5) * 1.4) - 0.5));
          float edge = smoothstep(0.08, 0.01, min(vUv.x, 1.0 - vUv.x));
          vec3 col = mix(vec3(0.06, 0.88, 1.0), vec3(1.0, 0.70, 0.18), uBoost);
          gl_FragColor = vec4(col, (chev * 0.82 + edge * 0.52 + 0.08) * 0.88);
        }
      `,
    })
  );
  arRibbon.rotation.x = -Math.PI / 2;
  arRibbon.position.set(0, 0.52, -105);
  scene.add(arRibbon);

  // 28 ECO-TOWERS IN 4 DISTINCT ARCHITECTURAL TYPOLOGIES (InstancedMesh per typology for crisp detail @ 90+ FPS!)
  const rng = mulberry32(205052);
  const towerCount = Number(chapter.scene_params?.tower_count) || 28;
  const perTypo = Math.ceil(towerCount / 4);
  const TOWER_SPAN = 260;

  // Typology 0: Tapered Hexagonal Crystalline Spire + Slender Mast + Stepped Collars
  const t0Glass = new THREE.CylinderGeometry(0.42, 0.98, 1.0, 6);
  t0Glass.translate(0, 0.5, 0);
  const t0StoneParts = [
    { geo: new THREE.CylinderGeometry(0.04, 0.16, 0.24, 6), matrix: new THREE.Matrix4().makeTranslation(0, 1.12, 0) },
  ];
  for (const frac of [0.28, 0.55, 0.82]) {
    const rT = lerp(0.98, 0.42, frac);
    t0StoneParts.push({
      geo: new THREE.CylinderGeometry(rT * 1.18, rT * 1.08, 0.018, 6),
      matrix: new THREE.Matrix4().makeTranslation(0, frac, 0),
    });
  }
  const t0GlassInst = new THREE.InstancedMesh(t0Glass, matCurtain, perTypo);
  const t0StoneInst = new THREE.InstancedMesh(mergeGeometries(t0StoneParts), matTravertineArch, perTypo);
  scene.add(t0GlassInst, t0StoneInst);

  // Typology 1: Elliptical Curtain-Wall Tower + 5 Vertical Brise-Soleil Fins + 3 Terraces
  const t1Glass = new THREE.CylinderGeometry(0.76, 0.92, 1.0, 8);
  t1Glass.scale(1.22, 1.0, 0.72);
  t1Glass.translate(0, 0.5, 0);
  const t1StoneParts = [];
  for (let fn = 0; fn < 5; fn++) {
    const a = (fn / 5) * Math.PI * 2;
    const m = new THREE.Matrix4().makeRotationY(-a);
    m.setPosition(Math.cos(a) * 1.04, 0.48, Math.sin(a) * 0.64);
    t1StoneParts.push({ geo: new THREE.BoxGeometry(0.11, 0.96, 0.26), matrix: m });
  }
  for (const frac of [0.36, 0.68, 0.98]) {
    const gSlab = new THREE.CylinderGeometry(1.12, 1.06, 0.02, 8);
    gSlab.scale(1.22, 1.0, 0.76);
    t1StoneParts.push({ geo: gSlab, matrix: new THREE.Matrix4().makeTranslation(0, frac, 0) });
  }
  const t1GlassInst = new THREE.InstancedMesh(t1Glass, matCurtain, perTypo);
  const t1StoneInst = new THREE.InstancedMesh(mergeGeometries(t1StoneParts), matTravertineArch, perTypo);
  scene.add(t1GlassInst, t1StoneInst);

  // Typology 2: Cantilevered Bosco-Verticale Stepped Terrace Tower
  const t2GlassParts = [];
  const t2StoneParts = [];
  for (let k = 0; k < 4; k++) {
    const fy = k * 0.25;
    const tap = 1.0 - k * 0.08;
    const cantX = (k % 2 === 0 ? -1 : 1) * 0.14;
    t2GlassParts.push({
      geo: new THREE.BoxGeometry(1.42 * tap, 0.23, 1.24 * tap),
      matrix: new THREE.Matrix4().makeTranslation(cantX * 0.45, fy + 0.12, 0),
    });
    t2StoneParts.push({
      geo: new THREE.BoxGeometry(1.86 * tap, 0.025, 1.56 * tap),
      matrix: new THREE.Matrix4().makeTranslation(cantX, fy + 0.24, 0),
    });
  }
  const t2GlassInst = new THREE.InstancedMesh(mergeGeometries(t2GlassParts), matCurtain, perTypo);
  const t2StoneInst = new THREE.InstancedMesh(mergeGeometries(t2StoneParts), matTravertineArch, perTypo);
  scene.add(t2GlassInst, t2StoneInst);

  // Typology 3: Sculpted Twin-Blade Sky-Atrium Tower with Luminous Cyan Soffit Strips
  const t3GlassInst = new THREE.InstancedMesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(0.68, 1.0, 1.48), matrix: new THREE.Matrix4().makeTranslation(-0.56, 0.5, 0) },
      { geo: new THREE.BoxGeometry(0.68, 0.88, 1.48), matrix: new THREE.Matrix4().makeTranslation(0.56, 0.44, 0) },
    ]),
    matCurtain,
    perTypo
  );
  const t3StoneInst = new THREE.InstancedMesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(2.12, 0.04, 1.36), matrix: new THREE.Matrix4().makeTranslation(0, 0.86, 0) },
      { geo: new THREE.BoxGeometry(1.94, 0.03, 1.42), matrix: new THREE.Matrix4().makeTranslation(0, 0.48, 0) },
    ]),
    matTravertineArch,
    perTypo
  );
  const t3GlowInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.86, 0.015, 1.25),
    new THREE.MeshBasicMaterial({ color: 0x36eeff }),
    perTypo
  );
  scene.add(t3GlassInst, t3StoneInst, t3GlowInst);

  const sprigPerTower = 6;
  const sprigInst = new THREE.InstancedMesh(
    makeFeatherySprigGeo(),
    new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    towerCount * sprigPerTower
  );
  const leafColors = [new THREE.Color(0x165e34), new THREE.Color(0x217a42), new THREE.Color(0x34964c), new THREE.Color(0x4cb058)];

  const towerData = [];
  for (let i = 0; i < towerCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (12.2 + rng() * 22.0);
    const z0 = 28 - (i / towerCount) * TOWER_SPAN;
    const rad = 3.8 + rng() * 3.4;
    const h = 48 + rng() * 76;
    const typo = i % 4;
    const subIdx = Math.floor(i / 4);
    towerData.push({ x, z0, rad, h, typo, subIdx, rotY: i * 0.42, side });
    for (let s = 0; s < sprigPerTower; s++) {
      sprigInst.setColorAt(i * sprigPerTower + s, leafColors[(i + s) % leafColors.length]);
    }
  }
  sprigInst.instanceColor.needsUpdate = true;
  scene.add(sprigInst);

  // 4 Glazed Architectural Skybridges (deck + glass parapet walls + aluminum roof)
  const sbDeckInst = new THREE.InstancedMesh(new THREE.BoxGeometry(44, 0.85, 3.0), matTravertineArch, 4);
  const sbGlassInst = new THREE.InstancedMesh(new THREE.BoxGeometry(44, 2.2, 2.6), matParapetGlass, 4);
  const sbRoofInst = new THREE.InstancedMesh(new THREE.BoxGeometry(44, 0.48, 3.2), matBrushedAlum, 4);
  scene.add(sbDeckInst, sbGlassInst, sbRoofInst);

  // 6 Atmospheric Mist Veil Cloud Strata
  const mistVeilMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec2 vUv;
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float w = exp(-dot(p * vec2(0.85, 2.2), p * vec2(0.85, 2.2)) * 2.2);
        float tex = 0.72 + 0.28 * sin(p.x * 7.0 + p.y * 4.0) * cos(p.x * 13.0 - p.y * 9.0);
        gl_FragColor = vec4(0.98, 0.99, 1.0, w * tex * 0.22);
      }
    `,
  });
  const mistVeils = [];
  for (let c = 0; c < 2; c++) {
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(42, 11), mistVeilMat);
    veil.position.set((c % 2 === 0 ? -1 : 1) * (24 + c * 9), 30 + c * 7, -64 - c * 58);
    scene.add(veil);
    mistVeils.push(veil);
  }

  // 10 Aerodynamic Passing Commuter Side-Pods
  const sidePodCount = 10;
  const sidePods = [];
  const spHullGeo = new THREE.CapsuleGeometry(0.62, 3.4, 5, 8);
  spHullGeo.rotateX(Math.PI / 2);
  const spHullInst = new THREE.InstancedMesh(spHullGeo, matTravertineArch, sidePodCount);
  const spAccentInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.32, 0.11, 3.0), new THREE.MeshBasicMaterial({ color: 0xff8c28 }), sidePodCount);
  const spTrailGeo = new THREE.BoxGeometry(0.20, 0.11, 7.8);
  spTrailGeo.translate(0, 0, -5.2);
  const spTrailInst = new THREE.InstancedMesh(
    spTrailGeo,
    new THREE.MeshBasicMaterial({ color: 0x26e4ff, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false }),
    sidePodCount
  );
  scene.add(spHullInst, spAccentInst, spTrailInst);
  for (let p = 0; p < sidePodCount; p++) {
    const side = p % 2 === 0 ? -1 : 1;
    sidePods.push({ x: side * (7.8 + (p % 3) * 3.4), y: -1.2 + (p % 3) * 3.8, z0: -16 - p * 26, spd: (28 + (p % 2) * 16) * (p % 2 === 0 ? 1 : -1) });
  }

  // PANORAMIC GLASS-CANOPY MAGLEV SKY-POD (Full-Body #10 Pilot inside!)
  const podGroup = new THREE.Group();
  podGroup.position.set(0, 0.96, 0);
  scene.add(podGroup);

  const finLMat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.28, 0, 0.24));
  finLMat.setPosition(-0.62, 0.40, 1.38);
  const finRMat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.28, 0, -0.24));
  finRMat.setPosition(0.62, 0.40, 1.38);
  const seatBackMat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.14, 0, 0));
  seatBackMat.setPosition(0, 0.64, 0.46);
  const podCarbonMerged = new THREE.Mesh(
    mergeGeometries([
      { geo: new THREE.BoxGeometry(1.75, 0.12, 3.15), matrix: new THREE.Matrix4().makeTranslation(0, 0.06, 0) },
      { geo: new THREE.BoxGeometry(0.66, 0.36, 0.56), matrix: new THREE.Matrix4().makeTranslation(0, 0.30, 0.22) },
      { geo: new THREE.BoxGeometry(0.62, 0.68, 0.14), matrix: seatBackMat },
      { geo: new THREE.BoxGeometry(0.18, 0.46, 0.24), matrix: new THREE.Matrix4().makeTranslation(0.38, 0.36, -0.34) },
      { geo: new THREE.BoxGeometry(0.06, 0.42, 0.64), matrix: finLMat },
      { geo: new THREE.BoxGeometry(0.06, 0.42, 0.64), matrix: finRMat },
    ]),
    matCarbon
  );
  podCarbonMerged.receiveShadow = true;
  podCarbonMerged.castShadow = true;

  const podNose = new THREE.Mesh(new THREE.CapsuleGeometry(0.62, 1.65, 6, 10), matTravertineArch);
  podNose.rotation.x = Math.PI / 2;
  podNose.scale.set(1.38, 0.62, 1.0);
  podNose.position.set(0, 0.12, -1.25);
  podNose.castShadow = true;

  const tailCowling = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.72, 0.85, 10), matTravertineArch);
  tailCowling.rotation.x = Math.PI / 2;
  tailCowling.scale.set(1.12, 0.56, 1.0);
  tailCowling.position.set(0, 0.22, 1.30);
  tailCowling.castShadow = true;
  const tailDiffuser = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.065, 0.08),
    new THREE.MeshBasicMaterial({ color: 0x26eeff })
  );
  tailDiffuser.position.set(0, 0.20, 1.72);

  const archMerged = new THREE.Mesh(
    mergeGeometries([
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.84, 0.16, 1.2), new THREE.Vector3(-0.78, 1.18, 0.1), new THREE.Vector3(-0.56, 0.85, -1.25)]), 10, 0.032, 5, false),
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.84, 0.16, 1.2), new THREE.Vector3(0.78, 1.18, 0.1), new THREE.Vector3(0.56, 0.85, -1.25)]), 10, 0.032, 5, false),
    ]),
    matBrushedAlum
  );
  const canopyGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.84, 0.88, 2.5, 10, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  canopyGlass.rotation.x = Math.PI / 2;
  canopyGlass.rotation.z = Math.PI / 2;
  canopyGlass.position.set(0, 0.72, -0.05);
  canopyGlass.castShadow = false;

  const tLever = new THREE.Group();
  tLever.position.set(0.38, 0.62, -0.34);
  const tGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 8), new THREE.MeshStandardMaterial({ color: '#e87a1e', emissive: '#e87a1e', emissiveIntensity: 0.45 }));
  tGrip.rotation.z = Math.PI / 2;
  tGrip.position.y = 0.06;
  tLever.add(tGrip);

  const texHudNorm = makePodSideHudTex('248 KM/H', 'MAGLEV · EXPRESS', '#24e2f8', 0.78);
  const texHudBoost = makePodSideHudTex('362 KM/H', 'HYPER · BOOST', '#ffa634', 0.98);
  const hudLeftMat = new THREE.MeshBasicMaterial({ map: texHudNorm, transparent: true, side: THREE.DoubleSide });
  const hudLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.20), hudLeftMat);
  hudLeft.position.set(-0.46, 0.92, -0.82);
  hudLeft.rotation.set(-0.18, 0.28, 0);
  const hudRight = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.20),
    new THREE.MeshBasicMaterial({ map: makePodSideHudTex('SKYWAY 04', '-> SOLAR LAB', '#f5a832', 0.72), transparent: true, side: THREE.DoubleSide })
  );
  hudRight.position.set(0.46, 0.92, -0.82);
  hudRight.rotation.set(-0.18, -0.28, 0);

  // Exterior-Readable Holographic Speed Arc hovering clearly beside the pod canopy!
  const texExtNorm = makeExteriorSpeedArcTex('248 KM/H', 'MAGLEV CRUISE', '#24e2f8', 0.68);
  const texExtBoost = makeExteriorSpeedArcTex('362 KM/H', 'HYPER BOOST', '#ff9d2e', 0.98);
  const extHudMat = new THREE.MeshBasicMaterial({ map: texExtNorm, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const extHud = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.48), extHudMat);
  extHud.position.set(-1.32, 1.54, -0.45);
  extHud.rotation.set(-0.08, 0.22, 0);

  // Curved Glowing Plasma Speed-Ribbons flanking pod wake
  const wakeMat = new THREE.ShaderMaterial({
    uniforms: arRibbonU,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform float uBoost; varying vec2 vUv;
      void main(){
        float flow = 0.55 + 0.45 * sin(vUv.x * 24.0 - uTime * (8.0 + uBoost * 12.0));
        float ends = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        vec3 col = mix(vec3(0.14, 0.90, 1.0), vec3(1.0, 0.68, 0.18), uBoost);
        gl_FragColor = vec4(col * 1.2, flow * ends * (0.28 + uBoost * 0.58));
      }
    `,
  });
  const wakeRibbonL = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.92, 0.24, -1.1),
      new THREE.Vector3(-1.15, 0.34, 0.4),
      new THREE.Vector3(-1.45, 0.52, 2.6),
      new THREE.Vector3(-1.85, 0.74, 5.2),
    ]), 20, 0.045, 6, false),
    wakeMat
  );
  const wakeRibbonR = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.92, 0.24, -1.1),
      new THREE.Vector3(1.15, 0.34, 0.4),
      new THREE.Vector3(1.45, 0.52, 2.6),
      new THREE.Vector3(1.85, 0.74, 5.2),
    ]), 20, 0.045, 6, false),
    wakeMat
  );

  podGroup.add(
    podCarbonMerged, podNose, tailCowling, tailDiffuser, archMerged, canopyGlass,
    tLever, hudLeft, hudRight, extHud, wakeRibbonL, wakeRibbonR
  );

  // 64 Radial 3D Speed Streaks
  const stCount = 64;
  const stPos = new Float32Array(stCount * 6);
  const stMeta = [];
  for (let i = 0; i < stCount; i++) {
    const a = (i / stCount) * Math.PI * 2 + rng() * 0.2;
    const rad = 1.9 + rng() * 3.8;
    stMeta.push({ a, rad, zOff: rng() * 28.0 });
  }
  const stGeo = new THREE.BufferGeometry();
  stGeo.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
  const stMat = new THREE.LineBasicMaterial({ color: 0xe6f8ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
  const speedStreaks = new THREE.LineSegments(stGeo, stMat);
  speedStreaks.frustumCulled = false;
  scene.add(speedStreaks);

  // 2,400-Particle GPU Disintegration Vortex (Ch2 -> Ch3, localT = 6.6..8.0)
  const pCount = 2400;
  const pPos = new Float32Array(pCount * 3);
  const pCol = new Float32Array(pCount * 3);
  const pSc = new Float32Array(pCount);
  const pSeed = [];
  const cGold = new THREE.Color(0xffb438);
  const cCyan = new THREE.Color(0x20e0ff);
  for (let i = 0; i < pCount; i++) {
    pSeed.push({ a: rng() * Math.PI * 2, rad: 1.8 + rng() * 14.0, z: 2.0 - rng() * 32.0, spd: 0.75 + rng() * 1.4 });
    const cc = i % 2 === 0 ? cGold : cCyan;
    pCol[i * 3] = cc.r;
    pCol[i * 3 + 1] = cc.g;
    pCol[i * 3 + 2] = cc.b;
    pSc[i] = 0.65 + rng() * 1.05;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aScale', new THREE.BufferAttribute(pSc, 1));
  const pMat = makeGaussianPointsMaterial(3.2, 0.0, 5.2, 10.0);
  const pPts = new THREE.Points(pGeo, pMat);
  pPts.frustumCulled = false;
  scene.add(pPts);

  const calloutAnchors = {
    hero_head: new THREE.Vector3(0, 2.05, 0.18),
    prop_main: new THREE.Vector3(0.38, 1.62, -0.34),
  };
  const calloutLabels = {
    c2_b: '触觉推杆 · 248 KM/H',
  };

  const _dum = new THREE.Object3D();
  const footLWorld = new THREE.Vector3();
  const footRWorld = new THREE.Vector3();
  const braceLWorld = new THREE.Vector3();
  let lastBoostHud = false;

  const world = {
    scene,
    camera,
    keyLight,
    heroGroup: hero.root,
    rig: hero,
    windMul: 0.85,
    calloutAnchors,
    calloutLabels,
    getTriangleCount: () => estimateTriangles(scene),
    update(localT, ctx = {}) {
      const autoBoost = smoothstep(4.2, 5.2, localT) * (1.0 - smoothstep(6.2, 7.0, localT));
      const boost = clamp(autoBoost + (ctx.toyActive ? 1.0 : 0.0), 0, 1);
      const scrollSpeed = lerp(24.0, 42.0, boost);
      const scroll = localT * scrollSpeed;

      canyonGroundU.uTime.value = localT;
      canyonGroundU.uScroll.value = scroll;
      arRibbonU.uTime.value = localT;
      arRibbonU.uBoost.value = boost;
      world.windMul = lerp(0.95, 2.35, boost);

      for (let i = 0; i < sleeperCount; i++) {
        const z = ((i * 10 - 190 + scroll) % 280 + 280) % 280 - 210;
        _dum.position.set(0, 0.34, z);
        _dum.rotation.set(0, 0, 0);
        _dum.scale.set(1, 1, 1);
        _dum.updateMatrix();
        sleepers.setMatrixAt(i, _dum.matrix);
      }
      sleepers.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < pylonCount; i++) {
        const z = ((i * 20 - 190 + scroll) % 280 + 280) % 280 - 220;
        _dum.position.set(0, -13.0, z);
        _dum.rotation.set(0, 0, 0);
        _dum.scale.set(1, 1, 1);
        _dum.updateMatrix();
        pylons.setMatrixAt(i, _dum.matrix);
      }
      pylons.instanceMatrix.needsUpdate = true;

      const activeTowers = ctx.isPanel ? Math.min(16, towerCount) : towerCount;
      const perTypoAct = Math.ceil(activeTowers / 4);
      t0GlassInst.count = perTypoAct;
      t0StoneInst.count = perTypoAct;
      t1GlassInst.count = perTypoAct;
      t1StoneInst.count = perTypoAct;
      t2GlassInst.count = perTypoAct;
      t2StoneInst.count = perTypoAct;
      t3GlassInst.count = perTypoAct;
      t3StoneInst.count = perTypoAct;
      t3GlowInst.count = perTypoAct;
      for (const mv of mistVeils) mv.visible = !ctx.isPanel;
      for (let i = 0; i < activeTowers; i++) {
        const td = towerData[i];
        const z = ((td.z0 + 220 + scroll) % TOWER_SPAN + TOWER_SPAN) % TOWER_SPAN - 220;
        _dum.position.set(td.x, -24.0, z);
        _dum.rotation.set(0, td.rotY, 0);
        _dum.scale.set(td.rad, td.h, td.rad);
        _dum.updateMatrix();

        if (td.typo === 0) {
          t0GlassInst.setMatrixAt(td.subIdx, _dum.matrix);
          t0StoneInst.setMatrixAt(td.subIdx, _dum.matrix);
        } else if (td.typo === 1) {
          t1GlassInst.setMatrixAt(td.subIdx, _dum.matrix);
          t1StoneInst.setMatrixAt(td.subIdx, _dum.matrix);
        } else if (td.typo === 2) {
          t2GlassInst.setMatrixAt(td.subIdx, _dum.matrix);
          t2StoneInst.setMatrixAt(td.subIdx, _dum.matrix);
        } else {
          t3GlassInst.setMatrixAt(td.subIdx, _dum.matrix);
          t3StoneInst.setMatrixAt(td.subIdx, _dum.matrix);
          t3GlowInst.setMatrixAt(td.subIdx, _dum.matrix);
        }

        const activeSprigs = ctx.isPanel ? 3 : sprigPerTower;
        for (let s = 0; s < activeSprigs; s++) {
          const fy = -12 + s * 6.5;
          const fa = s * 1.05;
          _dum.position.set(
            td.x - td.side * (td.rad * 0.94) + Math.cos(fa) * 0.55,
            fy,
            z + Math.sin(fa) * 1.15
          );
          _dum.rotation.set(0.15, fa, 0.1);
          _dum.scale.setScalar(1.35);
          _dum.updateMatrix();
          sprigInst.setMatrixAt(i * activeSprigs + s, _dum.matrix);
        }
      }
      t0GlassInst.instanceMatrix.needsUpdate = true;
      t0StoneInst.instanceMatrix.needsUpdate = true;
      t1GlassInst.instanceMatrix.needsUpdate = true;
      t1StoneInst.instanceMatrix.needsUpdate = true;
      t2GlassInst.instanceMatrix.needsUpdate = true;
      t2StoneInst.instanceMatrix.needsUpdate = true;
      t3GlassInst.instanceMatrix.needsUpdate = true;
      t3StoneInst.instanceMatrix.needsUpdate = true;
      t3GlowInst.instanceMatrix.needsUpdate = true;
      sprigInst.count = activeTowers * (ctx.isPanel ? 3 : sprigPerTower);
      sprigInst.instanceMatrix.needsUpdate = true;

      const activeBridges = ctx.isPanel ? 2 : 4;
      sbDeckInst.count = activeBridges;
      sbGlassInst.count = activeBridges;
      sbRoofInst.count = activeBridges;
      for (let b = 0; b < activeBridges; b++) {
        const z = ((-30 - b * 62 + scroll) % 248 + 248) % 248 - 205;
        const yB = 13 + (b % 2) * 6;
        _dum.rotation.set(0, 0, 0);
        _dum.scale.set(1, 1, 1);
        _dum.position.set(0, yB, z);
        _dum.updateMatrix();
        sbDeckInst.setMatrixAt(b, _dum.matrix);
        _dum.position.set(0, yB + 1.5, z);
        _dum.updateMatrix();
        sbGlassInst.setMatrixAt(b, _dum.matrix);
        _dum.position.set(0, yB + 2.85, z);
        _dum.updateMatrix();
        sbRoofInst.setMatrixAt(b, _dum.matrix);
      }
      sbDeckInst.instanceMatrix.needsUpdate = true;
      sbGlassInst.instanceMatrix.needsUpdate = true;
      sbRoofInst.instanceMatrix.needsUpdate = true;

      const activeSidePods = ctx.isPanel ? 4 : sidePodCount;
      spHullInst.count = activeSidePods;
      spAccentInst.count = activeSidePods;
      spTrailInst.count = activeSidePods;
      for (let p = 0; p < activeSidePods; p++) {
        const sp = sidePods[p];
        const z = ((sp.z0 + 180 + localT * sp.spd) % 220 + 220) % 220 - 180;
        _dum.position.set(sp.x, sp.y, z);
        _dum.rotation.set(0, sp.spd < 0 ? Math.PI : 0, 0);
        _dum.scale.set(1, 1, 1);
        _dum.updateMatrix();
        spHullInst.setMatrixAt(p, _dum.matrix);
        spAccentInst.setMatrixAt(p, _dum.matrix);
        spTrailInst.setMatrixAt(p, _dum.matrix);
      }
      spHullInst.instanceMatrix.needsUpdate = true;
      spAccentInst.instanceMatrix.needsUpdate = true;
      spTrailInst.instanceMatrix.needsUpdate = true;

      // Dynamic S-curve pod weaving & banking
      const podX = Math.sin(localT * 1.25) * 0.72 + Math.cos(localT * 0.65) * 0.24;
      const podY = 0.96 + Math.cos(localT * 2.2) * 0.08;
      const podRoll = -Math.cos(localT * 1.25) * 0.11;
      podGroup.position.set(podX, podY, 0);
      podGroup.rotation.set(lerp(0.0, -0.05, boost), 0, podRoll * 0.55);

      const isBoostHud = boost > 0.35;
      if (isBoostHud !== lastBoostHud) {
        lastBoostHud = isBoostHud;
        hudLeftMat.map = isBoostHud ? texHudBoost : texHudNorm;
        hudLeftMat.needsUpdate = true;
        extHudMat.map = isBoostHud ? texExtBoost : texExtNorm;
        extHudMat.needsUpdate = true;
      }
      calloutLabels.c2_b = isBoostHud ? '触觉推杆 · 362 KM/H' : '触觉推杆 · 248 KM/H';
      tLever.rotation.x = -0.15 - boost * 0.35 + Math.sin(localT * 3.0) * 0.12;
      tLever.position.z = -0.34 - boost * 0.08;

      stMat.opacity = ctx.isPanel ? boost * 0.35 : boost * 0.78;
      speedStreaks.visible = stMat.opacity > 0.01;
      if (speedStreaks.visible) {
        const sa = stGeo.attributes.position.array;
        for (let i = 0; i < stCount; i++) {
          const m = stMeta[i];
          const zHead = ((localT * 42.0 + m.zOff) % 28.0) - 20.0;
          const x = podX + Math.cos(m.a) * m.rad;
          const y = podY + 0.6 + Math.sin(m.a) * m.rad;
          sa[i * 6] = x;
          sa[i * 6 + 1] = y;
          sa[i * 6 + 2] = zHead;
          sa[i * 6 + 3] = x + Math.cos(m.a) * 0.22;
          sa[i * 6 + 4] = y + Math.sin(m.a) * 0.22;
          sa[i * 6 + 5] = zHead - 3.8;
        }
        stGeo.attributes.position.needsUpdate = true;
      }

      const morphU = ctx.isPanel ? 0.0 : smoothstep(6.65, 8.0, localT);
      pMat.uniforms.uOpacity.value = morphU * 0.94;
      pPts.visible = morphU > 0.01;
      if (pPts.visible) {
        const arr = pGeo.attributes.position.array;
        for (let i = 0; i < pCount; i++) {
          const s = pSeed[i];
          const ang = s.a + morphU * 5.2 * s.spd;
          const r = lerp(s.rad, 0.45, morphU * 0.85);
          arr[i * 3] = podX + Math.cos(ang) * r;
          arr[i * 3 + 1] = podY + 0.5 + Math.sin(ang) * r;
          arr[i * 3 + 2] = lerp(s.z, -5.5, morphU * 0.78);
        }
        pGeo.attributes.position.needsUpdate = true;
      }

      // Dynamic wide_crane camera rail: sweeps from front-3/4 sunlit canyon view -> low banked Hyper-Boost chase!
      if (ctx.activeCut === 'wide_crane' || ctx.isPanel) {
        const swU = smoothstep(2.0, 5.4, localT);
        const camX = podX + lerp(3.55, -2.95, swU) + (ctx.isPanel ? Math.sin(localT * 0.9) * 0.4 : (ctx.mouseNx || 0) * 1.1);
        const camY = podY + lerp(1.62, 1.18, swU) - (ctx.isPanel ? 0 : (ctx.mouseNy || 0) * 0.45);
        const camZ = lerp(4.75, 3.85, swU);
        const tgtX = podX + lerp(-0.25, 0.15, swU);
        const tgtY = podY + 0.58;
        const tgtZ = lerp(-1.2, -3.4, swU);
        const rollDeg = lerp(1.5, -7.2, boost) + podRoll * 14.0;
        const fovDeg = lerp(50, 64, boost);
        applyWideCraneCamera(camera, [camX, camY, camZ], [tgtX, tgtY, tgtZ], ctx, fovDeg, rollDeg);
        extHud.lookAt(camera.position);
      } else {
        extHud.rotation.set(-0.08, 0.22, 0);
      }

      // Seated #10 inside panoramic glass-canopy pod!
      hero.resetRestPose();
      const cabinFloorY = podY + 0.12;
      hero.root.position.set(podX, cabinFloorY, 0.18);
      hero.root.rotation.y = Math.PI + Math.sin(localT * 1.2) * 0.08;
      hero.pelvis.position.y = 0.44;
      hero.torso.rotation.x = 0.09 + boost * 0.08;
      hero.torso.rotation.z = -podRoll * 0.55;
      hero.head.rotation.y = Math.sin(localT * 1.5) * 0.18;

      calloutAnchors.hero_head.set(podX, cabinFloorY + 1.32, 0.18);
      calloutAnchors.prop_main.set(podX + 0.38, podY + 0.68, -0.34 - boost * 0.08);
      return {
        speedLines: ctx.isPanel ? 0 : boost * 0.82,
        flash: ctx.isPanel ? 0 : smoothstep(7.55, 8.0, localT) * 0.48,
        warmGrade: 0.15,
      };
    },
    solveRig() {
      const hx = hero.root.position.x;
      const cabinFloorY = hero.root.position.y;
      const hz = hero.root.position.z;
      footLWorld.set(hx + 0.18, cabinFloorY, hz - 0.50);
      footRWorld.set(hx - 0.18, cabinFloorY, hz - 0.50);
      solveFootPlant(hero, {
        leftTargetWorld: footLWorld,
        rightTargetWorld: footRWorld,
        groundY: cabinFloorY,
        plantL: 1.0,
        plantR: 1.0,
      });

      solveHandPropLock(hero, 'L', tLever, {
        localOffset: [0, 0.05, 0],
        gripWeight: 1.0,
        curl: 0.92,
      });

      braceLWorld.set(hx - 0.42, cabinFloorY + 0.62, hz - 0.24);
      applyTwoBoneIK(
        hero.armR,
        braceLWorld,
        hero.ikLimbs.arm_R.upper_len,
        hero.ikLimbs.arm_R.lower_len,
        hero.ikLimbs.arm_R.pole_vec
      );
      hero.setHandGrip(1, 0.62);
    },
  };
  return world;
});
