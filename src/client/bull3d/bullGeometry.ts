import * as THREE from "three";
import { BullMaterialSet } from "./bullMaterials.ts";

export interface BullLegRig {
  upperPivot: THREE.Group;
  lowerPivot: THREE.Group;
  hoofPivot: THREE.Group;
}

export interface BullRig3D {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  rearSpinePivot: THREE.Group;
  neckPivot: THREE.Group;
  headPivot: THREE.Group;
  earL: THREE.Object3D;
  earR: THREE.Object3D;
  tailBasePivot: THREE.Group;
  tailMidPivot: THREE.Group;
  legs: {
    frontLeft: BullLegRig;
    frontRight: BullLegRig;
    backLeft: BullLegRig;
    backRight: BullLegRig;
  };
  geometries: THREE.BufferGeometry[];
  dispose: () => void;
}

interface LoftStation {
  x: number;
  y: number;
  z?: number;
  ry: number;
  rz: number;
  crest?: number; // dorsal top bulge
  keel?: number; // ventral chest bulge
}

/**
 * Builds a smooth watertight lofted anatomical BufferGeometry from elliptical cross-sections along +X.
 */
function createLoftedGeometry(
  stations: LoftStation[],
  radialSegments = 22,
): THREE.BufferGeometry {
  const ringCount = stations.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const st = stations[i];
    const u = i / (ringCount - 1);
    const cz = st.z ?? 0;
    const crest = st.crest ?? 0;
    const keel = st.keel ?? 0;

    for (let j = 0; j < cols; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let dy = sinT * st.ry;
      if (sinT > 0 && crest !== 0) {
        dy += Math.pow(sinT, 1.6) * crest;
      } else if (sinT < 0 && keel !== 0) {
        dy -= Math.pow(-sinT, 1.5) * keel;
      }

      // Slight dorsal spine taper for muscular silhouette
      const lateralTaper = sinT > 0.35 ? 1 - (sinT - 0.35) * 0.24 : 1;
      const dz = cosT * st.rz * lateralTaper;

      positions.push(st.x, st.y + dy, cz + dz);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Cap start & end rings cleanly
  const firstCenterIdx = positions.length / 3;
  const s0 = stations[0];
  positions.push(s0.x - 0.025, s0.y, s0.z ?? 0);
  uvs.push(0, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(firstCenterIdx, j, j + 1);
  }

  const lastCenterIdx = positions.length / 3;
  const sN = stations[ringCount - 1];
  const baseN = (ringCount - 1) * cols;
  positions.push(sN.x + 0.025, sN.y, sN.z ?? 0);
  uvs.push(1, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(lastCenterIdx, baseN + j + 1, baseN + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a vertically tapered anatomical limb segment descending from origin (0,0,0) down to (0,-length,0).
 */
function createVerticalLimbGeometry(
  stations: Array<{ y: number; rx: number; rz: number }>,
  radialSegments = 14,
): THREE.BufferGeometry {
  const ringCount = stations.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const st = stations[i];
    const u = i / (ringCount - 1);
    for (let j = 0; j < cols; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      positions.push(Math.cos(theta) * st.rx, st.y, Math.sin(theta) * st.rz);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const topIdx = positions.length / 3;
  positions.push(0, stations[0].y + 0.015, 0);
  uvs.push(0, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(topIdx, j + 1, j);
  }

  const botIdx = positions.length / 3;
  const botRing = (ringCount - 1) * cols;
  positions.push(0, stations[ringCount - 1].y - 0.012, 0);
  uvs.push(1, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(botIdx, botRing + j, botRing + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a curved tapered horn along a 3D CatmullRomCurve3.
 */
function createTaperedHornGeometry(
  curve: THREE.CatmullRomCurve3,
  segments = 20,
  radialSegments = 12,
  baseRadius = 0.062,
  tipRadius = 0.005,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const offset = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, pt);
    // Smooth organic taper from sturdy base to needle tip
    const r = THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow(t, 0.78));
    const N = frames.normals[i];
    const B = frames.binormals[i];

    for (let j = 0; j < cols; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      offset
        .set(0, 0, 0)
        .addScaledVector(N, cosT * r)
        .addScaledVector(B, sinT * r);

      positions.push(pt.x + offset.x, pt.y + offset.y, pt.z + offset.z);
      uvs.push(t, v);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const tipCenterIdx = positions.length / 3;
  const lastPt = curve.getPointAt(1, new THREE.Vector3());
  const tipRingBase = segments * cols;
  positions.push(lastPt.x, lastPt.y, lastPt.z);
  uvs.push(1, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(tipCenterIdx, tipRingBase + j, tipRingBase + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the articulated 3D sculptural charging bull with anatomical sub-groups:
 * torso, flexible rear pelvis, muscular neck, head with swept curved horns,
 * ears, 4 multi-joint legs with cloven hooves, and 2-segment whip tail.
 * Local orientation: faces +X, +Y up, ground at y = 0.
 */
export function buildGoldenBull3D(materials: BullMaterialSet): BullRig3D {
  const geometries: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const root = new THREE.Group();
  root.name = "GoldenBullRoot";

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.78, 0);
  root.add(bodyPivot);

  // 1. Primary Sculpted Ribcage, Shoulder Hump & Brisket
  const chestGeo = track(
    createLoftedGeometry(
      [
        { x: -0.22, y: 0.0, ry: 0.24, rz: 0.20, crest: 0.02 },
        { x: -0.06, y: 0.0, ry: 0.27, rz: 0.225, crest: 0.04, keel: 0.02 },
        { x: 0.12, y: 0.01, ry: 0.30, rz: 0.245, crest: 0.09, keel: 0.06 },
        { x: 0.28, y: 0.03, ry: 0.31, rz: 0.245, crest: 0.12, keel: 0.075 },
        { x: 0.43, y: 0.06, ry: 0.26, rz: 0.205, crest: 0.08, keel: 0.05 },
        { x: 0.54, y: 0.10, ry: 0.19, rz: 0.155, crest: 0.03, keel: 0.02 },
      ],
      24,
    ),
  );
  const chestMesh = new THREE.Mesh(chestGeo, materials.primaryGold);
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  bodyPivot.add(chestMesh);

  // High-polish muscular shoulder withers ridge
  const withersGeo = track(
    createLoftedGeometry(
      [
        { x: -0.04, y: 0.22, ry: 0.045, rz: 0.06 },
        { x: 0.16, y: 0.29, ry: 0.075, rz: 0.095, crest: 0.03 },
        { x: 0.34, y: 0.31, ry: 0.075, rz: 0.095, crest: 0.025 },
        { x: 0.48, y: 0.25, ry: 0.045, rz: 0.06 },
      ],
      16,
    ),
  );
  const withersMesh = new THREE.Mesh(withersGeo, materials.polishedGold);
  withersMesh.castShadow = true;
  bodyPivot.add(withersMesh);

  // 2. Flexible Rear Spine / Pelvis & Haunches (moves dynamically during stride coil/extension)
  const rearSpinePivot = new THREE.Group();
  rearSpinePivot.position.set(-0.14, 0.0, 0);
  bodyPivot.add(rearSpinePivot);

  const pelvisGeo = track(
    createLoftedGeometry(
      [
        { x: -0.60, y: 0.0, ry: 0.14, rz: 0.13 },
        { x: -0.46, y: 0.02, ry: 0.25, rz: 0.21, crest: 0.04 },
        { x: -0.28, y: 0.02, ry: 0.26, rz: 0.215, crest: 0.03 },
        { x: -0.08, y: 0.01, ry: 0.24, rz: 0.205, crest: 0.02 },
        { x: 0.06, y: 0.0, ry: 0.23, rz: 0.195 },
      ],
      22,
    ),
  );
  const pelvisMesh = new THREE.Mesh(pelvisGeo, materials.primaryGold);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  rearSpinePivot.add(pelvisMesh);

  // 3. Articulated Neck & Charging Head Assembly
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0.45, 0.10, 0);
  bodyPivot.add(neckPivot);

  const neckGeo = track(
    createLoftedGeometry(
      [
        { x: -0.06, y: 0.0, ry: 0.22, rz: 0.17, crest: 0.04, keel: 0.05 },
        { x: 0.08, y: 0.04, ry: 0.20, rz: 0.155, crest: 0.05, keel: 0.05 },
        { x: 0.20, y: 0.08, ry: 0.16, rz: 0.13, crest: 0.03 },
        { x: 0.29, y: 0.10, ry: 0.13, rz: 0.11 },
      ],
      20,
    ),
  );
  const neckMesh = new THREE.Mesh(neckGeo, materials.primaryGold);
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  const headPivot = new THREE.Group();
  headPivot.position.set(0.24, 0.10, 0);
  neckPivot.add(headPivot);

  // Sculpted Skull + Muzzle
  const skullGeo = track(
    createLoftedGeometry(
      [
        { x: -0.05, y: 0.01, ry: 0.145, rz: 0.135, crest: 0.03 },
        { x: 0.08, y: 0.01, ry: 0.155, rz: 0.15, crest: 0.035, keel: 0.025 },
        { x: 0.20, y: -0.03, ry: 0.125, rz: 0.115, crest: 0.015 },
        { x: 0.31, y: -0.075, ry: 0.092, rz: 0.085, keel: 0.015 },
        { x: 0.39, y: -0.10, ry: 0.068, rz: 0.072 },
      ],
      20,
    ),
  );
  const skullMesh = new THREE.Mesh(skullGeo, materials.primaryGold);
  skullMesh.castShadow = true;
  headPivot.add(skullMesh);

  // Gleaming Brow Shield Crest
  const browGeo = track(
    createLoftedGeometry(
      [
        { x: 0.0, y: 0.125, ry: 0.032, rz: 0.115 },
        { x: 0.11, y: 0.132, ry: 0.036, rz: 0.125 },
        { x: 0.20, y: 0.085, ry: 0.022, rz: 0.085 },
      ],
      14,
    ),
  );
  const browMesh = new THREE.Mesh(browGeo, materials.polishedGold);
  headPivot.add(browMesh);

  // Burnished Bronze Snout / Muzzle Plate
  const snoutGeo = track(new THREE.SphereGeometry(0.068, 16, 12));
  snoutGeo.scale(0.85, 0.88, 1.15);
  const snoutMesh = new THREE.Mesh(snoutGeo, materials.burnishedBronze);
  snoutMesh.position.set(0.385, -0.098, 0);
  headPivot.add(snoutMesh);

  // Intense Amber-Gold Catchlight Eyes
  const eyeGeo = track(new THREE.SphereGeometry(0.022, 12, 10));
  const eyeL = new THREE.Mesh(eyeGeo, materials.eyeAmber);
  eyeL.position.set(0.16, 0.045, -0.122);
  const eyeR = new THREE.Mesh(eyeGeo, materials.eyeAmber);
  eyeR.position.set(0.16, 0.045, 0.122);
  headPivot.add(eyeL, eyeR);

  // Swept Curved Charging Horns (Left -Z, Right +Z)
  const hornCurveR = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.05, 0.11, 0.09),
    new THREE.Vector3(0.09, 0.18, 0.22),
    new THREE.Vector3(0.20, 0.26, 0.30),
    new THREE.Vector3(0.34, 0.37, 0.24),
    new THREE.Vector3(0.42, 0.49, 0.15),
  ]);
  const hornCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.05, 0.11, -0.09),
    new THREE.Vector3(0.09, 0.18, -0.22),
    new THREE.Vector3(0.20, 0.26, -0.30),
    new THREE.Vector3(0.34, 0.37, -0.24),
    new THREE.Vector3(0.42, 0.49, -0.15),
  ]);
  const hornGeoR = track(createTaperedHornGeometry(hornCurveR, 20, 12, 0.056, 0.005));
  const hornGeoL = track(createTaperedHornGeometry(hornCurveL, 20, 12, 0.056, 0.005));
  const hornMeshR = new THREE.Mesh(hornGeoR, materials.polishedGold);
  const hornMeshL = new THREE.Mesh(hornGeoL, materials.polishedGold);
  hornMeshR.castShadow = true;
  hornMeshL.castShadow = true;
  headPivot.add(hornMeshR, hornMeshL);

  // Fluted Horn Collar Rings
  const collarGeo = track(new THREE.TorusGeometry(0.054, 0.013, 8, 16));
  const collarR = new THREE.Mesh(collarGeo, materials.burnishedBronze);
  collarR.position.set(0.058, 0.12, 0.11);
  collarR.rotation.set(0.3, 0.9, 0.4);
  const collarL = new THREE.Mesh(collarGeo, materials.burnishedBronze);
  collarL.position.set(0.058, 0.12, -0.11);
  collarL.rotation.set(-0.3, -0.9, 0.4);
  headPivot.add(collarR, collarL);

  // Ears
  const earGeo = track(new THREE.SphereGeometry(0.055, 12, 10));
  earGeo.scale(1.25, 0.42, 0.72);
  const earL = new THREE.Mesh(earGeo, materials.primaryGold);
  earL.position.set(-0.02, 0.06, -0.145);
  earL.rotation.set(0.3, -0.45, -0.25);
  const earR = new THREE.Mesh(earGeo, materials.primaryGold);
  earR.position.set(-0.02, 0.06, 0.145);
  earR.rotation.set(-0.3, 0.45, -0.25);
  headPivot.add(earL, earR);

  // 4. Articulated Whip Tail (2 segments + sculpted champagne tassel)
  const tailBasePivot = new THREE.Group();
  tailBasePivot.position.set(-0.58, 0.09, 0);
  rearSpinePivot.add(tailBasePivot);

  const tailSeg1Geo = track(
    createTaperedHornGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.14, 0.04, 0),
        new THREE.Vector3(-0.26, -0.06, 0),
      ]),
      12,
      8,
      0.036,
      0.022,
    ),
  );
  const tailSeg1 = new THREE.Mesh(tailSeg1Geo, materials.primaryGold);
  tailBasePivot.add(tailSeg1);

  const tailMidPivot = new THREE.Group();
  tailMidPivot.position.set(-0.25, -0.06, 0);
  tailBasePivot.add(tailMidPivot);

  const tailSeg2Geo = track(
    createTaperedHornGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.12, -0.14, 0),
        new THREE.Vector3(-0.21, -0.26, 0),
      ]),
      12,
      8,
      0.021,
      0.011,
    ),
  );
  const tailSeg2 = new THREE.Mesh(tailSeg2Geo, materials.primaryGold);
  tailMidPivot.add(tailSeg2);

  const tuftGeo = track(new THREE.ConeGeometry(0.038, 0.11, 10));
  tuftGeo.rotateZ(Math.PI * 0.72);
  const tailTuft = new THREE.Mesh(tuftGeo, materials.polishedGold);
  tailTuft.position.set(-0.23, -0.28, 0);
  tailMidPivot.add(tailTuft);

  // 5. Four 3-Joint Articulated Legs with Cloven Bronze-Gold Hooves
  const foreUpperGeo = track(
    createVerticalLimbGeometry([
      { y: 0.06, rx: 0.115, rz: 0.095 },
      { y: -0.08, rx: 0.095, rz: 0.08 },
      { y: -0.24, rx: 0.068, rz: 0.06 },
      { y: -0.34, rx: 0.048, rz: 0.046 },
    ]),
  );
  const foreLowerGeo = track(
    createVerticalLimbGeometry([
      { y: 0.03, rx: 0.047, rz: 0.044 },
      { y: -0.14, rx: 0.038, rz: 0.036 },
      { y: -0.29, rx: 0.034, rz: 0.034 },
      { y: -0.33, rx: 0.042, rz: 0.042 },
    ]),
  );
  const hindUpperGeo = track(
    createVerticalLimbGeometry([
      { y: 0.08, rx: 0.145, rz: 0.11 },
      { y: -0.10, rx: 0.118, rz: 0.09 },
      { y: -0.26, rx: 0.078, rz: 0.065 },
      { y: -0.37, rx: 0.052, rz: 0.048 },
    ]),
  );
  const hindLowerGeo = track(
    createVerticalLimbGeometry([
      { y: 0.03, rx: 0.05, rz: 0.046 },
      { y: -0.15, rx: 0.039, rz: 0.037 },
      { y: -0.31, rx: 0.035, rz: 0.035 },
      { y: -0.35, rx: 0.044, rz: 0.044 },
    ]),
  );

  // Beveled Hoof Geometry (slightly forward-angled toe wedge)
  const hoofGeo = track(new THREE.CylinderGeometry(0.041, 0.056, 0.078, 12));
  hoofGeo.translate(0.012, -0.035, 0);

  const buildLeg = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    upperGeo: THREE.BufferGeometry,
    lowerGeo: THREE.BufferGeometry,
    upperLen: number,
    lowerLen: number,
  ): BullLegRig => {
    const upperPivot = new THREE.Group();
    upperPivot.position.set(x, y, z);
    parent.add(upperPivot);

    const upperMesh = new THREE.Mesh(upperGeo, materials.primaryGold);
    upperMesh.castShadow = true;
    upperPivot.add(upperMesh);

    const lowerPivot = new THREE.Group();
    lowerPivot.position.set(0, -upperLen, 0);
    upperPivot.add(lowerPivot);

    const lowerMesh = new THREE.Mesh(lowerGeo, materials.primaryGold);
    lowerMesh.castShadow = true;
    lowerPivot.add(lowerMesh);

    const hoofPivot = new THREE.Group();
    hoofPivot.position.set(0, -lowerLen, 0);
    lowerPivot.add(hoofPivot);

    const hoofMesh = new THREE.Mesh(hoofGeo, materials.burnishedBronze);
    hoofMesh.castShadow = true;
    hoofPivot.add(hoofMesh);

    return { upperPivot, lowerPivot, hoofPivot };
  };

  const legs = {
    frontLeft: buildLeg(bodyPivot, 0.27, -0.02, -0.16, foreUpperGeo, foreLowerGeo, 0.34, 0.33),
    frontRight: buildLeg(bodyPivot, 0.27, -0.02, 0.16, foreUpperGeo, foreLowerGeo, 0.34, 0.33),
    backLeft: buildLeg(rearSpinePivot, -0.39, 0.01, -0.155, hindUpperGeo, hindLowerGeo, 0.37, 0.35),
    backRight: buildLeg(rearSpinePivot, -0.39, 0.01, 0.155, hindUpperGeo, hindLowerGeo, 0.37, 0.35),
  };

  return {
    root,
    bodyPivot,
    rearSpinePivot,
    neckPivot,
    headPivot,
    earL,
    earR,
    tailBasePivot,
    tailMidPivot,
    legs,
    geometries,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
