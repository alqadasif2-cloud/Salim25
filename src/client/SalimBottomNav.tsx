import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
  memo,
} from './samiReactShim.ts';

export type SalimNavKey =
  | 'dashboard'
  | 'home'
  | 'admin'
  | 'ai_assistant'
  | 'assistant'
  | 'channels'
  | 'private_chat'
  | 'history'
  | 'roadmap'
  | 'stations'
  | 'settings';

export type SalimMotionTier = 'full' | 'balanced' | 'basic';

export type SalimBottomNavProps = {
  /** Keys of the tabs allowed by the app's existing permission/UI logic. */
  visibleKeys: SalimNavKey[];
  /** Currently selected route/tab from the existing app navigation. */
  active: SalimNavKey;
  /** Connected to the app's existing navigation callback. */
  onNavigate: (key: SalimNavKey) => void;
  className?: string;
};

type CanonicalDef = {
  canonical: string;
  aliases: readonly SalimNavKey[];
  label: string;
  icon: React.ReactNode;
};

type TouchRippleState = {
  key: string;
  seq: number;
  x: number;
  y: number;
  size: number;
};

type MotionCapability = {
  tier: SalimMotionTier;
  reducedMotion: boolean;
  supportsTransform3d: boolean;
  supportsCssAnimations: boolean;
  supportsSvgDashMotion: boolean;
  supportsRadialGradient: boolean;
};

const NAV_DEFS: readonly CanonicalDef[] = [
  {
    canonical: 'dashboard',
    aliases: ['dashboard', 'home'],
    label: 'الرئيسية',
    icon: (
      <>
        <path d="M3 11 12 3.8 21 11" />
        <path d="M5.5 10v10h13V10M9.5 20v-6h5v6" />
      </>
    ),
  },
  {
    canonical: 'admin',
    aliases: ['admin'],
    label: 'الإدارة',
    icon: (
      <>
        <path d="M12 2.5 20 6v5.3c0 5-3.3 8.5-8 10.2-4.7-1.7-8-5.2-8-10.2V6l8-3.5Z" />
        <path d="m8.3 12 2.4 2.4 5-5.1" />
      </>
    ),
  },
  {
    canonical: 'ai_assistant',
    aliases: ['ai_assistant', 'assistant'],
    label: 'المساعد الذكي',
    icon: (
      <>
        <path d="m12 2 1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2Z" />
        <path d="m19 14 .9 2.4 2.6.9-2.6.9L19 21l-.9-2.7-2.6-.9 2.6-.9L19 14Z" />
        <path d="m5 15 .8 2.1 2.2.8-2.2.8L5 21l-.8-2.3L2 17.9l2.2-.8L5 15Z" />
      </>
    ),
  },
  {
    canonical: 'channels',
    aliases: ['channels'],
    label: 'القنوات',
    icon: (
      <>
        <circle cx="9" cy="8" r="3.3" />
        <path d="M2.5 20v-1.5a4.5 4.5 0 0 1 4.5-4.5h4a4.5 4.5 0 0 1 4.5 4.5V20h-13Z" />
        <path d="M16 5a3.3 3.3 0 0 1 0 6.4M17 14c2.5.4 4.2 2.1 4.2 4.5V20" />
      </>
    ),
  },
  {
    canonical: 'private_chat',
    aliases: ['private_chat'],
    label: 'خاص Salim',
    icon: (
      <>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        <path d="M8.5 9.5h7M8.5 13h4.5" />
      </>
    ),
  },
  {
    canonical: 'history',
    aliases: ['history'],
    label: 'سجل الصفقات',
    icon: (
      <>
        <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
        <path d="M8 8.5h8M8 12.5h5M8 16.5h6.5" />
      </>
    ),
  },
  {
    canonical: 'roadmap',
    aliases: ['roadmap', 'stations'],
    label: 'المحطات',
    icon: (
      <>
        <path d="M12 21s7-7.1 7-12a7 7 0 1 0-14 0c0 4.9 7 12 7 12Z" />
        <circle cx="12" cy="9" r="2.4" />
      </>
    ),
  },
  {
    canonical: 'settings',
    aliases: ['settings'],
    label: 'الإعدادات',
    icon: (
      <>
        <path d="m12 2 2 2.2 3-.1 1 2.8 2.6 1.5-.8 2.9.8 2.9-2.6 1.5-1 2.8-3-.1-2 2.2-2-2.2-3 .1-1-2.8-2.6-1.5.8-2.9-.8-2.9L7 6.9l1-2.8 3 .1L12 2Z" />
        <circle cx="12" cy="11.5" r="3" />
      </>
    ),
  },
];

function safeCssSupports(prop: string, val?: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.CSS || typeof window.CSS.supports !== 'function') {
      return false;
    }
    return val !== undefined ? window.CSS.supports(prop, val) : window.CSS.supports(prop);
  } catch {
    return false;
  }
}

function readReducedMotion(): boolean {
  return false;
}

/**
 * Feature-based 3-tier motion detection (full / balanced / basic).
 * Uses CSS.supports, DOM/SVG capabilities, GPU/RAM profile instead of Relying on User-Agent alone.
 * Animations remain enabled on ALL devices (including Samsung A13 & LG K20).
 */
function detectNavMotionCapability(_reducedOverride?: boolean): MotionCapability {
  if (typeof window === 'undefined') {
    return {
      tier: 'full',
      reducedMotion: false,
      supportsTransform3d: true,
      supportsCssAnimations: true,
      supportsSvgDashMotion: true,
      supportsRadialGradient: true,
    };
  }

  const w = window as any;
  const docEl = document.documentElement;
  const reducedMotion = false;

  const hasCssSupportsApi = Boolean(window.CSS && typeof window.CSS.supports === 'function');
  const supportsTransform3d = hasCssSupportsApi
    ? safeCssSupports('transform', 'translate3d(1px, 1px, 0)') ||
      safeCssSupports('-webkit-transform', 'translate3d(1px, 1px, 0)')
    : true;
  const supportsCssAnimations = hasCssSupportsApi
    ? safeCssSupports('animation-name', 'salimTest') ||
      safeCssSupports('-webkit-animation-name', 'salimTest')
    : true;
  const supportsRadialGradient = hasCssSupportsApi
    ? safeCssSupports('background-image', 'radial-gradient(circle, #000, #fff)')
    : true;
  const supportsCssVars = hasCssSupportsApi ? safeCssSupports('--salim-probe', '1') : false;
  const supportsFlexGap = hasCssSupportsApi ? safeCssSupports('gap', '4px') : false;
  const supportsResizeObserver = typeof window.ResizeObserver === 'function';
  const supportsSvgDashMotion =
    typeof (window as any).SVGGeometryElement !== 'undefined' &&
    supportsResizeObserver &&
    supportsCssVars &&
    (!hasCssSupportsApi ||
      safeCssSupports('stroke-dashoffset', '-100') ||
      safeCssSupports('animation-name', 'salimTest'));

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

  const isLegacyCompat =
    docEl.classList.contains('sami-legacy-android') ||
    !supportsFlexGap ||
    !supportsCssVars ||
    !supportsResizeObserver;

  let tier: SalimMotionTier = 'full';
  const forcedTier = w.__SALIM_NAV_FORCE_TIER;
  if (forcedTier === 'full' || forcedTier === 'balanced' || forcedTier === 'basic') {
    tier = forcedTier;
  } else if (
    !supportsTransform3d ||
    !supportsCssAnimations ||
    isLowRam ||
    isUltraOldGpu ||
    (isLegacyCompat && (cores <= 4 || memGb <= 3))
  ) {
    // Tier 1 (Basic): LG K20 / Android 7-8 / <=2GB RAM / older WebView lacking modern CSS
    tier = 'basic';
  } else if (
    isMidGpu ||
    isLegacyCompat ||
    !supportsSvgDashMotion ||
    memGb < 5.5 ||
    cores < 4
  ) {
    // Tier 2 (Balanced): Samsung Galaxy A13 (Mali-G52) / mid-range Android GPUs / older WebViews
    tier = 'balanced';
  }

  w.__salimNavTier = tier;
  w.__salimNavCapabilities = {
    tier,
    reducedMotion,
    supportsTransform3d,
    supportsCssAnimations,
    supportsSvgDashMotion,
    supportsRadialGradient,
    supportsCssVars,
    supportsFlexGap,
    supportsResizeObserver,
    memGb,
    cores,
  };

  return {
    tier,
    reducedMotion,
    supportsTransform3d,
    supportsCssAnimations,
    supportsSvgDashMotion,
    supportsRadialGradient,
  };
}

function triggerLightHaptic(lastHapticAtRef: React.MutableRefObject<number>, reducedMotion: boolean) {
  if (reducedMotion) return;
  const now = Date.now();
  if (now - lastHapticAtRef.current < 150) return;
  lastHapticAtRef.current = now;

  try {
    const w = window as any;
    if (w.SamiBridge && typeof w.SamiBridge.performHapticFeedback === 'function') {
      w.SamiBridge.performHapticFeedback();
      return;
    }
    if (w.SamiBridge && typeof w.SamiBridge.vibrate === 'function') {
      w.SamiBridge.vibrate(10);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
  } catch {}
}

function NavIcon({
  children,
  bouncing,
}: {
  children: React.ReactNode;
  bouncing: boolean;
}) {
  return (
    <svg
      className={`salim-nav__icon ${bouncing ? 'is-bouncing' : ''}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/**
 * Cross-Android 3-tier luxury gold capsule bottom navigation.
 * Keeps exact shape, palette, icon styles, permissions, and routes intact while
 * adapting effects cleanly across flagship devices, mid-tier GPUs (Galaxy A13),
 * and older WebViews / low-RAM Android devices (LG K20).
 */
function SalimBottomNavInner({
  visibleKeys,
  active,
  onNavigate,
  className = '',
}: SalimBottomNavProps) {
  const dockWrapRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const [motionCap, setMotionCap] = useState<MotionCapability>(() => detectNavMotionCapability());
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const [touchRipple, setTouchRipple] = useState<TouchRippleState | null>(null);
  const [tapFxState, setTapFxState] = useState<{ key: string; seq: number } | null>(null);
  const [pulseState, setPulseState] = useState<{ key: string; seq: number } | null>(null);
  const [indicatorPos, setIndicatorPos] = useState<{
    left: number;
    width: number;
    visible: boolean;
    animate: boolean;
  }>({ left: 0, width: 0, visible: false, animate: false });

  const prevActiveRef = useRef<string | null>(null);
  const seqRef = useRef(0);
  const rippleTimerRef = useRef<number | null>(null);
  const tapFxTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const pressReleaseTimerRef = useRef<number | null>(null);
  const inputHandledRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const lastFxTriggerRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const lastHapticAtRef = useRef<number>(0);

  const visibleKeySig = visibleKeys.join('|');

  const visibleItems = useMemo(() => {
    const keySet = new Set<string>(visibleKeys as string[]);
    const list: Array<{
      key: SalimNavKey;
      canonical: string;
      aliases: readonly SalimNavKey[];
      label: string;
      icon: React.ReactNode;
    }> = [];

    for (const def of NAV_DEFS) {
      const matched = def.aliases.find((alias) => keySet.has(alias));
      if (matched) {
        list.push({
          key: matched,
          canonical: def.canonical,
          aliases: def.aliases,
          label: def.label,
          icon: def.icon,
        });
      }
    }
    return list;
  }, [visibleKeySig]);

  const activeCanonical = useMemo(() => {
    for (const def of NAV_DEFS) {
      if ((def.aliases as readonly string[]).includes(active as string)) {
        return def.canonical;
      }
    }
    return String(active || '');
  }, [active]);

  // Listen to live system reduced-motion changes & manual tier test events
  useEffect(() => {
    const refreshCap = (reducedVal?: boolean) => {
      setMotionCap(detectNavMotionCapability(reducedVal));
    };

    let mq: MediaQueryList | null = null;
    const onMqChange = (ev: MediaQueryListEvent) => refreshCap(ev.matches);
    try {
      if (typeof window.matchMedia === 'function') {
        mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', onMqChange);
        } else if (typeof (mq as any).addListener === 'function') {
          (mq as any).addListener(onMqChange);
        }
      }
    } catch {}

    const onForceTier = () => refreshCap();
    window.addEventListener('salim_nav_tier_refresh', onForceTier);

    return () => {
      window.removeEventListener('salim_nav_tier_refresh', onForceTier);
      try {
        if (mq) {
          if (typeof mq.removeEventListener === 'function') {
            mq.removeEventListener('change', onMqChange);
          } else if (typeof (mq as any).removeListener === 'function') {
            (mq as any).removeListener(onMqChange);
          }
        }
      } catch {}
    };
  }, []);

  // Trigger subtle light pulse on active nav item when section switches (stage renders immediately without fade/offset)
  useEffect(() => {
    if (prevActiveRef.current === null) {
      prevActiveRef.current = activeCanonical;
      return;
    }

    if (prevActiveRef.current !== activeCanonical) {
      prevActiveRef.current = activeCanonical;

      if (!motionCap.reducedMotion) {
        const nextSeq = ++seqRef.current;
        setPulseState({ key: activeCanonical, seq: nextSeq });
        if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = window.setTimeout(() => {
          setPulseState(null);
        }, 500);
      }
    }
  }, [activeCanonical, motionCap.reducedMotion]);

  useEffect(() => {
    return () => {
      if (rippleTimerRef.current) window.clearTimeout(rippleTimerRef.current);
      if (tapFxTimerRef.current) window.clearTimeout(tapFxTimerRef.current);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (pressReleaseTimerRef.current) window.clearTimeout(pressReleaseTimerRef.current);
    };
  }, []);

  // Measure capsule dimensions and active button position via getBoundingClientRect (RTL & LTR safe)
  useLayoutEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;

    const measureAll = (allowAnimate: boolean) => {
      const navRect = navEl.getBoundingClientRect();

      const activeBtn = btnRefs.current[activeCanonical];
      if (!activeBtn) {
        setIndicatorPos((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const btnRect = activeBtn.getBoundingClientRect();
      if (btnRect.width <= 0) return;

      const relativeLeft = btnRect.left - navRect.left - (navEl.clientLeft || 0);
      const indW = Math.max(20, Math.round(btnRect.width * 0.72));
      const indL = Math.round(relativeLeft + (btnRect.width - indW) * 0.5);

      setIndicatorPos((prev) => {
        const nextAnimate = allowAnimate && prev.visible;
        if (
          prev.left === indL &&
          prev.width === indW &&
          prev.visible &&
          prev.animate === nextAnimate
        ) {
          return prev;
        }
        return {
          left: indL,
          width: indW,
          visible: true,
          animate: nextAnimate,
        };
      });
    };

    measureAll(true);

    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => measureAll(true))
        : 0;
    const settleTimer = window.setTimeout(() => measureAll(false), 120);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => measureAll(false));
      ro.observe(navEl);
    }

    const onResize = () => measureAll(false);
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });

    let cancelled = false;
    try {
      const fontsReady = (document as any).fonts?.ready;
      if (fontsReady && typeof fontsReady.then === 'function') {
        fontsReady.then(() => {
          if (!cancelled) measureAll(false);
        });
      }
    } catch {}

    return () => {
      cancelled = true;
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [activeCanonical, visibleItems.length, visibleKeySig]);

  const launchButtonEffects = useCallback(
    (
      canonical: string,
      btnEl: HTMLButtonElement | null,
      clientX?: number,
      clientY?: number
    ) => {
      const now = Date.now();
      const prevFx = lastFxTriggerRef.current;
      // Deduplicate rapid repeated taps on the same button so animations never stack or glitch
      if (prevFx.key === canonical && now - prevFx.time < 240) {
        return;
      }
      lastFxTriggerRef.current = { key: canonical, time: now };

      const nextSeq = ++seqRef.current;

      // Compute exact touch point coordinates relative to the pressed button
      let rx = 32;
      let ry = 22;
      let rSize = 82;
      if (btnEl) {
        const rect = btnEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const hasPoint =
            typeof clientX === 'number' &&
            typeof clientY === 'number' &&
            (clientX > 0 || clientY > 0);
          rx = hasPoint
            ? Math.max(4, Math.min(rect.width - 4, clientX - rect.left))
            : rect.width * 0.5;
          ry = hasPoint
            ? Math.max(4, Math.min(rect.height - 4, clientY - rect.top))
            : rect.height * 0.42;
          const maxDist = Math.hypot(
            Math.max(rx, rect.width - rx),
            Math.max(ry, rect.height - ry)
          );
          rSize = Math.max(66, Math.round(maxDist * 2.1));
        }
      }

      // Touch-point ripple & golden flash stay active across ALL tiers (even reduced-motion uses softer short fade)
      const ripDuration = motionCap.reducedMotion ? 260 : 480;
      const fxDuration = motionCap.reducedMotion ? 240 : 430;

      setTouchRipple({ key: canonical, seq: nextSeq, x: rx, y: ry, size: rSize });
      if (rippleTimerRef.current) window.clearTimeout(rippleTimerRef.current);
      rippleTimerRef.current = window.setTimeout(() => {
        setTouchRipple(null);
      }, ripDuration);

      setTapFxState({ key: canonical, seq: nextSeq });
      if (tapFxTimerRef.current) window.clearTimeout(tapFxTimerRef.current);
      tapFxTimerRef.current = window.setTimeout(() => {
        setTapFxState(null);
      }, fxDuration);
    },
    [motionCap.reducedMotion]
  );

  const schedulePressRelease = useCallback((immediate: boolean) => {
    if (pressReleaseTimerRef.current) {
      window.clearTimeout(pressReleaseTimerRef.current);
      pressReleaseTimerRef.current = null;
    }
    if (immediate) {
      setPressedKey(null);
      return;
    }
    pressReleaseTimerRef.current = window.setTimeout(() => {
      setPressedKey(null);
    }, 85);
  }, []);

  const handleEarlyPress = useCallback(
    (canonical: string, btnEl: HTMLButtonElement | null, clientX?: number, clientY?: number) => {
      const now = Date.now();
      const last = inputHandledRef.current;
      // Avoid double-triggering between touchstart and pointerdown on dual-dispatch devices
      if (last.key === canonical && now - last.time < 90) {
        return;
      }
      inputHandledRef.current = { key: canonical, time: now };
      if (pressReleaseTimerRef.current) {
        window.clearTimeout(pressReleaseTimerRef.current);
        pressReleaseTimerRef.current = null;
      }
      setPressedKey(canonical);
      launchButtonEffects(canonical, btnEl, clientX, clientY);
    },
    [launchButtonEffects]
  );

  const count = Math.max(1, visibleItems.length);

  const navClassNames = [
    'salim-nav',
    `salim-nav--tier-${motionCap.tier}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={dockWrapRef} className="salim-nav-dock-wrap">
      <nav
        ref={navRef}
        className={navClassNames}
        data-count={count}
        data-motion-tier={motionCap.tier}
        data-reduced-motion="false"
        style={{ '--salim-visible-count': count } as React.CSSProperties}
        aria-label="التنقل الرئيسي"
      >
        {/* Calm interior reflection clipped inside capsule (no edge/border animations) */}
        <span className="salim-nav__bg-fx" aria-hidden="true">
          <span className="salim-nav__bg-reflect salim-nav__bg-reflect--a" />
          {motionCap.tier !== 'basic' && (
            <span className="salim-nav__bg-reflect salim-nav__bg-reflect--b" />
          )}
        </span>

        {/* Smooth sliding golden indicator under the active section */}
        {indicatorPos.visible && (
          <span
            className={`salim-nav__indicator-slider ${
              indicatorPos.animate ? 'is-animated' : ''
            }`}
            style={{
              width: `${indicatorPos.width}px`,
              transform: `translate3d(${indicatorPos.left}px, 0, 0)`,
              WebkitTransform: `translate3d(${indicatorPos.left}px, 0, 0)`,
            }}
            aria-hidden="true"
          />
        )}

        {visibleItems.map((item) => {
          const selected = activeCanonical === item.canonical;
          const pressed = pressedKey === item.canonical;
          const hasTapFx = Boolean(tapFxState && tapFxState.key === item.canonical);
          const hasTouchRipple = Boolean(touchRipple && touchRipple.key === item.canonical);
          const hasSelectPulse = Boolean(pulseState && pulseState.key === item.canonical);

          return (
            <button
              key={item.canonical}
              ref={(el) => {
                btnRefs.current[item.canonical] = el;
              }}
              type="button"
              data-salim-tab={item.key}
              className={[
                'salim-nav__item',
                selected ? 'is-active' : '',
                pressed ? 'is-pressed' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-current={selected ? 'page' : undefined}
              onTouchStart={(e) => {
                const t = e.touches && e.touches[0];
                handleEarlyPress(
                  item.canonical,
                  e.currentTarget,
                  t ? t.clientX : undefined,
                  t ? t.clientY : undefined
                );
              }}
              onTouchEnd={() => schedulePressRelease(false)}
              onTouchCancel={() => schedulePressRelease(true)}
              onPointerDown={(e) => {
                handleEarlyPress(
                  item.canonical,
                  e.currentTarget,
                  e.clientX,
                  e.clientY
                );
              }}
              onPointerUp={() => schedulePressRelease(false)}
              onPointerCancel={() => schedulePressRelease(true)}
              onPointerLeave={() => schedulePressRelease(true)}
              onClick={(e) => {
                schedulePressRelease(true);
                const last = inputHandledRef.current;
                const recentlyHandled =
                  last.key === item.canonical && Date.now() - last.time < 450;
                if (!recentlyHandled) {
                  launchButtonEffects(
                    item.canonical,
                    e.currentTarget,
                    e.clientX,
                    e.clientY
                  );
                }
                if (activeCanonical !== item.canonical) {
                  triggerLightHaptic(lastHapticAtRef, motionCap.reducedMotion);
                }
                onNavigateRef.current(item.key);
              }}
            >
              {/* Clipped surface inside button for touch-point ripple & soft golden flash */}
              <span className="salim-nav__ripple-clip" aria-hidden="true">
                {hasTapFx && tapFxState && (
                  <span
                    key={`flash-${tapFxState.seq}`}
                    className="salim-nav__press-flash"
                  />
                )}
                {hasTouchRipple && touchRipple && (
                  <span
                    key={`rip-${touchRipple.seq}`}
                    className="salim-nav__touch-ripple"
                    style={{
                      left: `${touchRipple.x}px`,
                      top: `${touchRipple.y}px`,
                      width: `${touchRipple.size}px`,
                      height: `${touchRipple.size}px`,
                    }}
                  />
                )}
              </span>

              {hasSelectPulse && pulseState && (
                <span
                  key={`pulse-${pulseState.seq}`}
                  className="salim-nav__select-pulse"
                  aria-hidden="true"
                />
              )}

              <span className="salim-nav__icon-wrap">
                {selected && (
                  <>
                    <span className="salim-nav__active-glow" aria-hidden="true" />
                    <span className="salim-nav__halo" aria-hidden="true" />
                  </>
                )}
                {hasTapFx && tapFxState && !motionCap.reducedMotion && (
                  <span
                    key={`burst-${tapFxState.seq}`}
                    className="salim-nav__icon-burst"
                    aria-hidden="true"
                  />
                )}
                <NavIcon bouncing={hasTapFx && !motionCap.reducedMotion}>
                  {item.icon}
                </NavIcon>
              </span>

              <span className="salim-nav__label">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export const SalimBottomNav = memo(
  SalimBottomNavInner,
  (prev: SalimBottomNavProps, next: SalimBottomNavProps) =>
    prev.active === next.active &&
    prev.className === next.className &&
    prev.visibleKeys.join('|') === next.visibleKeys.join('|')
);

if (typeof window !== 'undefined') {
  (window as any).SalimBottomNav = SalimBottomNav;
  try {
    window.dispatchEvent(new CustomEvent('salim_bottom_nav_ready'));
  } catch {}
}

export default SalimBottomNav;
