import React, { memo, useEffect, useMemo, useRef, useState } from "./samiReactShim.ts";
import "./homepage-design.css";

/**
 * Design-only homepage component matching the reference visual design & layout
 * while binding exclusively to real user data, texts, and callbacks from the app.
 */

const WORLD_MAP_SRC = "/assets/stations-world-map.png";
const BALANCE_COINS_SRC = "/assets/balance-card-bg.png";

type DecodedAssetStatus = "pending" | "ready" | "error";

const decodedAssetStatus = new Map<string, DecodedAssetStatus>();
const decodedAssetPromises = new Map<string, Promise<DecodedAssetStatus>>();

function readHeadPredecoded(src: string): DecodedAssetStatus | undefined {
  try {
    const map = (window as any).__salimPredecodedStatus;
    const val = map && map[src];
    if (val === "ready" || val === "error") return val;
  } catch {}
  return undefined;
}

function ensureDecodedAsset(src: string): Promise<DecodedAssetStatus> {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return Promise.resolve("ready");
  }
  const headState = readHeadPredecoded(src);
  if (headState) {
    decodedAssetStatus.set(src, headState);
    return Promise.resolve(headState);
  }
  const existing = decodedAssetStatus.get(src);
  if (existing === "ready" || existing === "error") {
    return Promise.resolve(existing);
  }
  const pending = decodedAssetPromises.get(src);
  if (pending) return pending;

  decodedAssetStatus.set(src, "pending");
  const promise = new Promise<DecodedAssetStatus>((resolve) => {
    const img = new Image();
    try {
      (img as any).fetchPriority = "high";
    } catch {}
    img.decoding = "sync";
    img.referrerPolicy = "no-referrer";

    let settled = false;
    const finish = (nextStatus: DecodedAssetStatus) => {
      if (settled) return;
      settled = true;
      decodedAssetStatus.set(src, nextStatus);
      resolve(nextStatus);
    };

    const finalizeLoad = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        finish("error");
        return;
      }
      if (typeof img.decode === "function") {
        const fallbackTimer = window.setTimeout(() => {
          if (img.naturalWidth > 0) finish("ready");
        }, 400);
        img
          .decode()
          .then(() => {
            window.clearTimeout(fallbackTimer);
            finish("ready");
          })
          .catch(() => {
            window.clearTimeout(fallbackTimer);
            finish(img.complete && img.naturalWidth > 0 ? "ready" : "error");
          });
      } else {
        finish("ready");
      }
    };

    img.onload = finalizeLoad;
    img.onerror = () => finish("error");
    img.src = src;

    if (img.complete) {
      finalizeLoad();
    }
  });

  decodedAssetPromises.set(src, promise);
  return promise;
}

// Kick off eager fetch + decode immediately at module evaluation time
if (typeof window !== "undefined") {
  ensureDecodedAsset(WORLD_MAP_SRC);
  ensureDecodedAsset(BALANCE_COINS_SRC);
}

function useDecodedAsset(src: string): DecodedAssetStatus {
  const [status, setStatus] = useState<DecodedAssetStatus>(
    () => decodedAssetStatus.get(src) || "pending",
  );

  useEffect(() => {
    const current = decodedAssetStatus.get(src);
    if (current === "ready" || current === "error") {
      setStatus(current);
      return;
    }
    let activeFlag = true;
    ensureDecodedAsset(src).then((resolved) => {
      if (activeFlag) setStatus(resolved);
    });
    return () => {
      activeFlag = false;
    };
  }, [src]);

  return status;
}

export interface HomepageDesignData {
  displayName: string;
  username?: string;
  avatarUrl?: string;
  balance: number;
  target: number;
  startingCapital: number;
  tradeCount: number;
  maxTrades: number;
  balanceSubtitle?: string;
  addTradeLabel?: string;
  announcement?: string;
  currency?: string;
}

export interface HomepageDesignProps {
  data: HomepageDesignData;
  onAddTrade: () => void;
  onOpenSettings?: () => void;
  onOpenProfile?: () => void;
  onChangeAvatar?: () => void;
  onOpenTradeCount?: () => void;
  onOpenStartingCapital?: () => void;
  onOpenTarget?: () => void;
  onOpenBalance?: () => void;
  onAnnouncementClick?: () => void;
  /** Set false when this page is not the active screen to pause decorative motion. */
  active?: boolean;
}

type IconName =
  | "settings"
  | "wallet"
  | "trend"
  | "flag"
  | "layers"
  | "plus"
  | "rocket"
  | "camera"
  | "chevron";

function Icon({ name, size = 26 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3.2" strokeWidth="2" />
          <path
            strokeWidth="1.9"
            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
          />
        </svg>
      );
    case "wallet":
      return (
        <svg {...common}>
          <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1.5 1.5 0 0 1 1.5 1.5V9" />
          <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H19a1.5 1.5 0 0 1 1.5 1.5v9A2.5 2.5 0 0 1 18 19H6.5A2.5 2.5 0 0 1 4 16.5Z" />
          <path d="M15.5 11.5h5v3h-5a1.5 1.5 0 0 1 0-3Z" />
          <circle cx="16" cy="13" r="0.6" fill="currentColor" />
        </svg>
      );
    case "trend":
      return (
        <svg {...common}>
          <rect x="3.5" y="15.5" width="3" height="5" rx="0.8" fill="currentColor" stroke="none" />
          <rect x="8.2" y="12.5" width="3" height="8" rx="0.8" fill="currentColor" stroke="none" />
          <rect x="12.9" y="10" width="3" height="10.5" rx="0.8" fill="currentColor" stroke="none" />
          <rect x="17.6" y="7" width="3" height="13.5" rx="0.8" fill="currentColor" stroke="none" />
          <path d="M3.2 12.2c4.8-.6 9.6-3.2 14.5-8.2" strokeWidth="2.1" />
          <path d="M13.6 3.6h4.6v4.6" strokeWidth="2.1" />
        </svg>
      );
    case "flag":
      return (
        <svg {...common}>
          <path d="M5.5 21V4.5" strokeWidth="2.2" />
          <path
            d="M5.5 5.2c4-2.5 7.2 2.4 13-0.4v9.4c-5.8 2.8-9-2-13 .4Z"
            strokeWidth="2.1"
            fill="currentColor"
            fillOpacity="0.16"
          />
        </svg>
      );
    case "layers":
      return (
        <svg {...common}>
          <path d="m12 3.5 8.5 4.4L12 12.3 3.5 7.9 12 3.5Z" fill="currentColor" fillOpacity="0.18" />
          <path d="m3.5 12 8.5 4.4 8.5-4.4" />
          <path d="m3.5 16.1 8.5 4.4 8.5-4.4" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common} strokeWidth="2.7">
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "rocket":
      return (
        <svg {...common}>
          <path d="M14.2 4.8c2.6-2 5.3-1.8 5.3-1.8s.2 2.7-1.8 5.3l-5.6 5.6-3.5-3.5Z" />
          <path d="m8.6 10.4-3.7.7-.8 3.6 4.1-.6" />
          <path d="m13.6 15.4-.6 4.1 3.6-.8.7-3.7" />
          <path d="M7.8 16.2c-1.7 0-2.9 1.2-3.3 3.3 2.1-.4 3.3-1.6 3.3-3.3Z" />
          <circle cx="15.3" cy="7.7" r="1" fill="currentColor" />
        </svg>
      );
    case "camera":
      return (
        <svg {...common} strokeWidth="2">
          <path d="M4 7.5h3l1.3-2h7.4l1.3 2h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1Z" />
          <circle cx="12" cy="13" r="3" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...common} strokeWidth="2.5">
          <path d="m9 5 7 7-7 7" />
        </svg>
      );
  }
}

function formatMoney(value: number, currency = "USD") {
  const safeValue = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safeValue);
  } catch {
    return `$${safeValue.toFixed(2)}`;
  }
}

function BackgroundSilkSwirls() {
  return <div className="hp-background-glow" aria-hidden="true" />;
}

type MapMotionTier = "full" | "balanced" | "basic";

interface MapNodeSpec {
  id: number;
  cx: number;
  cy: number;
  r: number;
  major?: boolean;
  delay: string;
  dur: string;
}

/** Real-continent hub coordinates aligned to 720x381 stations-world-map.png */
const MAP_NODES: readonly MapNodeSpec[] = [
  { id: 1, cx: 84, cy: 120, r: 2.9, delay: "0s", dur: "2.4s" },
  { id: 2, cx: 142, cy: 134, r: 3.8, major: true, delay: "-0.6s", dur: "1.8s" },
  { id: 3, cx: 118, cy: 162, r: 2.5, delay: "-1.3s", dur: "2.9s" },
  { id: 4, cx: 220, cy: 256, r: 3.3, delay: "-0.4s", dur: "2.3s" },
  { id: 5, cx: 194, cy: 312, r: 2.4, delay: "-1.8s", dur: "3.1s" },
  { id: 6, cx: 248, cy: 56, r: 2.6, delay: "-1.1s", dur: "2.7s" },
  { id: 7, cx: 338, cy: 102, r: 4.0, major: true, delay: "-0.2s", dur: "1.75s" },
  { id: 8, cx: 368, cy: 114, r: 3.2, delay: "-1.5s", dur: "2.2s" },
  { id: 9, cx: 336, cy: 134, r: 2.7, delay: "-0.9s", dur: "2.6s" },
  { id: 10, cx: 396, cy: 132, r: 2.9, delay: "-2.1s", dur: "2.4s" },
  { id: 11, cx: 398, cy: 162, r: 3.2, delay: "-0.5s", dur: "2.1s" },
  { id: 12, cx: 428, cy: 174, r: 4.2, major: true, delay: "-1.0s", dur: "1.7s" },
  { id: 13, cx: 356, cy: 184, r: 2.7, delay: "-2.4s", dur: "2.9s" },
  { id: 14, cx: 402, cy: 266, r: 3.0, delay: "-0.8s", dur: "2.5s" },
  { id: 15, cx: 486, cy: 178, r: 3.1, delay: "-1.6s", dur: "2.3s" },
  { id: 16, cx: 538, cy: 218, r: 3.6, major: true, delay: "-0.3s", dur: "1.9s" },
  { id: 17, cx: 564, cy: 156, r: 3.4, delay: "-1.4s", dur: "2.2s" },
  { id: 18, cx: 608, cy: 138, r: 3.8, major: true, delay: "-0.7s", dur: "1.85s" },
  { id: 19, cx: 492, cy: 98, r: 2.6, delay: "-2.0s", dur: "3.0s" },
  { id: 20, cx: 612, cy: 290, r: 3.3, delay: "-1.0s", dur: "2.4s" },
  { id: 21, cx: 420, cy: 96, r: 2.7, delay: "-1.7s", dur: "2.6s" },
  { id: 22, cx: 182, cy: 206, r: 2.6, delay: "-2.2s", dur: "2.8s" },
];

interface MapFlashSpec {
  id: string;
  cx: number;
  cy: number;
  delay: string;
  dur: string;
}

const MAP_FLASHES: readonly MapFlashSpec[] = [
  { id: "f1", cx: 142, cy: 134, delay: "0s", dur: "3.4s" },
  { id: "f2", cx: 338, cy: 102, delay: "-1.1s", dur: "3.0s" },
  { id: "f3", cx: 428, cy: 174, delay: "-2.2s", dur: "2.8s" },
  { id: "f4", cx: 608, cy: 138, delay: "-0.6s", dur: "3.2s" },
  { id: "f5", cx: 220, cy: 256, delay: "-1.7s", dur: "3.6s" },
  { id: "f6", cx: 538, cy: 218, delay: "-2.7s", dur: "3.1s" },
  { id: "f7", cx: 612, cy: 290, delay: "-0.9s", dur: "3.5s" },
];

interface RouteSpec {
  id: string;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  d: string;
  durSec: number;
  phase: number;
}

const MAP_ROUTES: readonly RouteSpec[] = [
  {
    id: "r-na-eu",
    x0: 142, y0: 134, cx: 240, cy: 48, x2: 338, y2: 102,
    d: "M 142,134 Q 240,48 338,102",
    durSec: 3.4,
    phase: 0.05,
  },
  {
    id: "r-eu-me",
    x0: 338, y0: 102, cx: 396, cy: 108, x2: 428, y2: 174,
    d: "M 338,102 Q 396,108 428,174",
    durSec: 2.9,
    phase: 0.38,
  },
  {
    id: "r-me-as",
    x0: 428, y0: 174, cx: 522, cy: 112, x2: 608, y2: 138,
    d: "M 428,174 Q 522,112 608,138",
    durSec: 3.6,
    phase: 0.66,
  },
  {
    id: "r-sa-af",
    x0: 220, y0: 256, cx: 318, cy: 192, x2: 398, y2: 162,
    d: "M 220,256 Q 318,192 398,162",
    durSec: 4.0,
    phase: 0.22,
  },
  {
    id: "r-as-au",
    x0: 564, y0: 156, cx: 616, cy: 218, x2: 612, y2: 290,
    d: "M 564,156 Q 616,218 612,290",
    durSec: 3.2,
    phase: 0.51,
  },
  {
    id: "r-me-sg",
    x0: 428, y0: 174, cx: 492, cy: 164, x2: 538, y2: 218,
    d: "M 428,174 Q 492,164 538,218",
    durSec: 2.7,
    phase: 0.81,
  },
];

function detectHomepageMapTier(): MapMotionTier {
  if (typeof window === "undefined") return "full";
  const w = window as any;
  const docEl = document.documentElement;
  const profile = w.__samiDeviceProfile || {};
  const totalRamMb = Number(profile.totalRamMb) || 0;
  const memGb =
    Number(profile.deviceMemoryGb) ||
    Number((navigator as any).deviceMemory) ||
    (totalRamMb ? totalRamMb / 1024 : 4);
  const cores = Number(profile.cpuCores) || Number(navigator.hardwareConcurrency) || 4;
  const gpuLower = String(profile.gpuRenderer || "").toLowerCase();

  const isUltraOldGpu =
    Boolean(profile.isSoftwareGpu) ||
    gpuLower.indexOf("mali-t") !== -1 ||
    gpuLower.indexOf("mali-4") !== -1 ||
    gpuLower.indexOf("adreno (tm) 3") !== -1 ||
    gpuLower.indexOf("adreno (tm) 4") !== -1 ||
    gpuLower.indexOf("powervr") !== -1;

  const isLowRam =
    Boolean(profile.isLowRam) ||
    (totalRamMb > 0 && totalRamMb <= 2500) ||
    (memGb > 0 && memGb <= 2.2);

  const isMidGpu =
    Boolean(profile.isLegacyMaliOrLowGpu) ||
    gpuLower.indexOf("mali-g52") !== -1 ||
    gpuLower.indexOf("mali-g51") !== -1 ||
    docEl.classList.contains("sami-gpu-safe");

  if (
    isLowRam ||
    isUltraOldGpu ||
    (docEl.classList.contains("sami-legacy-android") && memGb <= 3)
  ) {
    return "basic";
  }
  if (
    isMidGpu ||
    docEl.classList.contains("sami-legacy-android") ||
    memGb < 5.5 ||
    cores < 4
  ) {
    return "balanced";
  }
  return "full";
}

function quadBezierPoint(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  u: number,
): { x: number; y: number } {
  const inv = 1 - u;
  return {
    x: inv * inv * x0 + 2 * inv * u * cx + u * u * x2,
    y: inv * inv * y0 + 2 * inv * u * cy + u * u * y2,
  };
}

const StationsHeroWorldMap = memo(function StationsHeroWorldMap({
  status,
  active,
  onError,
}: {
  status: DecodedAssetStatus;
  active: boolean;
  onError: () => void;
}) {
  const [tier] = useState<MapMotionTier>(() => detectHomepageMapTier());
  const mapHeadRefs = useRef<Array<SVGCircleElement | null>>([]);
  const mapTailRefs = useRef<Array<SVGCircleElement | null>>([]);
  const mapArrivalRingRefs = useRef<Array<SVGCircleElement | null>>([]);
  const mapArrivalCoreRefs = useRef<Array<SVGCircleElement | null>>([]);

  const activeNodes = useMemo(
    () => (tier === "basic" ? MAP_NODES.slice(0, 14) : MAP_NODES),
    [tier],
  );
  const activeFlashes = useMemo(
    () => (tier === "basic" ? MAP_FLASHES.slice(0, 4) : MAP_FLASHES),
    [tier],
  );
  const activeRoutes = useMemo(
    () => (tier === "basic" ? MAP_ROUTES.slice(0, 4) : MAP_ROUTES),
    [tier],
  );

  useEffect(() => {
    if (!active || typeof requestAnimationFrame !== "function") return;

    let rafId = 0;
    let startMs = 0;

    const step = (now: number) => {
      if (!startMs) startMs = now;
      const tSec = (now - startMs) / 1000;

      for (let i = 0; i < activeRoutes.length; i++) {
        const route = activeRoutes[i];
        const progress = (tSec / route.durSec + route.phase) % 1;
        const headEl = mapHeadRefs.current[i];
        const tailEl = mapTailRefs.current[i];
        const arrRingEl = mapArrivalRingRefs.current[i];
        const arrCoreEl = mapArrivalCoreRefs.current[i];

        if (progress <= 0.84) {
          const u = progress / 0.84;
          const pt = quadBezierPoint(
            route.x0,
            route.y0,
            route.cx,
            route.cy,
            route.x2,
            route.y2,
            u,
          );
          const uTail = Math.max(0, u - 0.08);
          const ptTail = quadBezierPoint(
            route.x0,
            route.y0,
            route.cx,
            route.cy,
            route.x2,
            route.y2,
            uTail,
          );
          const fadeInOut =
            u < 0.08 ? u / 0.08 : u > 0.9 ? Math.max(0.25, (1 - u) / 0.1) : 1;

          if (headEl) {
            headEl.setAttribute("cx", pt.x.toFixed(1));
            headEl.setAttribute("cy", pt.y.toFixed(1));
            headEl.setAttribute("opacity", fadeInOut.toFixed(2));
          }
          if (tailEl) {
            tailEl.setAttribute("cx", ptTail.x.toFixed(1));
            tailEl.setAttribute("cy", ptTail.y.toFixed(1));
            tailEl.setAttribute("opacity", (fadeInOut * 0.65).toFixed(2));
          }
          if (arrRingEl) arrRingEl.setAttribute("opacity", "0");
          if (arrCoreEl) arrCoreEl.setAttribute("opacity", "0");
        } else {
          const f = (progress - 0.84) / 0.16;
          if (headEl) headEl.setAttribute("opacity", "0");
          if (tailEl) tailEl.setAttribute("opacity", "0");
          if (arrRingEl) {
            arrRingEl.setAttribute("r", (4.5 + f * 16).toFixed(1));
            arrRingEl.setAttribute("opacity", Math.max(0, 1 - f).toFixed(2));
          }
          if (arrCoreEl) {
            arrCoreEl.setAttribute("r", (4.8 * (1 - f * 0.5)).toFixed(1));
            arrCoreEl.setAttribute("opacity", Math.max(0, (1 - f) * 0.95).toFixed(2));
          }
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
    };
  }, [active, activeRoutes]);

  return (
    <div className="hp-world-wrap" aria-hidden="true">
      <div className="hp-world-stage">
        {status !== "error" ? (
          <img
            className="hp-world-img"
            src={WORLD_MAP_SRC}
            alt=""
            width={720}
            height={381}
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={onError}
          />
        ) : (
          <div className="hp-world-fallback" />
        )}

        <svg
          className="hp-world-svg"
          viewBox="0 0 720 381"
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <linearGradient id="hpHeroRouteGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#ffae1f" stopOpacity="0.12" />
              <stop offset="45%" stopColor="#ffd86e" stopOpacity="0.72" />
              <stop offset="65%" stopColor="#fff4c8" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#ffae1f" stopOpacity="0.12" />
            </linearGradient>
            <radialGradient id="hpMapSparkGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="35%" stopColor="#ffe794" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#ff9a14" stopOpacity="0" />
            </radialGradient>
          </defs>

          {activeRoutes.map((route, i) => (
            <g key={route.id}>
              <path
                d={route.d}
                fill="none"
                stroke="url(#hpHeroRouteGrad)"
                strokeWidth="1.8"
                strokeLinecap="round"
                className="hp-hero-route-path"
              />
              <path
                d={route.d}
                fill="none"
                stroke="#fff5c8"
                strokeOpacity="0.65"
                strokeWidth="2.1"
                strokeLinecap="round"
                pathLength={1000}
                strokeDasharray="120 880"
                className="hp-hero-route-flow"
                style={{
                  animationDelay: `${(-i * 0.9).toFixed(1)}s`,
                  WebkitAnimationDelay: `${(-i * 0.9).toFixed(1)}s`,
                }}
              />
              <circle
                ref={(el) => {
                  mapTailRefs.current[i] = el;
                }}
                cx={route.x0}
                cy={route.y0}
                r="4.5"
                fill="url(#hpMapSparkGrad)"
                opacity="0"
              />
              <circle
                ref={(el) => {
                  mapHeadRefs.current[i] = el;
                }}
                cx={route.x0}
                cy={route.y0}
                r="7.8"
                fill="url(#hpMapSparkGrad)"
                opacity="0"
              />
              <circle
                ref={(el) => {
                  mapArrivalRingRefs.current[i] = el;
                }}
                cx={route.x2}
                cy={route.y2}
                r="6"
                fill="none"
                stroke="#ffe999"
                strokeWidth="2.2"
                opacity="0"
              />
              <circle
                ref={(el) => {
                  mapArrivalCoreRefs.current[i] = el;
                }}
                cx={route.x2}
                cy={route.y2}
                r="4"
                fill="#ffffff"
                opacity="0"
              />
            </g>
          ))}

          {activeFlashes.map((flash) => (
            <g
              key={flash.id}
              className="hp-map-flash"
              style={{
                animationDelay: flash.delay,
                WebkitAnimationDelay: flash.delay,
                animationDuration: flash.dur,
                WebkitAnimationDuration: flash.dur,
              }}
            >
              <circle
                cx={flash.cx}
                cy={flash.cy}
                r="11"
                fill="none"
                stroke="#ffdc78"
                strokeWidth="1.6"
              />
              <circle cx={flash.cx} cy={flash.cy} r="5.5" fill="url(#hpMapSparkGrad)" />
            </g>
          ))}

          {activeNodes.map((node) => (
            <g
              key={node.id}
              className={node.major ? "hp-map-node hp-map-node--major" : "hp-map-node"}
              style={{
                animationDelay: node.delay,
                WebkitAnimationDelay: node.delay,
                animationDuration: node.dur,
                WebkitAnimationDuration: node.dur,
              }}
            >
              <circle
                cx={node.cx}
                cy={node.cy}
                r={node.major ? node.r * 3.1 : node.r * 2.4}
                fill="#ffba30"
                opacity={node.major ? 0.36 : 0.22}
              />
              <circle
                cx={node.cx}
                cy={node.cy}
                r={node.r}
                fill={node.major ? "#ffffff" : "#ffefad"}
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
});

function CoinsStackSvg() {
  const stackLevels = [132, 117, 102, 87, 72, 57];
  const tickAngles = [-36, -26, -16, -6, 4, 14, 24, 34];

  return (
    <svg viewBox="0 0 220 165" className="hp-coins-svg" aria-hidden="true">
      <defs>
        <radialGradient id="hpCoinPedestal" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ffb91e" stopOpacity="0.45" />
          <stop offset="0.6" stopColor="#b86b00" stopOpacity="0.16" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hpCoinEdge" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7a4300" />
          <stop offset="0.18" stopColor="#f3ab18" />
          <stop offset="0.42" stopColor="#fff4b5" />
          <stop offset="0.62" stopColor="#ffd149" />
          <stop offset="0.86" stopColor="#b96700" />
          <stop offset="1" stopColor="#5a2f00" />
        </linearGradient>
        <linearGradient id="hpCoinTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff6c2" />
          <stop offset="0.45" stopColor="#ffd146" />
          <stop offset="1" stopColor="#d17b00" />
        </linearGradient>
        <radialGradient id="hpFrontCoinFace" cx="34%" cy="28%" r="72%">
          <stop offset="0" stopColor="#fff6bc" />
          <stop offset="0.48" stopColor="#ffd34a" />
          <stop offset="0.85" stopColor="#df8b08" />
          <stop offset="1" stopColor="#9c5500" />
        </radialGradient>
        <linearGradient id="hpFrontCoinRim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff8cc" />
          <stop offset="0.35" stopColor="#ffc831" />
          <stop offset="0.7" stopColor="#8d4d00" />
          <stop offset="1" stopColor="#ffe586" />
        </linearGradient>
        <linearGradient id="hpDollarBevel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff9d6" />
          <stop offset="0.5" stopColor="#f6b21b" />
          <stop offset="1" stopColor="#995200" />
        </linearGradient>
      </defs>

      <ellipse cx="110" cy="145" rx="95" ry="18" fill="url(#hpCoinPedestal)" />
      <ellipse
        cx="110"
        cy="142"
        rx="82"
        ry="13"
        fill="none"
        stroke="#ffcf4f"
        strokeOpacity="0.48"
        strokeWidth="1.2"
      />
      <ellipse
        cx="110"
        cy="144"
        rx="92"
        ry="15.5"
        fill="none"
        stroke="#e89a14"
        strokeOpacity="0.28"
        strokeWidth="0.9"
      />

      {stackLevels.map((y, idx) => {
        const xShift = idx === 2 ? -2.2 : idx === 4 ? 1.8 : 0;
        const cx = 84 + xShift;
        return (
          <g key={y}>
            <path
              d={`M ${cx - 46} ${y} v 11 a 46 12.5 0 0 0 92 0 v -11 z`}
              fill="url(#hpCoinEdge)"
              stroke="#6d3a00"
              strokeWidth="0.8"
            />
            {tickAngles.map((dx) => (
              <line
                key={dx}
                x1={cx + dx}
                y1={y + 8.5 - Math.abs(dx) * 0.08}
                x2={cx + dx}
                y2={y + 16.5 - Math.abs(dx) * 0.08}
                stroke={dx < 0 ? "rgba(255,244,180,0.45)" : "rgba(95,48,0,0.48)"}
                strokeWidth="1.05"
              />
            ))}
            <ellipse
              cx={cx}
              cy={y}
              rx="46"
              ry="12.5"
              fill="url(#hpCoinTop)"
              stroke="#fff3b4"
              strokeWidth="0.9"
            />
            <ellipse
              cx={cx}
              cy={y}
              rx="40"
              ry="9.6"
              fill="none"
              stroke="#b76600"
              strokeOpacity="0.55"
              strokeWidth="0.9"
            />
          </g>
        );
      })}

      <g transform="translate(84, 57) scale(1, 0.32)">
        <text
          x="0"
          y="9"
          textAnchor="middle"
          fontSize="28"
          fontWeight="900"
          fontFamily="Georgia, serif"
          fill="#9d5600"
          opacity="0.72"
        >
          $
        </text>
      </g>

      <ellipse cx="143" cy="112" rx="22" ry="30" fill="rgba(0,0,0,0.42)" transform="rotate(-10 143 112)" />

      <g transform="translate(148, 107) rotate(-8)">
        <ellipse cx="-3.5" cy="1.2" rx="35" ry="36" fill="#703b00" />
        <ellipse
          cx="0"
          cy="0"
          rx="35"
          ry="36"
          fill="url(#hpFrontCoinRim)"
          stroke="#fff6c7"
          strokeWidth="1.2"
        />
        <ellipse
          cx="0"
          cy="0"
          rx="29"
          ry="30"
          fill="url(#hpFrontCoinFace)"
          stroke="#9e5600"
          strokeWidth="1.2"
        />
        <path
          d="M -20 -16 A 26 27 0 0 1 16 -20"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.65"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <text
          x="1.5"
          y="15.5"
          textAnchor="middle"
          fontSize="41"
          fontWeight="900"
          fontFamily="Arial, sans-serif"
          fill="#6e3800"
          opacity="0.6"
        >
          $
        </text>
        <text
          x="0"
          y="14"
          textAnchor="middle"
          fontSize="41"
          fontWeight="900"
          fontFamily="Arial, sans-serif"
          fill="url(#hpDollarBevel)"
          stroke="#fff5be"
          strokeWidth="0.6"
        >
          $
        </text>
      </g>
    </svg>
  );
}

function BalanceSmokeBackdrop() {
  return (
    <svg
      className="hp-balance-smoke"
      viewBox="0 0 900 460"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="hpBalGlowLeft" cx="0.2" cy="0.26" r="0.52">
          <stop offset="0" stopColor="#ffcf54" stopOpacity="0.32" />
          <stop offset="0.42" stopColor="#a86206" stopOpacity="0.18" />
          <stop offset="0.78" stopColor="#3b1e02" stopOpacity="0.08" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="hpBalGlowEdge" cx="0.94" cy="0.46" r="0.38">
          <stop offset="0" stopColor="#ffa81a" stopOpacity="0.24" />
          <stop offset="0.55" stopColor="#7a4204" stopOpacity="0.1" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hpBalSmokeRibbon" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe794" stopOpacity="0.06" />
          <stop offset="0.38" stopColor="#f5a616" stopOpacity="0.22" />
          <stop offset="0.68" stopColor="#ffd363" stopOpacity="0.24" />
          <stop offset="1" stopColor="#4f2a02" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="900" height="460" fill="url(#hpBalGlowLeft)" />
      <rect width="900" height="460" fill="url(#hpBalGlowEdge)" />
      <g>
        <path
          className="hp-balance-smoke-stream"
          d="M-40 228 C125 148 290 258 455 174 C625 90 760 198 940 112 L940 252 C740 302 560 198 390 272 C235 340 110 248 -40 304 Z"
          fill="url(#hpBalSmokeRibbon)"
        />
        <path
          className="hp-balance-smoke-stream hp-balance-smoke-stream-alt"
          d="M-20 38 C165 112 315 24 515 92 C695 154 815 44 930 78 L930 144 C770 122 650 212 470 148 C300 88 150 182 -20 112 Z"
          fill="url(#hpBalSmokeRibbon)"
          opacity="0.72"
        />
        <path
          className="hp-balance-smoke-stream"
          d="M210 245 C370 215 540 315 735 270 C835 248 890 295 940 355 L940 435 C785 405 630 345 450 370 C315 388 220 330 145 280 Z"
          fill="url(#hpBalSmokeRibbon)"
          opacity="0.32"
        />
      </g>
    </svg>
  );
}

function AvatarMonogramFallback({ letter }: { letter: string }) {
  return (
    <span className="hp-avatar-fallback" aria-hidden="true">
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <defs>
          <linearGradient id="hpCrestGold" x1="0" y1="0" x2="0.8" y2="1">
            <stop offset="0" stopColor="#fff7c4" />
            <stop offset="0.45" stopColor="#ffd146" />
            <stop offset="1" stopColor="#b76600" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="46" fill="#080604" />
        <circle cx="50" cy="50" r="42" fill="none" stroke="url(#hpCrestGold)" strokeWidth="1.6" strokeOpacity="0.7" />
        <path d="M36 25 L41 16 L50 22 L59 16 L64 25 Z" fill="url(#hpCrestGold)" />
        <text
          x="50"
          y="69"
          textAnchor="middle"
          fontSize="50"
          fontWeight="900"
          fontFamily="Georgia, serif"
          fill="url(#hpCrestGold)"
        >
          {letter}
        </text>
      </svg>
    </span>
  );
}

function MetricCard({
  area,
  icon,
  title,
  value,
  subtitle,
  green = false,
  pressed = false,
  onPressStart,
  onPressEnd,
  onClick,
}: {
  area: string;
  icon: IconName;
  title: string;
  value: string;
  subtitle: string;
  green?: boolean;
  pressed?: boolean;
  onPressStart?: () => void;
  onPressEnd?: () => void;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`hp-metric${green ? " hp-metric-green" : ""}${pressed ? " is-pressed" : ""}`}
      style={{ gridArea: area }}
      onTouchStart={onPressStart}
      onTouchEnd={onPressEnd}
      onTouchCancel={onPressEnd}
      onPointerDown={onPressStart}
      onPointerUp={onPressEnd}
      onPointerCancel={onPressEnd}
      onPointerLeave={onPressEnd}
      onClick={() => {
        onPressEnd?.();
        onClick?.();
      }}
      aria-label={`${title}: ${value}`}
    >
      <span className="hp-metric-left">
        <span className="hp-metric-icon">
          <Icon name={icon} size={32} />
        </span>
        <span className="hp-metric-chevron">
          <Icon name="chevron" size={16} />
        </span>
      </span>
      <span className="hp-metric-copy">
        <span className="hp-metric-title">{title}</span>
        <strong className="hp-metric-value" dir="ltr">
          {value}
        </strong>
        <span className="hp-metric-subtitle">{subtitle}</span>
      </span>
    </button>
  );
}

/**
 * Refined luxury-fintech bottom horizon: sculpted obsidian-gold crest medallion,
 * symmetrical hairline wings, and quiet ambient pedestal illumination.
 */
function GoldWaves() {
  return (
    <div className="hp-waves hp-bottom-horizon" aria-hidden="true">
      <div className="hp-bottom-horizon-frame">
        <span className="hp-bottom-horizon-glow" />
        <svg viewBox="0 0 600 84" preserveAspectRatio="xMidYMid meet" className="hp-bottom-horizon-svg">
          <defs>
            <linearGradient id="hpWingLeft" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0" />
              <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#fef08a" stopOpacity="0.72" />
            </linearGradient>
            <linearGradient id="hpWingRight" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#fef08a" stopOpacity="0.72" />
              <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="hpCrestFacet" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fffbeb" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#fbbf24" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#92400e" stopOpacity="0.52" />
            </linearGradient>
          </defs>

          {/* Subtle architectural horizon base */}
          <line x1="36" y1="42" x2="262" y2="42" stroke="url(#hpWingLeft)" strokeWidth="1" />
          <line x1="338" y1="42" x2="564" y2="42" stroke="url(#hpWingRight)" strokeWidth="1" />

          {/* Secondary fine stepped wing accents */}
          <line x1="112" y1="35" x2="254" y2="35" stroke="url(#hpWingLeft)" strokeWidth="0.65" opacity="0.55" />
          <line x1="346" y1="35" x2="488" y2="35" stroke="url(#hpWingRight)" strokeWidth="0.65" opacity="0.55" />
          <line x1="112" y1="49" x2="254" y2="49" stroke="url(#hpWingLeft)" strokeWidth="0.65" opacity="0.55" />
          <line x1="346" y1="49" x2="488" y2="49" stroke="url(#hpWingRight)" strokeWidth="0.65" opacity="0.55" />

          {/* Delicate milestone ticks */}
          <circle cx="164" cy="42" r="1.4" fill="#fde68a" fillOpacity="0.45" />
          <circle cx="222" cy="42" r="1.8" fill="#fef08a" fillOpacity="0.68" />
          <circle cx="378" cy="42" r="1.8" fill="#fef08a" fillOpacity="0.68" />
          <circle cx="436" cy="42" r="1.4" fill="#fde68a" fillOpacity="0.45" />

          {/* Centered luxury faceted diamond compass crest */}
          <circle cx="300" cy="42" r="22" fill="none" stroke="#f59e0b" strokeOpacity="0.22" strokeWidth="1" />
          <circle cx="300" cy="42" r="15" fill="#090603" stroke="#fde68a" strokeOpacity="0.55" strokeWidth="1" />
          <polygon
            points="300,29 313,42 300,55 287,42"
            fill="none"
            stroke="url(#hpCrestFacet)"
            strokeWidth="1.35"
          />
          <polygon
            points="300,34 308,42 300,50 292,42"
            fill="url(#hpCrestFacet)"
            opacity="0.88"
          />
        </svg>
      </div>
    </div>
  );
}

export default function HomepageDesign({
  data,
  onAddTrade,
  onOpenSettings,
  onOpenProfile,
  onChangeAvatar,
  onOpenTradeCount,
  onOpenStartingCapital,
  onOpenTarget,
  onOpenBalance,
  onAnnouncementClick,
  active = true,
}: HomepageDesignProps) {
  const [pageVisible, setPageVisible] = useState(
    typeof document === "undefined" ? true : !document.hidden,
  );
  const [pressedControl, setPressedControl] = useState<string | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [coinsImgFailed, setCoinsImgFailed] = useState(false);
  const [mapImgFailed, setMapImgFailed] = useState(false);
  const mapDecodeStatus = useDecodedAsset(WORLD_MAP_SRC);
  const coinsDecodeStatus = useDecodedAsset(BALANCE_COINS_SRC);
  const effectiveMapStatus: DecodedAssetStatus = mapImgFailed ? "error" : mapDecodeStatus;
  const effectiveCoinsStatus: DecodedAssetStatus = coinsImgFailed ? "error" : coinsDecodeStatus;

  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    window.addEventListener("pageshow", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
      window.removeEventListener("pageshow", onVisibility);
      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
    };
  }, []);

  const triggerPress = (id: string) => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    setPressedControl(id);
  };

  const releasePress = (immediate = false) => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    if (immediate) {
      setPressedControl(null);
      return;
    }
    pressTimerRef.current = window.setTimeout(() => {
      setPressedControl(null);
    }, 110);
  };

  useEffect(() => setAvatarFailed(false), [data.avatarUrl]);

  const currency = data.currency || "USD";
  const balanceText = useMemo(() => formatMoney(data.balance, currency), [data.balance, currency]);
  const targetText = useMemo(() => formatMoney(data.target, currency), [data.target, currency]);
  const capitalText = useMemo(
    () => formatMoney(data.startingCapital, currency),
    [data.startingCapital, currency],
  );
  const safeMaxTrades = Math.max(0, Number.isFinite(data.maxTrades) ? data.maxTrades : 0);
  const safeTradeCount = Math.max(0, Number.isFinite(data.tradeCount) ? data.tradeCount : 0);
  const remainingTrades = Math.max(0, safeMaxTrades - safeTradeCount);
  const progress =
    data.target > 0 ? Math.min(100, Math.max(0, (data.balance / data.target) * 100)) : 0;
  const motionEnabled = pageVisible && active;
  const announcementText = data.announcement || "ابدأ رحلة جديدة (سوف يتم تجديد 150 محطة تداول)";
  const monogramLetter = useMemo(() => {
    const src = (data.username || data.displayName || "S").trim();
    return src ? src.charAt(0).toUpperCase() : "S";
  }, [data.username, data.displayName]);

  return (
    <main
      className="hp-design"
      dir="rtl"
      data-motion={motionEnabled ? "running" : "paused"}
      aria-label="الصفحة الرئيسية"
    >
      <BackgroundSilkSwirls />

      <header className="hp-hero">
        <StationsHeroWorldMap
          status={effectiveMapStatus}
          active={motionEnabled}
          onError={() => {
            decodedAssetStatus.set(WORLD_MAP_SRC, "error");
            setMapImgFailed(true);
          }}
        />
        <button
          type="button"
          className={`hp-settings-button${pressedControl === "settings" ? " is-pressed" : ""}`}
          onTouchStart={() => triggerPress("settings")}
          onTouchEnd={() => releasePress(false)}
          onTouchCancel={() => releasePress(true)}
          onPointerDown={() => triggerPress("settings")}
          onPointerUp={() => releasePress(false)}
          onPointerCancel={() => releasePress(true)}
          onClick={() => {
            releasePress(true);
            onOpenSettings?.();
          }}
          aria-label="الإعدادات"
        >
          <Icon name="settings" size={26} />
        </button>

        <div className={`hp-profile${pressedControl === "profile" ? " is-pressed" : ""}`}>
          <button
            type="button"
            className="hp-profile-main"
            onTouchStart={() => triggerPress("profile")}
            onTouchEnd={() => releasePress(false)}
            onTouchCancel={() => releasePress(true)}
            onPointerDown={() => triggerPress("profile")}
            onPointerUp={() => releasePress(false)}
            onPointerCancel={() => releasePress(true)}
            onClick={() => {
              releasePress(true);
              onOpenProfile?.();
            }}
            aria-label="الملف الشخصي"
          >
            <span className="hp-profile-name">
              <span className="hp-profile-caption">{data.username || "الحساب الشخصي"}</span>
              <strong>{data.displayName}</strong>
            </span>
            <span className="hp-avatar-wrap">
              <span className="hp-avatar-aura-pulse" aria-hidden="true" />
              <span className="hp-avatar-rim-clip" aria-hidden="true">
                <span className="hp-avatar-rim-spin" />
              </span>
              {data.avatarUrl && !avatarFailed ? (
                <img
                  src={data.avatarUrl}
                  alt={data.displayName || "الصورة الشخصية"}
                  className="hp-avatar-image"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <AvatarMonogramFallback letter={monogramLetter} />
              )}
            </span>
          </button>
          <button
            type="button"
            className={`hp-avatar-camera${pressedControl === "camera" ? " is-pressed" : ""}`}
            onTouchStart={() => triggerPress("camera")}
            onTouchEnd={() => releasePress(false)}
            onTouchCancel={() => releasePress(true)}
            onPointerDown={() => triggerPress("camera")}
            onPointerUp={() => releasePress(false)}
            onPointerCancel={() => releasePress(true)}
            onClick={() => {
              releasePress(true);
              onChangeAvatar?.();
            }}
            aria-label="تغيير الصورة الشخصية"
          >
            <Icon name="camera" size={14} />
          </button>
        </div>
      </header>

      <section className="hp-balance-card" aria-label="الرصيد الحالي">
        <div className="hp-balance-bg" aria-hidden="true">
          {effectiveCoinsStatus !== "error" ? (
            <img
              src={BALANCE_COINS_SRC}
              alt=""
              width={882}
              height={452}
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              draggable={false}
              className="hp-balance-bg-img"
              referrerPolicy="no-referrer"
              onError={() => {
                decodedAssetStatus.set(BALANCE_COINS_SRC, "error");
                setCoinsImgFailed(true);
              }}
            />
          ) : (
            <>
              <BalanceSmokeBackdrop />
              <div className="hp-coins-art">
                <CoinsStackSvg />
              </div>
            </>
          )}
          <span className="hp-balance-scrim" aria-hidden="true" />
        </div>
        <div className="hp-balance-top">
          <div className="hp-balance-copy">
            <div className="hp-section-label">
              <span className="hp-wallet-mini">
                <Icon name="wallet" size={18} />
              </span>
              <span>الرصيد الحالي</span>
            </div>
            <strong
              className={`hp-balance-amount${balanceText.length > 9 ? " hp-balance-amount--compact" : ""}`}
              dir="ltr"
            >
              {balanceText}
            </strong>
          </div>
        </div>

        <div className="hp-progress-block">
          <div className="hp-progress-labels">
            <strong className="hp-progress-percent" dir="ltr">
              {progress.toFixed(2)}% <span>▲</span>
            </strong>
            <span className="hp-goal-label">
              الهدف: <b dir="ltr">{targetText}</b>
            </span>
          </div>
          <div
            className="hp-progress-track"
            role="progressbar"
            aria-label="نسبة تحقيق الهدف"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span className="hp-progress-rail-gleam" aria-hidden="true" />
            <span className="hp-progress-fill" style={{ width: `${progress}%` }}>
              <span className="hp-progress-beam" aria-hidden="true" />
              <span className="hp-progress-tip" aria-hidden="true" />
            </span>
          </div>
          <div className="hp-progress-foot">
            <strong dir="ltr">{targetText}</strong>
            <strong dir="ltr">{capitalText}</strong>
          </div>
        </div>
      </section>

      <section className="hp-metrics" aria-label="ملخص الحساب">
        <MetricCard
          area="trades"
          icon="trend"
          green
          title="عدد الصفقات"
          value={`${safeTradeCount} / ${safeMaxTrades}`}
          subtitle={`متبقي ${remainingTrades}`}
          pressed={pressedControl === "trades"}
          onPressStart={() => triggerPress("trades")}
          onPressEnd={() => releasePress(false)}
          onClick={onOpenTradeCount}
        />
        <MetricCard
          area="capital"
          icon="wallet"
          title="رأس المال الابتدائي"
          value={capitalText}
          subtitle="نقطة الانطلاق"
          pressed={pressedControl === "capital"}
          onPressStart={() => triggerPress("capital")}
          onPressEnd={() => releasePress(false)}
          onClick={onOpenStartingCapital}
        />
        <MetricCard
          area="target"
          icon="flag"
          green
          title="الهدف النهائي"
          value={targetText}
          subtitle="خطة النهاية"
          pressed={pressedControl === "target"}
          onPressStart={() => triggerPress("target")}
          onPressEnd={() => releasePress(false)}
          onClick={onOpenTarget}
        />
        <MetricCard
          area="current"
          icon="layers"
          title="الرصيد الحالي"
          value={balanceText}
          subtitle={data.balanceSubtitle || "رصيد الحساب"}
          pressed={pressedControl === "current"}
          onPressStart={() => triggerPress("current")}
          onPressEnd={() => releasePress(false)}
          onClick={onOpenBalance}
        />
      </section>

      <button
        type="button"
        className={`hp-add-trade${pressedControl === "add" ? " is-pressed" : ""}`}
        onTouchStart={() => triggerPress("add")}
        onTouchEnd={() => releasePress(false)}
        onTouchCancel={() => releasePress(true)}
        onPointerDown={() => triggerPress("add")}
        onPointerUp={() => releasePress(false)}
        onPointerCancel={() => releasePress(true)}
        onClick={() => {
          releasePress(true);
          onAddTrade();
        }}
      >
        <span className="hp-add-arrow">
          <Icon name="chevron" size={20} />
        </span>
        <strong>{data.addTradeLabel || "إضافة صفقة جديدة"}</strong>
        <span className="hp-add-icon">
          <Icon name="plus" size={28} />
        </span>
      </button>

      {onAnnouncementClick ? (
        <button
          type="button"
          className={`hp-announcement${pressedControl === "announcement" ? " is-pressed" : ""}`}
          onTouchStart={() => triggerPress("announcement")}
          onTouchEnd={() => releasePress(false)}
          onTouchCancel={() => releasePress(true)}
          onPointerDown={() => triggerPress("announcement")}
          onPointerUp={() => releasePress(false)}
          onPointerCancel={() => releasePress(true)}
          onClick={() => {
            releasePress(true);
            onAnnouncementClick();
          }}
        >
          <span className="hp-announcement-icon">
            <Icon name="rocket" size={20} />
          </span>
          <span className="hp-announcement-text">{announcementText}</span>
        </button>
      ) : (
        <div className="hp-announcement">
          <span className="hp-announcement-icon">
            <Icon name="rocket" size={20} />
          </span>
          <span className="hp-announcement-text">{announcementText}</span>
        </div>
      )}

      <GoldWaves />
    </main>
  );
}

export interface SalimChallengeState {
  id?: string;
  userName?: string;
  initialCapitalCents: number;
  currentBalanceCents: number;
  targetBalanceCents: number;
  tradeCount: number;
  challengeStarted?: boolean;
}

export interface SalimUserState {
  id: number;
  username?: string;
  displayName?: string;
  role?: string;
  avatarUrl?: string | null;
  isGuest?: boolean;
  isRestrictedAdmin?: boolean;
}

export interface SalimTradeItem {
  id?: string;
  type?: string;
  [key: string]: any;
}

export interface SalimDashboardViewProps {
  challenge: SalimChallengeState;
  currentUser: SalimUserState | null;
  trades: SalimTradeItem[];
  notificationMessage?: string | null;
  isMainOwner?: boolean;
  onOpenSettings?: () => void;
  onOpenAdminPanel?: () => void;
  onOpenPrivateChat?: () => void;
  onOpenAddTrade?: () => void;
  onStartChallengeClick?: () => void;
  onNewChallengeClick?: () => void;
  onAvatarUpdated?: (url: string) => void;
  onNavigate?: (tab: string) => void;
  resolveMediaSync?: (url?: string | null) => string | null;
  resolveMediaAsync?: (url?: string | null) => Promise<string | null>;
  uploadAvatarFn?: (userId: number, file: File) => Promise<string>;
}

/**
 * Adapter bridging the existing Salim Trading Challenge Tracker state & callbacks
 * to HomepageDesign without altering Firebase, Express, or trade calculations.
 */
export function SalimDashboardView({
  challenge,
  currentUser,
  trades,
  notificationMessage,
  isMainOwner = false,
  onOpenSettings,
  onOpenAdminPanel,
  onOpenPrivateChat,
  onOpenAddTrade,
  onStartChallengeClick,
  onNewChallengeClick,
  onAvatarUpdated,
  onNavigate,
  resolveMediaSync,
  resolveMediaAsync,
  uploadAvatarFn,
}: SalimDashboardViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);

  const rawAvatar = currentUser?.avatarUrl || null;
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState<string | undefined>(() => {
    if (!rawAvatar) return undefined;
    const sync = resolveMediaSync ? resolveMediaSync(rawAvatar) : rawAvatar;
    return sync || undefined;
  });

  useEffect(() => {
    let alive = true;
    if (!rawAvatar) {
      setResolvedAvatarUrl(undefined);
      return;
    }
    const sync = resolveMediaSync ? resolveMediaSync(rawAvatar) : rawAvatar;
    if (sync) {
      setResolvedAvatarUrl(sync);
      return;
    }
    if (resolveMediaAsync) {
      resolveMediaAsync(rawAvatar)
        .then((url) => {
          if (alive) setResolvedAvatarUrl(url || undefined);
        })
        .catch(() => {
          if (alive) setResolvedAvatarUrl(undefined);
        });
    } else {
      setResolvedAvatarUrl(rawAvatar);
    }
    return () => {
      alive = false;
    };
  }, [rawAvatar, resolveMediaSync, resolveMediaAsync]);

  const isGuest = Boolean(
    currentUser?.isGuest ||
      currentUser?.role === "guest" ||
      (currentUser?.id && currentUser.id > 9e6),
  );
  const isOwner = Boolean(currentUser?.role === "owner" || currentUser?.id === 1);

  const winTradeCount = useMemo(() => {
    if (Array.isArray(trades)) {
      return trades.filter((t) => t?.type === "WIN").length;
    }
    return Number(challenge?.tradeCount) || 0;
  }, [trades, challenge?.tradeCount]);

  const maxTrades = 150;
  const balance = (Number(challenge?.currentBalanceCents) || 0) / 100;
  const target = (Number(challenge?.targetBalanceCents) || 0) / 100;
  const startingCapital = (Number(challenge?.initialCapitalCents) || 0) / 100;
  const nextTradeNumber = (Number(challenge?.tradeCount) || winTradeCount) + 1;
  const targetReached =
    Number(challenge?.targetBalanceCents || 0) > 0 &&
    Number(challenge?.currentBalanceCents || 0) >= Number(challenge?.targetBalanceCents || 0);

  const addTradeLabel = useMemo(() => {
    if (!challenge?.challengeStarted) {
      return `بدء الرحلة برأس مال ${formatMoney(startingCapital, "USD")}`;
    }
    if (winTradeCount >= maxTrades) {
      return "🎉 تم إكمال جميع محطات الرحلة الـ 150 بنجاح!";
    }
    return `إضافة صفقة جديدة (الصفقة #${nextTradeNumber})`;
  }, [challenge?.challengeStarted, startingCapital, winTradeCount, nextTradeNumber]);

  const announcement = useMemo(() => {
    if (notificationMessage) return notificationMessage;
    if (!challenge?.challengeStarted) {
      return "الرحلة غير مفعلة حالياً. اضغط على الزر أعلاه لبدء رحلة الـ 150 صفقة!";
    }
    if (winTradeCount >= maxTrades) {
      return "ابدأ رحلة جديدة (سوف يتم تجديد 150 محطة تداول)";
    }
    if (targetReached) {
      return "🎯 تم الوصول إلى الهدف النهائي بنجاح! يمكنك الاستمرار حتى المحطة الـ150.";
    }
    return "ابدأ رحلة جديدة (سوف يتم تجديد 150 محطة تداول)";
  }, [notificationMessage, challenge?.challengeStarted, winTradeCount, targetReached]);

  const balanceSubtitle =
    Number(challenge?.tradeCount || 0) === 0 ? "قبل البدء" : "رصيد الحساب";

  const homepageData: HomepageDesignData = useMemo(
    () => ({
      displayName: challenge?.userName || currentUser?.displayName || "المتداول",
      username: currentUser?.username || (isOwner ? "Salim • القائد" : "الحساب الشخصي"),
      avatarUrl: resolvedAvatarUrl || "/app-icon.png",
      balance,
      target,
      startingCapital,
      tradeCount: winTradeCount,
      maxTrades,
      balanceSubtitle,
      addTradeLabel,
      announcement,
      currency: "USD",
    }),
    [
      challenge?.userName,
      currentUser?.displayName,
      currentUser?.username,
      isOwner,
      resolvedAvatarUrl,
      balance,
      target,
      startingCapital,
      winTradeCount,
      balanceSubtitle,
      addTradeLabel,
      announcement,
    ],
  );

  const handleAvatarFileChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file || !currentUser || !uploadAvatarFn || isGuest) return;
    try {
      const uploadedUrl = await uploadAvatarFn(currentUser.id, file);
      if (uploadedUrl) {
        onAvatarUpdated?.(uploadedUrl);
      }
    } catch {}
  };

  const handleAddTrade = () => {
    if (isGuest) return;
    if (!challenge?.challengeStarted) {
      onStartChallengeClick?.();
      return;
    }
    if (winTradeCount >= maxTrades) {
      onNewChallengeClick?.();
      return;
    }
    onOpenAddTrade?.();
  };

  const goToTab = (tab: string) => {
    setQuickMenuOpen(false);
    if (isGuest) return;
    onNavigate?.(tab);
  };

  return (
    <>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleAvatarFileChange}
        accept="image/*"
        className="hidden"
      />

      <HomepageDesign
        data={homepageData}
        onAddTrade={handleAddTrade}
        onOpenSettings={() => onOpenSettings?.()}
        onOpenProfile={() => {
          if (!isGuest) setQuickMenuOpen(true);
        }}
        onChangeAvatar={() => {
          if (!isGuest) fileInputRef.current?.click();
        }}
        onOpenTradeCount={() => goToTab("history")}
        onOpenStartingCapital={() => {
          if (isGuest) return;
          if (challenge?.challengeStarted) {
            onNewChallengeClick?.();
          } else {
            onOpenSettings?.();
          }
        }}
        onOpenTarget={() => goToTab("roadmap")}
        onOpenBalance={() => goToTab("roadmap")}
        onAnnouncementClick={
          !isGuest && challenge?.challengeStarted && onNewChallengeClick
            ? () => onNewChallengeClick()
            : !isGuest && !challenge?.challengeStarted && onStartChallengeClick
              ? () => onStartChallengeClick()
              : undefined
        }
        active={!isGuest && !quickMenuOpen}
      />

      {quickMenuOpen && !isGuest && (
        <div
          className="hp-quick-menu-backdrop"
          onClick={() => setQuickMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="التنقل السريع"
        >
          <div className="hp-quick-menu-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="hp-quick-menu-header">
              <div>
                <div className="hp-quick-menu-title">{homepageData.displayName}</div>
                <div className="hp-quick-menu-sub">
                  @{currentUser?.username || "user"} {isOwner ? "• 👑 القائد" : ""}
                </div>
              </div>
              <button
                type="button"
                className="hp-quick-menu-close"
                onClick={() => setQuickMenuOpen(false)}
                aria-label="إغلاق"
              >
                ✕
              </button>
            </div>

            <div className="hp-quick-menu-grid">
              <button
                type="button"
                className="hp-quick-menu-btn"
                onClick={() => goToTab("channels")}
              >
                القنوات
              </button>
              <button
                type="button"
                className="hp-quick-menu-btn"
                onClick={() => goToTab("roadmap")}
              >
                المحطات
              </button>
              <button
                type="button"
                className="hp-quick-menu-btn"
                onClick={() => goToTab("history")}
              >
                سجل الصفقات
              </button>
              <button
                type="button"
                className="hp-quick-menu-btn"
                onClick={() => {
                  setQuickMenuOpen(false);
                  onOpenPrivateChat?.();
                }}
              >
                محادثة خاصة
              </button>
              <button
                type="button"
                className="hp-quick-menu-btn"
                onClick={() => {
                  setQuickMenuOpen(false);
                  onOpenSettings?.();
                }}
              >
                الإعدادات
              </button>
              <button
                type="button"
                className="hp-quick-menu-btn"
                onClick={() => {
                  setQuickMenuOpen(false);
                  fileInputRef.current?.click();
                }}
              >
                تغيير الصورة الشخصية
              </button>
              {isOwner && onOpenAdminPanel && (
                <button
                  type="button"
                  className="hp-quick-menu-btn"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    onOpenAdminPanel();
                  }}
                >
                  لوحة التحكم
                </button>
              )}
              {isMainOwner && (
                <button
                  type="button"
                  className="hp-quick-menu-btn"
                  onClick={() => goToTab("ai_assistant")}
                >
                  المساعد الذكي
                </button>
              )}
              {challenge?.challengeStarted && onNewChallengeClick && (
                <button
                  type="button"
                  className="hp-quick-menu-btn hp-quick-menu-btn--accent"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    onNewChallengeClick();
                  }}
                >
                  ابدأ رحلة جديدة (سوف يتم تجديد 150 محطة تداول)
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

if (typeof window !== "undefined") {
  (window as any).SalimHomepageDesign = HomepageDesign;
  (window as any).SalimDashboardView = SalimDashboardView;
  try {
    window.dispatchEvent(new CustomEvent("salim_homepage_ready"));
  } catch {}
}
