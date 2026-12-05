import * as THREE from "three";

export interface BullMaterialSet {
  primaryGold: THREE.MeshPhysicalMaterial;
  polishedGold: THREE.MeshPhysicalMaterial;
  burnishedBronze: THREE.MeshPhysicalMaterial;
  eyeAmber: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  dispose: () => void;
}

/**
 * Generates a subtle procedural brushed-gold roughness / micro-grain map
 * without any external file requests.
 */
function createBrushedGoldMaps(): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;

  // Roughness variation map (linear data space)
  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d");
  if (rCtx) {
    rCtx.fillStyle = "#b8b8b8";
    rCtx.fillRect(0, 0, size, size);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 650; i++) {
      const y = rand() * size;
      const x = rand() * size;
      const len = 18 + rand() * 74;
      const v = Math.floor(145 + rand() * 80);
      rCtx.strokeStyle = `rgb(${v},${v},${v})`;
      rCtx.lineWidth = 0.6 + rand() * 1.4;
      rCtx.beginPath();
      rCtx.moveTo(x, y);
      rCtx.lineTo(x + len, y + (rand() - 0.5) * 3);
      rCtx.stroke();
    }
  }

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 2);
  roughnessMap.colorSpace = THREE.NoColorSpace;

  // Subtle sculptural hammer/grain bump map
  const bCanvas = document.createElement("canvas");
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext("2d");
  if (bCtx) {
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, size, size);
    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 520; i++) {
      const y = rand() * size;
      const x = rand() * size;
      const len = 16 + rand() * 68;
      const v = Math.floor(108 + rand() * 44);
      bCtx.strokeStyle = `rgb(${v},${v},${v})`;
      bCtx.lineWidth = 0.8 + rand() * 1.2;
      bCtx.beginPath();
      bCtx.moveTo(x, y);
      bCtx.lineTo(x + len, y + (rand() - 0.5) * 2.5);
      bCtx.stroke();
    }
  }

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 2);
  bumpMap.colorSpace = THREE.NoColorSpace;

  return { roughnessMap, bumpMap };
}

export function createBullMaterials(maxAnisotropy = 4): BullMaterialSet {
  const { roughnessMap, bumpMap } = createBrushedGoldMaps();
  const safeAniso = Math.max(1, Math.min(8, maxAnisotropy));
  roughnessMap.anisotropy = safeAniso;
  bumpMap.anisotropy = safeAniso;

  // Primary sculpted 24k bullion gold (rich warm specular + clearcoat depth)
  const primaryGold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xf6b92a),
    metalness: 0.94,
    roughness: 0.24,
    roughnessMap,
    bumpMap,
    bumpScale: 0.008,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
    reflectivity: 1.0,
    emissive: new THREE.Color(0x4a2400),
    emissiveIntensity: 0.14,
    envMapIntensity: 1.45,
  });

  // High-polish champagne gold accents (horns, withers ridge, brow crest)
  const polishedGold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffe796),
    metalness: 0.98,
    roughness: 0.09,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    reflectivity: 1.0,
    emissive: new THREE.Color(0x633a02),
    emissiveIntensity: 0.1,
    envMapIntensity: 1.65,
  });

  // Grounded burnished bronze-gold contrast (>= 0.25 roughness delta vs polished gold)
  const burnishedBronze = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x7c4607),
    metalness: 0.86,
    roughness: 0.46,
    clearcoat: 0.2,
    clearcoatRoughness: 0.35,
    emissive: new THREE.Color(0x211001),
    emissiveIntensity: 0.12,
    envMapIntensity: 1.15,
  });

  // Subtle luminous amber-white catchlight eyes
  const eyeAmber = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xfff4c2),
    emissive: new THREE.Color(0xffaa1d),
    emissiveIntensity: 0.95,
    roughness: 0.12,
    metalness: 0.3,
  });

  const textures = [roughnessMap, bumpMap];

  return {
    primaryGold,
    polishedGold,
    burnishedBronze,
    eyeAmber,
    textures,
    dispose: () => {
      primaryGold.dispose();
      polishedGold.dispose();
      burnishedBronze.dispose();
      eyeAmber.dispose();
      textures.forEach((t) => t.dispose());
    },
  };
}
