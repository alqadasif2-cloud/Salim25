import React, { useEffect, useRef, useState } from "./samiReactShim.ts";
import "./salim-settings.css";

export interface SettingsChallengeState {
  userName?: string;
  initialCapitalCents: number;
  targetBalanceCents: number;
  challengeStarted?: boolean;
  [key: string]: any;
}

export interface SalimSettingsScreenProps {
  challenge: SettingsChallengeState;
  currentUser?: any;
  isGuestLocked?: boolean;
  onLogout?: () => void;
  onSaveSettings: (userName: string, initialCents: number, targetCents: number) => void;
  onResetChallengeClick: () => void;
  onNewChallengeClick: () => void;
  onAvatarUpdated?: (updatedUser: any) => void;
  onOpenInstructions: () => void;
  resolveMediaSync?: (url?: string | null) => string | null;
  resolveMediaAsync?: (url?: string | null) => Promise<string | null>;
  uploadAvatarFn?: (userId: number, file: File) => Promise<any>;
}

const GEAR_3D_SRC = "/assets/settings-gear-3d.jpg";
const CAPITAL_3D_SRC = "/assets/settings-capital-3d.jpg";
const GUIDE_3D_SRC = "/assets/settings-guide-3d.jpg";
const ROCKET_3D_SRC = "/assets/settings-rocket-3d.jpg";
const PRESET_CAPITALS = [50, 100, 250, 500, 1000, 5000] as const;

function normalizeDigits(str: string): string {
  return str
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

function parsePositiveCents(raw: string): { valid: boolean; cents?: number; error?: string } {
  const cleaned = normalizeDigits(raw.trim().replace(/[$،]/g, ","));
  if (!cleaned) return { valid: false, error: "يرجى إدخال قيمة صحيحة." };
  const normalized = cleaned.replace(",", ".");
  const match = normalized.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return { valid: false, error: "يرجى إدخال رقم صحيح أكبر من صفر." };
  const whole = parseInt(match[1], 10);
  const frac = (match[2] ? match[2].padEnd(2, "0") : "00").slice(0, 2);
  const cents = whole * 100 + parseInt(frac, 10);
  if (cents <= 0) return { valid: false, error: "يرجى إدخال رقم أكبر من صفر." };
  return { valid: true, cents };
}

function Icon3dGearFallback() {
  return (
    <svg viewBox="0 0 48 48" width="38" height="38" aria-hidden="true">
      <defs>
        <linearGradient id="ssGearGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="52%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="16" fill="#130f07" stroke="url(#ssGearGold)" strokeWidth="2.4" />
      <circle cx="24" cy="24" r="6" fill="none" stroke="url(#ssGearGold)" strokeWidth="2.6" />
      <path d="M24 5v5M24 38v5M5 24h5M38 24h5" stroke="url(#ssGearGold)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Icon3dRubyReset() {
  return (
    <svg viewBox="0 0 48 48" width="32" height="32" aria-hidden="true">
      <defs>
        <linearGradient id="ssRubyRim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffe4e6" />
          <stop offset="50%" stopColor="#fb7185" />
          <stop offset="100%" stopColor="#9f1239" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="15" fill="rgba(251, 113, 133, 0.14)" stroke="url(#ssRubyRim)" strokeWidth="2.5" />
      <path
        d="M17 20a9 9 0 1 1-1.6 8.2M17 14v6h6"
        fill="none"
        stroke="url(#ssRubyRim)"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SettingsAvatar({
  avatarUrl,
  displayName,
  resolveMediaSync,
  resolveMediaAsync,
}: {
  avatarUrl?: string | null;
  displayName: string;
  resolveMediaSync?: (url?: string | null) => string | null;
  resolveMediaAsync?: (url?: string | null) => Promise<string | null>;
}) {
  const [src, setSrc] = useState<string>(() => {
    if (avatarUrl) {
      const s = resolveMediaSync ? resolveMediaSync(avatarUrl) : avatarUrl;
      if (s) return s;
    }
    return "/app-icon.png";
  });

  useEffect(() => {
    let alive = true;
    if (!avatarUrl) {
      setSrc("/app-icon.png");
      return;
    }
    const sync = resolveMediaSync ? resolveMediaSync(avatarUrl) : avatarUrl;
    if (sync) {
      setSrc(sync);
      return;
    }
    if (resolveMediaAsync) {
      resolveMediaAsync(avatarUrl)
        .then((res) => {
          if (alive) setSrc(res || "/app-icon.png");
        })
        .catch(() => {
          if (alive) setSrc("/app-icon.png");
        });
    }
    return () => {
      alive = false;
    };
  }, [avatarUrl, resolveMediaSync, resolveMediaAsync]);

  return (
    <img
      src={src}
      alt={displayName}
      width={112}
      height={112}
      loading="eager"
      decoding="sync"
      referrerPolicy="no-referrer"
      onError={() => setSrc("/app-icon.png")}
    />
  );
}

export function SalimSettingsScreen({
  challenge,
  currentUser,
  isGuestLocked = false,
  onLogout,
  onSaveSettings,
  onResetChallengeClick,
  onNewChallengeClick,
  onAvatarUpdated,
  onOpenInstructions,
  resolveMediaSync,
  resolveMediaAsync,
  uploadAvatarFn,
}: SalimSettingsScreenProps) {
  const [userName, setUserName] = useState(challenge.userName || "");
  const [initialStr, setInitialStr] = useState((challenge.initialCapitalCents / 100).toString());
  const [targetStr, setTargetStr] = useState((challenge.targetBalanceCents / 100).toString());
  const [savedBanner, setSavedBanner] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [gearErr, setGearErr] = useState(false);
  const [capErr, setCapErr] = useState(false);
  const [guideErr, setGuideErr] = useState(false);
  const [rocketErr, setRocketErr] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setUserName(challenge.userName || "");
    setInitialStr((challenge.initialCapitalCents / 100).toString());
    setTargetStr((challenge.targetBalanceCents / 100).toString());
  }, [challenge]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const flashSaved = () => {
    setSavedBanner(true);
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setSavedBanner(false), 3000);
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !currentUser || !uploadAvatarFn || isGuestLocked) return;
    setErrorMsg(null);
    setUploadingAvatar(true);
    try {
      const updated = await uploadAvatarFn(currentUser.id, file);
      onAvatarUpdated?.(updated);
      flashSaved();
    } catch {
      setErrorMsg("تعذر تحديث الصورة الشخصية.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuestLocked) return;
    setErrorMsg(null);

    const initParsed = parsePositiveCents(initialStr);
    if (!initParsed.valid || initParsed.cents === undefined) {
      setErrorMsg("يرجى إدخال رأس مال أكبر من صفر.");
      return;
    }
    const targetParsed = parsePositiveCents(targetStr);
    if (!targetParsed.valid || targetParsed.cents === undefined) {
      setErrorMsg("يرجى إدخال هدف أكبر من صفر.");
      return;
    }

    onSaveSettings(userName, initParsed.cents, targetParsed.cents);
    flashSaved();
  };

  return (
    <section className="sset-screen" dir="rtl" aria-label="إعدادات الرحلة">
      <div className="sset-bg" aria-hidden="true" />
      <header className="sset-hero">
        <div className="sset-3d-badge" aria-hidden="true">
          {!gearErr ? (
            <img
              src={GEAR_3D_SRC}
              alt=""
              width={1024}
              height={1024}
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              className="sset-3d-img"
              referrerPolicy="no-referrer"
              onError={() => setGearErr(true)}
            />
          ) : (
            <Icon3dGearFallback />
          )}
        </div>
        <div className="sset-hero-copy">
          <h2 className="sset-title">إعدادات الرحلة</h2>
          <p className="sset-subtitle">تخصيص البيانات وإدارة الرحلة الحالية</p>
        </div>
      </header>

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleAvatarChange}
        accept="image/*"
        style={{ display: "none" }}
      />

      <div className="sset-profile-card">
        <div className="sset-profile-right">
          <button
            type="button"
            className="sset-avatar-btn"
            onClick={() => !isGuestLocked && fileInputRef.current?.click()}
            title="تغيير صورتك الشخصية"
            aria-label="تغيير صورتك الشخصية"
          >
            <span className="sset-avatar-aura" aria-hidden="true" />
            <span className="sset-avatar-rim-clip" aria-hidden="true">
              <span className="sset-avatar-rim-spin" />
            </span>
            <span className="sset-avatar-inner">
              <SettingsAvatar
                avatarUrl={currentUser?.avatarUrl}
                displayName={currentUser?.displayName || "Salim"}
                resolveMediaSync={resolveMediaSync}
                resolveMediaAsync={resolveMediaAsync}
              />
            </span>
            <span className="sset-avatar-cam" aria-hidden="true">
              {uploadingAvatar ? (
                <span className="sset-avatar-spinner" />
              ) : (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              )}
            </span>
          </button>

          <div className="sset-profile-meta">
            <div className="sset-profile-name-row">
              <h3 className="sset-profile-name">{currentUser?.displayName || "Salim"}</h3>
              {currentUser?.role === "owner" && (
                <span className="sset-owner-tag">👑 القائد</span>
              )}
            </div>
            <p className="sset-profile-hint">اضغط على الصورة لتغيير صورتك الشخصية في المحادثة</p>
            {currentUser && (
              <p className="sset-profile-handle">
                الحساب النشط: @{currentUser.username} (#{currentUser.id})
              </p>
            )}
          </div>
        </div>

        {onLogout && (
          <button
            type="button"
            onClick={() => !isGuestLocked && onLogout()}
            className="sset-logout-btn"
            title="تسجيل الخروج"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>خروج</span>
          </button>
        )}
      </div>

      {savedBanner && (
        <div className="sset-banner sset-banner--ok" role="status">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>تم حفظ الإعدادات بنجاح.</span>
        </div>
      )}

      {errorMsg && (
        <div className="sset-banner sset-banner--err" role="alert">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="sset-card">
        <div className="sset-card-head">
          <div className="sset-3d-badge sset-3d-badge--sm" aria-hidden="true">
            {!capErr ? (
              <img
                src={CAPITAL_3D_SRC}
                alt=""
                width={1024}
                height={1024}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="sset-3d-img"
                referrerPolicy="no-referrer"
                onError={() => setCapErr(true)}
              />
            ) : (
              <Icon3dGearFallback />
            )}
          </div>
          <div>
            <h3 className="sset-card-title">تكوين رأس المال والأهداف</h3>
            <p className="sset-card-desc">ضبط اسم المتداول ورأس المال والهدف النهائي للرحلة</p>
          </div>
        </div>

        <div className="sset-field">
          <label htmlFor="sset-trader-name" className="sset-label">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>اسم المتداول</span>
          </label>
          <input
            id="sset-trader-name"
            type="text"
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            placeholder="مثال: Salim"
            className="sset-input"
          />
        </div>

        <div className="sset-field">
          <div className="sset-field-head">
            <label htmlFor="sset-initial-cap" className="sset-label">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="1" x2="12" y2="23" />
                <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
              <span>رأس المال الابتدائي ($)</span>
            </label>
            {challenge.challengeStarted && (
              <span className="sset-lock-note">الرحلة قيد التشغيل</span>
            )}
          </div>
          <input
            id="sset-initial-cap"
            type="text"
            inputMode="decimal"
            value={initialStr}
            onChange={(e) => setInitialStr(e.target.value)}
            disabled={Boolean(challenge.challengeStarted)}
            placeholder="500"
            dir="ltr"
            className="sset-input sset-input--mono"
          />
          {!challenge.challengeStarted ? (
            <div className="sset-presets">
              {PRESET_CAPITALS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setInitialStr(amt.toString())}
                  className={`sset-preset-btn${initialStr === amt.toString() ? " is-selected" : ""}`}
                >
                  ${amt}
                </button>
              ))}
            </div>
          ) : (
            <p className="sset-field-hint">
              لتعديل رأس المال لرحلةٍ جارية، استخدم زر{" "}
              <strong style={{ color: "#fbbf24" }}>"ابدأ رحلة جديدة"</strong>{" "}
              بالأسفل.
            </p>
          )}
        </div>

        <div className="sset-field">
          <label htmlFor="sset-target-bal" className="sset-label">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10eb90" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="6" />
              <circle cx="12" cy="12" r="2" />
            </svg>
            <span>الهدف النهائي ($)</span>
          </label>
          <input
            id="sset-target-bal"
            type="text"
            inputMode="decimal"
            value={targetStr}
            onChange={(e) => setTargetStr(e.target.value)}
            placeholder="3000"
            dir="ltr"
            className="sset-input sset-input--mono"
          />
        </div>

        <button type="submit" className="sset-save-btn">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
            <polyline points="17 21 17 13 7 13 7 21" />
            <polyline points="7 3 7 8 15 8" />
          </svg>
          <span>حفظ الإعدادات</span>
        </button>
      </form>

      <div className="sset-section-wrap">
        <h3 className="sset-section-label">دليل وقواعد الرحلة</h3>
        <button
          type="button"
          onClick={() => !isGuestLocked && onOpenInstructions()}
          className="sset-action-card sset-action-card--guide"
        >
          <div className="sset-action-right">
            <div className="sset-3d-badge sset-3d-badge--sm" aria-hidden="true">
              {!guideErr ? (
                <img
                  src={GUIDE_3D_SRC}
                  alt=""
                  width={1024}
                  height={1024}
                  loading="eager"
                  decoding="sync"
                  fetchPriority="high"
                  className="sset-3d-img"
                  referrerPolicy="no-referrer"
                  onError={() => setGuideErr(true)}
                />
              ) : (
                <Icon3dGearFallback />
              )}
            </div>
            <div className="sset-action-copy">
              <h4 className="sset-action-title">📖 التعليمات والإرشادات</h4>
              <p className="sset-action-desc">
                دليل وقواعد رحلة التداول الكامل وجدول استراتيجية النمو المتراكم (150 صفقة).
              </p>
            </div>
          </div>
          <span className="sset-chevron" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </span>
        </button>
      </div>

      <div className="sset-section-wrap">
        <h3 className="sset-section-label">إدارة الرحلة والبيانات</h3>

        <button
          type="button"
          onClick={() => !isGuestLocked && onNewChallengeClick()}
          className="sset-action-card"
        >
          <div className="sset-action-right">
            <div className="sset-3d-badge sset-3d-badge--sm" aria-hidden="true">
              {!rocketErr ? (
                <>
                  <img
                    src={ROCKET_3D_SRC}
                    alt=""
                    width={1024}
                    height={1024}
                    loading="eager"
                    decoding="sync"
                    fetchPriority="high"
                    className="sset-3d-img sset-3d-img--rocket"
                    referrerPolicy="no-referrer"
                    onError={() => setRocketErr(true)}
                  />
                  <span className="sset-rocket-thruster" />
                </>
              ) : (
                <Icon3dGearFallback />
              )}
            </div>
            <div className="sset-action-copy">
              <h4 className="sset-action-title">ابدأ رحلة جديدة</h4>
              <p className="sset-action-desc">
                إنشاء رحلة جديدة برأس مال مختلف وإعادة ضبط الـ 150 محطة.
              </p>
            </div>
          </div>
          <span className="sset-chevron" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </span>
        </button>

        <button
          type="button"
          onClick={() => !isGuestLocked && onResetChallengeClick()}
          className="sset-action-card sset-action-card--rose"
        >
          <div className="sset-action-right">
            <div className="sset-3d-badge sset-3d-badge--sm sset-3d-badge--rose" aria-hidden="true">
              <Icon3dRubyReset />
            </div>
            <div className="sset-action-copy">
              <h4 className="sset-action-title sset-action-title--rose">إعادة الرحلة</h4>
              <p className="sset-action-desc">
                إعادة جميع المحطات إلى حالتها الأولية وحذف سجل الصفقات.
              </p>
            </div>
          </div>
          <span className="sset-chevron sset-chevron--rose" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </span>
        </button>
      </div>
    </section>
  );
}

if (typeof window !== "undefined") {
  (window as any).SalimSettingsScreen = SalimSettingsScreen;
  try {
    window.dispatchEvent(new CustomEvent("salim_settings_ready"));
  } catch {}
}

export default SalimSettingsScreen;
