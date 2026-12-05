import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  memo,
} from './samiReactShim.ts';

export type StationStatus = 'completed' | 'failed' | 'pending';

export interface StationItem {
  id: string | number;
  milestoneNumber?: number;
  balance?: string | number | null;
  profit?: string | number | null;
  balanceCents?: number | null;
  profitCents?: number | null;
  status?: StationStatus;
  raw?: any;
}

export interface RawMilestone {
  id: string;
  challengeId?: string;
  milestoneNumber: number;
  profitCents: number | null;
  balanceCents: number | null;
  status: 'WIN' | 'LOSS' | 'PENDING' | string;
  tradeId?: string | null;
  timestamp?: number | null;
  attachmentPath?: string | null;
}

export interface StationsScreenProps {
  /** Direct props mode */
  total?: number;
  completed?: number;
  failed?: number;
  remaining?: number;
  stations?: StationItem[];
  selectedStationId?: string | number | null;
  onSelectStation?: (id: string | number) => void;
  currencySymbol?: string;

  /** Native Salim Firebase app adapter props */
  milestones?: RawMilestone[];
  trades?: Array<{ id?: string; type?: string; [k: string]: any }>;
  currentUser?: any;
  onSelectMilestone?: (milestone: RawMilestone) => void;
  isGuestLocked?: boolean;
}

type MotionTier = 'full' | 'balanced' | 'basic';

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
  { id: 1, cx: 84, cy: 120, r: 2.9, delay: '0s', dur: '2.4s' },                      // North America West
  { id: 2, cx: 142, cy: 134, r: 3.8, major: true, delay: '-0.6s', dur: '1.8s' },      // New York
  { id: 3, cx: 118, cy: 162, r: 2.5, delay: '-1.3s', dur: '2.9s' },                   // Central America
  { id: 4, cx: 220, cy: 256, r: 3.3, delay: '-0.4s', dur: '2.3s' },                   // Sao Paulo
  { id: 5, cx: 194, cy: 312, r: 2.4, delay: '-1.8s', dur: '3.1s' },                   // Buenos Aires
  { id: 6, cx: 248, cy: 56, r: 2.6, delay: '-1.1s', dur: '2.7s' },                    // Greenland
  { id: 7, cx: 338, cy: 102, r: 4.0, major: true, delay: '-0.2s', dur: '1.75s' },     // London
  { id: 8, cx: 368, cy: 114, r: 3.2, delay: '-1.5s', dur: '2.2s' },                   // Frankfurt
  { id: 9, cx: 336, cy: 134, r: 2.7, delay: '-0.9s', dur: '2.6s' },                   // Madrid
  { id: 10, cx: 396, cy: 132, r: 2.9, delay: '-2.1s', dur: '2.4s' },                  // Istanbul
  { id: 11, cx: 398, cy: 162, r: 3.2, delay: '-0.5s', dur: '2.1s' },                  // Cairo
  { id: 12, cx: 428, cy: 174, r: 4.2, major: true, delay: '-1.0s', dur: '1.7s' },     // Riyadh / Dubai
  { id: 13, cx: 356, cy: 184, r: 2.7, delay: '-2.4s', dur: '2.9s' },                  // West Africa
  { id: 14, cx: 402, cy: 266, r: 3.0, delay: '-0.8s', dur: '2.5s' },                  // Johannesburg
  { id: 15, cx: 486, cy: 178, r: 3.1, delay: '-1.6s', dur: '2.3s' },                  // Mumbai
  { id: 16, cx: 538, cy: 218, r: 3.6, major: true, delay: '-0.3s', dur: '1.9s' },     // Singapore
  { id: 17, cx: 564, cy: 156, r: 3.4, delay: '-1.4s', dur: '2.2s' },                  // Shanghai
  { id: 18, cx: 608, cy: 138, r: 3.8, major: true, delay: '-0.7s', dur: '1.85s' },    // Tokyo
  { id: 19, cx: 492, cy: 98, r: 2.6, delay: '-2.0s', dur: '3.0s' },                   // Eurasia
  { id: 20, cx: 612, cy: 290, r: 3.3, delay: '-1.0s', dur: '2.4s' },                  // Sydney
  { id: 21, cx: 420, cy: 96, r: 2.7, delay: '-1.7s', dur: '2.6s' },                   // Moscow
  { id: 22, cx: 182, cy: 206, r: 2.6, delay: '-2.2s', dur: '2.8s' },                  // Bogota
];

interface MapFlashSpec {
  id: string;
  cx: number;
  cy: number;
  delay: string;
  dur: string;
}

const MAP_FLASHES: readonly MapFlashSpec[] = [
  { id: 'f1', cx: 142, cy: 134, delay: '0s', dur: '3.4s' },
  { id: 'f2', cx: 338, cy: 102, delay: '-1.1s', dur: '3.0s' },
  { id: 'f3', cx: 428, cy: 174, delay: '-2.2s', dur: '2.8s' },
  { id: 'f4', cx: 608, cy: 138, delay: '-0.6s', dur: '3.2s' },
  { id: 'f5', cx: 220, cy: 256, delay: '-1.7s', dur: '3.6s' },
  { id: 'f6', cx: 538, cy: 218, delay: '-2.7s', dur: '3.1s' },
  { id: 'f7', cx: 612, cy: 290, delay: '-0.9s', dur: '3.5s' },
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

/** Curved quadratic Bezier intercontinental paths (720x381 coordinates) */
const MAP_ROUTES: readonly RouteSpec[] = [
  {
    id: 'r-na-eu',
    x0: 142, y0: 134, cx: 240, cy: 48, x2: 338, y2: 102,
    d: 'M 142,134 Q 240,48 338,102',
    durSec: 3.4,
    phase: 0.05,
  },
  {
    id: 'r-eu-me',
    x0: 338, y0: 102, cx: 396, cy: 108, x2: 428, y2: 174,
    d: 'M 338,102 Q 396,108 428,174',
    durSec: 2.9,
    phase: 0.38,
  },
  {
    id: 'r-me-as',
    x0: 428, y0: 174, cx: 522, cy: 112, x2: 608, y2: 138,
    d: 'M 428,174 Q 522,112 608,138',
    durSec: 3.6,
    phase: 0.66,
  },
  {
    id: 'r-sa-af',
    x0: 220, y0: 256, cx: 318, cy: 192, x2: 398, y2: 162,
    d: 'M 220,256 Q 318,192 398,162',
    durSec: 4.0,
    phase: 0.22,
  },
  {
    id: 'r-as-au',
    x0: 564, y0: 156, cx: 616, cy: 218, x2: 612, y2: 290,
    d: 'M 564,156 Q 616,218 612,290',
    durSec: 3.2,
    phase: 0.51,
  },
  {
    id: 'r-me-sg',
    x0: 428, y0: 174, cx: 492, cy: 164, x2: 538, y2: 218,
    d: 'M 428,174 Q 492,164 538,218',
    durSec: 2.7,
    phase: 0.81,
  },
];

interface ParticleSpec {
  id: number;
  left: string;
  top: string;
  size: number;
  dx: string;
  dy: string;
  delay: string;
  dur: string;
}

const HOUSE_PARTICLES: readonly ParticleSpec[] = [
  { id: 1, left: '10%', top: '72%', size: 4, dx: '-10px', dy: '-34px', delay: '0s', dur: '3.4s' },
  { id: 2, left: '22%', top: '28%', size: 3, dx: '-12px', dy: '-26px', delay: '-1.1s', dur: '3.9s' },
  { id: 3, left: '84%', top: '66%', size: 4, dx: '12px', dy: '-32px', delay: '-0.6s', dur: '3.6s' },
  { id: 4, left: '78%', top: '26%', size: 3.5, dx: '10px', dy: '-24px', delay: '-2.2s', dur: '4.2s' },
  { id: 5, left: '48%', top: '88%', size: 3.5, dx: '5px', dy: '-28px', delay: '-1.6s', dur: '3.5s' },
  { id: 6, left: '6%', top: '48%', size: 3, dx: '-8px', dy: '-22px', delay: '-2.7s', dur: '4.4s' },
  { id: 7, left: '92%', top: '44%', size: 3, dx: '9px', dy: '-26px', delay: '-0.3s', dur: '3.8s' },
  { id: 8, left: '36%', top: '16%', size: 3, dx: '-6px', dy: '-20px', delay: '-1.9s', dur: '4.1s' },
];

const FALLBACK_WINDOWS = [0, 1, 2, 3, 4, 5];

function formatCents(
  cents: number | null | undefined,
  symbol: string,
  showSign: boolean
): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '-';
  const isNeg = cents < 0;
  const isPos = cents > 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, '0');
  const numStr = `${whole.toLocaleString('en-US')}.${dec}`;
  if (isNeg) return `-${symbol}${numStr}`;
  if (isPos && showSign) return `+${symbol}${numStr}`;
  return `${symbol}${numStr}`;
}

function formatFallbackMoney(
  val: string | number | null | undefined,
  symbol: string,
  showSign: boolean
): string {
  if (val === null || val === undefined || val === '') return '-';
  const n = Number(val);
  if (!Number.isFinite(n)) return `${symbol}${val}`;
  const isNeg = n < 0;
  const isPos = n > 0;
  const absStr = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (isNeg) return `-${symbol}${absStr}`;
  if (isPos && showSign) return `+${symbol}${absStr}`;
  return `${symbol}${absStr}`;
}

function detectStationsTier(): { tier: MotionTier; reduced: boolean } {
  if (typeof window === 'undefined') return { tier: 'full', reduced: false };
  const reduced = false;

  const w = window as any;
  const docEl = document.documentElement;
  const profile = w.__samiDeviceProfile || {};
  const totalRamMb = Number(profile.totalRamMb) || 0;
  const memGb =
    Number(profile.deviceMemoryGb) ||
    Number((navigator as any).deviceMemory) ||
    (totalRamMb ? totalRamMb / 1024 : 4);
  const cores = Number(profile.cpuCores) || Number(navigator.hardwareConcurrency) || 4;
  const gpuLower = String(profile.gpuRenderer || '').toLowerCase();

  const isUltraOldGpu =
    Boolean(profile.isSoftwareGpu) ||
    gpuLower.indexOf('mali-t') !== -1 ||
    gpuLower.indexOf('mali-4') !== -1 ||
    gpuLower.indexOf('adreno (tm) 3') !== -1 ||
    gpuLower.indexOf('adreno (tm) 4') !== -1 ||
    gpuLower.indexOf('powervr') !== -1;

  const isLowRam =
    Boolean(profile.isLowRam) ||
    (totalRamMb > 0 && totalRamMb <= 2500) ||
    (memGb > 0 && memGb <= 2.2);

  const isMidGpu =
    Boolean(profile.isLegacyMaliOrLowGpu) ||
    gpuLower.indexOf('mali-g52') !== -1 ||
    gpuLower.indexOf('mali-g51') !== -1 ||
    docEl.classList.contains('sami-gpu-safe');

  if (
    isLowRam ||
    isUltraOldGpu ||
    (docEl.classList.contains('sami-legacy-android') && memGb <= 3)
  ) {
    return { tier: 'basic', reduced };
  }
  if (
    isMidGpu ||
    docEl.classList.contains('sami-legacy-android') ||
    memGb < 5.5 ||
    cores < 4
  ) {
    return { tier: 'balanced', reduced };
  }
  return { tier: 'full', reduced };
}

function quadBezierPoint(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  u: number
): { x: number; y: number } {
  const inv = 1 - u;
  return {
    x: inv * inv * x0 + 2 * inv * u * cx + u * u * x2,
    y: inv * inv * y0 + 2 * inv * u * cy + u * u * y2,
  };
}

function StationIcon({
  kind,
}: {
  kind:
    | 'heroPin'
    | 'pin'
    | 'check'
    | 'cross'
    | 'star'
    | 'wallet'
    | 'coins'
    | 'bank'
    | 'calendar';
}) {
  if (kind === 'heroPin') {
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path
          d="M24 31C24 31 13 20.8 13 14.2a11 11 0 1 1 22 0C35 20.8 24 31 24 31Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="14" r="3.8" fill="currentColor" />
        <path
          d="M15.5 29.5 8 36.5 19.5 40 28.5 36.5 40 40 32.5 29.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'pin') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 21s-6.5-6.1-6.5-10.8a6.5 6.5 0 1 1 13 0C18.5 14.9 12 21 12 21Z"
          fill="currentColor"
          opacity="0.92"
        />
        <circle cx="12" cy="10.2" r="2.3" fill="#0d0905" />
      </svg>
    );
  }
  if (kind === 'check') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="m5.5 12.2 4.2 4.3L18.8 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'cross') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="m7 7 10 10M17 7 7 17"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === 'wallet') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect
          x="2.5"
          y="5.5"
          width="19"
          height="13"
          rx="2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path d="M15 10h6.5v4H15a2 2 0 0 1 0-4Z" fill="currentColor" opacity="0.9" />
      </svg>
    );
  }
  if (kind === 'coins') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <ellipse cx="9.5" cy="7.5" rx="5.5" ry="2.4" fill="currentColor" />
        <path
          d="M4 7.5v4c0 1.4 2.5 2.4 5.5 2.4s5.5-1 5.5-2.4v-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <ellipse cx="14.5" cy="14" rx="5" ry="2.2" fill="currentColor" opacity="0.9" />
        <path
          d="M9.5 14v3.2c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2V14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
      </svg>
    );
  }
  if (kind === 'bank') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 9.5 12 4l9 5.5H3Z" fill="currentColor" />
        <path
          d="M5.5 11v6.2M9.8 11v6.2M14.2 11v6.2M18.5 11v6.2M3 19.2h18"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === 'calendar') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="16" rx="3.2" fill="currentColor" opacity="0.92" />
        <path d="M3 9.2h18" stroke="#190e26" strokeWidth="1.8" />
        <path
          d="M8 2.5v3.2M16 2.5v3.2"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect x="6.5" y="11.5" width="2.5" height="2.2" rx="0.5" fill="#190e26" />
        <rect x="10.7" y="11.5" width="2.5" height="2.2" rx="0.5" fill="#190e26" />
        <rect x="15" y="11.5" width="2.5" height="2.2" rx="0.5" fill="#190e26" />
        <rect x="6.5" y="15.2" width="2.5" height="2.2" rx="0.5" fill="#190e26" />
        <rect x="10.7" y="15.2" width="2.5" height="2.2" rx="0.5" fill="#190e26" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m12 2.5 2.9 6 6.6 1-4.8 4.7 1.1 6.7-5.8-3.2-5.8 3.2 1.1-6.7-4.8-4.7 6.6-1Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Hero Graphic Showcase:
 * Combines the real-continent World Map (with twinkling hubs, flashes, curved Bezier routes,
 * RAF-driven moving light pulses + arrival destination bursts, and sweeping light band)
 * AND the 3D Golden House (with smooth float, glowing window panes, roof/wall reflections,
 * perimeter edge light pulse, floating dust particles, and dual-layer rotating golden elliptical ring).
 */
const HeroMotionStage = memo(function HeroMotionStage({
  tier,
  motionEnabled,
}: {
  tier: MotionTier;
  motionEnabled: boolean;
}) {
  const [mapFailed, setMapFailed] = useState(false);
  const [houseFailed, setHouseFailed] = useState(false);

  // Direct DOM refs updated smoothly in RAF (zero React re-renders!)
  const mapHeadRefs = useRef<Array<SVGCircleElement | null>>([]);
  const mapTailRefs = useRef<Array<SVGCircleElement | null>>([]);
  const mapArrivalRingRefs = useRef<Array<SVGCircleElement | null>>([]);
  const mapArrivalCoreRefs = useRef<Array<SVGCircleElement | null>>([]);

  const backOrbAuraRef = useRef<SVGCircleElement | null>(null);
  const backOrbCoreRef = useRef<SVGCircleElement | null>(null);
  const frontOrbAuraRef = useRef<SVGCircleElement | null>(null);
  const frontOrbCoreRef = useRef<SVGCircleElement | null>(null);
  const frontOrbTailRef = useRef<SVGCircleElement | null>(null);
  const backOrbTailRef = useRef<SVGCircleElement | null>(null);

  const activeNodes = tier === 'basic' ? MAP_NODES.slice(0, 14) : MAP_NODES;
  const activeFlashes = tier === 'basic' ? MAP_FLASHES.slice(0, 4) : MAP_FLASHES;
  const activeRoutes = tier === 'basic' ? MAP_ROUTES.slice(0, 4) : MAP_ROUTES;
  const activeParticles = tier === 'basic' ? HOUSE_PARTICLES.slice(0, 5) : HOUSE_PARTICLES;

  useEffect(() => {
    if (!motionEnabled || typeof requestAnimationFrame !== 'function') return;

    let rafId = 0;
    let startMs = 0;

    const step = (now: number) => {
      if (!startMs) startMs = now;
      const tSec = (now - startMs) / 1000;

      // 1. Update traveling light pulses + arrival destination flashes along curved map routes
      for (let i = 0; i < activeRoutes.length; i++) {
        const route = activeRoutes[i];
        const progress = ((tSec / route.durSec) + route.phase) % 1;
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
            u
          );
          const uTail = Math.max(0, u - 0.08);
          const ptTail = quadBezierPoint(
            route.x0,
            route.y0,
            route.cx,
            route.cy,
            route.x2,
            route.y2,
            uTail
          );
          const fadeInOut =
            u < 0.08 ? u / 0.08 : u > 0.9 ? Math.max(0.25, (1 - u) / 0.1) : 1;

          if (headEl) {
            headEl.setAttribute('cx', pt.x.toFixed(1));
            headEl.setAttribute('cy', pt.y.toFixed(1));
            headEl.setAttribute('opacity', fadeInOut.toFixed(2));
          }
          if (tailEl) {
            tailEl.setAttribute('cx', ptTail.x.toFixed(1));
            tailEl.setAttribute('cy', ptTail.y.toFixed(1));
            tailEl.setAttribute('opacity', (fadeInOut * 0.65).toFixed(2));
          }
          if (arrRingEl) arrRingEl.setAttribute('opacity', '0');
          if (arrCoreEl) arrCoreEl.setAttribute('opacity', '0');
        } else {
          const f = (progress - 0.84) / 0.16;
          if (headEl) headEl.setAttribute('opacity', '0');
          if (tailEl) tailEl.setAttribute('opacity', '0');
          if (arrRingEl) {
            arrRingEl.setAttribute('r', (4.5 + f * 16).toFixed(1));
            arrRingEl.setAttribute('opacity', Math.max(0, 1 - f).toFixed(2));
          }
          if (arrCoreEl) {
            arrCoreEl.setAttribute('r', (4.8 * (1 - f * 0.5)).toFixed(1));
            arrCoreEl.setAttribute('opacity', Math.max(0, (1 - f) * 0.95).toFixed(2));
          }
        }
      }

      // 2. Update 3D elliptical golden comet + aura revolving around the house (back vs front z-layer)
      const angle = (tSec * 1.48) % (Math.PI * 2);
      const tailAngle = angle - 0.22;
      const ox = 110 + 96 * Math.cos(angle);
      const oy = 44 + 24 * Math.sin(angle);
      const tx = 110 + 96 * Math.cos(tailAngle);
      const ty = 44 + 24 * Math.sin(tailAngle);

      const isFront = Math.sin(angle) >= 0;
      const isTailFront = Math.sin(tailAngle) >= 0;

      if (backOrbAuraRef.current && backOrbCoreRef.current) {
        if (!isFront) {
          backOrbAuraRef.current.setAttribute('cx', ox.toFixed(1));
          backOrbAuraRef.current.setAttribute('cy', oy.toFixed(1));
          backOrbAuraRef.current.setAttribute('opacity', '0.78');
          backOrbCoreRef.current.setAttribute('cx', ox.toFixed(1));
          backOrbCoreRef.current.setAttribute('cy', oy.toFixed(1));
          backOrbCoreRef.current.setAttribute('opacity', '0.9');
        } else {
          backOrbAuraRef.current.setAttribute('opacity', '0');
          backOrbCoreRef.current.setAttribute('opacity', '0');
        }
      }

      if (frontOrbAuraRef.current && frontOrbCoreRef.current) {
        if (isFront) {
          frontOrbAuraRef.current.setAttribute('cx', ox.toFixed(1));
          frontOrbAuraRef.current.setAttribute('cy', oy.toFixed(1));
          frontOrbAuraRef.current.setAttribute('opacity', '1');
          frontOrbCoreRef.current.setAttribute('cx', ox.toFixed(1));
          frontOrbCoreRef.current.setAttribute('cy', oy.toFixed(1));
          frontOrbCoreRef.current.setAttribute('opacity', '1');
        } else {
          frontOrbAuraRef.current.setAttribute('opacity', '0');
          frontOrbCoreRef.current.setAttribute('opacity', '0');
        }
      }

      if (frontOrbTailRef.current && backOrbTailRef.current) {
        if (isTailFront) {
          frontOrbTailRef.current.setAttribute('cx', tx.toFixed(1));
          frontOrbTailRef.current.setAttribute('cy', ty.toFixed(1));
          frontOrbTailRef.current.setAttribute('opacity', '0.72');
          backOrbTailRef.current.setAttribute('opacity', '0');
        } else {
          backOrbTailRef.current.setAttribute('cx', tx.toFixed(1));
          backOrbTailRef.current.setAttribute('cy', ty.toFixed(1));
          backOrbTailRef.current.setAttribute('opacity', '0.52');
          frontOrbTailRef.current.setAttribute('opacity', '0');
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [motionEnabled, activeRoutes]);

  const ellipsePath = 'M 14,44 A 96,24 0 1,0 206,44 A 96,24 0 1,0 14,44';

  return (
    <>
      {/* World Map Background + Real-Continent SVG Interactive Network */}
      <div className="ss-world-wrap" aria-hidden="true">
        <div className="ss-world-stage">
          {!mapFailed ? (
            <img
              className="ss-world-img"
              src="/assets/stations-world-map.png"
              alt=""
              width={720}
              height={381}
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onError={() => setMapFailed(true)}
            />
          ) : (
            <div className="ss-world-fallback" />
          )}

          <svg
            className="ss-world-svg"
            viewBox="0 0 720 381"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <linearGradient id="ssHeroRouteGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ffae1f" stopOpacity="0.12" />
                <stop offset="45%" stopColor="#ffd86e" stopOpacity="0.72" />
                <stop offset="65%" stopColor="#fff4c8" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#ffae1f" stopOpacity="0.12" />
              </linearGradient>
              <radialGradient id="ssMapSparkGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                <stop offset="35%" stopColor="#ffe794" stopOpacity="0.96" />
                <stop offset="100%" stopColor="#ff9a14" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Curved glowing connection routes + animated energy flow */}
            {activeRoutes.map((route, i) => (
              <g key={route.id}>
                <path
                  d={route.d}
                  fill="none"
                  stroke="url(#ssHeroRouteGrad)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className="ss-hero-route-path"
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
                  className="ss-hero-route-flow"
                  style={{
                    animationDelay: `${(-i * 0.9).toFixed(1)}s`,
                    WebkitAnimationDelay: `${(-i * 0.9).toFixed(1)}s`,
                  }}
                />
                {/* Moving glowing point + trailing tail + destination arrival flash */}
                <circle
                  ref={(el) => {
                    mapTailRefs.current[i] = el;
                  }}
                  cx={route.x0}
                  cy={route.y0}
                  r="4.5"
                  fill="url(#ssMapSparkGrad)"
                  opacity="0"
                />
                <circle
                  ref={(el) => {
                    mapHeadRefs.current[i] = el;
                  }}
                  cx={route.x0}
                  cy={route.y0}
                  r="7.8"
                  fill="url(#ssMapSparkGrad)"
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

            {/* Staggered golden flashes on continents */}
            {activeFlashes.map((flash) => (
              <g
                key={flash.id}
                className="ss-map-flash"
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
                <circle cx={flash.cx} cy={flash.cy} r="5.5" fill="url(#ssMapSparkGrad)" />
              </g>
            ))}

            {/* Continent city dots blinking at varied intensities & timings */}
            {activeNodes.map((node) => (
              <g
                key={node.id}
                className={node.major ? 'ss-map-node ss-map-node--major' : 'ss-map-node'}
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
                  fill={node.major ? '#ffffff' : '#ffefad'}
                />
              </g>
            ))}
          </svg>
        </div>
      </div>

      {/* Right Heading */}
      <div className="ss-heading">
        <div className="ss-title">
          <h1>خريطة المحطات</h1>
          <span className="ss-title-pin">
            <StationIcon kind="heroPin" />
          </span>
        </div>
        <p>جدول المحطات التفاعلي (150 محطة تداول)</p>
      </div>

      {/* Left 3D House + Independent Glowing Windows, Edge Pulse, Reflections, Particles & Rotating Ring */}
      <div className="ss-art" aria-hidden="true">
        <div className="ss-house-aura" />

        {/* Back layer of rotated golden elliptical ring (behind house) */}
        <svg className="ss-orbit-svg ss-orbit-svg--back" viewBox="0 0 220 88">
          <defs>
            <clipPath id="ssOrbitClipBack">
              <rect x="0" y="0" width="220" height="44" />
            </clipPath>
            <radialGradient id="ssOrbitOrbBackGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="35%" stopColor="#ffe58f" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#ff9d0d" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g clipPath="url(#ssOrbitClipBack)">
            <path
              d={ellipsePath}
              fill="none"
              stroke="#ffbe33"
              strokeOpacity="0.52"
              strokeWidth="5"
              className="ss-orbit-halo"
            />
            <path
              d={ellipsePath}
              fill="none"
              stroke="#ffe07c"
              strokeOpacity="0.86"
              strokeWidth="2.0"
            />
            <path
              d={ellipsePath}
              fill="none"
              stroke="#fffbe4"
              strokeWidth="3.0"
              strokeLinecap="round"
              pathLength={1000}
              strokeDasharray="240 260 150 350"
              className="ss-orbit-beam-trace"
            />
            <circle
              ref={backOrbTailRef}
              cx="110"
              cy="20"
              r="5.5"
              fill="url(#ssOrbitOrbBackGrad)"
              opacity="0"
            />
            <circle
              ref={backOrbAuraRef}
              cx="110"
              cy="20"
              r="9.5"
              fill="url(#ssOrbitOrbBackGrad)"
              opacity="0"
            />
            <circle ref={backOrbCoreRef} cx="110" cy="20" r="3" fill="#fffce8" opacity="0" />
          </g>
        </svg>

        {/* Secondary tilted delicate inner orbital ring */}
        <svg className="ss-orbit-svg ss-orbit-svg--inner" viewBox="0 0 220 88">
          <path
            d={ellipsePath}
            fill="none"
            stroke="#ffd468"
            strokeOpacity="0.55"
            strokeWidth="1.4"
            strokeLinecap="round"
            pathLength={1000}
            strokeDasharray="150 350 110 390"
            className="ss-orbit-beam-trace-rev"
          />
        </svg>

        {/* Floating Golden Dust Particles around the House */}
        <div className="ss-house-particles">
          {activeParticles.map((p) => (
            <i
              key={p.id}
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDelay: p.delay,
                WebkitAnimationDelay: p.delay,
                animationDuration: p.dur,
                WebkitAnimationDuration: p.dur,
              }}
            />
          ))}
        </div>

        {/* Floating 3D House + Independent Window, Roof Sheen & Edge Pulse Overlays */}
        <div className="ss-house-float">
          {!houseFailed ? (
            <div className="ss-house-stage">
              <img
                className="ss-house-img"
                src="/assets/stations-house-3d.png"
                alt="مركز محطات التداول الذهبي"
                width={420}
                height={412}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                onError={() => setHouseFailed(true)}
              />

              {/* Independent SVG FX layer: Window pulsing, roof reflection, edge light pulse */}
              <svg
                className="ss-house-fx-svg"
                viewBox="0 0 420 412"
                preserveAspectRatio="xMidYMid meet"
              >
                <defs>
                  <clipPath id="ssHouseBodyClip">
                    <path d="M 28,162 L 182,116 L 392,162 L 376,200 L 376,282 L 220,348 L 44,282 L 44,198 Z" />
                  </clipPath>
                  <linearGradient id="ssRoofSheenGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#fff8d6" stopOpacity="0" />
                    <stop offset="42%" stopColor="#ffe588" stopOpacity="0.18" />
                    <stop offset="50%" stopColor="#ffffff" stopOpacity="0.55" />
                    <stop offset="58%" stopColor="#ffe588" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#fff8d6" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="ssHouseEdgeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#ffb729" stopOpacity="0" />
                    <stop offset="40%" stopColor="#ffe99b" stopOpacity="0.95" />
                    <stop offset="60%" stopColor="#ffffff" stopOpacity="1" />
                    <stop offset="100%" stopColor="#ffb729" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Animated Golden Reflections sweeping cleanly across roof & walls */}
                <g clipPath="url(#ssHouseBodyClip)">
                  <rect
                    x="-160"
                    y="100"
                    width="150"
                    height="260"
                    fill="url(#ssRoofSheenGrad)"
                    transform="skewX(-22)"
                    className="ss-house-roof-sheen"
                  />
                </g>

                {/* Independent lit window panes pulsing organically at staggered timings */}
                <polygon
                  points="66,210 92,221 92,284 66,272"
                  fill="#fff2a6"
                  className="ss-win-pane ss-win-1"
                />
                <polygon
                  points="106,227 140,242 140,306 106,291"
                  fill="#ffe885"
                  className="ss-win-pane ss-win-2"
                />
                <polygon
                  points="166,249 202,264 202,329 166,314"
                  fill="#fff4b5"
                  className="ss-win-pane ss-win-3"
                />
                <polygon
                  points="246,264 294,247 294,311 246,329"
                  fill="#ffea8f"
                  className="ss-win-pane ss-win-4"
                />
                <polygon
                  points="314,239 354,224 354,286 314,301"
                  fill="#fff4b5"
                  className="ss-win-pane ss-win-5"
                />

                {/* Light pulse continuously tracing the building perimeter edges */}
                <path
                  d="M 28,162 L 182,116 L 392,162 L 376,196 L 376,282 L 220,348 L 44,282 L 44,196 Z"
                  fill="none"
                  stroke="url(#ssHouseEdgeGrad)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1000}
                  strokeDasharray="165 835"
                  className="ss-house-edge-pulse"
                />
              </svg>
            </div>
          ) : (
            <div className="ss-house-fallback">
              <div className="ss-pin-fallback">
                <i />
              </div>
              <div className="ss-roof-fallback" />
              <div className="ss-wall-fallback">
                {FALLBACK_WINDOWS.map((w) => (
                  <i key={w} />
                ))}
              </div>
              <div className="ss-base-fallback" />
            </div>
          )}
        </div>

        {/* Front layer of rotated golden elliptical ring (sweeping in front of base pad) */}
        <svg className="ss-orbit-svg ss-orbit-svg--front" viewBox="0 0 220 88">
          <defs>
            <clipPath id="ssOrbitClipFront">
              <rect x="0" y="44" width="220" height="44" />
            </clipPath>
            <radialGradient id="ssOrbitOrbFrontGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="35%" stopColor="#ffe794" stopOpacity="0.98" />
              <stop offset="100%" stopColor="#ff9e0f" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g clipPath="url(#ssOrbitClipFront)">
            <path
              d={ellipsePath}
              fill="none"
              stroke="#ffba24"
              strokeOpacity="0.62"
              strokeWidth="6.5"
              className="ss-orbit-halo"
            />
            <path
              d={ellipsePath}
              fill="none"
              stroke="#ffe694"
              strokeOpacity="0.96"
              strokeWidth="2.3"
            />
            <path
              d={ellipsePath}
              fill="none"
              stroke="#fffdf0"
              strokeWidth="3.4"
              strokeLinecap="round"
              pathLength={1000}
              strokeDasharray="240 260 150 350"
              className="ss-orbit-beam-trace"
            />
            <circle
              ref={frontOrbTailRef}
              cx="110"
              cy="68"
              r="7"
              fill="url(#ssOrbitOrbFrontGrad)"
              opacity="0"
            />
            <circle
              ref={frontOrbAuraRef}
              cx="110"
              cy="68"
              r="12"
              fill="url(#ssOrbitOrbFrontGrad)"
              opacity="0"
            />
            <circle ref={frontOrbCoreRef} cx="110" cy="68" r="3.8" fill="#ffffff" opacity="0" />
          </g>
        </svg>
      </div>
    </>
  );
});

/**
 * Static, elegant architectural obsidian-gold crest at the bottom of Stations
 * (zero continuous animations or wave strips).
 */
const BottomStationsCrest = memo(function BottomStationsCrest() {
  return (
    <div className="ss-bottom-crest" aria-hidden="true">
      <div className="ss-bottom-crest-glow" />
      <svg
        className="ss-bottom-crest-svg"
        viewBox="0 0 600 76"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient id="ssCrestWingL" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#d99a26" stopOpacity="0" />
            <stop offset="55%" stopColor="#eab308" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#fef08a" stopOpacity="0.88" />
          </linearGradient>
          <linearGradient id="ssCrestWingR" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#fef08a" stopOpacity="0.88" />
            <stop offset="45%" stopColor="#eab308" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#d99a26" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ssCrestFacet" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fffbeb" />
            <stop offset="45%" stopColor="#fde047" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
          <radialGradient id="ssCrestOrb" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#261c0a" />
            <stop offset="72%" stopColor="#120d05" />
            <stop offset="100%" stopColor="#050403" />
          </radialGradient>
        </defs>

        {/* Left & Right architectural horizon wings */}
        <path
          d="M 28,38 L 195,38 L 222,28 L 266,28"
          fill="none"
          stroke="url(#ssCrestWingL)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M 74,45 L 208,45 L 230,38 L 264,38"
          fill="none"
          stroke="url(#ssCrestWingL)"
          strokeOpacity="0.55"
          strokeWidth="1"
          strokeLinecap="round"
        />
        <path
          d="M 572,38 L 405,38 L 378,28 L 334,28"
          fill="none"
          stroke="url(#ssCrestWingR)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M 526,45 L 392,45 L 370,38 L 336,38"
          fill="none"
          stroke="url(#ssCrestWingR)"
          strokeOpacity="0.55"
          strokeWidth="1"
          strokeLinecap="round"
        />

        {/* Milestone diamond accents */}
        <polygon points="154,38 158,34 162,38 158,42" fill="#fbbf24" fillOpacity="0.55" />
        <polygon points="222,28 226,24 230,28 226,32" fill="#fde047" fillOpacity="0.82" />
        <polygon points="370,28 374,24 378,28 374,32" fill="#fde047" fillOpacity="0.82" />
        <polygon points="438,38 442,34 446,38 442,42" fill="#fbbf24" fillOpacity="0.55" />

        {/* Central obsidian-gold medallion & faceted diamond emblem */}
        <circle
          cx="300"
          cy="35"
          r="21"
          fill="url(#ssCrestOrb)"
          stroke="#fbbf24"
          strokeOpacity="0.58"
          strokeWidth="1.35"
        />
        <circle
          cx="300"
          cy="35"
          r="15.5"
          fill="none"
          stroke="#fef08a"
          strokeOpacity="0.34"
          strokeWidth="0.9"
        />
        <polygon
          points="300,22 311,35 300,48 289,35"
          fill="url(#ssCrestFacet)"
          stroke="#fffbeb"
          strokeOpacity="0.6"
          strokeWidth="0.8"
        />
        <polygon
          points="300,26 306,35 300,44 294,35"
          fill="#1b1407"
          fillOpacity="0.45"
        />
        <circle cx="300" cy="35" r="2.2" fill="#fffbeb" />
      </svg>
    </div>
  );
});

/**
 * Cross-Android SVG Perimeter Rotator rendered strictly on the SINGLE currently selected row.
 */
function ActiveRowBorderBeam({ rowEl }: { rowEl: HTMLButtonElement | null }) {
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    if (!rowEl) {
      setDims({ w: 0, h: 0 });
      return;
    }

    const measure = () => {
      const w = Math.round(rowEl.offsetWidth || rowEl.getBoundingClientRect().width);
      const h = Math.round(rowEl.offsetHeight || rowEl.getBoundingClientRect().height);
      if (w > 40 && h > 24) {
        setDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };

    measure();
    const raf =
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(measure) : 0;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(measure);
      ro.observe(rowEl);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [rowEl]);

  if (dims.w <= 40 || dims.h <= 24) return null;

  const w = dims.w + 4;
  const h = dims.h + 4;
  const pad = 2;
  const rw = w - pad * 2;
  const rh = h - pad * 2;
  const r = rh / 2;

  const x0 = pad + r;
  const x1 = pad + rw - r;
  const y0 = pad;
  const y1 = pad + rh;
  const pillPath = `M ${x0},${y0} L ${x1},${y0} A ${r},${r} 0 0,1 ${x1},${y1} L ${x0},${y1} A ${r},${r} 0 0,1 ${x0},${y0} Z`;

  return (
    <span className="ss-row-rim-host" aria-hidden="true">
      <svg className="ss-row-rim-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <defs>
          <linearGradient id="ssActiveRowGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ffaa00" stopOpacity="0.12" />
            <stop offset="38%" stopColor="#ffdf7a" stopOpacity="0.92" />
            <stop offset="55%" stopColor="#fff8d8" stopOpacity="1" />
            <stop offset="76%" stopColor="#ffb71e" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#ffaa00" stopOpacity="0.1" />
          </linearGradient>
        </defs>
        <path
          d={pillPath}
          fill="none"
          stroke="#ffbd29"
          strokeOpacity="0.34"
          strokeWidth="3.2"
          strokeLinecap="round"
          pathLength={1000}
          strokeDasharray="175 325 130 370"
          className="ss-row-rim-aura"
        />
        <path
          d={pillPath}
          fill="none"
          stroke="url(#ssActiveRowGrad)"
          strokeWidth="2"
          strokeLinecap="round"
          pathLength={1000}
          strokeDasharray="160 340 115 385"
          className="ss-row-rim-core"
        />
      </svg>
    </span>
  );
}

export function SalimStationsScreen(props: StationsScreenProps) {
  const currencySymbol = props.currencySymbol || '$';
  const [motionProfile, setMotionProfile] = useState<{ tier: MotionTier; reduced: boolean }>(() =>
    detectStationsTier()
  );
  const [tabHidden, setTabHidden] = useState<boolean>(
    typeof document !== 'undefined' ? Boolean(document.hidden) : false
  );

  // Only pause animations when browser tab/app is actually hidden (NEVER falsely pause while open)
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    const updateMotion = () => setMotionProfile(detectStationsTier());
    const updateVisibility = () => {
      try {
        setTabHidden(Boolean(document.hidden));
      } catch {}
    };

    try {
      if (typeof window.matchMedia === 'function') {
        mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', updateMotion);
        } else if (typeof (mq as any).addListener === 'function') {
          (mq as any).addListener(updateMotion);
        }
      }
    } catch {}

    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      document.removeEventListener('visibilitychange', updateVisibility);
      try {
        if (mq) {
          if (typeof mq.removeEventListener === 'function') {
            mq.removeEventListener('change', updateMotion);
          } else if (typeof (mq as any).removeListener === 'function') {
            (mq as any).removeListener(updateMotion);
          }
        }
      } catch {}
    };
  }, []);

  const motionEnabled = !tabHidden;

  // Adapter layer: normalize either Firebase `milestones` + `trades` OR direct `stations` prop
  const normalized = useMemo(() => {
    if (Array.isArray(props.milestones)) {
      const rawList = props.milestones;
      const items: StationItem[] = rawList.map((m, idx) => ({
        id: m.id,
        milestoneNumber: m.milestoneNumber || idx + 1,
        profitCents: m.profitCents,
        balanceCents: m.balanceCents,
        status:
          m.status === 'WIN' ? 'completed' : m.status === 'LOSS' ? 'failed' : 'pending',
        raw: m,
      }));

      const completed = Array.isArray(props.trades)
        ? props.trades.filter((t) => t && t.type === 'WIN').length
        : rawList.filter((m) => m.status === 'WIN').length;
      const failed = Array.isArray(props.trades)
        ? props.trades.filter((t) => t && t.type === 'LOSS').length
        : rawList.filter((m) => m.status === 'LOSS').length;
      const remaining = Math.max(0, 150 - completed);
      const total = rawList.length > 0 ? rawList.length : 150;

      let defaultId: string | number | null = items.length > 0 ? items[0].id : null;
      for (let k = items.length - 1; k >= 0; k--) {
        if (items[k].status !== 'pending') {
          defaultId = items[k].id;
          break;
        }
      }

      return { items, completed, failed, remaining, total, defaultId };
    }

    const items = props.stations || [];
    const completed =
      props.completed !== undefined
        ? props.completed
        : items.filter((s) => s.status === 'completed').length;
    const failed =
      props.failed !== undefined
        ? props.failed
        : items.filter((s) => s.status === 'failed').length;
    const remaining =
      props.remaining !== undefined
        ? props.remaining
        : Math.max(0, items.length - completed);
    const total = props.total !== undefined ? props.total : items.length;
    let defaultId: string | number | null = items.length > 0 ? items[0].id : null;
    for (let k = items.length - 1; k >= 0; k--) {
      if (items[k].status && items[k].status !== 'pending') {
        defaultId = items[k].id;
        break;
      }
    }
    return { items, completed, failed, remaining, total, defaultId };
  }, [
    props.milestones,
    props.trades,
    props.stations,
    props.completed,
    props.failed,
    props.remaining,
    props.total,
  ]);

  const [localSelectedId, setLocalSelectedId] = useState<string | number | null>(() =>
    props.selectedStationId !== undefined && props.selectedStationId !== null
      ? props.selectedStationId
      : normalized.defaultId
  );
  const manualSelectionRef = useRef<boolean>(false);
  const prevDefaultIdRef = useRef<string | number | null>(normalized.defaultId);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [activeRowEl, setActiveRowEl] = useState<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (props.selectedStationId !== undefined && props.selectedStationId !== null) {
      setLocalSelectedId(props.selectedStationId);
      return;
    }
    if (prevDefaultIdRef.current !== normalized.defaultId) {
      prevDefaultIdRef.current = normalized.defaultId;
      if (!manualSelectionRef.current) {
        setLocalSelectedId(normalized.defaultId);
      }
    }
  }, [props.selectedStationId, normalized.defaultId]);

  const effectiveSelectedId =
    props.selectedStationId !== undefined && props.selectedStationId !== null
      ? props.selectedStationId
      : localSelectedId !== null &&
          normalized.items.some((it) => String(it.id) === String(localSelectedId))
        ? localSelectedId
        : normalized.defaultId;

  useLayoutEffect(() => {
    if (effectiveSelectedId === null || effectiveSelectedId === undefined) {
      setActiveRowEl(null);
      return;
    }
    const el = rowRefs.current[String(effectiveSelectedId)] || null;
    setActiveRowEl(el);
  }, [effectiveSelectedId, normalized.items.length]);

  const handleRowClick = (item: StationItem) => {
    if (props.isGuestLocked) return;
    manualSelectionRef.current = true;
    setLocalSelectedId(item.id);
    if (typeof props.onSelectStation === 'function') {
      props.onSelectStation(item.id);
    }
    if (typeof props.onSelectMilestone === 'function' && item.raw) {
      props.onSelectMilestone(item.raw);
    }
  };

  const sectionClasses = [
    'salim-stations',
    `salim-stations--tier-${motionProfile.tier}`,
    motionProfile.reduced ? 'salim-stations--reduced' : '',
    tabHidden ? 'ss-paused' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      className={sectionClasses}
      dir="rtl"
      data-stations-tier={motionProfile.tier}
    >
      <div className="ss-bg" aria-hidden="true" />

      <header className="ss-hero">
        <HeroMotionStage tier={motionProfile.tier} motionEnabled={motionEnabled} />
      </header>

      <div className="ss-stats">
        <article className="ss-stat green">
          <span className="ss-stat-icon">
            <StationIcon kind="check" />
          </span>
          <span className="ss-stat-label">المنجزة</span>
          <strong>{normalized.completed}</strong>
        </article>

        <article className="ss-stat red">
          <span className="ss-stat-icon">
            <StationIcon kind="cross" />
          </span>
          <span className="ss-stat-label">الفاشلة</span>
          <strong>{normalized.failed}</strong>
        </article>

        <article className="ss-stat gold">
          <span className="ss-stat-icon">
            <StationIcon kind="star" />
          </span>
          <span className="ss-stat-label">المتبقية</span>
          <strong>{normalized.remaining}</strong>
        </article>

        <article className="ss-stat amber">
          <span className="ss-stat-icon ss-total-icon">
            <StationIcon kind="calendar" />
          </span>
          <span className="ss-stat-label">الإجمالي</span>
          <strong dir="ltr">
            {normalized.total}
            {normalized.failed > 0 && (
              <small className="ss-total-extra">+{normalized.failed}</small>
            )}
          </strong>
        </article>
      </div>

      <div className="ss-table">
        <div className="ss-head">
          <span className="ss-th">
            <span>حالة الصفقة</span>
            <StationIcon kind="bank" />
          </span>
          <span className="ss-th">
            <span>الربح</span>
            <StationIcon kind="coins" />
          </span>
          <span className="ss-th">
            <span>رصيد الحساب</span>
            <StationIcon kind="wallet" />
          </span>
          <span className="ss-th">
            <span>المحطة</span>
            <StationIcon kind="pin" />
          </span>
        </div>

        <div className="ss-list">
          {normalized.items.map((s, i) => {
            const active =
              effectiveSelectedId !== null &&
              effectiveSelectedId !== undefined &&
              String(s.id) === String(effectiveSelectedId);
            const done = s.status === 'completed';
            const bad = s.status === 'failed';
            const pending = !done && !bad;

            const profitText =
              s.profitCents !== undefined
                ? formatCents(s.profitCents, currencySymbol, true)
                : formatFallbackMoney(s.profit, currencySymbol, true);
            const balanceText =
              s.balanceCents !== undefined
                ? formatCents(s.balanceCents, currencySymbol, false)
                : formatFallbackMoney(s.balance, currencySymbol, false);
            const stationNum = s.milestoneNumber || i + 1;

            return (
              <button
                type="button"
                key={s.id}
                ref={(el) => {
                  rowRefs.current[String(s.id)] = el;
                }}
                aria-pressed={active}
                onClick={() => handleRowClick(s)}
                className={[
                  'ss-row',
                  active ? 'active' : '',
                  done ? 'done' : '',
                  bad ? 'bad' : '',
                  pending ? 'pending' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {active && motionEnabled && (
                  <ActiveRowBorderBeam rowEl={activeRowEl} />
                )}

                <span className={`ss-status ${done ? 'ok' : bad ? 'no' : ''}`}>
                  {done ? (
                    <StationIcon kind="check" />
                  ) : bad ? (
                    <StationIcon kind="cross" />
                  ) : (
                    <i />
                  )}
                </span>

                <strong className="ss-profit" dir="ltr">
                  {profitText}
                </strong>

                <strong className="ss-balance" dir="ltr">
                  {balanceText}
                </strong>

                <span className="ss-number">
                  <b>{stationNum}</b>
                </span>

                {active && !motionProfile.reduced && (
                  <i className="ss-sweep" aria-hidden="true" />
                )}
              </button>
            );
          })}

          {normalized.items.length === 0 && (
            <div className="ss-empty">لا توجد محطات لعرضها</div>
          )}
        </div>
      </div>

      <BottomStationsCrest />
    </section>
  );
}

if (typeof window !== 'undefined') {
  (window as any).SalimStationsScreen = SalimStationsScreen;
  try {
    window.dispatchEvent(new CustomEvent('salim_stations_ready'));
  } catch {}
}

export default SalimStationsScreen;
