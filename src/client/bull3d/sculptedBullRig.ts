import * as THREE from "three";

export interface SculptedPartSpec {
  key: "torso" | "head" | "tail" | "hindBack" | "hindFront" | "foreNear" | "foreFar";
  /** Normalized pivot (0..1) inside source bull bounds (left->right, top->bottom) */
  px: number;
  py: number;
  /** Depth offset along bull's Z-thickness axis (near parts +Z, far parts -Z) */
  zOffset: number;
  /** Sculpted 3D pillow thickness in world units */
  halfThickness: number;
  /** Base painter draw order when facing right */
  renderOrder: number;
}

export const BULL_SRC_W = 640;
export const BULL_SRC_H = 477;
export const BULL_MODEL_W = 1.92;
export const BULL_MODEL_H = BULL_MODEL_W * (BULL_SRC_H / BULL_SRC_W);
const BULL_CENTER_NX = 0.48;
const BULL_GROUND_NY = 0.96;

export const SCULPTED_PARTS: Record<SculptedPartSpec["key"], SculptedPartSpec> = {
  foreFar: {
    key: "foreFar",
    px: 0.67,
    py: 0.54,
    zOffset: -0.105,
    halfThickness: 0.062,
    renderOrder: 10,
  },
  hindBack: {
    key: "hindBack",
    px: 0.17,
    py: 0.61,
    zOffset: -0.095,
    halfThickness: 0.064,
    renderOrder: 11,
  },
  tail: {
    key: "tail",
    px: 0.215,
    py: 0.43,
    zOffset: -0.036,
    halfThickness: 0.035,
    renderOrder: 12,
  },
  torso: {
    key: "torso",
    px: 0.46,
    py: 0.48,
    zOffset: 0.0,
    halfThickness: 0.148,
    renderOrder: 13,
  },
  hindFront: {
    key: "hindFront",
    px: 0.29,
    py: 0.63,
    zOffset: 0.092,
    halfThickness: 0.068,
    renderOrder: 14,
  },
  foreNear: {
    key: "foreNear",
    px: 0.54,
    py: 0.57,
    zOffset: 0.106,
    halfThickness: 0.070,
    renderOrder: 15,
  },
  head: {
    key: "head",
    px: 0.69,
    py: 0.34,
    zOffset: 0.028,
    halfThickness: 0.104,
    renderOrder: 16,
  },
};

export interface SculptedBullRig3D {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  materials: THREE.MeshPhysicalMaterial[];
  parts: Record<
    SculptedPartSpec["key"],
    {
      pivot: THREE.Group;
      mesh: THREE.Mesh;
      baseRenderOrder: number;
    }
  >;
  dispose: () => void;
}

function tracePoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  w: number,
  h: number,
) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0] * w;
    const py = pts[i][1] * h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function fillFeatheredPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  w: number,
  h: number,
  featherPx: number,
) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#fff";

  tracePoly(ctx, pts, w, h);
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = featherPx * 2.2;
  ctx.stroke();

  ctx.globalAlpha = 0.58;
  ctx.lineWidth = featherPx * 1.05;
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.fill();
  ctx.restore();
}

/**
 * Harmonizes source gold artwork to match the homepage obsidian-champagne-amber bullion palette:
 * richer espresso-bronze deep crevices, warm 24k amber midtones, and crisp champagne highlights.
 */
function createHarmonizedSourceCanvas(
  img: HTMLImageElement,
  rigW: number,
  rigH: number,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = rigW;
  c.height = rigH;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.drawImage(img, 0, 0, rigW, rigH);

  const imgData = ctx.getImageData(0, 0, rigW, rigH);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 4) continue;

    // Normalized sRGB channels
    const r = d[i] / 255;
    const g = d[i + 1] / 255;
    const b = d[i + 2] / 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Luxury chiaroscuro tone curve: deepen bronze shadows, boost champagne speculars
    const sCurve = lum * lum * (3 - 2 * lum);
    const tone = lum * 0.42 + sCurve * 0.58;

    // Map tone smoothly through homepage obsidian-gold palette:
    // dark crevices (#2a1502) -> rich 24k amber (#d9840c) -> bright champagne (#fff5cc)
    let outR: number;
    let outG: number;
    let outB: number;

    if (tone < 0.48) {
      const k = tone / 0.48;
      outR = 0.14 + k * (0.86 - 0.14);
      outG = 0.065 + k * (0.53 - 0.065);
      outB = 0.008 + k * (0.055 - 0.008);
    } else {
      const k = (tone - 0.48) / 0.52;
      const hi = Math.pow(k, 0.9);
      outR = 0.86 + hi * (1.0 - 0.86);
      outG = 0.53 + hi * (0.94 - 0.53);
      outB = 0.055 + hi * (0.68 - 0.055);
    }

    // Preserve a subtle touch of original color nuance for natural organic metallic warmth
    d[i] = Math.min(255, Math.max(0, Math.round((outR * 0.72 + r * 0.28) * 255)));
    d[i + 1] = Math.min(255, Math.max(0, Math.round((outG * 0.72 + g * 0.28) * 255)));
    d[i + 2] = Math.min(255, Math.max(0, Math.round((outB * 0.72 + b * 0.28) * 255)));
  }

  ctx.putImageData(imgData, 0, 0);
  return c;
}

function slicePartCanvas(
  harmonizedSource: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  rigW: number,
  rigH: number,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = rigW;
  c.height = rigH;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.drawImage(harmonizedSource, 0, 0, rigW, rigH);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(maskCanvas, 0, 0, rigW, rigH);
  ctx.globalCompositeOperation = "source-over";
  return c;
}

function buildCroppedPartAssets(
  fullCanvas: HTMLCanvasElement,
  rigW: number,
  rigH: number,
  maxAniso: number,
): {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  diffuseTex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
  roughnessTex: THREE.CanvasTexture;
  sampleDepth: (uNorm: number, vNorm: number) => number;
} {
  const fullCtx = fullCanvas.getContext("2d");
  const imgData = fullCtx ? fullCtx.getImageData(0, 0, rigW, rigH) : null;
  const data = imgData?.data;

  let minX = rigW;
  let minY = rigH;
  let maxX = 0;
  let maxY = 0;

  if (data) {
    for (let y = 0; y < rigH; y++) {
      for (let x = 0; x < rigW; x++) {
        if (data[(y * rigW + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = rigW - 1;
    maxY = rigH - 1;
  }

  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(rigW - 1, maxX + pad);
  maxY = Math.min(rigH - 1, maxY + pad);

  const cropW = Math.max(8, maxX - minX + 1);
  const cropH = Math.max(8, maxY - minY + 1);

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cCtx = cropCanvas.getContext("2d");
  if (cCtx) {
    cCtx.drawImage(fullCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  }

  const normalCanvas = document.createElement("canvas");
  normalCanvas.width = cropW;
  normalCanvas.height = cropH;
  const nCtx = normalCanvas.getContext("2d");

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = cropW;
  roughCanvas.height = cropH;
  const rCtx = roughCanvas.getContext("2d");

  const depthGridW = 36;
  const depthGridH = 36;
  const depthField = new Float32Array(depthGridW * depthGridH);

  if (cCtx && nCtx && rCtx) {
    const src = cCtx.getImageData(0, 0, cropW, cropH);
    const s = src.data;
    const lum = new Float32Array(cropW * cropH);
    const alphaArr = new Float32Array(cropW * cropH);

    const rImg = rCtx.createImageData(cropW, cropH);
    const rd = rImg.data;

    for (let i = 0; i < cropW * cropH; i++) {
      const idx = i * 4;
      const a = s[idx + 3] / 255;
      alphaArr[i] = a;
      const L = ((0.34 * s[idx] + 0.56 * s[idx + 1] + 0.1 * s[idx + 2]) / 255) * a;
      lum[i] = L;

      // Bright ridges = mirror-polished gold (low roughness), dark crevices = satin bronze (higher roughness)
      const rVal = Math.round(THREE.MathUtils.clamp(210 - L * 145, 52, 225));
      rd[idx] = rVal;
      rd[idx + 1] = rVal;
      rd[idx + 2] = rVal;
      rd[idx + 3] = 255;
    }
    rCtx.putImageData(rImg, 0, 0);

    const nImg = nCtx.createImageData(cropW, cropH);
    const nd = nImg.data;
    const strength = 3.2;

    for (let y = 0; y < cropH; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(cropH - 1, y + 1);
      for (let x = 0; x < cropW; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cropW - 1, x + 1);

        const dX =
          lum[ym * cropW + xp] +
          2 * lum[y * cropW + xp] +
          lum[yp * cropW + xp] -
          (lum[ym * cropW + xm] + 2 * lum[y * cropW + xm] + lum[yp * cropW + xm]);
        const dY =
          lum[yp * cropW + xm] +
          2 * lum[yp * cropW + x] +
          lum[yp * cropW + xp] -
          (lum[ym * cropW + xm] + 2 * lum[ym * cropW + x] + lum[ym * cropW + xp]);

        let nx = -dX * strength;
        let ny = dY * strength;
        const nz = 1.0;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= invLen;
        ny *= invLen;
        const nzz = nz * invLen;

        const outIdx = (y * cropW + x) * 4;
        nd[outIdx] = Math.round((nx * 0.5 + 0.5) * 255);
        nd[outIdx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        nd[outIdx + 2] = Math.round((nzz * 0.5 + 0.5) * 255);
        nd[outIdx + 3] = 255;
      }
    }
    nCtx.putImageData(nImg, 0, 0);

    // Distance field inside silhouette for rounded 3D muscle curvature
    const dist = new Float32Array(depthGridW * depthGridH);
    for (let gy = 0; gy < depthGridH; gy++) {
      const sy = Math.min(cropH - 1, Math.round((gy / (depthGridH - 1)) * (cropH - 1)));
      for (let gx = 0; gx < depthGridW; gx++) {
        const sx = Math.min(cropW - 1, Math.round((gx / (depthGridW - 1)) * (cropW - 1)));
        dist[gy * depthGridW + gx] = alphaArr[sy * cropW + sx] > 0.14 ? 99 : 0;
      }
    }
    for (let gy = 1; gy < depthGridH; gy++) {
      for (let gx = 1; gx < depthGridW; gx++) {
        const idx = gy * depthGridW + gx;
        if (dist[idx] > 0) {
          dist[idx] = Math.min(dist[idx], dist[idx - 1] + 1, dist[idx - depthGridW] + 1);
        }
      }
    }
    for (let gy = depthGridH - 2; gy >= 0; gy--) {
      for (let gx = depthGridW - 2; gx >= 0; gx--) {
        const idx = gy * depthGridW + gx;
        if (dist[idx] > 0) {
          dist[idx] = Math.min(
            dist[idx],
            dist[idx + 1] + 1,
            dist[idx + depthGridW] + 1,
            dist[idx + depthGridW + 1] + 1.4,
          );
        }
      }
    }
    let maxD = 1;
    for (let i = 0; i < dist.length; i++) {
      if (dist[i] < 50 && dist[i] > maxD) maxD = dist[i];
    }
    for (let i = 0; i < dist.length; i++) {
      const n = Math.min(1, dist[i] / maxD);
      depthField[i] = Math.pow(Math.sin(n * Math.PI * 0.5), 0.78);
    }
  }

  const safeAniso = Math.max(1, Math.min(8, maxAniso));
  const diffuseTex = new THREE.CanvasTexture(cropCanvas);
  diffuseTex.colorSpace = THREE.SRGBColorSpace;
  diffuseTex.anisotropy = safeAniso;

  const normalTex = new THREE.CanvasTexture(normalCanvas);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.anisotropy = safeAniso;

  const roughnessTex = new THREE.CanvasTexture(roughCanvas);
  roughnessTex.colorSpace = THREE.NoColorSpace;
  roughnessTex.anisotropy = safeAniso;

  const sampleDepth = (uNorm: number, vNorm: number): number => {
    const gx = THREE.MathUtils.clamp(uNorm * (depthGridW - 1), 0, depthGridW - 1);
    const gy = THREE.MathUtils.clamp((1 - vNorm) * (depthGridH - 1), 0, depthGridH - 1);
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const ix1 = Math.min(depthGridW - 1, ix + 1);
    const iy1 = Math.min(depthGridH - 1, iy + 1);
    const d00 = depthField[iy * depthGridW + ix];
    const d10 = depthField[iy * depthGridW + ix1];
    const d01 = depthField[iy1 * depthGridW + ix];
    const d11 = depthField[iy1 * depthGridW + ix1];
    return (
      (d00 * (1 - fx) + d10 * fx) * (1 - fy) +
      (d01 * (1 - fx) + d11 * fx) * fy
    );
  };

  return {
    x0: minX / rigW,
    y0: minY / rigH,
    x1: (maxX + 1) / rigW,
    y1: (maxY + 1) / rigH,
    diffuseTex,
    normalTex,
    roughnessTex,
    sampleDepth,
  };
}

function createEmbossedReliefGeometry(
  spec: SculptedPartSpec,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sampleDepth: (uNorm: number, vNorm: number) => number,
  subdivX = 20,
  subdivY = 18,
): THREE.BufferGeometry {
  const cols = subdivX + 1;
  const rows = subdivY + 1;
  const vertPerSide = cols * rows;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let side = 0; side < 2; side++) {
    const zSign = side === 0 ? 1 : -1;
    for (let iy = 0; iy < rows; iy++) {
      const ty = iy / subdivY;
      const ny = y0 + ty * (y1 - y0);
      const vTex = 1 - ty;
      const localY = (spec.py - ny) * BULL_MODEL_H;

      for (let ix = 0; ix < cols; ix++) {
        const tx = ix / subdivX;
        const nx = x0 + tx * (x1 - x0);
        const localX = (nx - spec.px) * BULL_MODEL_W;
        const relief = sampleDepth(tx, vTex) * spec.halfThickness;

        positions.push(localX, localY, zSign * relief);
        uvs.push(tx, vTex);
      }
    }
  }

  for (let iy = 0; iy < subdivY; iy++) {
    for (let ix = 0; ix < subdivX; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const d = (iy + 1) * cols + ix;
      const c = d + 1;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  for (let iy = 0; iy < subdivY; iy++) {
    for (let ix = 0; ix < subdivX; ix++) {
      const a = vertPerSide + iy * cols + ix;
      const b = a + 1;
      const d = vertPerSide + (iy + 1) * cols + ix;
      const c = d + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildSculptedLoginBull3D(
  sourceImg: HTMLImageElement,
  isCompatGpu: boolean,
  maxAnisotropy: number,
): SculptedBullRig3D | null {
  const rigW = isCompatGpu ? 384 : 640;
  const rigH = isCompatGpu ? 286 : 477;
  const featherPx = isCompatGpu ? 4 : 6;

  const harmonized = createHarmonizedSourceCanvas(sourceImg, rigW, rigH);

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = rigW;
  maskCanvas.height = rigH;
  const mctx = maskCanvas.getContext("2d");
  if (!mctx) return null;

  const renderPart = (pts: Array<[number, number]>, fPx = featherPx) => {
    mctx.clearRect(0, 0, rigW, rigH);
    fillFeatheredPoly(mctx, pts, rigW, rigH, fPx);
    return slicePartCanvas(harmonized, maskCanvas, rigW, rigH);
  };

  const tailCanvas = renderPart(
    [
      [-0.02, 0.36],
      [0.228, 0.38],
      [0.228, 0.48],
      [0.14, 0.67],
      [-0.02, 0.67],
    ],
    featherPx * 0.85,
  );

  const hindBackCanvas = renderPart([
    [0.02, 0.56],
    [0.235, 0.56],
    [0.235, 1.02],
    [0.02, 1.02],
  ]);

  const hindFrontCanvas = renderPart([
    [0.225, 0.59],
    [0.375, 0.59],
    [0.475, 0.77],
    [0.475, 1.01],
    [0.225, 1.01],
  ]);

  const foreNearCanvas = renderPart([
    [0.465, 0.535],
    [0.648, 0.535],
    [0.648, 0.96],
    [0.49, 0.96],
    [0.465, 0.74],
  ]);

  const foreFarCanvas = renderPart([
    [0.635, 0.5],
    [0.82, 0.5],
    [0.82, 0.92],
    [0.635, 0.92],
  ]);

  const headCanvas = renderPart(
    [
      [0.655, -0.02],
      [1.02, -0.02],
      [1.02, 0.525],
      [0.725, 0.525],
      [0.675, 0.34],
    ],
    featherPx * 1.15,
  );

  mctx.clearRect(0, 0, rigW, rigH);
  mctx.fillStyle = "#fff";
  mctx.fillRect(0, 0, rigW, rigH);
  mctx.save();
  mctx.globalCompositeOperation = "destination-out";
  fillFeatheredPoly(mctx, [[-0.02, 0.36], [0.2, 0.42], [0.12, 0.68], [-0.02, 0.68]], rigW, rigH, featherPx);
  fillFeatheredPoly(mctx, [[0.02, 0.645], [0.225, 0.645], [0.225, 1.02], [0.02, 1.02]], rigW, rigH, featherPx);
  fillFeatheredPoly(mctx, [[0.228, 0.665], [0.37, 0.665], [0.475, 0.8], [0.475, 1.02], [0.228, 1.02]], rigW, rigH, featherPx);
  fillFeatheredPoly(mctx, [[0.47, 0.6], [0.645, 0.6], [0.645, 0.96], [0.47, 0.96]], rigW, rigH, featherPx);
  fillFeatheredPoly(mctx, [[0.64, 0.565], [0.82, 0.565], [0.82, 0.92], [0.64, 0.92]], rigW, rigH, featherPx);
  fillFeatheredPoly(mctx, [[0.685, -0.02], [1.02, -0.02], [1.02, 0.53], [0.745, 0.53], [0.7, 0.32]], rigW, rigH, featherPx);
  mctx.restore();
  const torsoCanvas = slicePartCanvas(harmonized, maskCanvas, rigW, rigH);
  maskCanvas.width = 1;
  maskCanvas.height = 1;
  harmonized.width = 1;
  harmonized.height = 1;

  const partCanvases: Record<SculptedPartSpec["key"], HTMLCanvasElement> = {
    foreFar: foreFarCanvas,
    hindBack: hindBackCanvas,
    tail: tailCanvas,
    torso: torsoCanvas,
    hindFront: hindFrontCanvas,
    foreNear: foreNearCanvas,
    head: headCanvas,
  };

  const root = new THREE.Group();
  root.name = "SculptedGoldenBullRoot";

  const bodyPivot = new THREE.Group();
  const torsoSpec = SCULPTED_PARTS.torso;
  const torsoBaseY = (BULL_GROUND_NY - torsoSpec.py) * BULL_MODEL_H;
  const torsoBaseX = (torsoSpec.px - BULL_CENTER_NX) * BULL_MODEL_W;
  bodyPivot.position.set(torsoBaseX, torsoBaseY, 0);
  root.add(bodyPivot);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.MeshPhysicalMaterial[] = [];
  const textures: THREE.Texture[] = [];

  const parts = {} as SculptedBullRig3D["parts"];

  (Object.keys(SCULPTED_PARTS) as SculptedPartSpec["key"][]).forEach((key) => {
    const spec = SCULPTED_PARTS[key];
    const assets = buildCroppedPartAssets(partCanvases[key], rigW, rigH, maxAnisotropy);
    partCanvases[key].width = 1;
    partCanvases[key].height = 1;

    textures.push(assets.diffuseTex, assets.normalTex, assets.roughnessTex);

    const subdiv = key === "torso" || key === "head" ? (isCompatGpu ? 16 : 24) : isCompatGpu ? 10 : 14;
    const geo = createEmbossedReliefGeometry(
      spec,
      assets.x0,
      assets.y0,
      assets.x1,
      assets.y1,
      assets.sampleDepth,
      subdiv,
      subdiv,
    );
    geometries.push(geo);

    // Physical lacquered 24k bullion shader harmonized with homepage obsidian-champagne-gold colors
    const mat = new THREE.MeshPhysicalMaterial({
      map: assets.diffuseTex,
      normalMap: assets.normalTex,
      normalScale: new THREE.Vector2(0.76, 0.76),
      roughnessMap: assets.roughnessTex,
      roughness: 0.34,
      metalness: 0.36,
      clearcoat: 0.72,
      clearcoatRoughness: 0.14,
      reflectivity: 1.0,
      emissiveMap: assets.diffuseTex,
      emissive: new THREE.Color(0x5b3502),
      emissiveIntensity: 0.34,
      envMapIntensity: 1.12,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: true,
    });
    materials.push(mat);

    const pivot = new THREE.Group();
    const pxWorld = (spec.px - BULL_CENTER_NX) * BULL_MODEL_W - torsoBaseX;
    const pyWorld = (BULL_GROUND_NY - spec.py) * BULL_MODEL_H - torsoBaseY;
    pivot.position.set(pxWorld, pyWorld, spec.zOffset);
    bodyPivot.add(pivot);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = spec.renderOrder;
    pivot.add(mesh);

    parts[key] = {
      pivot,
      mesh,
      baseRenderOrder: spec.renderOrder,
    };
  });

  return {
    root,
    bodyPivot,
    materials,
    parts,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
