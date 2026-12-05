import React, { useState, useLayoutEffect, useRef } from './samiReactShim.ts';
import SalimLoginMotion from './SalimLoginMotion.tsx';

export interface SalimLoginProps {
  onLoginSuccess: (user: any) => void;
  onAuthenticate: (username: string, password: string) => Promise<{
    success: boolean;
    user?: any;
    error?: string;
  }>;
  onGuestLogin: () => Promise<any>;
}

const LOGIN_BG_IMAGE = '/assets/aistudio/salim-login-bg.webp';
const LOGIN_BG_FALLBACK = '/assets/aistudio/file_000000008414820889c0f46f1afaf871_9736776e.png';

function isImagePredecoded(src: string): boolean {
  if (typeof window === 'undefined') return false;
  const statusMap = (window as any).__salimPredecodedStatus;
  if (statusMap && statusMap[src] === 'ready') return true;
  const refs = (window as any).__salimPredecodedImages;
  const cached = refs && refs[src];
  return Boolean(cached && cached.complete && cached.naturalWidth > 0);
}

/**
 * Traces a continuous, uniform-speed golden luminous line directly along the
 * pill perimeter of an input box or button with zero corner distortion.
 */
const PerimeterBorderTracer: React.FC<{
  gradId: string;
  variant?: 'input' | 'guest';
  delayed?: boolean;
}> = ({ gradId, variant = 'input', delayed = false }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const measure = () => {
      const w = Math.round(el.clientWidth || el.getBoundingClientRect().width);
      const h = Math.round(el.clientHeight || el.getBoundingClientRect().height);
      if (w > 20 && h > 16) {
        setDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };

    measure();
    const rafId =
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(measure) : 0;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const ready = dims.w > 20 && dims.h > 16;
  const pad = 2.5;
  const rw = Math.max(20, dims.w - pad * 2);
  const rh = Math.max(16, dims.h - pad * 2);
  const r = rh / 2;

  return (
    <div ref={hostRef} className="salim-webp-tracer-host" aria-hidden="true">
      {ready && (
        <svg
          width={dims.w}
          height={dims.h}
          viewBox={`0 0 ${dims.w} ${dims.h}`}
          className={`salim-webp-tracer-svg ${
            variant === 'guest' ? 'is-guest' : 'is-input'
          } ${delayed ? 'is-delayed' : ''}`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.35" />
              <stop offset="35%" stopColor="#fde047" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#fffbeb" stopOpacity="1" />
              <stop offset="65%" stopColor="#fbbf24" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#d97706" stopOpacity="0.35" />
            </linearGradient>
          </defs>

          {/* Soft ambient aura line tracing directly over the pill border */}
          <rect
            x={pad}
            y={pad}
            width={rw}
            height={rh}
            rx={r}
            ry={r}
            fill="none"
            stroke="#fbbf24"
            strokeOpacity="0.28"
            strokeWidth="2.6"
            strokeLinecap="round"
            pathLength={1000}
            strokeDasharray="215 785"
            className="salim-webp-tracer-aura"
          />

          {/* Crisp bright white-gold edge line gliding around the full perimeter */}
          <rect
            x={pad}
            y={pad}
            width={rw}
            height={rh}
            rx={r}
            ry={r}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="1.45"
            strokeLinecap="round"
            pathLength={1000}
            strokeDasharray="205 795"
            className="salim-webp-tracer-core"
          />
        </svg>
      )}
    </div>
  );
};

export const SamiPremiumLogin: React.FC<SalimLoginProps> = ({
  onLoginSuccess,
  onAuthenticate,
  onGuestLogin,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [bgSrc, setBgSrc] = useState(LOGIN_BG_IMAGE);
  const [bgReady, setBgReady] = useState(() => isImagePredecoded(LOGIN_BG_IMAGE));
  const bgImgRef = useRef<HTMLImageElement | null>(null);

  useLayoutEffect(() => {
    if (bgReady) return;
    let cancelled = false;
    const finishReady = () => {
      if (!cancelled) setBgReady(true);
    };
    const el = bgImgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      if (typeof el.decode === 'function') {
        el.decode().then(finishReady, finishReady);
      } else {
        finishReady();
      }
    }
    const fallbackTimer = window.setTimeout(finishReady, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [bgReady, bgSrc]);

  const handleBgLoad = () => {
    const el = bgImgRef.current;
    if (el && typeof el.decode === 'function') {
      el.decode().then(
        () => setBgReady(true),
        () => setBgReady(true)
      );
    } else {
      setBgReady(true);
    }
  };

  const handleBgError = () => {
    if (bgSrc !== LOGIN_BG_FALLBACK) {
      setBgSrc(LOGIN_BG_FALLBACK);
    } else {
      setBgReady(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || guestLoading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await onAuthenticate(username, password);
      setLoading(false);
      if (res && res.success && res.user) {
        onLoginSuccess(res.user);
      } else {
        setError((res && res.error) || 'اسم المستخدم أو كلمة المرور غير صحيحة.');
      }
    } catch {
      setLoading(false);
      setError('تعذر التحقق من بيانات الدخول، يرجى المحاولة مرة أخرى.');
    }
  };

  const handleGuest = async () => {
    if (loading || guestLoading) return;
    setError(null);
    setGuestLoading(true);
    try {
      const guestUser = await onGuestLogin();
      setGuestLoading(false);
      onLoginSuccess(guestUser);
    } catch (err) {
      setGuestLoading(false);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر الدخول كضيف، يرجى المحاولة مرة أخرى.'
      );
    }
  };

  const anyBusy = loading || guestLoading;

  return (
    <div dir="rtl" className="salim-webp-login-stage">
      {/* Subtle ambient backdrop continuation for wide desktop screens */}
      <div className="salim-webp-ambient-bg" aria-hidden="true">
        {bgReady && (
          <img
            src={bgSrc}
            alt=""
            width={877}
            height={1792}
            decoding="async"
            referrerPolicy="no-referrer"
            className="salim-webp-ambient-img"
          />
        )}
        <div className="salim-webp-ambient-scrim" />
      </div>

      {/* Exact 877:1792 locked stage frame revealed only once artwork is decoded */}
      <div className={`salim-webp-frame ${bgReady ? 'is-ready' : 'is-loading'}`}>
        <img
          ref={bgImgRef}
          src={bgSrc}
          alt="Salim Luxury Login"
          width={877}
          height={1792}
          loading="eager"
          decoding="sync"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          onLoad={handleBgLoad}
          onError={handleBgError}
          className="salim-webp-media"
        />

        {/* Animated transparent artwork overlays (below interactive form layer) */}
        <SalimLoginMotion />

        {/* Seamless interactive form overlay aligned inside the card border */}
        <div className="salim-webp-card-overlay">
          {error && (
            <div role="alert" className="salim-webp-error">
              <svg
                viewBox="0 0 24 24"
                width={16}
                height={16}
                className="w-4 h-4 shrink-0 text-rose-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="salim-webp-form">
            {/* Username Field with Full-Perimeter Medium-Speed Edge Light */}
            <div className="salim-webp-field">
              <label htmlFor="salim-username" className="salim-webp-label">
                اسم المستخدم (Username)
              </label>
              <div className="salim-webp-input-wrap">
                <PerimeterBorderTracer gradId="salimUserBorderGrad" variant="input" />
                <div className="salim-webp-input-inner">
                  <span className="salim-webp-input-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width={16} height={16} className="w-4 h-4" fill="currentColor">
                      <path d="M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4Zm0 2.1c-4.1 0-7.5 2.1-7.5 4.7 0 .8.6 1.4 1.4 1.4h12.2c.8 0 1.4-.6 1.4-1.4 0-2.6-3.4-4.7-7.5-4.7Z" />
                    </svg>
                  </span>
                  <input
                    id="salim-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="أدخل اسم المستخدم المصرح به"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="salim-webp-input"
                  />
                </div>
              </div>
            </div>

            {/* Password Field with Full-Perimeter Medium-Speed Edge Light */}
            <div className="salim-webp-field">
              <label htmlFor="salim-password" className="salim-webp-label">
                كلمة المرور (Password)
              </label>
              <div className="salim-webp-input-wrap">
                <PerimeterBorderTracer gradId="salimPassBorderGrad" variant="input" delayed />
                <div className="salim-webp-input-inner">
                  <span className="salim-webp-input-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width={16} height={16} className="w-4 h-4" fill="currentColor">
                      <path d="M17 10h-1V7a4 4 0 0 0-8 0v3H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2Zm-7-3a2 2 0 1 1 4 0v3h-4V7Zm2 10.2a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z" />
                    </svg>
                  </span>
                  <input
                    id="salim-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور"
                    required
                    autoComplete="current-password"
                    className="salim-webp-input salim-webp-input-pw"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="salim-webp-eye-btn"
                  >
                    {showPassword ? (
                      <svg
                        viewBox="0 0 24 24"
                        width={16}
                        height={16}
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-6.5 0-10-8-10-8a19.7 19.7 0 0 1 5.06-6.94M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 8 10 8a19.8 19.8 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                        <path d="m2 2 20 20" />
                      </svg>
                    ) : (
                      <svg
                        viewBox="0 0 24 24"
                        width={16}
                        height={16}
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Primary Gold Login Button with Fade-In/Out Glow + Medium-Speed Sheen */}
            <button
              type="submit"
              disabled={anyBusy}
              className="salim-webp-submit-btn"
            >
              <span className="salim-webp-btn-fade-glow" aria-hidden="true" />
              <span className="salim-webp-btn-sheen" aria-hidden="true" />
              <span className="salim-webp-btn-gloss" aria-hidden="true" />
              <span className="salim-webp-btn-content">
                {loading ? (
                  <span className="salim-webp-spinner" />
                ) : (
                  <>
                    <span>تسجيل الدخول</span>
                    <svg
                      viewBox="0 0 24 24"
                      width={16}
                      height={16}
                      className="salim-webp-btn-arrow w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                      <polyline points="10 17 5 12 10 7" />
                      <line x1="5" y1="12" x2="17" y2="12" />
                    </svg>
                  </>
                )}
              </span>
            </button>

            {/* Divider */}
            <div className="salim-webp-divider">
              <span className="salim-webp-divider-line" aria-hidden="true" />
              <span className="salim-webp-divider-text">أو</span>
              <span className="salim-webp-divider-line" aria-hidden="true" />
            </div>

            {/* Guest Login Button with Full-Perimeter Medium-Speed Edge Light */}
            <button
              type="button"
              disabled={anyBusy}
              onClick={handleGuest}
              className="salim-webp-guest-btn"
            >
              <PerimeterBorderTracer gradId="salimGuestBorderGrad" variant="guest" />
              <span className="salim-webp-guest-inner">
                {guestLoading ? (
                  <span className="salim-webp-guest-spinner" />
                ) : (
                  <>
                    <svg
                      viewBox="0 0 24 24"
                      width={16}
                      height={16}
                      className="w-4 h-4 text-amber-400 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <line x1="19" y1="8" x2="19" y2="14" />
                      <line x1="22" y1="11" x2="16" y2="11" />
                    </svg>
                    <span>الدخول كضيف</span>
                  </>
                )}
              </span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

if (typeof window !== 'undefined') {
  (window as any).SamiPremiumLogin = SamiPremiumLogin;
  try {
    window.dispatchEvent(new CustomEvent('sami_premium_login_ready'));
  } catch {}
}

export default SamiPremiumLogin;
