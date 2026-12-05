import * as THREE from "three";

const MAX_DUST = 56;
const MAX_SPARKS = 88;
const TRAIL_SEGMENTS = 30;
const PATH_ARC_STEPS = 72;

function createSoftRadialTexture(
  stops: Array<[number, string]>,
  size = 128,
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) {
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (const [offset, color] of stops) {
      g.addColorStop(offset, color);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface BullEffectsController {
  group: THREE.Group;
  shadowMesh: THREE.Mesh;
  auraSprite: THREE.Sprite;
  setOrbitPath: (curve: THREE.CatmullRomCurve3, groundY: number) => void;
  spawnHoofDust: (
    wx: number,
    wy: number,
    wz: number,
    vx: number,
    vy: number,
    vz: number,
    strength: number,
    reduceDensity: boolean,
  ) => void;
  spawnSparks: (
    wx: number,
    wy: number,
    wz: number,
    vx: number,
    vy: number,
    vz: number,
    count: number,
  ) => void;
  pushTrailPoint: (x: number, y: number, z: number, intensity: number) => void;
  update: (
    dt: number,
    bullPos: THREE.Vector3,
    bullYaw: number,
    bullPitch: number,
    bullScale: number,
    airborneLift: number,
    auraStrength: number,
    pathGlowOpacity: number,
    pathProgress: number,
    behindMaskAlpha: number,
    pixelRatio: number,
  ) => void;
  dispose: () => void;
}

export function createBullEffects(): BullEffectsController {
  const group = new THREE.Group();

  // 1. Dynamic Ground Contact Shadow Plane beneath the bull
  const shadowTex = createSoftRadialTexture([
    [0, "rgba(0, 0, 0, 0.78)"],
    [0.42, "rgba(18, 10, 2, 0.48)"],
    [0.76, "rgba(12, 7, 1, 0.16)"],
    [1, "rgba(0, 0, 0, 0)"],
  ]);
  const shadowGeo = new THREE.PlaneGeometry(1.85, 0.96);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.set(0, 0.01, 0);
  shadowMesh.renderOrder = 1;
  group.add(shadowMesh);

  // 2. Architectural Luminous Gold Orbital Floor Swoosh (matches login horizon wave aesthetic)
  const arcPositions = new Float32Array(PATH_ARC_STEPS * 2 * 3);
  const arcUvs = new Float32Array(PATH_ARC_STEPS * 2 * 2);
  const arcIndices: number[] = [];
  for (let i = 0; i < PATH_ARC_STEPS; i++) {
    const u = i / (PATH_ARC_STEPS - 1);
    arcUvs[i * 4] = u;
    arcUvs[i * 4 + 1] = 0;
    arcUvs[i * 4 + 2] = u;
    arcUvs[i * 4 + 3] = 1;
    if (i < PATH_ARC_STEPS - 1) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      arcIndices.push(a, c, b, b, c, d);
    }
  }
  const arcGeo = new THREE.BufferGeometry();
  const arcPosAttr = new THREE.BufferAttribute(arcPositions, 3);
  arcGeo.setAttribute("position", arcPosAttr);
  arcGeo.setAttribute("uv", new THREE.BufferAttribute(arcUvs, 2));
  arcGeo.setIndex(arcIndices);

  const arcMat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 },
      uProgress: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uProgress;
      varying vec2 vUv;
      void main() {
        if (uOpacity <= 0.004) discard;
        float crossProfile = sin(vUv.y * 3.14159265);
        float core = pow(crossProfile, 2.2);
        // Illuminated traveling pulse near the bull + subtle champagne horizon trail
        float distFromBull = abs(vUv.x - uProgress);
        float pulse = exp(-distFromBull * 8.5);
        float baseReveal = smoothstep(uProgress + 0.04, uProgress - 0.14, vUv.x) * 0.45 + pulse * 0.95;
        float endFade = sin(vUv.x * 3.14159265);
        float a = core * baseReveal * endFade * uOpacity * 0.62;
        if (a <= 0.004) discard;
        vec3 amberGold = vec3(0.95, 0.62, 0.06);
        vec3 champagne = vec3(1.0, 0.95, 0.78);
        vec3 col = mix(amberGold, champagne, clamp(pulse * 0.9 + core * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const arcMesh = new THREE.Mesh(arcGeo, arcMat);
  arcMesh.frustumCulled = false;
  arcMesh.renderOrder = 2;
  arcMesh.visible = false;
  group.add(arcMesh);

  // 3. Soft Obsidian-Gold Rim Aura behind bull torso
  const auraTex = createSoftRadialTexture([
    [0, "rgba(255, 228, 148, 0.38)"],
    [0.42, "rgba(235, 152, 22, 0.20)"],
    [0.74, "rgba(146, 72, 6, 0.06)"],
    [1, "rgba(0, 0, 0, 0)"],
  ]);
  const auraMat = new THREE.SpriteMaterial({
    map: auraTex,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const auraSprite = new THREE.Sprite(auraMat);
  auraSprite.scale.set(2.35, 1.68, 1);
  auraSprite.renderOrder = 2;
  group.add(auraSprite);

  // 4. Pooled 3D Champagne-Gold Hoof Mist Puffs
  const dustTex = createSoftRadialTexture([
    [0, "rgba(255, 238, 184, 0.96)"],
    [0.44, "rgba(245, 178, 52, 0.56)"],
    [0.78, "rgba(180, 102, 14, 0.14)"],
    [1, "rgba(100, 48, 4, 0.0)"],
  ]);
  const dustPos = new Float32Array(MAX_DUST * 3);
  const dustVel = new Float32Array(MAX_DUST * 3);
  const dustSize = new Float32Array(MAX_DUST);
  const dustAlpha = new Float32Array(MAX_DUST);
  const dustAge = new Float32Array(MAX_DUST);
  const dustLife = new Float32Array(MAX_DUST);
  const dustBaseAlpha = new Float32Array(MAX_DUST);
  const dustStartSize = new Float32Array(MAX_DUST);
  const dustEndSize = new Float32Array(MAX_DUST);
  let dustCursor = 0;

  const dustGeo = new THREE.BufferGeometry();
  const dustPosAttr = new THREE.BufferAttribute(dustPos, 3);
  const dustSizeAttr = new THREE.BufferAttribute(dustSize, 1);
  const dustAlphaAttr = new THREE.BufferAttribute(dustAlpha, 1);
  dustGeo.setAttribute("position", dustPosAttr);
  dustGeo.setAttribute("aSize", dustSizeAttr);
  dustGeo.setAttribute("aAlpha", dustAlphaAttr);

  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: dustTex },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      uniform float uPixelRatio;
      void main() {
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.5, -mvPosition.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (17.0 / dist), 0.0, 130.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float a = tex.a * vAlpha;
        if (a <= 0.004) discard;
        gl_FragColor = vec4(tex.rgb, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 3;
  group.add(dustPoints);

  // 5. Pooled 3D Gold + Subtle Emerald-Mint Trading Sparks (harmonized with homepage palette)
  const sparkTex = createSoftRadialTexture([
    [0, "rgba(255, 255, 240, 1.0)"],
    [0.36, "rgba(255, 232, 155, 0.92)"],
    [0.76, "rgba(245, 168, 28, 0.34)"],
    [1, "rgba(0, 0, 0, 0.0)"],
  ]);
  const sparkPos = new Float32Array(MAX_SPARKS * 3);
  const sparkVel = new Float32Array(MAX_SPARKS * 3);
  const sparkColor = new Float32Array(MAX_SPARKS * 3);
  const sparkSize = new Float32Array(MAX_SPARKS);
  const sparkAlpha = new Float32Array(MAX_SPARKS);
  const sparkAge = new Float32Array(MAX_SPARKS);
  const sparkLife = new Float32Array(MAX_SPARKS);
  const sparkBaseSize = new Float32Array(MAX_SPARKS);
  let sparkCursor = 0;

  const sparkGeo = new THREE.BufferGeometry();
  const sparkPosAttr = new THREE.BufferAttribute(sparkPos, 3);
  const sparkColorAttr = new THREE.BufferAttribute(sparkColor, 3);
  const sparkSizeAttr = new THREE.BufferAttribute(sparkSize, 1);
  const sparkAlphaAttr = new THREE.BufferAttribute(sparkAlpha, 1);
  sparkGeo.setAttribute("position", sparkPosAttr);
  sparkGeo.setAttribute("aColor", sparkColorAttr);
  sparkGeo.setAttribute("aSize", sparkSizeAttr);
  sparkGeo.setAttribute("aAlpha", sparkAlphaAttr);

  const sparkMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: sparkTex },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      varying float vAlpha;
      varying vec3 vColor;
      uniform float uPixelRatio;
      void main() {
        vAlpha = aAlpha;
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.5, -mvPosition.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (15.0 / dist), 0.0, 58.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float a = tex.a * vAlpha;
        if (a <= 0.004) discard;
        gl_FragColor = vec4(tex.rgb * vColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  sparkPoints.renderOrder = 4;
  group.add(sparkPoints);

  // 6. Sleek Golden Light Motion Trail Ribbon
  const trailCoords = new Float32Array(TRAIL_SEGMENTS * 2 * 3);
  const trailAlphas = new Float32Array(TRAIL_SEGMENTS * 2);
  const trailUvs = new Float32Array(TRAIL_SEGMENTS * 2 * 2);
  const trailIndices: number[] = [];
  for (let i = 0; i < TRAIL_SEGMENTS; i++) {
    const u = i / (TRAIL_SEGMENTS - 1);
    trailUvs[i * 4] = u;
    trailUvs[i * 4 + 1] = 0;
    trailUvs[i * 4 + 2] = u;
    trailUvs[i * 4 + 3] = 1;
    if (i < TRAIL_SEGMENTS - 1) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      trailIndices.push(a, c, b, b, c, d);
    }
  }
  const trailGeo = new THREE.BufferGeometry();
  const trailPosAttr = new THREE.BufferAttribute(trailCoords, 3);
  const trailAlphaAttr = new THREE.BufferAttribute(trailAlphas, 1);
  trailGeo.setAttribute("position", trailPosAttr);
  trailGeo.setAttribute("aAlpha", trailAlphaAttr);
  trailGeo.setAttribute("uv", new THREE.BufferAttribute(trailUvs, 2));
  trailGeo.setIndex(trailIndices);

  const trailMat = new THREE.ShaderMaterial({
    vertexShader: `
      attribute float aAlpha;
      varying float vAlpha;
      varying vec2 vUv;
      void main() {
        vAlpha = aAlpha;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying vec2 vUv;
      void main() {
        // Dual filament sheen across ribbon height
        float mainBand = sin(vUv.y * 3.14159265);
        float fineCore = exp(-pow((vUv.y - 0.5) * 4.5, 2.0));
        float a = vAlpha * (mainBand * mainBand * 0.22 + fineCore * 0.28);
        if (a <= 0.004) discard;
        vec3 col = mix(vec3(0.92, 0.58, 0.06), vec3(1.0, 0.96, 0.78), vUv.x);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 2;
  group.add(trailMesh);

  const trailHistory: Array<{ x: number; y: number; z: number; alpha: number }> = [];
  let rng = 9187;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return (rng - 1) / 2147483646;
  };

  const tempPt = new THREE.Vector3();
  const tempTan = new THREE.Vector3();

  const setOrbitPath = (curve: THREE.CatmullRomCurve3, groundY: number) => {
    for (let i = 0; i < PATH_ARC_STEPS; i++) {
      const u = i / (PATH_ARC_STEPS - 1);
      curve.getPointAt(u, tempPt);
      curve.getTangentAt(u, tempTan);
      // Perpendicular horizontal normal for tapered floor ribbon width
      const lenXZ = Math.hypot(tempTan.x, tempTan.z) || 1;
      const nx = -tempTan.z / lenXZ;
      const nz = tempTan.x / lenXZ;
      const widthHalf = (0.04 + 0.08 * Math.sin(u * Math.PI));
      const base = i * 6;
      const fy = groundY + 0.014;
      arcPositions[base] = tempPt.x - nx * widthHalf;
      arcPositions[base + 1] = fy;
      arcPositions[base + 2] = tempPt.z - nz * widthHalf;
      arcPositions[base + 3] = tempPt.x + nx * widthHalf;
      arcPositions[base + 4] = fy;
      arcPositions[base + 5] = tempPt.z + nz * widthHalf;
    }
    arcPosAttr.needsUpdate = true;
    arcMesh.visible = true;
  };

  const spawnHoofDust = (
    wx: number,
    wy: number,
    wz: number,
    vx: number,
    vy: number,
    vz: number,
    strength: number,
    reduceDensity: boolean,
  ) => {
    const count = reduceDensity ? 1 : strength > 0.65 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const idx = dustCursor;
      dustCursor = (dustCursor + 1) % MAX_DUST;
      const i3 = idx * 3;
      dustPos[i3] = wx + (rand() - 0.5) * 0.16;
      dustPos[i3 + 1] = wy + 0.04 + rand() * 0.07;
      dustPos[i3 + 2] = wz + (rand() - 0.5) * 0.16;

      dustVel[i3] = vx * (0.4 + rand() * 0.42) + (rand() - 0.5) * 0.4;
      dustVel[i3 + 1] = vy + 0.22 + rand() * 0.38;
      dustVel[i3 + 2] = vz * (0.4 + rand() * 0.42) + (rand() - 0.5) * 0.4;

      dustAge[idx] = 0.001;
      dustLife[idx] = 0.58 + rand() * 0.34;
      dustBaseAlpha[idx] = (0.28 + rand() * 0.15) * strength;
      dustStartSize[idx] = 1.4 + rand() * 0.9;
      dustEndSize[idx] = 5.2 + rand() * 2.8;
      dustSize[idx] = dustStartSize[idx];
      dustAlpha[idx] = 0;
    }
  };

  const spawnSparks = (
    wx: number,
    wy: number,
    wz: number,
    vx: number,
    vy: number,
    vz: number,
    count: number,
  ) => {
    for (let i = 0; i < count; i++) {
      const idx = sparkCursor;
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const i3 = idx * 3;
      sparkPos[i3] = wx + (rand() - 0.5) * 0.2;
      sparkPos[i3 + 1] = wy + 0.05 + rand() * 0.24;
      sparkPos[i3 + 2] = wz + (rand() - 0.5) * 0.2;

      sparkVel[i3] = vx + (rand() - 0.5) * 1.3;
      sparkVel[i3 + 1] = vy + 0.5 + rand() * 1.15;
      sparkVel[i3 + 2] = vz + (rand() - 0.5) * 1.3;

      // 84% 24k champagne gold sparks, 16% homepage trading emerald-mint highlight flecks
      if (rand() < 0.16) {
        sparkColor[i3] = 0.08;
        sparkColor[i3 + 1] = 0.95;
        sparkColor[i3 + 2] = 0.60;
      } else {
        sparkColor[i3] = 1.0;
        sparkColor[i3 + 1] = 0.88 + rand() * 0.12;
        sparkColor[i3 + 2] = 0.48 + rand() * 0.3;
      }

      sparkAge[idx] = 0.001;
      sparkLife[idx] = 0.4 + rand() * 0.45;
      sparkBaseSize[idx] = 0.72 + rand() * 1.05;
      sparkSize[idx] = sparkBaseSize[idx];
      sparkAlpha[idx] = 0.95;
    }
  };

  const pushTrailPoint = (x: number, y: number, z: number, intensity: number) => {
    trailHistory.push({ x, y, z, alpha: intensity });
    if (trailHistory.length > TRAIL_SEGMENTS) {
      trailHistory.shift();
    }
  };

  const update = (
    dt: number,
    bullPos: THREE.Vector3,
    bullYaw: number,
    bullPitch: number,
    bullScale: number,
    airborneLift: number,
    auraStrength: number,
    pathGlowOpacity: number,
    pathProgress: number,
    behindMaskAlpha: number,
    pixelRatio: number,
  ) => {
    dustMat.uniforms.uPixelRatio.value = pixelRatio;
    sparkMat.uniforms.uPixelRatio.value = pixelRatio;
    arcMat.uniforms.uOpacity.value = pathGlowOpacity;
    arcMat.uniforms.uProgress.value = pathProgress;
    arcMesh.visible = pathGlowOpacity > 0.005;

    const groundY = bullPos.y - airborneLift;
    shadowMesh.position.set(bullPos.x, groundY + 0.01, bullPos.z);
    shadowMesh.rotation.y = bullYaw;
    const airFactor = THREE.MathUtils.clamp(1 - airborneLift * 0.72, 0.55, 1.05);
    shadowMesh.scale.set(
      bullScale * (1.06 + airborneLift * 0.38),
      1,
      bullScale * airFactor,
    );
    shadowMat.opacity = 0.74 * airFactor * behindMaskAlpha;

    auraSprite.position.set(
      bullPos.x,
      bullPos.y + 0.68 * bullScale,
      bullPos.z - 0.14,
    );
    const auraScale = (2.18 + Math.sin(performance.now() * 0.003) * 0.08) * bullScale;
    auraSprite.scale.set(auraScale, auraScale * 0.72, 1);
    auraMat.opacity = THREE.MathUtils.clamp(auraStrength * behindMaskAlpha, 0, 0.52);

    for (let i = 0; i < MAX_DUST; i++) {
      if (dustLife[i] <= 0) {
        dustAlpha[i] = 0;
        continue;
      }
      dustAge[i] += dt;
      if (dustAge[i] >= dustLife[i]) {
        dustLife[i] = 0;
        dustAlpha[i] = 0;
        continue;
      }
      const k = dustAge[i] / dustLife[i];
      const i3 = i * 3;
      dustPos[i3] += dustVel[i3] * dt;
      dustPos[i3 + 1] += dustVel[i3 + 1] * dt;
      dustPos[i3 + 2] += dustVel[i3 + 2] * dt;
      dustVel[i3] *= 0.94;
      dustVel[i3 + 2] *= 0.94;
      dustSize[i] = THREE.MathUtils.lerp(dustStartSize[i], dustEndSize[i], k);
      dustAlpha[i] = dustBaseAlpha[i] * Math.sin(k * Math.PI);
    }
    dustPosAttr.needsUpdate = true;
    dustSizeAttr.needsUpdate = true;
    dustAlphaAttr.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      if (sparkLife[i] <= 0) {
        sparkAlpha[i] = 0;
        continue;
      }
      sparkAge[i] += dt;
      if (sparkAge[i] >= sparkLife[i]) {
        sparkLife[i] = 0;
        sparkAlpha[i] = 0;
        continue;
      }
      const k = sparkAge[i] / sparkLife[i];
      const i3 = i * 3;
      sparkPos[i3] += sparkVel[i3] * dt;
      sparkPos[i3 + 1] += sparkVel[i3 + 1] * dt;
      sparkPos[i3 + 2] += sparkVel[i3 + 2] * dt;
      sparkVel[i3 + 1] -= 2.3 * dt;
      sparkVel[i3] *= 0.96;
      sparkVel[i3 + 2] *= 0.96;
      sparkSize[i] = sparkBaseSize[i] * (1 - k * 0.45);
      sparkAlpha[i] = (1 - k) * (0.55 + 0.45 * Math.sin(k * Math.PI));
    }
    sparkPosAttr.needsUpdate = true;
    sparkColorAttr.needsUpdate = true;
    sparkSizeAttr.needsUpdate = true;
    sparkAlphaAttr.needsUpdate = true;

    for (let i = trailHistory.length - 1; i >= 0; i--) {
      trailHistory[i].alpha -= dt * 2.0;
      if (trailHistory[i].alpha <= 0.01) {
        trailHistory.splice(i, 1);
      }
    }

    const n = trailHistory.length;
    if (n < 2) {
      trailMesh.visible = false;
    } else {
      trailMesh.visible = true;
      for (let i = 0; i < TRAIL_SEGMENTS; i++) {
        const srcIdx = Math.min(n - 1, Math.floor((i / (TRAIL_SEGMENTS - 1)) * (n - 1)));
        const pt = trailHistory[srcIdx];
        const tFrac = i / (TRAIL_SEGMENTS - 1);
        const halfH = (0.045 + 0.16 * tFrac) * bullScale;
        const vBase = i * 6;
        trailCoords[vBase] = pt.x;
        trailCoords[vBase + 1] = pt.y + halfH;
        trailCoords[vBase + 2] = pt.z;
        trailCoords[vBase + 3] = pt.x;
        trailCoords[vBase + 4] = pt.y - halfH;
        trailCoords[vBase + 5] = pt.z;
        const a = Math.max(0, pt.alpha * tFrac * (1 - Math.abs(bullPitch) * 0.2));
        trailAlphas[i * 2] = a;
        trailAlphas[i * 2 + 1] = a;
      }
      trailPosAttr.needsUpdate = true;
      trailAlphaAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    shadowGeo.dispose();
    shadowMat.dispose();
    shadowTex.dispose();
    arcGeo.dispose();
    arcMat.dispose();
    auraMat.dispose();
    auraTex.dispose();
    dustGeo.dispose();
    dustMat.dispose();
    dustTex.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    sparkTex.dispose();
    trailGeo.dispose();
    trailMat.dispose();
  };

  return {
    group,
    shadowMesh,
    auraSprite,
    setOrbitPath,
    spawnHoofDust,
    spawnSparks,
    pushTrailPoint,
    update,
    dispose,
  };
}
