import React, { useEffect, useMemo, useState } from "react";
import "./homepage-design.css";

/**
 * Design-only homepage component.
 * Pass the real values and callbacks from your existing React/Firebase app.
 * This component does not read from Firebase or change your trading logic.
 */

export interface HomepageDesignData {
  displayName: string;
  username?: string;
  avatarUrl?: string;
  balance: number;
  target: number;
  startingCapital: number;
  tradeCount: number;
  maxTrades: number;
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
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "settings":
      return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.2.9-1.2 2.1-1.4-.6a7.8 7.8 0 0 1-1.6.9l-.2 1.5h-2.5l-.2-1.5a7.8 7.8 0 0 1-1.6-.9l-1.4.6-1.2-2.1 1.2-.9a7 7 0 0 1 0-1.9l-1.2-.9 1.2-2.1 1.4.6a7.8 7.8 0 0 1 1.6-.9l.2-1.5h2.5l.2 1.5a7.8 7.8 0 0 1 1.6.9l1.4-.6 1.2 2.1-1.2.9a7 7 0 0 1 0 1.9Z" transform="translate(-1.1 -1.1) scale(1.1)" /></svg>;
    case "wallet":
      return <svg {...common}><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H19v15H6.5A2.5 2.5 0 0 1 4 16.5z" /><path d="M4 7h13.5A2.5 2.5 0 0 1 20 9.5v1H15a2 2 0 0 0 0 4h5v1" /><path d="M15.5 12.5h.01" /></svg>;
    case "trend":
      return <svg {...common}><path d="M4 18V13M9 18V9M14 18V5M19 18V3" /><path d="m3 10 5-4 4 2 7-6" /><path d="M15.5 2H19v3.5" /></svg>;
    case "flag":
      return <svg {...common}><path d="M5 21V4" /><path d="M5 5c5-4 8 4 14 0v10c-6 4-9-4-14 0" /></svg>;
    case "layers":
      return <svg {...common}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></svg>;
    case "plus":
      return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
    case "rocket":
      return <svg {...common}><path d="M14 5c2.5-2.5 5-2.5 5-2.5s0 2.5-2.5 5l-5.8 5.8-3.5-3.5Z" /><path d="m7.2 9.8-3.5.7-.7 3.5 4.1-.6M14.2 16.8l-.7 3.5-3.5.7.6-4.1" /><path d="M8 16c-1.8 0-3 1.2-3.5 3.5C6.8 19 8 17.8 8 16Z" /><circle cx="15.5" cy="7.5" r="1" /></svg>;
    case "camera":
      return <svg {...common}><path d="M4 7h3l1.3-2h7.4L17 7h3v12H4z" /><circle cx="12" cy="13" r="3.2" /></svg>;
    case "chevron":
      return <svg {...common}><path d="m9 5 7 7-7 7" /></svg>;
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

function MetricCard({
  area,
  icon,
  title,
  value,
  subtitle,
  green = false,
  onClick,
}: {
  area: string;
  icon: IconName;
  title: string;
  value: string;
  subtitle: string;
  green?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`hp-metric hp-sheen ${green ? "hp-metric-green" : ""}`}
      style={{ gridArea: area }}
      onClick={onClick}
      aria-label={`${title}: ${value}`}
    >
      <span className="hp-metric-icon"><Icon name={icon} size={35} /></span>
      <span className="hp-metric-copy">
        <span className="hp-metric-title">{title}</span>
        <strong className="hp-metric-value" dir="ltr">{value}</strong>
        <span className="hp-metric-subtitle">{subtitle}</span>
      </span>
      <span className="hp-metric-chevron"><Icon name="chevron" size={17} /></span>
    </button>
  );
}

function AnimatedGlobe() {
  return (
    <div className="hp-globe-stage" aria-label="كرة أرضية ذهبية متحركة" role="img">
      <div className="hp-orbit hp-orbit-one" />
      <div className="hp-orbit hp-orbit-two" />
      <div className="hp-orbit hp-orbit-three" />
      <div className="hp-globe">
        <div className="hp-globe-map">
          <svg viewBox="0 0 320 320" className="hp-globe-svg" aria-hidden="true">
            <defs>
              <clipPath id="hpGlobeClip"><circle cx="160" cy="160" r="151" /></clipPath>
              <pattern id="hpGoldDots" width="5" height="5" patternUnits="userSpaceOnUse">
                <circle cx="1.6" cy="1.6" r="1.15" fill="#ffd35c" />
              </pattern>
              <radialGradient id="hpGlobeShade" cx="34%" cy="27%" r="78%">
                <stop offset="0" stopColor="#fff1a8" stopOpacity=".2" />
                <stop offset=".46" stopColor="#d98a09" stopOpacity=".05" />
                <stop offset="1" stopColor="#030303" stopOpacity=".88" />
              </radialGradient>
            </defs>
            <g clipPath="url(#hpGlobeClip)">
              <rect width="320" height="320" fill="#090806" />
              <g className="hp-continent-drift">
                <path fill="url(#hpGoldDots)" d="M22 74 37 51 68 38 91 43 107 57 104 75 89 82 82 99 65 107 58 126 43 119 34 99 20 91ZM88 127 107 132 119 154 112 181 101 207 91 231 80 214 83 189 71 170 72 148ZM139 65 154 52 180 49 194 58 208 55 226 65 247 60 270 77 287 94 278 111 253 113 241 128 219 124 207 141 188 132 175 112 159 113 148 98 131 94ZM155 130 177 131 189 154 183 181 171 209 160 238 147 222 142 196 132 173 137 149ZM218 181 239 175 258 186 268 205 251 217 230 209Z" />
                <path fill="url(#hpGoldDots)" d="M342 74 357 51 388 38 411 43 427 57 424 75 409 82 402 99 385 107 378 126 363 119 354 99 340 91ZM408 127 427 132 439 154 432 181 421 207 411 231 400 214 403 189 391 170 392 148ZM459 65 474 52 500 49 514 58 528 55 546 65 567 60 587 77 607 94 598 111 573 113 561 128 539 124 527 141 508 132 495 112 479 113 468 98 451 94ZM475 130 497 131 509 154 503 181 491 209 480 238 467 222 462 196 452 173 457 149" />
              </g>
              <g className="hp-globe-grid">
                <ellipse cx="160" cy="160" rx="62" ry="151" />
                <ellipse cx="160" cy="160" rx="111" ry="151" />
                <path d="M9 160h302M23 105h274M23 215h274M43 61h234M43 259h234" />
              </g>
              <circle cx="160" cy="160" r="151" fill="url(#hpGlobeShade)" />
            </g>
            <circle cx="160" cy="160" r="151" className="hp-globe-rim" />
            <ellipse cx="115" cy="75" rx="65" ry="25" fill="#ffe17a" opacity=".08" />
          </svg>
        </div>
        <div className="hp-globe-highlight" />
      </div>
      <span className="hp-orbit-star hp-star-a" />
      <span className="hp-orbit-star hp-star-b" />
      <span className="hp-orbit-star hp-star-c" />
    </div>
  );
}

function GoldWaves() {
  return (
    <div className="hp-waves" aria-hidden="true">
      <svg viewBox="0 0 900 190" preserveAspectRatio="none">
        <defs>
          <linearGradient id="hpWaveGold" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#8e4c00" stopOpacity=".08" />
            <stop offset=".25" stopColor="#ffb51c" stopOpacity=".9" />
            <stop offset=".52" stopColor="#fff0a0" stopOpacity="1" />
            <stop offset=".78" stopColor="#f6a900" stopOpacity=".75" />
            <stop offset="1" stopColor="#8e4c00" stopOpacity=".08" />
          </linearGradient>
        </defs>
        <path className="hp-wave hp-wave-back" d="M-30 110 C100 8 170 30 290 104 S500 190 630 90 810 15 940 78" />
        <path className="hp-wave hp-wave-mid" d="M-30 140 C100 50 175 53 290 120 S500 190 630 111 810 33 940 95" />
        <path className="hp-wave hp-wave-front" d="M-30 154 C100 70 180 76 300 136 S490 188 620 130 820 65 940 110" />
        <path className="hp-wave hp-wave-thin" d="M-30 88 C100 15 190 8 310 85 S505 155 640 70 825 0 940 57" />
      </svg>
      <span className="hp-particle hp-particle-one" />
      <span className="hp-particle hp-particle-two" />
      <span className="hp-particle hp-particle-three" />
      <span className="hp-particle hp-particle-four" />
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
  active = true,
}: HomepageDesignProps) {
  const [pageVisible, setPageVisible] = useState(
    typeof document === "undefined" ? true : document.visibilityState === "visible",
  );
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => setAvatarFailed(false), [data.avatarUrl]);

  const currency = data.currency || "USD";
  const balanceText = useMemo(() => formatMoney(data.balance, currency), [data.balance, currency]);
  const targetText = useMemo(() => formatMoney(data.target, currency), [data.target, currency]);
  const capitalText = useMemo(() => formatMoney(data.startingCapital, currency), [data.startingCapital, currency]);
  const safeMaxTrades = Math.max(0, Number.isFinite(data.maxTrades) ? data.maxTrades : 0);
  const safeTradeCount = Math.max(0, Number.isFinite(data.tradeCount) ? data.tradeCount : 0);
  const remainingTrades = Math.max(0, safeMaxTrades - safeTradeCount);
  const progress = data.target > 0 ? Math.min(100, Math.max(0, (data.balance / data.target) * 100)) : 0;
  const motionEnabled = active && pageVisible;

  return (
    <main
      className="hp-design"
      dir="rtl"
      data-motion={motionEnabled ? "running" : "paused"}
      aria-label="الصفحة الرئيسية"
    >
      <div className="hp-background-glow" aria-hidden="true" />
      <header className="hp-hero">
        <AnimatedGlobe />
        <button type="button" className="hp-settings-button" onClick={onOpenSettings} aria-label="الإعدادات">
          <Icon name="settings" size={31} />
        </button>
        <div className="hp-profile hp-sheen">
          <button type="button" className="hp-profile-main" onClick={onOpenProfile} aria-label="الملف الشخصي">
            <span className="hp-profile-name">
              <span className="hp-profile-caption">{data.username || "الحساب الشخصي"}</span>
              <strong>{data.displayName}</strong>
            </span>
            <span className="hp-avatar-wrap">
              {data.avatarUrl && !avatarFailed ? (
                <img src={data.avatarUrl} alt="الصورة الشخصية" className="hp-avatar-image" onError={() => setAvatarFailed(true)} />
              ) : (
                <span className="hp-avatar-fallback" aria-hidden="true">S</span>
              )}
            </span>
          </button>
          <button type="button" className="hp-avatar-camera" onClick={onChangeAvatar} aria-label="تغيير الصورة">
            <Icon name="camera" size={17} />
          </button>
        </div>
      </header>

      <section className="hp-balance-card hp-sheen" aria-label="الرصيد الحالي">
        <div className="hp-balance-top">
          <div className="hp-coins-art" aria-hidden="true">
            <span className="hp-coin-stack hp-coin-stack-back"><i /><i /><i /><i /><i /></span>
            <span className="hp-coin-stack hp-coin-stack-front"><i /><i /><i /><i /></span>
            <span className="hp-coin-face">$</span>
          </div>
          <div className="hp-balance-copy">
            <span className="hp-section-label">الرصيد الحالي <span className="hp-wallet-mini"><Icon name="wallet" size={21} /></span></span>
            <strong className="hp-balance-amount" dir="ltr">{balanceText}</strong>
          </div>
        </div>
        <div className="hp-progress-block">
          <div className="hp-progress-labels">
            <strong className="hp-progress-percent" dir="ltr">{progress.toFixed(2)}% <span>▲</span></strong>
            <span className="hp-goal-label">الهدف: <b dir="ltr">{targetText}</b></span>
          </div>
          <div className="hp-progress-track" role="progressbar" aria-label="نسبة تحقيق الهدف" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <span className="hp-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="hp-progress-foot">
            <strong dir="ltr">{targetText}</strong>
            <strong dir="ltr">{capitalText}</strong>
          </div>
        </div>
      </section>

      <section className="hp-metrics" aria-label="ملخص الحساب">
        <MetricCard area="trades" icon="trend" green title="عدد الصفقات" value={`${safeTradeCount} / ${safeMaxTrades}`} subtitle={`متبقي ${remainingTrades}`} onClick={onOpenTradeCount} />
        <MetricCard area="capital" icon="wallet" title="رأس المال الابتدائي" value={capitalText} subtitle="نقطة الانطلاق" onClick={onOpenStartingCapital} />
        <MetricCard area="target" icon="flag" green title="الهدف النهائي" value={targetText} subtitle="خطة النهاية" onClick={onOpenTarget} />
        <MetricCard area="current" icon="layers" title="الرصيد الحالي" value={balanceText} subtitle="رصيد الحساب" onClick={onOpenBalance} />
      </section>

      <button type="button" className="hp-add-trade" onClick={onAddTrade}>
        <span className="hp-add-arrow"><Icon name="chevron" size={24} /></span>
        <strong>إضافة صفقة جديدة</strong>
        <span className="hp-add-icon"><Icon name="plus" size={34} /></span>
        <span className="hp-button-glint" aria-hidden="true" />
      </button>

      <div className="hp-announcement">
        <span className="hp-announcement-icon"><Icon name="rocket" size={26} /></span>
        <span>{data.announcement || "ابدأ رحلة جديدة نحو تحقيق أهدافك"}</span>
      </div>

      <GoldWaves />
    </main>
  );
}
