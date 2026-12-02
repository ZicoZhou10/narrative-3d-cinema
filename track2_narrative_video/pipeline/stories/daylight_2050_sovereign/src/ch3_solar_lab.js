import * as THREE from 'three';
import { SceneRegistry, clamp, lerp, mulberry32, smoothstep } from '../../../runtime_v2/scene_registry.js';
import { applyTwoBoneIK, createClothChainState, solveFootPlant, solveHandPropLock } from '../../../runtime_v2/plugins/rig_ik_cloth.js';
import {
  addContactAO,
  applyWideCraneCamera,
  buildBaseStage,
  estimateTriangles,
  getSharedTextures,
  makeCh3ChartCardTex,
  makeGaussianPointsMaterial,
  makeLabWallHoloTex,
  makeShinkaiCloudSkyMesh,
  mergeGeometries,
} from './shared_stage.js';

SceneRegistry.register('daylight_solar_lab', ({ ir, chapter }) => {
  const tex = getSharedTextures();
  const { scene, camera, keyLight, hero } = buildBaseStage(chapter, ir, {
    bgHex: '#9bc8eb',
    hemiTop: '#f2f8ff',
    hemiBot: '#627084',
    hemiIntensity: 1.18,
    keyIntensity: 2.40,
    fov: 48,
    far: 240,
  });

  const sky3 = makeShinkaiCloudSkyMesh(185, new THREE.Vector3(0.28, 0.44, -0.86), '#0d4496', '#3276ce', '#d8eaf8');
  scene.add(sky3);

  const matConcrete = new THREE.MeshStandardMaterial({ map: tex.concrete.map, roughness: 0.72, metalness: 0.04 });
  const floorSunU = { uMap: { value: tex.terrazzoLight } };
  const matFloorChiaroscuro = new THREE.ShaderMaterial({
    uniforms: floorSunU,
    vertexShader: `varying vec3 vWp; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform sampler2D uMap; varying vec3 vWp;
      void main(){
        vec3 base = texture2D(uMap, vWp.xz * 0.12).rgb * vec3(0.32, 0.37, 0.44);
        float band = smoothstep(0.28, 0.76, sin(vWp.x * 0.58 + vWp.z * 0.32));
        float radialFade = smoothstep(16.5, 4.5, length(vWp.xz));
        vec3 lit = mix(base * 0.30, base * vec3(1.72, 1.56, 1.32), band * 0.90 + 0.08);
        lit *= mix(0.72, 1.0, radialFade);
        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const matBasalt = new THREE.MeshStandardMaterial({ map: tex.terrazzoDark, roughness: 0.16, metalness: 0.40 });
  const matOakRib = new THREE.MeshStandardMaterial({ color: 0x9c6e42, roughness: 0.46 });
  const matTitanium = new THREE.MeshStandardMaterial({ color: 0x4b5b72, roughness: 0.22, metalness: 0.90 });
  const matBrass = new THREE.MeshStandardMaterial({ color: 0xe6a838, roughness: 0.20, metalness: 0.94 });
  const matCarbon = new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.30, metalness: 0.82 });

  const floor = new THREE.Mesh(new THREE.CircleGeometry(15.3, 32), matFloorChiaroscuro);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  addContactAO(scene, 0, 0.015, -1.6, 10.5, 10.5, 0.50);

  // Shimmering Azure Coastal Bay
  const bayWater3U = { uTime: { value: 0 } };
  const bayWater3 = new THREE.Mesh(
    new THREE.CircleGeometry(195, 24),
    new THREE.ShaderMaterial({
      uniforms: bayWater3U,
      vertexShader: `varying vec3 vWp; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime; varying vec3 vWp;
        void main(){
          float dist = length(vWp.xz);
          float w1 = sin(vWp.x * 0.95 + vWp.z * 0.55 + uTime * 1.45);
          float w2 = cos(vWp.x * 1.75 - vWp.z * 1.35 - uTime * 1.25);
          float rip = (w1 * 0.55 + w2 * 0.45) * 0.5 + 0.5;
          vec3 deepSea = vec3(0.05, 0.30, 0.62);
          vec3 shallowSea = vec3(0.11, 0.52, 0.78);
          vec3 col = mix(shallowSea, deepSea, smoothstep(26.0, 125.0, dist));
          float glint = pow(clamp(rip, 0.0, 1.0), 12.0) * 0.72 * smoothstep(160.0, 32.0, dist);
          col += vec3(0.95, 0.98, 1.0) * glint;
          col = mix(col, vec3(0.76, 0.88, 0.98), smoothstep(90.0, 185.0, dist));
          gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  bayWater3.rotation.x = -Math.PI / 2;
  bayWater3.position.set(0, -14.0, 0);
  scene.add(bayWater3);

  // Instanced Coastal Spires
  const spireCoords = [
    [-98, -28, 48, 4.2], [-86, -64, 54, 4.6], [-62, -88, 46, 4.2], [-34, -104, 58, 4.8],
    [-12, -118, 66, 5.0], [18, -112, 62, 4.8], [40, -96, 52, 4.4], [64, -80, 46, 4.0],
  ];
  const matBaySpire = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.35, emissive: 0x3b5878, emissiveIntensity: 0.18 });
  const spireInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.62, 1.0, 6), matBaySpire, spireCoords.length);
  const _dum = new THREE.Object3D();
  spireCoords.forEach(([sx, sz, sh, sw], idx) => {
    _dum.position.set(sx, -14 + sh * 0.5, sz);
    _dum.scale.set(sw, sh, sw);
    _dum.rotation.set(0, 0, 0);
    _dum.updateMatrix();
    spireInst.setMatrixAt(idx, _dum.matrix);
  });
  spireInst.instanceMatrix.needsUpdate = true;
  scene.add(spireInst);

  // Double-Height Tadao Ando Rotunda Colonnade + 9 Ceiling Rib Arches + Perimeter Low Wall
  const ringGeos = [
    {
      geo: new THREE.TorusGeometry(15.0, 0.55, 8, 28),
      matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 10.6, 0),
    },
    {
      geo: new THREE.TorusGeometry(6.8, 0.32, 8, 24),
      matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 11.4, 0),
    },
  ];
  const colCount = 18;
  const colInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.72, 11.2, 1.12), matConcrete, colCount);
  const finInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 11.2, 1.22), matOakRib, colCount);
  for (let k = 0; k < colCount; k++) {
    const a = -2.25 + (k / (colCount - 1)) * 4.50;
    const px = Math.sin(a) * 14.8;
    const pz = -Math.cos(a) * 14.8;
    _dum.position.set(px, 5.6, pz);
    _dum.scale.set(1, 1, 1);
    _dum.lookAt(0, 5.6, 0);
    _dum.updateMatrix();
    colInst.setMatrixAt(k, _dum.matrix);
    finInst.setMatrixAt(k, _dum.matrix);
    if (k % 2 === 0) {
      const ribCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(px, 10.6, pz),
        new THREE.Vector3(px * 0.68, 11.5, pz * 0.68),
        new THREE.Vector3(Math.sin(a) * 6.8, 11.4, -Math.cos(a) * 6.8)
      );
      ringGeos.push({ geo: new THREE.TubeGeometry(ribCurve, 10, 0.22, 6, false) });
    }
  }
  colInst.instanceMatrix.needsUpdate = true;
  finInst.instanceMatrix.needsUpdate = true;
  const lowWall = new THREE.Mesh(
    new THREE.CylinderGeometry(15.4, 15.4, 1.25, 36, 1, true, Math.PI * 0.28, Math.PI * 1.44),
    new THREE.MeshStandardMaterial({ map: tex.concrete.map, roughness: 0.74, side: THREE.BackSide })
  );
  lowWall.position.y = 0.62;
  scene.add(new THREE.Mesh(mergeGeometries(ringGeos), matConcrete), colInst, finInst, lowWall);

  // 2 Flanking Golden Midday Skylight Sunbeam Shafts (center clear for sharp telemetry chart & drone contrast)
  const labSunMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vUv; void main(){ float e = sin(vUv.x*3.14159); float f = smoothstep(0.0,0.28,vUv.y)*smoothstep(1.0,0.08,vUv.y); gl_FragColor = vec4(1.0,0.84,0.44, pow(e,1.7)*f*0.06); }`,
  });
  const sbGeos = [];
  for (const sx of [-4.6, 4.6]) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.28, 0, 0.16));
    m.setPosition(sx, 5.8, -3.2);
    sbGeos.push({ geo: new THREE.PlaneGeometry(3.3, 13.5), matrix: m });
  }
  scene.add(new THREE.Mesh(mergeGeometries(sbGeos), labSunMat));

  // Luminous 3D Wireframe Orbital Telemetry Globe
  const holoGlobeGroup = new THREE.Group();
  holoGlobeGroup.position.set(0.2, 5.7, -9.8);
  const globeWire = new THREE.Mesh(
    new THREE.SphereGeometry(1.38, 16, 10),
    new THREE.MeshBasicMaterial({ color: 0x24e6ff, wireframe: true, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending })
  );
  const globeRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(1.82, 0.024, 6, 32),
    new THREE.MeshBasicMaterial({ color: 0xffb838, transparent: true, opacity: 0.85 })
  );
  globeRing1.rotation.x = 1.15;
  const globeRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(2.10, 0.018, 6, 32),
    new THREE.MeshBasicMaterial({ color: 0x24e6ff, transparent: true, opacity: 0.65 })
  );
  globeRing2.rotation.set(0.55, 0.4, 0.8);
  const globeSatNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), new THREE.MeshBasicMaterial({ color: 0xffcf48 }));
  globeSatNode.position.set(1.82, 0, 0);
  globeRing1.add(globeSatNode);
  holoGlobeGroup.add(globeWire, globeRing1, globeRing2);
  scene.add(holoGlobeGroup);

  // Flanking Curved Holo Arcs
  const texArcR = makeLabWallHoloTex('SWARM 24x // PLASMA LOCK', '#f5a832');
  texArcR.wrapS = THREE.RepeatWrapping;
  texArcR.repeat.x = -1;
  texArcR.offset.x = 1;
  const curvedArcR = new THREE.Mesh(
    new THREE.CylinderGeometry(10.5, 10.5, 2.7, 20, 1, true, Math.PI * 0.62, Math.PI * 0.24),
    new THREE.MeshBasicMaterial({ map: texArcR, transparent: true, opacity: 0.88, side: THREE.DoubleSide })
  );
  curvedArcR.position.y = 4.9;
  const texArcL = makeLabWallHoloTex('ORBITAL ARRAY // SYNC 99%', '#26e2f8');
  texArcL.wrapS = THREE.RepeatWrapping;
  texArcL.repeat.x = -1;
  texArcL.offset.x = 1;
  const curvedArcL = new THREE.Mesh(
    new THREE.CylinderGeometry(10.5, 10.5, 2.5, 20, 1, true, Math.PI * 1.14, Math.PI * 0.22),
    new THREE.MeshBasicMaterial({ map: texArcL, transparent: true, opacity: 0.86, side: THREE.DoubleSide })
  );
  curvedArcL.position.y = 4.9;
  scene.add(curvedArcR, curvedArcL);

  // Crisp White-Paper 2D->3D Extruded Telemetry Rig (rigBaseCard + rigGlassLayer1/2 + 6 extruded bars + 6 orbiting hex nodes!)
  const slideChartExtrudeRig = new THREE.Group();
  slideChartExtrudeRig.position.set(-4.35, 4.45, -4.65);
  slideChartExtrudeRig.lookAt(3.5, 4.2, 5.5);
  scene.add(slideChartExtrudeRig);

  const rigBaseCard = new THREE.Mesh(
    new THREE.BoxGeometry(3.6, 2.15, 0.06),
    new THREE.MeshStandardMaterial({ map: makeCh3ChartCardTex(), roughness: 0.42, metalness: 0.08 })
  );
  const rigGlassLayer1 = new THREE.Mesh(
    new THREE.PlaneGeometry(3.48, 2.02),
    new THREE.MeshBasicMaterial({ color: 0x24e2f8, transparent: true, opacity: 0.06, side: THREE.DoubleSide })
  );
  rigGlassLayer1.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(3.48, 2.02)),
      new THREE.LineBasicMaterial({ color: 0x24e2f8, transparent: true, opacity: 0.85 })
    )
  );
  const rigGlassLayer2 = new THREE.Mesh(
    new THREE.PlaneGeometry(3.32, 1.88),
    new THREE.MeshBasicMaterial({ color: 0xffb438, transparent: true, opacity: 0.05, side: THREE.DoubleSide })
  );
  rigGlassLayer2.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(3.32, 1.88)),
      new THREE.LineBasicMaterial({ color: 0xffb438, transparent: true, opacity: 0.85 })
    )
  );
  slideChartExtrudeRig.add(rigBaseCard, rigGlassLayer1, rigGlassLayer2);

  const rigBars = [];
  const rigHexNodes = [];
  const rigBarGeo = new THREE.CylinderGeometry(0.105, 0.125, 1.0, 6);
  rigBarGeo.rotateX(Math.PI / 2);
  const rigBarMatCyan = new THREE.MeshStandardMaterial({ color: 0x22e4ff, emissive: 0x0a6c88, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.65 });
  const rigBarMatGold = new THREE.MeshStandardMaterial({ color: 0xf5a832, emissive: 0x7a4208, emissiveIntensity: 0.50, roughness: 0.22, metalness: 0.65 });
  const rigHexGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.08, 6);
  rigHexGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const barH = 0.64 + ((i * 37) % 5) * 0.17;
    const bar = new THREE.Mesh(rigBarGeo, i % 2 === 0 ? rigBarMatCyan : rigBarMatGold);
    bar.position.set(0.16 + i * 0.28, -0.30 + (i % 2) * 0.13, 0.05);
    slideChartExtrudeRig.add(bar);
    rigBars.push({ mesh: bar, targetH: barH, idx: i });

    const a = (i / 6) * Math.PI * 2;
    const hn = new THREE.Mesh(rigHexGeo, i % 2 === 0 ? rigBarMatGold : rigBarMatCyan);
    hn.position.set(-0.88 + Math.cos(a) * 0.52, -0.14 + Math.sin(a) * 0.46, 0.06);
    slideChartExtrudeRig.add(hn);
    rigHexNodes.push({ mesh: hn, idx: i });
  }

  // Dark Basalt Turntable + GLSL Holo Coordinate Disc
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(4.25, 4.75, 0.36, 32), matBasalt);
  plinth.position.set(0, 0.18, -1.6);
  plinth.receiveShadow = true;
  const plinthBrass = new THREE.Mesh(new THREE.TorusGeometry(4.28, 0.045, 6, 32), matBrass);
  plinthBrass.rotation.x = Math.PI / 2;
  plinthBrass.position.set(0, 0.36, -1.6);
  scene.add(plinth, plinthBrass);

  const holoDiscU = { uTime: { value: 0 }, uExplode: { value: 0 } };
  const holoDisc = new THREE.Mesh(
    new THREE.CircleGeometry(4.10, 32),
    new THREE.ShaderMaterial({
      uniforms: holoDiscU,
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uExplode; varying vec2 vUv;
        void main(){
          vec2 p = vUv * 2.0 - 1.0; float r = length(p); float ang = atan(p.y, p.x);
          float r1 = smoothstep(0.018, 0.004, abs(r - 0.93));
          float r2 = smoothstep(0.015, 0.004, abs(r - 0.64));
          float r3 = smoothstep(0.014, 0.004, abs(r - 0.34));
          float ticks = smoothstep(0.05, 0.01, abs(fract(ang * 5.73 + uTime * 0.10) - 0.5)) * step(0.84, r) * step(r, 0.95);
          float sweep = exp(-abs(fract((ang + 3.14159)/6.28318 - uTime * 0.24)) * 12.0) * 0.36;
          vec2 g = abs(fract(p * 6.0) - 0.5);
          float grid = smoothstep(0.032, 0.008, min(g.x, g.y)) * 0.24;
          vec3 col = mix(vec3(0.08, 0.80, 1.0), vec3(1.0, 0.68, 0.18), uExplode * 0.6 + r3);
          float a = clamp((r1 + r2 + r3 + ticks + grid + sweep) * smoothstep(1.0, 0.94, r), 0.0, 0.90);
          gl_FragColor = vec4(col, a);
        }
      `,
    })
  );
  holoDisc.rotation.x = -Math.PI / 2;
  holoDisc.position.set(0, 0.38, -1.6);
  scene.add(holoDisc);

  // Orbital Solar Array + Large Iridescent Hex Petals + heartHalo
  const satGroup = new THREE.Group();
  satGroup.position.set(0, 2.75, -1.6);
  scene.add(satGroup);
  const coreLower = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 1.06, 0.80, 10), matTitanium);
  coreLower.position.y = -0.32;
  coreLower.castShadow = true;
  const coreUpper = new THREE.Mesh(new THREE.CylinderGeometry(1.00, 0.78, 0.68, 10), matTitanium);
  coreUpper.position.y = 0.38;
  const gimbalOuter = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.062, 10, 32), matBrass);
  const gimbalInner = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.045, 8, 28), matTitanium);
  const energyHeart = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.46, 1),
    new THREE.MeshStandardMaterial({ color: 0x1aa8cc, emissive: 0x0b6b88, emissiveIntensity: 0.55, roughness: 0.16, metalness: 0.24 })
  );
  energyHeart.position.y = 0.80;
  const heartHalo = new THREE.Mesh(
    new THREE.SphereGeometry(0.56, 18, 14),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - max(dot(vN, vV), 0.0), 3.4); gl_FragColor = vec4(0.18, 0.90, 1.0, f * 0.08); }`,
    })
  );
  heartHalo.position.copy(energyHeart.position);
  satGroup.add(coreLower, coreUpper, gimbalOuter, gimbalInner, energyHeart, heartHalo);

  const solarCellU = { uTime: { value: 0 }, uLockGlow: { value: 0 } };
  const solarCellMat = new THREE.ShaderMaterial({
    uniforms: solarCellU,
    vertexShader: `
      varying vec2 vUv; varying vec3 vN; varying vec3 vWp;
      void main(){
        vUv = uv;
        vec4 localPos = vec4(position, 1.0);
        vec3 localNorm = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNorm = mat3(instanceMatrix) * localNorm;
        #endif
        vec4 w = modelMatrix * localPos;
        vWp = w.xyz;
        vN = normalize(mat3(modelMatrix) * localNorm);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: `
      uniform float uTime; uniform float uLockGlow;
      varying vec2 vUv; varying vec3 vN; varying vec3 vWp;
      void main(){
        vec3 V = normalize(cameraPosition - vWp);
        float ndv = clamp(dot(normalize(vN), V), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 2.4);
        vec3 col = mix(vec3(0.72, 0.46, 0.10), vec3(0.98, 0.74, 0.20), 0.55 + 0.45 * max(vN.y, 0.35));
        col = mix(col, vec3(0.10, 0.52, 0.94), smoothstep(0.62, 0.96, fres) * 0.34);
        col = mix(col, vec3(0.24, 0.92, 1.00), pow(fres, 4.0) * 0.35);
        vec2 g = abs(fract(vUv * vec2(7.0, 6.0)) - 0.5);
        float cellSeam = smoothstep(0.065, 0.015, min(g.x, g.y));
        col = mix(col, vec3(0.14, 0.10, 0.04), cellSeam * 0.72);
        float spec = pow(max(dot(reflect(-V, normalize(vN)), normalize(vec3(0.4, 0.85, 0.35))), 0.0), 22.0);
        col += vec3(1.0, 0.96, 0.84) * spec * 0.58;
        float pulse = pow(0.5 + 0.5 * sin(length(vUv - 0.5) * 18.0 - uTime * 5.8), 3.0) * uLockGlow;
        col += mix(vec3(1.0, 0.86, 0.36), vec3(0.22, 0.96, 1.0), cellSeam) * pulse * 0.95;
        gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const hexOuter = new THREE.Shape();
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2;
    const x = Math.cos(a) * 1.40;
    const y = Math.sin(a) * 1.06;
    if (s === 0) hexOuter.moveTo(x, y);
    else hexOuter.lineTo(x, y);
  }
  hexOuter.closePath();
  const hexFrameGeo = new THREE.ExtrudeGeometry(hexOuter, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 1 });
  hexFrameGeo.rotateX(Math.PI / 2);
  const hexCellGeo = new THREE.CylinderGeometry(1.10, 1.10, 0.14, 6);
  hexCellGeo.scale(1.18, 1.0, 0.90);

  const wingFrameInst = new THREE.InstancedMesh(hexFrameGeo, matTitanium, 6);
  const wingCellInst = new THREE.InstancedMesh(hexCellGeo, solarCellMat, 6);
  satGroup.add(wingFrameInst, wingCellInst);
  const solarWings = [];
  for (let w = 0; w < 6; w++) {
    const ang = (w / 6) * Math.PI * 2;
    solarWings.push({ ang, idx: w });
  }

  // NEW: Articulated 3-Arm Overhead Robotic Assembly Gantry with Laser Alignment Beams!
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(0, 0, -1.6);
  scene.add(gantryGroup);

  const gantryCrownGeos = [
    { geo: new THREE.TorusGeometry(4.85, 0.14, 8, 32), matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 6.25, 0) },
    { geo: new THREE.TorusGeometry(4.45, 0.07, 6, 32), matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 6.45, 0) },
  ];
  for (let p = 0; p < 3; p++) {
    const a = (p / 3) * Math.PI * 2 + 0.52;
    const m = new THREE.Matrix4().makeRotationY(-a);
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 5.3, 6.25, Math.sin(a) * 5.3),
      new THREE.Vector3(Math.cos(a) * 6.4, 3.6, Math.sin(a) * 6.4),
      new THREE.Vector3(Math.cos(a) * 7.2, 0.0, Math.sin(a) * 7.2),
    ]);
    gantryCrownGeos.push({ geo: new THREE.TubeGeometry(armCurve, 12, 0.14, 6, false) });
    m.identity();
    m.setPosition(Math.cos(a) * 4.85, 6.25, Math.sin(a) * 4.85);
    gantryCrownGeos.push({ geo: new THREE.CylinderGeometry(0.24, 0.28, 0.36, 8), matrix: m });
  }
  gantryGroup.add(new THREE.Mesh(mergeGeometries(gantryCrownGeos), matTitanium));

  const gantryArms = [];
  const gantryLaserMat = new THREE.MeshBasicMaterial({
    color: 0x26eeff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let gIdx = 0; gIdx < 3; gIdx++) {
    const baseAng = (gIdx / 3) * Math.PI * 2 + 0.15;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(baseAng) * 4.7, 6.18, Math.sin(baseAng) * 4.7);
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), matBrass);
    const upperBoom = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.55, 0.16), matTitanium);
    upperBoom.position.set(0, -0.78, 0);
    const elbow = new THREE.Group();
    elbow.position.set(0, -1.55, 0);
    const elbowJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.26, 8), matBrass);
    elbowJoint.rotation.z = Math.PI / 2;
    const foreBoom = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, 0.12), matCarbon);
    foreBoom.position.set(0, -0.68, 0);
    const headPod = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.34, 6), matBrass);
    headPod.rotation.x = Math.PI;
    headPod.position.set(0, -1.42, 0);
    const laserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.045, 2.2, 6), gantryLaserMat);
    laserBeam.position.set(0, -2.55, 0);
    elbow.add(elbowJoint, foreBoom, headPod, laserBeam);
    pivot.add(shoulder, upperBoom, elbow);
    gantryGroup.add(pivot);
    gantryArms.push({ pivot, elbow, baseAng, laserBeam });
  }

  // Verlet Tether Chain linking array base to turntable pedestal
  const tetherCfg = (ir.protagonist_rig?.cloth_chains || []).find((c) => c.chain_id === 'lab_tether') || {
    chain_id: 'lab_tether',
    rows: 8,
    cols: 1,
    segment_len: 0.16,
    damping: 0.95,
    stiffness: 0.90,
    gravity: -9.8,
    wind_amp: 0.65,
    color_hex: '#38bdf8',
    kind: 'tether',
  };
  const tetherState = createClothChainState(tetherCfg, 3030);
  tetherState.mesh.position.set(0, 2.05, -1.6);
  scene.add(tetherState.mesh);

  // 24 Instanced 4-Rotor Ducted Drones + Dual-Layer Welding Arcs + 140 Sparks & 140 spOrbs
  const droneCount = Number(chapter.scene_params?.drone_count) || 24;
  const hullGeos = [
    { geo: new THREE.ConeGeometry(0.20, 0.56, 6).rotateX(Math.PI / 2).scale(1.18, 1.0, 0.50) },
  ];
  const rotorGeos = [];
  const ductGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.048, 8, 1, true);
  const rotDiscGeo = new THREE.CircleGeometry(0.125, 8);
  rotDiscGeo.rotateX(-Math.PI / 2);
  for (const [rx, rz] of [[-0.28, -0.18], [0.28, -0.18], [-0.24, 0.22], [0.24, 0.22]]) {
    const am = new THREE.Matrix4().makeRotationY(Math.atan2(rz, rx));
    am.setPosition(rx * 0.5, 0, rz * 0.5);
    hullGeos.push({ geo: new THREE.BoxGeometry(0.32, 0.028, 0.042), matrix: am });
    hullGeos.push({ geo: ductGeo, matrix: new THREE.Matrix4().makeTranslation(rx, 0.04, rz) });
    rotorGeos.push({ geo: rotDiscGeo, matrix: new THREE.Matrix4().makeTranslation(rx, 0.046, rz) });
  }
  const droneHulls = new THREE.InstancedMesh(
    mergeGeometries(hullGeos),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.24, metalness: 0.30 }),
    droneCount
  );
  droneHulls.frustumCulled = false;
  const droneCanopies = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 8, 6).scale(1.0, 0.58, 1.35),
    new THREE.MeshStandardMaterial({ color: 0xf26c22, roughness: 0.28, metalness: 0.35 }),
    droneCount
  );
  droneCanopies.frustumCulled = false;
  const droneRotors = new THREE.InstancedMesh(
    mergeGeometries(rotorGeos),
    new THREE.MeshBasicMaterial({ color: 0x26e4ff, transparent: true, opacity: 0.68, side: THREE.DoubleSide }),
    droneCount
  );
  droneRotors.frustumCulled = false;
  scene.add(droneHulls, droneCanopies, droneRotors);

  const arcCount = 12;
  const weldArcsOuter = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.054, 0.030, 1.0, 6),
    new THREE.MeshBasicMaterial({ color: 0x00e6ff, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false }),
    arcCount
  );
  const weldArcsCore = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.022, 0.012, 1.0, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false }),
    arcCount
  );
  const weldFlareInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.19, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffc642, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }),
    arcCount
  );
  weldArcsOuter.frustumCulled = false;
  weldArcsCore.frustumCulled = false;
  weldFlareInst.frustumCulled = false;
  scene.add(weldArcsOuter, weldArcsCore, weldFlareInst);

  const rng3 = mulberry32(205043);
  const droneMeta = [];
  for (let i = 0; i < droneCount; i++) {
    droneMeta.push({ wingIdx: i % 6, phase: rng3() * Math.PI * 2, yOff: (rng3() - 0.5) * 1.1, radOff: 0.85 + rng3() * 1.05 });
  }

  // 140 Gravity-Arcing Sparks + 140 Gaussian spOrbs
  const spCount = 140;
  const spLinePos = new Float32Array(spCount * 6);
  const spLineCol = new Float32Array(spCount * 6);
  const spOrbPos = new Float32Array(spCount * 3);
  const spOrbCol = new Float32Array(spCount * 3);
  const spOrbSc = new Float32Array(spCount);
  const spMeta = [];
  for (let s = 0; s < spCount; s++) {
    const a = rng3() * Math.PI * 2;
    const spd = 1.6 + rng3() * 2.4;
    spMeta.push({ wing: s % 6, vx: Math.cos(a) * spd, vy: 1.2 + rng3() * 1.8, vz: Math.sin(a) * spd, ph0: rng3() });
    const isCyan = s % 5 === 0;
    const cTail = isCyan ? [0.1, 0.6, 0.9] : [0.95, 0.35, 0.05];
    const cHead = isCyan ? [0.6, 0.98, 1.0] : [1.0, 0.86, 0.35];
    spLineCol[s * 6] = cTail[0]; spLineCol[s * 6 + 1] = cTail[1]; spLineCol[s * 6 + 2] = cTail[2];
    spLineCol[s * 6 + 3] = cHead[0]; spLineCol[s * 6 + 4] = cHead[1]; spLineCol[s * 6 + 5] = cHead[2];
    spOrbCol[s * 3] = cHead[0]; spOrbCol[s * 3 + 1] = cHead[1]; spOrbCol[s * 3 + 2] = cHead[2];
    spOrbSc[s] = 0.55 + rng3() * 0.75;
  }
  const spLineGeo = new THREE.BufferGeometry();
  spLineGeo.setAttribute('position', new THREE.BufferAttribute(spLinePos, 3));
  spLineGeo.setAttribute('color', new THREE.BufferAttribute(spLineCol, 3));
  const spLines = new THREE.LineSegments(
    spLineGeo,
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  spLines.frustumCulled = false;
  scene.add(spLines);

  const spOrbGeo = new THREE.BufferGeometry();
  spOrbGeo.setAttribute('position', new THREE.BufferAttribute(spOrbPos, 3));
  spOrbGeo.setAttribute('color', new THREE.BufferAttribute(spOrbCol, 3));
  spOrbGeo.setAttribute('aScale', new THREE.BufferAttribute(spOrbSc, 1));
  const spOrbs = new THREE.Points(spOrbGeo, makeGaussianPointsMaterial(1.6, 0.95, 6.5, 7.5));
  spOrbs.frustumCulled = false;
  scene.add(spOrbs);

  // 4,800-Particle GPU Morph Choreography into Match Ball
  const morphCount = Number(chapter.scene_params?.gpu_morph_particles) || 4800;
  const mStart = new Float32Array(morphCount * 3);
  const mCol = new Float32Array(morphCount * 3);
  const mSeed = new Float32Array(morphCount * 3);
  const cMorphGold = new THREE.Color(0xffbe3b);
  const cMorphCyan = new THREE.Color(0x28eeff);
  const cMorphWarm = new THREE.Color(0xfff0c8);
  for (let i = 0; i < morphCount; i++) {
    const wing = i % 6;
    const wa = (wing / 6) * Math.PI * 2;
    const r = 1.5 + rng3() * 2.6;
    const spread = (rng3() - 0.5) * 1.3;
    mStart[i * 3] = Math.cos(wa) * r + Math.cos(wa + 1.57) * spread;
    mStart[i * 3 + 1] = 2.75 + (rng3() - 0.5) * 0.5;
    mStart[i * 3 + 2] = -1.6 + Math.sin(wa) * r + Math.sin(wa + 1.57) * spread;
    mSeed[i * 3] = rng3() * 6.28318;
    mSeed[i * 3 + 1] = 1.0 + rng3() * 6.5;
    mSeed[i * 3 + 2] = 0.6 + rng3() * 1.4;
    const cc = i % 3 === 0 ? cMorphCyan : i % 3 === 1 ? cMorphGold : cMorphWarm;
    mCol[i * 3] = cc.r;
    mCol[i * 3 + 1] = cc.g;
    mCol[i * 3 + 2] = cc.b;
  }
  const morphGeo = new THREE.BufferGeometry();
  morphGeo.setAttribute('position', new THREE.BufferAttribute(mStart, 3));
  morphGeo.setAttribute('aColor', new THREE.BufferAttribute(mCol, 3));
  morphGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
  const morphU = { uMorph: { value: 0 }, uTime: { value: 0 } };
  const morphMat = new THREE.ShaderMaterial({
    uniforms: morphU,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aColor; attribute vec3 aSeed;
      uniform float uMorph; uniform float uTime;
      varying vec3 vColor; varying float vAlpha;
      void main(){
        vColor = aColor;
        float m = clamp(uMorph, 0.0, 1.0);
        float ang = aSeed.x + m * 7.5 * aSeed.z + uTime * 0.5;
        float rad = mix(length(position.xz - vec2(0.0, -1.6)), aSeed.y * (1.15 - m * 0.72), smoothstep(0.0, 0.85, m));
        vec3 vortex = vec3(cos(ang) * rad, position.y + sin(ang * 1.5) * 1.5 * m + m * 0.8, -1.6 + sin(ang) * rad);
        vec3 p = mix(position, vortex, smoothstep(0.0, 1.0, m));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((2.6 + m * 3.4) * (44.0 / max(-mv.z, 2.0)), 1.8, 10.5);
        vAlpha = smoothstep(0.02, 0.25, m);
      }
    `,
    fragmentShader: `
      varying vec3 vColor; varying float vAlpha;
      void main(){
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float glow = exp(-r2 * 6.0) + exp(-r2 * 1.8) * 0.35;
        gl_FragColor = vec4(vColor * 1.3, clamp(glow, 0.0, 1.0) * vAlpha * 0.92);
      }
    `,
  });
  const morphPts = new THREE.Points(morphGeo, morphMat);
  morphPts.frustumCulled = false;
  scene.add(morphPts);

  const matchBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.58, 22, 16),
    new THREE.MeshStandardMaterial({ map: tex.soccerBall, roughness: 0.28, metalness: 0.1 })
  );
  matchBall.visible = false;
  scene.add(matchBall);

  // Handheld Conducting Baton + Wrist Holo Halo + Bezier Gesture Ribbon
  const baton = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.018, 0.52, 8),
    new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#38bdf8', emissiveIntensity: 0.55 })
  );
  scene.add(baton);

  const wristHolo = new THREE.Group();
  wristHolo.position.set(0, -0.06, 0.10);
  const wRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.014, 8, 28), new THREE.MeshBasicMaterial({ color: 0x28f2ff, transparent: true, opacity: 0.92 }));
  const wRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.009, 8, 28), new THREE.MeshBasicMaterial({ color: 0xffb838, transparent: true, opacity: 0.84 }));
  wRing1.rotation.x = Math.PI * 0.45;
  wRing2.rotation.x = Math.PI * 0.45;
  wristHolo.add(wRing1, wRing2);
  hero.armR.hand.add(wristHolo);

  const gestSegs = 22;
  const gestRibbonGeo = new THREE.BufferGeometry();
  const gestRibbonPos = new Float32Array(gestSegs * 6 * 3);
  const gestRibbonUv = new Float32Array(gestSegs * 6 * 2);
  gestRibbonGeo.setAttribute('position', new THREE.BufferAttribute(gestRibbonPos, 3));
  gestRibbonGeo.setAttribute('uv', new THREE.BufferAttribute(gestRibbonUv, 2));
  const gestRibbonU = { uTime: { value: 0 }, uAlpha: { value: 0.92 } };
  const gestRibbon = new THREE.Mesh(
    gestRibbonGeo,
    new THREE.ShaderMaterial({
      uniforms: gestRibbonU,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uAlpha; varying vec2 vUv;
        void main(){
          float core = exp(-pow((vUv.y - 0.5) * 3.8, 2.0));
          float pulse = 0.65 + 0.35 * sin(vUv.x * 22.0 - uTime * 8.5);
          float ends = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.90, vUv.x);
          vec3 col = mix(vec3(0.16, 0.92, 1.0), vec3(1.0, 0.74, 0.22), vUv.x * 0.85);
          gl_FragColor = vec4(col * (1.25 + core * 0.7), core * pulse * ends * uAlpha);
        }
      `,
    })
  );
  gestRibbon.frustumCulled = false;
  scene.add(gestRibbon);

  const wingWorldCenters = Array.from({ length: 6 }, () => new THREE.Vector3());
  const droneWorldPos = Array.from({ length: droneCount }, () => new THREE.Vector3());
  const _dumD = new THREE.Object3D();
  const _tmpMid = new THREE.Vector3();
  const _tmpDir = new THREE.Vector3();
  const _yAxis = new THREE.Vector3(0, 1, 0);
  const _tmpPalmW = new THREE.Vector3();
  const _tmpCoreW = new THREE.Vector3();

  const calloutAnchors = {
    hero_head: new THREE.Vector3(-0.32, 1.85, 1.50),
    prop_main: new THREE.Vector3(0, 2.75, -1.6),
  };

  const footLWorld = new THREE.Vector3();
  const footRWorld = new THREE.Vector3();
  const conductRWorld = new THREE.Vector3();

  return {
    scene,
    camera,
    keyLight,
    heroGroup: hero.root,
    rig: hero,
    windMul: 1.05,
    droneCount,
    gpuMorphParticles: morphCount,
    extraClothChains: [
      {
        state: tetherState,
        windMul: 1.0,
        anchorFn: (tNow, endIdx) =>
          endIdx === 0
            ? { x: Math.sin(tNow * 2.0) * 0.08, y: Math.sin(tNow * 1.8) * 0.06, z: 0 }
            : { x: 0, y: -1.68, z: 0 },
      },
    ],
    calloutAnchors,
    getTriangleCount: () => estimateTriangles(scene),
    update(localT, ctx = {}) {
      const autoSpread = 1.0 - smoothstep(0.6, 5.2, localT);
      const explodeAmt = ctx.toyActive ? 1.0 : autoSpread;
      const lockGlow = smoothstep(4.6, 5.8, localT) * (ctx.toyActive ? 0.15 : 1.0);

      holoDiscU.uTime.value = localT;
      holoDiscU.uExplode.value = explodeAmt;
      solarCellU.uTime.value = localT;
      solarCellU.uLockGlow.value = lockGlow;
      bayWater3U.uTime.value = localT;

      // Animate 2D->3D White-Paper Extruded Telemetry Rig (glass depth planes + bars + hex nodes!)
      const chartExtU = smoothstep(0.5, 2.4, localT);
      const easeC = chartExtU * chartExtU * (3 - 2 * chartExtU);
      rigGlassLayer1.visible = !ctx.isPanel;
      rigGlassLayer2.visible = !ctx.isPanel;
      rigGlassLayer1.position.z = lerp(0.03, 0.24, easeC);
      rigGlassLayer2.position.z = lerp(0.04, 0.44, easeC);
      for (const rb of rigBars) {
        const sU = clamp((chartExtU - rb.idx * 0.06) / 0.65, 0, 1);
        const sz = lerp(0.04, rb.targetH, sU * sU * (3 - 2 * sU));
        rb.mesh.scale.z = sz;
        rb.mesh.position.z = 0.04 + sz * 0.5;
      }
      for (const hn of rigHexNodes) {
        hn.mesh.visible = !ctx.isPanel;
        if (!ctx.isPanel) {
          const a = (hn.idx / 6) * Math.PI * 2 + localT * 0.45;
          hn.mesh.position.set(-0.88 + Math.cos(a) * 0.52, -0.14 + Math.sin(a) * 0.46, lerp(0.04, 0.28 + (hn.idx % 2) * 0.12, easeC));
          hn.mesh.rotation.z = localT * 0.8 + hn.idx;
        }
      }

      holoGlobeGroup.rotation.y = localT * 0.35;
      globeRing1.rotation.z = localT * 0.7;
      globeRing2.rotation.y = -localT * 0.55;

      // Animate 3-arm Articulated Robotic Assembly Gantry
      for (let gIdx = 0; gIdx < gantryArms.length; gIdx++) {
        const ga = gantryArms[gIdx];
        ga.pivot.rotation.y = -ga.baseAng + Math.sin(localT * 1.1 + gIdx * 2.1) * 0.24;
        ga.pivot.rotation.z = 0.36 + Math.sin(localT * 1.5 + gIdx) * 0.14;
        ga.elbow.rotation.z = -0.68 + Math.cos(localT * 1.8 + gIdx) * 0.18;
        ga.laserBeam.visible = !ctx.isPanel && (localT < 6.5 || ctx.toyActive);
      }

      satGroup.rotation.y = localT * 0.36;
      satGroup.position.y = 2.75 + Math.sin(localT * 1.8) * 0.10;
      gimbalOuter.rotation.set(localT * 0.85, localT * 0.45, 0.35);
      gimbalInner.rotation.set(-localT * 1.1, 0.4, localT * 0.75);
      energyHeart.scale.setScalar(1.0 + lockGlow * 0.20 + Math.sin(localT * 5.0) * 0.05);
      heartHalo.scale.setScalar(1.05 + lockGlow * 0.22 + Math.sin(localT * 4.2) * 0.06);

      satGroup.updateMatrixWorld(true);
      for (let wi = 0; wi < solarWings.length; wi++) {
        const w = solarWings[wi];
        const dist = 2.45 + explodeAmt * 2.15;
        const yLift = explodeAmt * ((w.idx % 2 === 0 ? 1 : -1) * 0.65);
        _dum.position.set(Math.cos(w.ang) * dist, yLift + 0.02, Math.sin(w.ang) * dist);
        _dum.rotation.set(explodeAmt * 0.30, -w.ang, explodeAmt * 0.20);
        _dum.scale.set(1, 1, 1);
        _dum.updateMatrix();
        wingFrameInst.setMatrixAt(wi, _dum.matrix);
        _dum.position.y = yLift + 0.06;
        _dum.updateMatrix();
        wingCellInst.setMatrixAt(wi, _dum.matrix);
        wingWorldCenters[wi].set(Math.cos(w.ang) * dist, yLift, Math.sin(w.ang) * dist).applyMatrix4(satGroup.matrixWorld);
      }
      wingFrameInst.instanceMatrix.needsUpdate = true;
      wingCellInst.instanceMatrix.needsUpdate = true;

      const weldingActive = (explodeAmt > 0.05 && explodeAmt < 0.98) || ctx.toyActive || (localT >= 0.4 && localT <= 6.35);
      const activeDrones = ctx.isPanel ? Math.min(8, droneCount) : droneCount;
      const activeArcs = ctx.isPanel ? Math.min(6, arcCount) : arcCount;
      droneHulls.count = activeDrones;
      droneCanopies.count = activeDrones;
      droneRotors.count = activeDrones;
      weldArcsOuter.count = activeArcs;
      weldArcsCore.count = activeArcs;
      weldFlareInst.count = activeArcs;
      for (let i = 0; i < activeDrones; i++) {
        const d = droneMeta[i];
        const tgt = wingWorldCenters[d.wingIdx];
        const a = d.phase + localT * (1.45 + (i % 3) * 0.35);
        const r = d.radOff + explodeAmt * 0.75;
        const dx = tgt.x + Math.cos(a) * r;
        const dy = tgt.y + 0.72 + Math.sin(localT * 2.8 + d.phase) * 0.36 + d.yOff * 0.25;
        const dz = tgt.z + Math.sin(a) * r;
        droneWorldPos[i].set(dx, dy, dz);

        _dumD.position.set(dx, dy, dz);
        _dumD.lookAt(tgt);
        _dumD.scale.set(1, 1, 1);
        _dumD.updateMatrix();
        droneHulls.setMatrixAt(i, _dumD.matrix);
        droneRotors.setMatrixAt(i, _dumD.matrix);

        _dumD.position.set(dx, dy + 0.07, dz);
        _dumD.lookAt(tgt);
        _dumD.updateMatrix();
        droneCanopies.setMatrixAt(i, _dumD.matrix);

        if (i < activeArcs) {
          const fire = weldingActive && (Math.sin(localT * 8.5 + i * 1.9) > -0.35 || ctx.toyActive);
          if (fire) {
            const p0 = droneWorldPos[i];
            _tmpMid.addVectors(p0, tgt).multiplyScalar(0.5);
            _tmpDir.subVectors(tgt, p0);
            const len = Math.max(0.05, _tmpDir.length());
            _dumD.position.copy(_tmpMid);
            _dumD.quaternion.setFromUnitVectors(_yAxis, _tmpDir.normalize());
            _dumD.scale.set(1, len, 1);
            _dumD.updateMatrix();
            weldArcsOuter.setMatrixAt(i, _dumD.matrix);
            weldArcsCore.setMatrixAt(i, _dumD.matrix);

            _dumD.position.copy(tgt);
            _dumD.rotation.set(0, 0, 0);
            _dumD.scale.setScalar(0.80 + 0.55 * Math.abs(Math.sin(localT * 18.0 + i)));
            _dumD.updateMatrix();
            weldFlareInst.setMatrixAt(i, _dumD.matrix);
          } else {
            _dumD.scale.set(0, 0, 0);
            _dumD.updateMatrix();
            weldArcsOuter.setMatrixAt(i, _dumD.matrix);
            weldArcsCore.setMatrixAt(i, _dumD.matrix);
            weldFlareInst.setMatrixAt(i, _dumD.matrix);
          }
        }
      }
      droneHulls.instanceMatrix.needsUpdate = true;
      droneCanopies.instanceMatrix.needsUpdate = true;
      droneRotors.instanceMatrix.needsUpdate = true;
      weldArcsOuter.instanceMatrix.needsUpdate = true;
      weldArcsCore.instanceMatrix.needsUpdate = true;
      weldFlareInst.instanceMatrix.needsUpdate = true;

      spLines.visible = weldingActive;
      spOrbs.visible = weldingActive;
      if (weldingActive) {
        const activeSp = ctx.isPanel ? Math.min(32, spCount) : spCount;
        spLineGeo.setDrawRange(0, activeSp * 2);
        spOrbGeo.setDrawRange(0, activeSp);
        const la = spLineGeo.attributes.position.array;
        const oa = spOrbGeo.attributes.position.array;
        for (let s = 0; s < activeSp; s++) {
          const m = spMeta[s];
          const wc = wingWorldCenters[m.wing];
          const t1 = (localT * 2.4 + m.ph0) % 1.0;
          const t0 = Math.max(0.0, t1 - 0.14);
          const x1 = wc.x + m.vx * t1;
          const y1 = wc.y + m.vy * t1 - 2.6 * t1 * t1;
          const z1 = wc.z + m.vz * t1;
          la[s * 6] = wc.x + m.vx * t0;
          la[s * 6 + 1] = wc.y + m.vy * t0 - 2.6 * t0 * t0;
          la[s * 6 + 2] = wc.z + m.vz * t0;
          la[s * 6 + 3] = x1;
          la[s * 6 + 4] = y1;
          la[s * 6 + 5] = z1;
          oa[s * 3] = x1;
          oa[s * 3 + 1] = y1;
          oa[s * 3 + 2] = z1;
        }
        spLineGeo.attributes.position.needsUpdate = true;
        spOrbGeo.attributes.position.needsUpdate = true;
      }

      const morphUVal = ctx.isPanel ? 0.0 : smoothstep(6.65, 8.0, localT);
      morphU.uMorph.value = morphUVal;
      morphU.uTime.value = localT;
      morphGeo.setDrawRange(0, ctx.isPanel ? 1200 : morphCount);
      morphPts.visible = morphUVal > 0.01;
      matchBall.visible = morphUVal > 0.25;
      satGroup.visible = morphUVal < 0.72;
      if (matchBall.visible) {
        const bu = clamp((morphUVal - 0.25) / 0.75, 0, 1);
        matchBall.position.set(lerp(0, 2.4, bu), lerp(2.9, 2.5, bu), lerp(-1.6, 1.2, bu));
        matchBall.rotation.set(localT * 11, localT * 15, 0);
        matchBall.scale.setScalar(lerp(0.6, 1.6, bu));
      }

      // Dynamic wide_crane orbital sweep framing all 6 warm-gold hex petals, 24 drones, 3-arm gantry, white 3D wall chart & #10!
      if (ctx.activeCut === 'wide_crane' || ctx.isPanel) {
        const orbAngle = -0.18 + localT * (ctx.isPanel ? 0.20 : 0.095) + (ctx.isPanel ? 0 : (ctx.mouseNx || 0) * 0.45);
        const camR = lerp(ctx.isPanel ? 11.8 : 11.4, ctx.isPanel ? 8.8 : 10.2, smoothstep(0.6, 6.2, localT));
        const camY = lerp(5.35, 4.80, smoothstep(0.8, 6.2, localT)) - (ctx.isPanel ? 0 : (ctx.mouseNy || 0) * 1.1);
        const camPos = [Math.sin(orbAngle) * camR, camY, -1.0 + Math.cos(orbAngle) * camR];
        applyWideCraneCamera(camera, camPos, [0.0, 2.35, -1.1], ctx, 48);
      }

      // Protagonist #10 conducting in foreground
      hero.resetRestPose();
      const hx = -0.32 + Math.sin(localT * 1.1) * 0.06;
      const hz = 1.50;
      hero.root.position.set(hx, 0.0, hz);
      hero.root.rotation.y = Math.PI * 0.85;
      hero.torso.rotation.set(-0.06, Math.sin(localT * 1.2) * 0.10, 0);
      hero.head.rotation.set(-0.14, 0.16, 0);

      baton.position.set(hx + 0.42 + Math.sin(localT * 2.8) * 0.08, 1.38 + Math.cos(localT * 2.4) * 0.12, hz - 0.28);
      baton.rotation.set(0.65, 0, -0.35);

      wRing1.rotation.z = localT * 3.2;
      wRing2.rotation.z = -localT * 2.4;

      hero.root.updateMatrixWorld(true);
      wristHolo.getWorldPosition(_tmpPalmW);
      _tmpCoreW.set(0, satGroup.position.y + 0.65, -1.6);
      const midArcX = (_tmpPalmW.x + _tmpCoreW.x) * 0.5;
      const midArcY = Math.max(_tmpPalmW.y, _tmpCoreW.y) + 0.85 + Math.sin(localT * 3.0) * 0.14;
      const midArcZ = (_tmpPalmW.z + _tmpCoreW.z) * 0.5;
      const gp = gestRibbonGeo.attributes.position.array;
      const gu = gestRibbonGeo.attributes.uv.array;
      const halfW = 0.09;
      for (let s = 0; s < gestSegs; s++) {
        const u0 = s / gestSegs;
        const u1 = (s + 1) / gestSegs;
        const ev = (u) => {
          const omt = 1 - u;
          return [
            omt * omt * _tmpPalmW.x + 2 * omt * u * midArcX + u * u * _tmpCoreW.x,
            omt * omt * _tmpPalmW.y + 2 * omt * u * midArcY + u * u * _tmpCoreW.y,
            omt * omt * _tmpPalmW.z + 2 * omt * u * midArcZ + u * u * _tmpCoreW.z,
          ];
        };
        const [x0, y0, z0] = ev(u0);
        const [x1, y1, z1] = ev(u1);
        const b = s * 18;
        const ub = s * 12;
        gp[b] = x0; gp[b + 1] = y0 - halfW; gp[b + 2] = z0;
        gp[b + 3] = x0; gp[b + 4] = y0 + halfW; gp[b + 5] = z0;
        gp[b + 6] = x1; gp[b + 7] = y1 - halfW; gp[b + 8] = z1;
        gp[b + 9] = x0; gp[b + 10] = y0 + halfW; gp[b + 11] = z0;
        gp[b + 12] = x1; gp[b + 13] = y1 + halfW; gp[b + 14] = z1;
        gp[b + 15] = x1; gp[b + 16] = y1 - halfW; gp[b + 17] = z1;
        gu[ub] = u0; gu[ub + 1] = 0; gu[ub + 2] = u0; gu[ub + 3] = 1; gu[ub + 4] = u1; gu[ub + 5] = 0;
        gu[ub + 6] = u0; gu[ub + 7] = 1; gu[ub + 8] = u1; gu[ub + 9] = 1; gu[ub + 10] = u1; gu[ub + 11] = 0;
      }
      gestRibbonGeo.attributes.position.needsUpdate = true;
      gestRibbonGeo.attributes.uv.needsUpdate = true;
      gestRibbonU.uTime.value = localT;
      gestRibbon.visible = satGroup.visible;

      calloutAnchors.hero_head.set(hx, 1.85, hz);
      calloutAnchors.prop_main.set(0, satGroup.position.y, -1.6);
      return {
        flash: ctx.isPanel ? 0 : smoothstep(7.55, 8.0, localT) * 0.44,
        warmGrade: 0.22,
      };
    },
    solveRig(tEval, localT) {
      const hx = hero.root.position.x;
      const hz = hero.root.position.z;
      footLWorld.set(hx + 0.22, 0.0, hz + 0.04);
      footRWorld.set(hx - 0.22, 0.0, hz - 0.04);
      solveFootPlant(hero, {
        leftTargetWorld: footLWorld,
        rightTargetWorld: footRWorld,
        groundY: 0.0,
        plantL: 1.0,
        plantR: 1.0,
      });

      solveHandPropLock(hero, 'L', baton, {
        gripWeight: 1.0,
        curl: 0.90,
      });

      conductRWorld.set(
        hx - 0.46 + Math.cos(localT * 3.2) * 0.14,
        1.56 + Math.sin(localT * 2.8) * 0.16,
        hz - 0.45
      );
      applyTwoBoneIK(
        hero.armR,
        conductRWorld,
        hero.ikLimbs.arm_R.upper_len,
        hero.ikLimbs.arm_R.lower_len,
        hero.ikLimbs.arm_R.pole_vec
      );
      hero.setHandGrip(1, 0.14);
    },
  };
});
