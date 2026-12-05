import React, { useState } from "react";

export type SalimNavKey =
  | "home"
  | "admin"
  | "assistant"
  | "channels"
  | "stations"
  | "settings";

export type SalimBottomNavProps = {
  /** Keys of the tabs that the EXISTING app permission/UI logic allows this account to see.
   * Do not calculate roles or permissions inside this component.
   */
  visibleKeys: SalimNavKey[];
  /** Currently selected route/tab from the existing app navigation. */
  active: SalimNavKey;
  /** Connect this callback to the app's existing navigation function. */
  onNavigate: (key: SalimNavKey) => void;
  className?: string;
};

const NAV_ITEMS: { key: SalimNavKey; label: string; icon: React.ReactNode }[] = [
  {
    key: "home",
    label: "الرئيسية",
    icon: <><path d="M3 11 12 3.8 21 11" /><path d="M5.5 10v10h13V10M9.5 20v-6h5v6" /></>,
  },
  {
    key: "admin",
    label: "الإدارة",
    icon: <><path d="M12 2.5 20 6v5.3c0 5-3.3 8.5-8 10.2-4.7-1.7-8-5.2-8-10.2V6l8-3.5Z" /><path d="m8.3 12 2.4 2.4 5-5.1" /></>,
  },
  {
    key: "assistant",
    label: "المساعد الذكي",
    icon: <><path d="m12 2 1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2Z" /><path d="m19 14 .9 2.4 2.6.9-2.6.9L19 21l-.9-2.7-2.6-.9 2.6-.9L19 14Z" /><path d="m5 15 .8 2.1 2.2.8-2.2.8L5 21l-.8-2.3L2 17.9l2.2-.8L5 15Z" /></>,
  },
  {
    key: "channels",
    label: "القنوات",
    icon: <><circle cx="9" cy="8" r="3.3" /><path d="M2.5 20v-1.5a4.5 4.5 0 0 1 4.5-4.5h4a4.5 4.5 0 0 1 4.5 4.5V20h-13Z" /><path d="M16 5a3.3 3.3 0 0 1 0 6.4M17 14c2.5.4 4.2 2.1 4.2 4.5V20" /></>,
  },
  {
    key: "stations",
    label: "المحطات",
    icon: <><path d="M12 21s7-7.1 7-12a7 7 0 1 0-14 0c0 4.9 7 12 7 12Z" /><circle cx="12" cy="9" r="2.4" /></>,
  },
  {
    key: "settings",
    label: "الإعدادات",
    icon: <><path d="m12 2 2 2.2 3-.1 1 2.8 2.6 1.5-.8 2.9.8 2.9-2.6 1.5-1 2.8-3-.1-2 2.2-2-2.2-3 .1-1-2.8-2.6-1.5.8-2.9-.8-2.9L7 6.9l1-2.8 3 .1L12 2Z" /><circle cx="12" cy="11.5" r="3" /></>,
  },
];

function NavIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg className="salim-nav__icon" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/**
 * Gold capsule navigation matching the supplied reference image.
 * Visibility is supplied by the app's EXISTING permission-controlled UI.
 * This component intentionally contains NO role/permission logic.
 */
export default function SalimBottomNav({
  visibleKeys,
  active,
  onNavigate,
  className = "",
}: SalimBottomNavProps) {
  const [pressedKey, setPressedKey] = useState<SalimNavKey | null>(null);

  // Keep the reference image's right-to-left order while removing hidden tabs
  // completely, so the remaining tabs are evenly distributed with no gaps.
  const visibleItems = NAV_ITEMS.filter((item) => visibleKeys.includes(item.key));

  return (
    <>
      <style>{styles}</style>
      <nav className={`salim-nav ${className}`} style={{ "--salim-visible-count": Math.max(1, visibleItems.length) } as React.CSSProperties} dir="rtl" aria-label="التنقل الرئيسي">
        <span className="salim-nav__rim" aria-hidden="true" />
        {visibleItems.map((item) => {
          const selected = active === item.key;
          const pressed = pressedKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={[
                "salim-nav__item",
                selected ? "is-active" : "",
                pressed ? "is-pressed" : "",
              ].filter(Boolean).join(" ")}
              aria-current={selected ? "page" : undefined}
              onPointerDown={() => setPressedKey(item.key)}
              onPointerUp={() => setPressedKey(null)}
              onPointerCancel={() => setPressedKey(null)}
              onPointerLeave={() => setPressedKey(null)}
              onClick={() => onNavigate(item.key)}
            >
              <span className="salim-nav__icon-wrap">
                <NavIcon>{item.icon}</NavIcon>
                {selected && <span className="salim-nav__halo" />}
                {pressed && <span className="salim-nav__ripple" />}
              </span>
              <span className="salim-nav__label">{item.label}</span>
              {selected && <span className="salim-nav__indicator" />}
            </button>
          );
        })}
      </nav>
    </>
  );
}

const styles = `
.salim-nav {
  --salim-gold: #ffc629;
  position: relative;
  isolation: isolate;
  display: grid;
  /* Auto-fit the visible tabs: 4 visible tabs get 4 equal columns, etc. */
  grid-template-columns: repeat(var(--salim-visible-count, 6), minmax(0, 1fr));
  align-items: stretch;
  width: min(96%, 1100px);
  min-height: clamp(88px, 14vw, 126px);
  margin-inline: auto;
  padding: 9px 10px 12px;
  overflow: visible;
  border: 1.5px solid rgba(255,195,47,.82);
  border-radius: 999px;
  background: linear-gradient(180deg,rgba(28,17,5,.97),rgba(5,5,5,.98) 52%,rgba(19,12,4,.97));
  box-shadow: inset 0 1px 0 rgba(255,239,177,.38),
    inset 0 -2px 8px rgba(255,176,20,.14),
    0 0 7px rgba(255,186,30,.65), 0 0 22px rgba(255,174,0,.22);
}
.salim-nav::before {
  content:""; position:absolute; inset:3px; z-index:-1; border-radius:inherit;
  border:1px solid rgba(255,226,140,.13); pointer-events:none;
}
.salim-nav__rim {
  position:absolute; inset:-2px; border-radius:inherit; padding:2px; pointer-events:none;
  background:conic-gradient(from 0deg,transparent 0 67%,rgba(255,226,143,.95) 70%,
    rgba(255,173,0,.08) 74%,transparent 80% 100%);
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
  -webkit-mask-composite:xor; mask-composite:exclude;
  opacity:.8; animation:salim-nav-rim 9s linear infinite;
}
.salim-nav__item {
  position:relative; display:flex; min-width:0; flex-direction:column; align-items:center;
  justify-content:center; gap:clamp(3px,.7vw,8px); padding:7px 2px 9px;
  border:0; border-radius:999px; color:rgba(255,255,255,.96); background:transparent;
  font:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; touch-action:manipulation;
  transition:color .25s ease,transform .25s ease,filter .25s ease;
}
.salim-nav__item:active,.salim-nav__item.is-pressed { transform:scale(.92); }
.salim-nav__icon-wrap {
  position:relative; display:grid; place-items:center; width:clamp(35px,5.5vw,53px);
  height:clamp(35px,5.5vw,53px); flex:0 0 auto; color:currentColor;
  transition:transform .32s cubic-bezier(.2,.8,.2,1),color .25s ease;
}
.salim-nav__icon { position:relative; z-index:2; display:block; width:100%; height:100%; overflow:visible; }
.salim-nav__label {
  position:relative; z-index:2; display:block; max-width:100%; overflow:hidden;
  color:currentColor; font-size:clamp(11px,2.05vw,20px); font-weight:600;
  line-height:1.25; white-space:nowrap; text-overflow:ellipsis;
  transition:color .25s ease,text-shadow .25s ease;
}
.salim-nav__item.is-active { color:var(--salim-gold); filter:drop-shadow(0 0 5px rgba(255,193,31,.45)); }
.salim-nav__item.is-active .salim-nav__icon-wrap { transform:translateY(-2px) scale(1.06); }
.salim-nav__halo {
  position:absolute; z-index:1; inset:-17px -12px; border:1px solid rgba(255,202,55,.55);
  border-radius:50%; background:radial-gradient(ellipse,rgba(255,194,32,.19),rgba(255,179,0,.035) 58%,transparent 72%);
  box-shadow:0 0 13px rgba(255,185,21,.22),inset 0 0 13px rgba(255,195,36,.12);
  animation:salim-nav-halo 3.4s ease-in-out infinite;
}
.salim-nav__ripple {
  position:absolute; z-index:3; inset:-5px; border:2px solid rgba(255,218,112,.95);
  border-radius:50%; pointer-events:none; animation:salim-nav-ripple .55s ease-out forwards;
}
.salim-nav__item.is-active .salim-nav__label { text-shadow:0 0 9px rgba(255,194,37,.55); }
.salim-nav__indicator {
  position:absolute; left:13%; right:13%; bottom:-7px; height:5px; border-radius:999px;
  background:linear-gradient(90deg,#ffad00,#fff0a0 48%,#ffb600);
  box-shadow:0 0 6px #ffc52d,0 0 15px rgba(255,183,0,.9);
  animation:salim-nav-indicator .32s ease-out both;
}
.salim-nav__item:focus-visible { outline:2px solid #ffe89a; outline-offset:-4px; }
@keyframes salim-nav-rim { to { transform:rotate(360deg); } }
@keyframes salim-nav-halo { 0%,100% {opacity:.62;transform:scale(.96)} 50% {opacity:1;transform:scale(1.04)} }
@keyframes salim-nav-ripple { from { transform:scale(.35); opacity:.95; } to { transform:scale(1.65); opacity:0; } }
@keyframes salim-nav-indicator { from {transform:scaleX(.35);opacity:.35} to {transform:scaleX(1);opacity:1} }
@media(max-width:420px) {
  .salim-nav { width:98%; min-height:82px; padding:7px 5px 10px; }
  .salim-nav__item { gap:3px; padding-inline:0; }
  .salim-nav__icon-wrap { width:32px; height:32px; }
  .salim-nav__label { font-size:clamp(9px,2.6vw,11px); letter-spacing:-.15px; }
  .salim-nav__halo { inset:-12px -8px; }
}
@media(min-width:700px) {
  .salim-nav { min-height:118px; padding-inline:20px; }
  .salim-nav__label { font-size:19px; }
}
@media(prefers-reduced-motion:reduce) {
  .salim-nav *, .salim-nav *::before, .salim-nav *::after {
    animation-duration:.01ms!important; animation-iteration-count:1!important; transition-duration:.01ms!important;
  }
}
`;
