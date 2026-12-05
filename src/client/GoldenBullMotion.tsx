import React, { useEffect, useRef, useState } from "./samiReactShim.ts";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  BULL_MODEL_H,
  BULL_MODEL_W,
  buildSculptedLoginBull3D,
  SculptedBullRig3D,
  SculptedPartSpec,
} from "./bull3d/sculptedBullRig.ts";
import { createBullEffects } from "./bull3d/bullEffects.ts";

export type BullAssetStatus = "pending" | "ready" | "error";

interface GoldenBullMotionProps {
  bullSrc: string;
  status: BullAssetStatus;
  active: boolean;
  heroRef: React.RefObject<HTMLElement | null>;
  settingsRef: React.RefObject<HTMLButtonElement | null>;
  profileRef: React.RefObject<HTMLDivElement | null>;
  onError?: () => void;
  fallbackSvg?: React.ReactNode;
}

interface DeviceProbe {
  hasWebgl2: boolean;
  isSoftwareGl: boolean;
  isCompatGpu: boolean;
  isAndroid: boolean;
  prefersReduced: boolean;
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function detectDeviceCapabilities(): DeviceProbe {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      hasWebgl2: false,
      isSoftwareGl: false,
      isCompatGpu: false,
      isAndroid: false,
      prefersReduced: false,
    };
  }

  const ua = (navigator.userAgent || "").toLowerCase();
  const isAndroid = ua.includes("android");
  const docEl = document.documentElement;
  const profile = (window as any).__samiDeviceProfile || {};
  const isCompatGpu =
    Boolean(profile.isLegacyAndroid) ||
    Boolean(profile.needsGpuSafeBlurReduction) ||
    Boolean(profile.isLowRam) ||
    Boolean(profile.isLegacyMaliOrLowGpu) ||
    docEl.classList.contains("sami-legacy-android") ||
    docEl.classList.contains("sami-gpu-safe");

  let prefersReduced = false;
  try {
    prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    prefersReduced = false;
  }

  let hasWebgl2 = false;
  let isSoftwareGl = false;

  try {
    const probeCanvas = document.createElement("canvas");
    const gl = probeCanvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      failIfMajorPerformanceCaveat: false,
    }) as WebGL2RenderingContext | null;

    if (gl) {
      hasWebgl2 = true;
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const rendererStr = String(
          gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "",
        ).toLowerCase();
        isSoftwareGl =
          /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic/.test(
            rendererStr,
          );
      }
      const loseExt = gl.getExtension("WEBGL_lose_context");
      loseExt?.loseContext();
    }
    probeCanvas.width = 1;
    probeCanvas.height = 1;
  } catch {
    hasWebgl2 = false;
  }

  return { hasWebgl2, isSoftwareGl, isCompatGpu, isAndroid, prefersReduced };
}

function createFrameScheduler(
  isSoftwareGl: boolean,
  renderer: THREE.WebGLRenderer | null,
) {
  let rafId = 0;
  let timerId = 0;
  let stopped = false;

  const schedule = (fn: (now: number) => void) => {
    if (stopped) return;
    if (isSoftwareGl && renderer) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) {
        const pollFence = () => {
          if (stopped) return;
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.TIMEOUT_EXPIRED) {
            timerId = window.setTimeout(pollFence, 4);
          } else {
            gl.deleteSync(sync);
            timerId = window.setTimeout(() => fn(performance.now()), 0);
          }
        };
        timerId = window.setTimeout(pollFence, 4);
        return;
      }
    }
    const raf =
      window.requestAnimationFrame || (window as any).webkitRequestAnimationFrame;
    if (typeof raf === "function") {
      rafId = raf(fn);
    } else {
      timerId = window.setTimeout(() => fn(performance.now()), 16);
    }
  };

  const cancel = () => {
    stopped = true;
    if (rafId) {
      const caf =
        window.cancelAnimationFrame || (window as any).webkitCancelAnimationFrame;
      caf?.(rafId);
      rafId = 0;
    }
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
  };

  return { schedule, cancel };
}

function screenToWorldAtZ(
  px: number,
  py: number,
  vpW: number,
  vpH: number,
  zTarget: number,
  camera: THREE.PerspectiveCamera,
): THREE.Vector3 {
  const ndcX = (px / Math.max(1, vpW)) * 2 - 1;
  const ndcY = -(py / Math.max(1, vpH)) * 2 + 1;
  const pt = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(camera);
  const dir = pt.sub(camera.position).normalize();
  const dz = Math.abs(dir.z) > 1e-4 ? dir.z : -1;
  const t = (zTarget - camera.position.z) / dz;
  return camera.position.clone().addScaledVector(dir, t);
}

function screenXAtGroundZ(
  px: number,
  groundY: number,
  vpW: number,
  vpH: number,
  zTarget: number,
  camera: THREE.PerspectiveCamera,
): THREE.Vector3 {
  const probe = screenToWorldAtZ(px, vpH * 0.5, vpW, vpH, zTarget, camera);
  return new THREE.Vector3(probe.x, groundY, zTarget);
}

/**
 * Applies articulated gallop stride, torso surge, muscle breathing, head look & tail whip
 * onto the 7-part embossed sculpted login bull rig.
 */
function applySculptedBullKinematics(
  rig: SculptedBullRig3D,
  stridePhase: number,
  speedNorm: number,
  turnHeadLook: number,
  yawAngle: number,
  breathePhase: number,
  isCoilPhase: boolean,
  coilAmount: number,
) {
  const s = clamp01(speedNorm);
  const idleBreath = Math.sin(breathePhase) * 0.012 * (1 - s * 0.7);
  const baseBodyY = 0.69; // 0.96 - 0.48 = 0.48 * BULL_MODEL_H (~0.686)

  // Vertical suspend bounce & pre-sprint muscular crouch
  const gallopBounce =
    (Math.pow(Math.abs(Math.sin(stridePhase)), 0.75) * 0.13 - 0.02) * s;
  const coilDip = isCoilPhase ? -0.048 * coilAmount : 0;
  rig.bodyPivot.position.y = baseBodyY + gallopBounce + coilDip + idleBreath;

  // Body pitch wave & muscular breathing flex
  const gallopPitch = Math.cos(stridePhase) * 0.085 * s;
  const coilPitch = isCoilPhase ? 0.065 * coilAmount : 0;
  rig.bodyPivot.rotation.z = gallopPitch + coilPitch;

  const stretchX = 1 + Math.sin(stridePhase) * 0.032 * s;
  const stretchY = 1 - Math.sin(stridePhase) * 0.025 * s + idleBreath * 0.5;
  rig.bodyPivot.scale.set(stretchX, stretchY, 1);

  // 4-Beat rotary gallop limb angles (around each part's anatomical socket pivot)
  const foreNearAng = Math.sin(stridePhase + Math.PI - 0.36) * 0.44 * s;
  const foreFarAng = Math.sin(stridePhase + Math.PI + 0.36) * 0.46 * s;
  const hindBackAng = Math.sin(stridePhase) * 0.43 * s - (isCoilPhase ? 0.1 * coilAmount : 0);
  const hindFrontAng = Math.sin(stridePhase + 0.72) * 0.40 * s;

  rig.parts.foreNear.pivot.rotation.z = foreNearAng;
  rig.parts.foreFar.pivot.rotation.z = foreFarAng;
  rig.parts.hindBack.pivot.rotation.z = hindBackAng;
  rig.parts.hindFront.pivot.rotation.z = hindFrontAng;

  // Head nods powerfully with gallop & turns subtly into upcoming curve
  const headNod = Math.sin(stridePhase - 0.48) * 0.11 * s + (isCoilPhase ? -0.08 * coilAmount : 0);
  rig.parts.head.pivot.rotation.z = headNod;
  rig.parts.head.pivot.rotation.y = turnHeadLook * 0.32;

  // Fluid whip tail wave
  rig.parts.tail.pivot.rotation.z =
    Math.sin(stridePhase - 1.1) * 0.28 * s + Math.sin(breathePhase * 0.9) * 0.035;
  rig.parts.tail.pivot.rotation.y = -turnHeadLook * 0.25;

  // Keep transparent limb edge anti-aliasing order consistent from both front & back yaw sides
  const facingFront = Math.cos(yawAngle) >= 0;
  (Object.keys(rig.parts) as SculptedPartSpec["key"][]).forEach((k) => {
    const p = rig.parts[k];
    p.mesh.renderOrder = facingFront ? p.baseRenderOrder : 26 - p.baseRenderOrder;
  });
}

export function GoldenBullMotion({
  bullSrc,
  status,
  active,
  heroRef,
  settingsRef,
  profileRef,
  onError,
  fallbackSvg,
}: GoldenBullMotionProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);
  const activeRef = useRef(active);
  const onErrorRef = useRef(onError);
  const [fallbackMode, setFallbackMode] = useState(false);
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    if (status === "error") {
      setFallbackMode(true);
    }
  }, [status]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const heroEl = heroRef.current;
    const viewportEl = viewportRef.current;
    const settingsEl = settingsRef.current;
    const profileEl = profileRef.current;
    if (!heroEl || !viewportEl || !settingsEl) return;

    const probe = detectDeviceCapabilities();
    if (!probe.hasWebgl2) {
      setFallbackMode(true);
      return;
    }

    let cancelled = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    let roomEnv: RoomEnvironment | null = null;
    let bullRig: SculptedBullRig3D | null = null;
    let effects: ReturnType<typeof createBullEffects> | null = null;
    let scheduler: ReturnType<typeof createFrameScheduler> | null = null;
    let canvasEl: HTMLCanvasElement | null = null;
    let startTimer: number | null = null;
    let cleanupResize: (() => void) | null = null;

    const initSceneWithImage = (sourceImg: HTMLImageElement) => {
      if (cancelled) return;

      try {
        const pixelRatio = probe.isSoftwareGl
          ? 1
          : Math.min(window.devicePixelRatio || 1, probe.isCompatGpu ? 1.5 : 2);

        renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: !probe.isSoftwareGl,
          powerPreference: "high-performance",
          stencil: false,
        });
        renderer.setPixelRatio(pixelRatio);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.18;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setClearColor(0x000000, 0);

        canvasEl = renderer.domElement;
        canvasEl.className = "hp-bull3d-canvas";
        canvasEl.setAttribute("aria-hidden", "true");
        viewportEl.innerHTML = "";
        viewportEl.appendChild(canvasEl);

        const scene = new THREE.Scene();

        pmrem = new THREE.PMREMGenerator(renderer);
        roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        roomEnv.dispose();
        roomEnv = null;
        pmrem.dispose();
        pmrem = null;

        // Warm sculptural highlights matching the login-screen metallic bullion contrast
        const keyLight = new THREE.DirectionalLight(0xffe4a0, 2.25);
        keyLight.position.set(4.0, 7.2, 5.4);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0xffcb52, 1.75);
        rimLight.position.set(-4.6, 4.0, -5.0);
        scene.add(rimLight);

        const fillLight = new THREE.HemisphereLight(0x88b0f0, 0x381c04, 0.8);
        scene.add(fillLight);

        // Orbiting dynamic highlight glides across embossed normal maps as the bull turns
        const dynamicLight = new THREE.PointLight(0xfff4c4, 2.8, 18, 1.4);
        dynamicLight.position.set(-2.5, 2.4, 2.5);
        scene.add(dynamicLight);

        const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 4;
        bullRig = buildSculptedLoginBull3D(sourceImg, probe.isCompatGpu, maxAniso);
        if (!bullRig) {
          throw new Error("Bull rig failed");
        }
        bullRig.root.rotation.order = "YXZ";
        scene.add(bullRig.root);

        effects = createBullEffects();
        scene.add(effects.group);

        const camera = new THREE.PerspectiveCamera(32, 2, 0.2, 60);
        const baseCamPos = new THREE.Vector3(0, 1.95, 11.2);
        const baseCamLook = new THREE.Vector3(0, 0.35, 0);
        camera.position.copy(baseCamPos);
        camera.lookAt(baseCamLook);
        camera.updateMatrixWorld();

        if (!probe.isSoftwareGl) {
          renderer.compile(scene, camera);
        }

        interface StageMetrics {
          vpW: number;
          vpH: number;
          restPos: THREE.Vector3;
          restScale: number;
          restYaw: number;
          curve: THREE.CatmullRomCurve3;
        }

        let metrics: StageMetrics | null = null;
        const REST_YAW = -0.1;

        const rebuildStageMetrics = (): StageMetrics | null => {
          if (!viewportEl || !settingsEl || !renderer) return null;
          const vpRect = viewportEl.getBoundingClientRect();
          const sRect = settingsEl.getBoundingClientRect();
          if (vpRect.width < 40 || vpRect.height < 40 || sRect.width < 16) {
            return null;
          }

          const vpW = vpRect.width;
          const vpH = vpRect.height;
          renderer.setSize(vpW, vpH, false);
          camera.aspect = vpW / vpH;
          camera.position.copy(baseCamPos);
          camera.lookAt(baseCamLook);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();

          const pxPerWorldUnit =
            vpH /
            (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * baseCamPos.z);

          // Scale sculpted bull so circular Settings button occludes ~45-50% of torso cleanly
          const desiredHeightPx = sRect.height * 1.72;
          const restScale = THREE.MathUtils.clamp(
            desiredHeightPx / (BULL_MODEL_H * pxPerWorldUnit),
            1.15,
            2.0,
          );

          const btnCX = sRect.left + sRect.width * 0.5 - vpRect.left;
          const btnCY = sRect.top + sRect.height * 0.5 - vpRect.top;

          // Offset torso slightly right of circle center so head/horns/chest/forelegs protrude cleanly right
          const targetTorsoX = btnCX + sRect.width * 0.34;
          const targetGroundY = btnCY + 0.69 * restScale * pxPerWorldUnit;
          const restWorld = screenToWorldAtZ(
            targetTorsoX,
            targetGroundY,
            vpW,
            vpH,
            0,
            camera,
          );
          const groundY = restWorld.y;
          const restPos = new THREE.Vector3(restWorld.x, groundY, 0);

          let pLeft = vpW * 0.64;
          if (profileEl) {
            const pRect = profileEl.getBoundingClientRect();
            if (pRect.width > 20) {
              pLeft = Math.max(vpW * 0.46, pRect.left - vpRect.left - 8);
            }
          }

          // Smooth elliptical 3D circular depth loop:
          // Start behind Settings -> emerge forward-right -> dive into depth (-Z) -> sweep wide back horizon ->
          // charge diagonally across near foreground (+Z, larger perspective) -> curve smoothly back behind Settings
          const rightFarPx = Math.min(vpW * 0.72, pLeft - 10);
          const points: THREE.Vector3[] = [
            restPos.clone(),
            screenXAtGroundZ(Math.max(btnCX + sRect.width * 1.45, vpW * 0.30), groundY, vpW, vpH, 0.85, camera),
            screenXAtGroundZ(Math.min(vpW * 0.58, pLeft * 0.88), groundY, vpW, vpH, -3.4, camera),
            screenXAtGroundZ(rightFarPx, groundY, vpW, vpH, -8.2, camera),
            screenXAtGroundZ(vpW * 0.50, groundY, vpW, vpH, -9.0, camera),
            screenXAtGroundZ(vpW * 0.44, groundY, vpW, vpH, 1.35, camera),
            screenXAtGroundZ(vpW * 0.28, groundY, vpW, vpH, 2.15, camera),
            screenXAtGroundZ(Math.max(btnCX + sRect.width * 1.1, vpW * 0.16), groundY, vpW, vpH, 0.8, camera),
            restPos.clone(),
          ];

          const curve = new THREE.CatmullRomCurve3(points, false, "centripetal", 0.5);
          effects?.setOrbitPath(curve, groundY);
          return { vpW, vpH, restPos, restScale, restYaw: REST_YAW, curve };
        };

        const renderRestingFrame = (m: StageMetrics) => {
          if (!bullRig || !effects || !renderer) return;
          bullRig.root.position.copy(m.restPos);
          bullRig.root.scale.setScalar(m.restScale);
          bullRig.root.rotation.set(0, m.restYaw, 0);
          applySculptedBullKinematics(bullRig, 0, 0, 0, m.restYaw, 0.2, false, 0);
          bullRig.root.updateMatrixWorld(true);

          dynamicLight.position.set(m.restPos.x + 1.8, m.restPos.y + 2.4, 2.8);
          dynamicLight.intensity = 2.6;
          camera.position.copy(baseCamPos);
          camera.lookAt(baseCamLook);
          effects.update(0.016, m.restPos, m.restYaw, 0, m.restScale, 0, 0.24, 0, 0, 0.92, pixelRatio);
          renderer.render(scene, camera);
        };

        metrics = rebuildStageMetrics();

        const onResize = () => {
          const next = rebuildStageMetrics();
          if (next) {
            metrics = next;
            if (completedRef.current) renderRestingFrame(next);
          }
        };
        window.addEventListener("resize", onResize, { passive: true });
        window.addEventListener("orientationchange", onResize, { passive: true });
        cleanupResize = () => {
          window.removeEventListener("resize", onResize);
          window.removeEventListener("orientationchange", onResize);
        };

        if (completedRef.current || (probe.prefersReduced && !probe.isAndroid)) {
          if (metrics) renderRestingFrame(metrics);
          completedRef.current = true;
          return;
        }

        const T_COIL_END = 0.34;
        const T_ORBIT_END = 6.2;
        const T_SETTLE_END = 6.82;
        const T_EFFECTS_FADE = 7.3;

        let simTime = 0;
        let lastTs = 0;
        let stridePhase = 0;
        let smoothedYaw = REST_YAW;
        let smoothedRoll = 0;
        let tremorImpulse = 0;
        let prevSin = 0;

        const tempPos = new THREE.Vector3();
        const tempTan = new THREE.Vector3();
        const tempTanPrev = new THREE.Vector3();
        const tempTanNext = new THREE.Vector3();
        const tempTrailPos = new THREE.Vector3();

        const reduceDensity = probe.isCompatGpu || probe.isSoftwareGl || probe.prefersReduced;
        const tremorScale = probe.prefersReduced ? 0 : probe.isCompatGpu ? 0.55 : 1;

        scheduler = createFrameScheduler(probe.isSoftwareGl, renderer);

        const tick = (ts: number) => {
          if (cancelled || !renderer || !bullRig || !effects) return;

          if (!activeRef.current) {
            lastTs = 0;
            window.setTimeout(() => {
              if (!cancelled) scheduler?.schedule(tick);
            }, 80);
            return;
          }

          if (!metrics || simTime < 0.12) {
            const updated = rebuildStageMetrics();
            if (updated) metrics = updated;
          }
          if (!metrics) {
            scheduler?.schedule(tick);
            return;
          }

          const dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 0.016;
          lastTs = ts;
          simTime += dt;
          const t = simTime;

          if (t >= T_EFFECTS_FADE) {
            renderRestingFrame(metrics);
            completedRef.current = true;
            scheduler?.cancel();
            return;
          }

          const m = metrics;
          let speedNorm = 0;
          let isCoil = false;
          let coilAmt = 0;
          let targetYaw = m.restYaw;
          let targetRoll = 0;
          let headLook = 0;
          let orbitProgress = 0;

          if (t < T_COIL_END) {
            const u = smoothstep(0, T_COIL_END, t);
            isCoil = true;
            coilAmt = Math.sin(u * Math.PI);
            speedNorm = smoothstep(0.4, 1, u) * 0.25;
            tempPos.copy(m.restPos);
            tempPos.x -= coilAmt * 0.12;
            targetYaw = m.restYaw + 0.06 * coilAmt;
          } else if (t < T_ORBIT_END) {
            const rawU = (t - T_COIL_END) / (T_ORBIT_END - T_COIL_END);
            const u =
              rawU < 0.12
                ? (rawU * rawU) / (0.12 * 1.88)
                : rawU > 0.86
                  ? 1 - Math.pow((1 - rawU) / 0.14, 2) * (0.14 / 1.88)
                  : (rawU - 0.06) / 0.94;
            const sCurve = clamp01(u);
            orbitProgress = sCurve;

            m.curve.getPointAt(sCurve, tempPos);
            m.curve.getTangentAt(sCurve, tempTan);

            const curveYaw = Math.atan2(-tempTan.z, tempTan.x);
            const departBlend = smoothstep(0.0, 0.08, rawU);
            const returnBlend = smoothstep(0.88, 0.99, rawU);
            targetYaw = lerpAngle(m.restYaw, curveYaw, departBlend);
            targetYaw = lerpAngle(targetYaw, m.restYaw, returnBlend);

            const accelEnv = smoothstep(0.0, 0.11, rawU);
            const decelEnv = 1 - smoothstep(0.84, 1.0, rawU);
            speedNorm = clamp01(accelEnv * decelEnv * 1.08);

            const sPrev = Math.max(0, sCurve - 0.018);
            const sNext = Math.min(1, sCurve + 0.018);
            m.curve.getTangentAt(sPrev, tempTanPrev);
            m.curve.getTangentAt(sNext, tempTanNext);
            const yawPrev = Math.atan2(-tempTanPrev.z, tempTanPrev.x);
            const yawNext = Math.atan2(-tempTanNext.z, tempTanNext.x);
            const dYaw = shortestAngleDiff(yawPrev, yawNext);
            const turnRate = dYaw / 0.036;

            targetRoll = THREE.MathUtils.clamp(-turnRate * 0.075 * speedNorm, -0.30, 0.30);
            headLook = THREE.MathUtils.clamp(turnRate * 0.14 * speedNorm, -0.42, 0.42);
          } else if (t < T_SETTLE_END) {
            const u = smoothstep(T_ORBIT_END, T_SETTLE_END, t);
            tempPos.copy(m.restPos);
            targetYaw = lerpAngle(smoothedYaw, m.restYaw, u);
            speedNorm = (1 - u) * 0.08;
            orbitProgress = 1;
          } else {
            tempPos.copy(m.restPos);
            targetYaw = m.restYaw;
            speedNorm = 0;
            orbitProgress = 1;
          }

          smoothedYaw = lerpAngle(smoothedYaw, targetYaw, Math.min(1, dt * 11));
          smoothedRoll = THREE.MathUtils.lerp(smoothedRoll, targetRoll, Math.min(1, dt * 8.5));
          stridePhase += dt * (4.0 + speedNorm * 13.6);

          bullRig.root.position.copy(tempPos);
          bullRig.root.scale.setScalar(m.restScale);
          bullRig.root.rotation.set(smoothedRoll, smoothedYaw, 0);

          applySculptedBullKinematics(
            bullRig,
            stridePhase,
            speedNorm,
            headLook,
            smoothedYaw,
            t * 1.6,
            isCoil,
            coilAmt,
          );
          bullRig.root.updateMatrixWorld(true);

          // Synchronized 3D hoof dust, golden sparks & subtle camera impulse on ground strike
          if (speedNorm > 0.22 && t < T_ORBIT_END - 0.15) {
            const sinVal = Math.sin(stridePhase);
            const cosVal = Math.cos(stridePhase);
            const backwardX = -Math.cos(smoothedYaw);
            const backwardZ = Math.sin(smoothedYaw);

            if ((prevSin > 0 && sinVal <= 0) || (prevSin < 0 && sinVal >= 0)) {
              const hx = tempPos.x + (cosVal > 0 ? 0.32 : -0.34) * Math.cos(smoothedYaw) * m.restScale;
              const hz = tempPos.z - (cosVal > 0 ? 0.32 : -0.34) * Math.sin(smoothedYaw) * m.restScale;
              effects.spawnHoofDust(
                hx,
                m.restPos.y,
                hz,
                backwardX * 1.35 * speedNorm,
                0.24,
                backwardZ * 1.35 * speedNorm,
                0.85 * speedNorm,
                reduceDensity,
              );
              effects.spawnSparks(
                hx,
                m.restPos.y + 0.04,
                hz,
                backwardX * 1.75 * speedNorm,
                0.55,
                backwardZ * 1.75 * speedNorm,
                reduceDensity ? 2 : 4,
              );
              tremorImpulse = Math.max(tremorImpulse, 0.68 * speedNorm * tremorScale);
            }
            prevSin = sinVal;

            tempTrailPos.set(
              tempPos.x - Math.cos(smoothedYaw) * 0.22 * m.restScale,
              tempPos.y + 0.68 * m.restScale,
              tempPos.z + Math.sin(smoothedYaw) * 0.22 * m.restScale,
            );
            effects.pushTrailPoint(tempTrailPos.x, tempTrailPos.y, tempTrailPos.z, speedNorm);
          }

          // Dynamic orbiting light + turn specular flare when crossing wide horizon turn
          const turnFlash = (1 - Math.abs(Math.cos(smoothedYaw))) * 0.9 * speedNorm;
          dynamicLight.position.set(
            tempPos.x + Math.cos(smoothedYaw + 0.6) * 2.4,
            tempPos.y + 2.2 + Math.sin(t * 2.2) * 0.32,
            tempPos.z - Math.sin(smoothedYaw + 0.6) * 2.4 + 1.8,
          );
          dynamicLight.intensity = 2.6 + speedNorm * 1.15 + turnFlash;

          // Subtle luxury camera parallax tracking bull displacement without unsettling resting frame
          const camParallaxX = (tempPos.x - m.restPos.x) * 0.055 * speedNorm;
          const camParallaxY = Math.max(0, -tempPos.z) * 0.015 * speedNorm;

          if (tremorImpulse > 0.015 && tremorScale > 0) {
            camera.position.set(
              baseCamPos.x + camParallaxX + Math.cos(t * 48) * 0.015 * tremorImpulse,
              baseCamPos.y + camParallaxY + Math.sin(t * 62) * 0.02 * tremorImpulse,
              baseCamPos.z,
            );
            tremorImpulse *= Math.pow(0.015, dt);
          } else {
            camera.position.set(
              baseCamPos.x + camParallaxX,
              baseCamPos.y + camParallaxY,
              baseCamPos.z,
            );
          }
          camera.lookAt(
            baseCamLook.x + camParallaxX * 0.45,
            baseCamLook.y + camParallaxY * 0.4,
            baseCamLook.z,
          );

          const airborneLift = Math.max(0, bullRig.bodyPivot.position.y - 0.69);
          const auraStrength = 0.24 + speedNorm * 0.28 + turnFlash * 0.14;
          const pathGlowOpacity =
            t < T_COIL_END
              ? smoothstep(0.12, T_COIL_END, t) * 0.7
              : t < T_SETTLE_END
                ? 1 - smoothstep(T_ORBIT_END, T_SETTLE_END, t)
                : 0;
          const particleFade =
            t > T_SETTLE_END ? 1 - smoothstep(T_SETTLE_END, T_EFFECTS_FADE, t) : 1;
          effects.update(
            dt,
            tempPos,
            smoothedYaw,
            bullRig.bodyPivot.rotation.z,
            m.restScale,
            airborneLift,
            auraStrength * Math.max(0.7, particleFade),
            pathGlowOpacity,
            orbitProgress,
            0.95,
            pixelRatio,
          );

          renderer.render(scene, camera);

          if (t >= T_SETTLE_END && !completedRef.current) {
            completedRef.current = true;
          }

          scheduler?.schedule(tick);
        };

        startTimer = window.setTimeout(() => {
          if (!cancelled) {
            metrics = rebuildStageMetrics() || metrics;
            scheduler?.schedule(tick);
          }
        }, 50);
      } catch {
        setFallbackMode(true);
      }
    };

    // Load or reuse the transparent sculpted golden bull asset matching the login screen
    const predecoded =
      typeof window !== "undefined"
        ? ((window as any).__salimPredecodedImages?.[bullSrc] as HTMLImageElement | undefined)
        : undefined;

    if (predecoded && predecoded.complete && predecoded.naturalWidth > 0) {
      initSceneWithImage(predecoded);
    } else {
      const img = new Image();
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.onload = () => initSceneWithImage(img);
      img.onerror = () => {
        onErrorRef.current?.();
        setFallbackMode(true);
      };
      img.src = bullSrc;
      if (img.complete && img.naturalWidth > 0) {
        initSceneWithImage(img);
      }
    }

    return () => {
      cancelled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
      scheduler?.cancel();
      cleanupResize?.();
      cleanupResize = null;
      bullRig?.dispose();
      effects?.dispose();
      envRT?.dispose();
      roomEnv?.dispose();
      pmrem?.dispose();
      renderer?.dispose();
      if (canvasEl && canvasEl.parentNode) {
        canvasEl.parentNode.removeChild(canvasEl);
      }
    };
  }, [bullSrc, heroRef, settingsRef, profileRef]);

  // 2D Perspective-Scaled Fallback ONLY if WebGL2 is unavailable
  useEffect(() => {
    if (!fallbackMode || status === "error") return;
    if (typeof window === "undefined") return;

    const canvas = fallbackCanvasRef.current;
    const viewportEl = viewportRef.current;
    const settingsEl = settingsRef.current;
    if (!canvas || !viewportEl || !settingsEl) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;

    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onerror = () => onError?.();
    img.onload = () => {
      if (cancelled) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      let simT = 0;
      let lastTs = 0;
      const DUR = 5.4;

      const draw = (ts: number) => {
        if (cancelled) return;
        const dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 0.016;
        lastTs = ts;
        simT = completedRef.current ? DUR : simT + dt;

        const vpRect = viewportEl.getBoundingClientRect();
        const sRect = settingsEl.getBoundingClientRect();
        if (vpRect.width < 30 || vpRect.height < 30) {
          rafId = requestAnimationFrame(draw);
          return;
        }
        canvas.width = Math.round(vpRect.width * dpr);
        canvas.height = Math.round(vpRect.height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vpRect.width, vpRect.height);

        const btnCX = sRect.left + sRect.width * 0.5 - vpRect.left;
        const btnCY = sRect.top + sRect.height * 0.5 - vpRect.top;
        const baseW = sRect.height * 2.15;
        const baseH = baseW * (477 / 640);
        const restCX = btnCX + sRect.width * 0.32;
        const restCY = btnCY + 2;

        const u = clamp01(simT / DUR);
        const theta = u * Math.PI * 2;
        const depth = Math.sin(theta);
        const persp = 1 - depth * 0.38;
        const env = Math.sin(u * Math.PI);
        const cx = restCX + (0.5 * vpRect.width - restCX) * (1 - Math.cos(theta)) * 0.55;
        const cy = restCY - depth * 18 + Math.abs(Math.sin(simT * 9)) * -3 * env;
        const w = baseW * persp;
        const h = baseH * persp;
        const dir = Math.cos(theta) >= 0 ? 1 : -1;

        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + h * 0.44, w * 0.34, h * 0.1, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.translate(cx, cy);
        ctx.scale(dir, 1);
        ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
        ctx.restore();

        if (simT < DUR) {
          rafId = requestAnimationFrame(draw);
        } else {
          completedRef.current = true;
        }
      };
      rafId = requestAnimationFrame(draw);
    };
    img.src = bullSrc;

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [fallbackMode, status, bullSrc, settingsRef, onError]);

  return (
    <div ref={viewportRef} className="hp-bull3d-viewport" aria-hidden="true">
      {fallbackMode && status !== "error" ? (
        <canvas ref={fallbackCanvasRef} className="hp-bull3d-canvas" aria-hidden="true" />
      ) : fallbackMode && status === "error" ? (
        <div className="hp-bull3d-fallback">{fallbackSvg}</div>
      ) : null}
    </div>
  );
}
