import React from "react";

/**
 * SalimLoginMotion
 * Add this component INSIDE the existing login artwork/container.
 *
 * The parent container must be position: relative; overflow: hidden;
 * and should preserve the original artwork's aspect ratio (752 / 1536).
 *
 * Example:
 * <div className="login-screen-art">
 *   <img className="login-background" src="/your-existing-login-image.png" alt="" />
 *   <SalimLoginMotion />
 *   ...your existing interactive login form...
 * </div>
 *
 * This component only adds transparent animated overlays. It does not replace
 * the background image, change Firebase/authentication, or move existing UI.
 */

const styles = `
.salim-motion-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  isolation: isolate;
}
.salim-motion-layer * { box-sizing: border-box; }

.salim-motion-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

/* Fine gold dust */
.salim-dust {
  position: absolute;
  inset: 0;
}
.salim-dust i {
  position: absolute;
  left: var(--x);
  top: var(--y);
  width: var(--s, 3px);
  height: var(--s, 3px);
  border-radius: 50%;
  background: #ffe6a3;
  box-shadow: 0 0 5px 2px #ffb52d, 0 0 13px #ff9f18;
  opacity: .25;
  animation: salimDustFloat var(--duration, 5s) ease-in-out infinite alternate;
  animation-delay: var(--delay, 0s);
}
@keyframes salimDustFloat {
  0% { transform: translate3d(0, 8px, 0) scale(.65); opacity: .12; }
  55% { opacity: .9; }
  100% { transform: translate3d(var(--drift, 12px), -20px, 0) scale(1.35); opacity: .25; }
}

/* Moving data paths across the world map */
.salim-map-route {
  fill: none;
  stroke: #ffc857;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-dasharray: 3 9;
  opacity: .7;
  filter: drop-shadow(0 0 3px #ffb52d);
}
.salim-data-dot {
  fill: #fff4c4;
  filter: drop-shadow(0 0 4px #ffbd3d) drop-shadow(0 0 9px #ff9d00);
}
.salim-dot-a { offset-path: path("M 35 155 Q 180 60 300 112 T 510 128"); animation: salimTravel 5.5s linear infinite; }
.salim-dot-b { offset-path: path("M 510 128 Q 300 60 180 115 T 35 155"); animation: salimTravel 6.2s linear infinite; animation-delay: -2.7s; }
.salim-dot-c { offset-path: path("M 95 205 Q 270 90 440 160"); animation: salimTravel 4.8s linear infinite; animation-delay: -1.4s; }
@keyframes salimTravel {
  from { offset-distance: 0%; opacity: .15; }
  12% { opacity: 1; }
  88% { opacity: 1; }
  to { offset-distance: 100%; opacity: .15; }
}

/* Logo orbit: align to the logo area in the supplied 752x1536 artwork */
.salim-logo-orbit {
  fill: none;
  stroke: #ffd36c;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-dasharray: 78 520;
  filter: drop-shadow(0 0 4px #ffbd3c) drop-shadow(0 0 10px #f6a51b);
  transform-origin: 50% 50%;
  animation: salimOrbit 6s linear infinite;
}
.salim-logo-orbit--thin {
  stroke: #fff0b1;
  stroke-width: 1.2;
  stroke-dasharray: 24 575;
  opacity: .8;
  animation-duration: 9s;
  animation-direction: reverse;
}
@keyframes salimOrbit { to { transform: rotate(360deg); } }

/* Traveling glow around the login panel frame */
.salim-frame-glow {
  fill: none;
  stroke: #ffd36b;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-dasharray: 72 2350;
  filter: drop-shadow(0 0 4px #ffc34b) drop-shadow(0 0 12px #f4a51c);
  animation: salimFrameTravel 7s linear infinite;
}
@keyframes salimFrameTravel { to { stroke-dashoffset: -2422; } }

/* Gold sheen over the existing login button */
.salim-button-glint {
  position: absolute;
  left: 10%;
  top: 63.1%;
  width: 80%;
  height: 6.4%;
  border-radius: 999px;
  overflow: hidden;
}
.salim-button-glint::after {
  content: "";
  position: absolute;
  top: -45%;
  bottom: -45%;
  left: -42%;
  width: 25%;
  background: linear-gradient(90deg, transparent, rgba(255,255,235,.88), rgba(255,215,120,.42), transparent);
  transform: skewX(-22deg);
  filter: blur(2px);
  animation: salimButtonSweep 4s ease-in-out infinite;
}
@keyframes salimButtonSweep {
  0%, 28% { left: -42%; opacity: 0; }
  42% { opacity: .95; }
  76%, 100% { left: 125%; opacity: 0; }
}

/* Animated decorative candlesticks, kept near the outer edges so they
   don't cover the logo, labels, inputs, or buttons. */
.salim-candles {
  position: absolute;
  inset: 0;
  opacity: .82;
}
.salim-candle {
  position: absolute;
  bottom: var(--bottom);
  left: var(--left);
  width: var(--width, 5px);
  height: var(--height, 34px);
  border-radius: 1px;
  background: var(--candle-color);
  box-shadow: 0 0 7px var(--candle-color);
  transform-origin: center bottom;
  animation: salimCandlePulse var(--speed, 2.8s) ease-in-out infinite alternate;
  animation-delay: var(--delay, 0s);
}
.salim-candle::before {
  content: "";
  position: absolute;
  left: 50%;
  top: -35%;
  width: 1px;
  height: 170%;
  transform: translateX(-50%);
  background: var(--candle-color);
  opacity: .9;
}
@keyframes salimCandlePulse {
  0% { transform: scaleY(.72); opacity: .55; }
  100% { transform: scaleY(1.13); opacity: 1; }
}

/* Respect accessibility and battery-friendly reduced-motion settings */
@media (prefers-reduced-motion: reduce) {
  .salim-motion-layer *,
  .salim-motion-layer *::before,
  .salim-motion-layer *::after {
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
}
`;

const candleSpecs = [
  ["1.5%", "78%", "25px", "48px", "#00e879", "2.5s", "-.4s"],
  ["5%", "79%", "5px", "30px", "#ff3d50", "3.1s", "-1.1s"],
  ["8%", "80%", "5px", "42px", "#00df70", "2.8s", "-.7s"],
  ["91%", "80%", "5px", "38px", "#00e879", "2.7s", "-1.5s"],
  ["95%", "79%", "5px", "51px", "#ff4056", "3.3s", "-.3s"],
  ["98%", "81%", "5px", "29px", "#00e879", "2.4s", "-1.8s"],
];

export default function SalimLoginMotion() {
  return (
    <>
      <style>{styles}</style>
      <div className="salim-motion-layer" aria-hidden="true">
        <div className="salim-candles">
          {candleSpecs.map(([left, bottom, width, height, color, speed, delay], i) => (
            <span
              className="salim-candle"
              key={i}
              style={{
                left, bottom, width, height,
                "--candle-color": color,
                "--speed": speed,
                "--delay": delay,
              } as React.CSSProperties}
            />
          ))}
        </div>

        <svg
          className="salim-motion-svg"
          viewBox="0 0 752 1536"
          preserveAspectRatio="none"
          focusable="false"
        >
          {/* Decorative data routes over the original world map */}
          <path className="salim-map-route" d="M35 155 Q180 60 300 112 T510 128" />
          <path className="salim-map-route" d="M95 205 Q270 90 440 160" />
          <path className="salim-map-route" d="M180 70 Q340 18 535 95" />
          <circle className="salim-data-dot salim-dot-a" r="3.4" />
          <circle className="salim-data-dot salim-dot-b" r="3" />
          <circle className="salim-data-dot salim-dot-c" r="2.7" />

          {/* Replace these ellipse coordinates only if the logo is elsewhere
              in your existing artwork. */}
          <ellipse className="salim-logo-orbit" cx="376" cy="315" rx="157" ry="49" />
          <ellipse className="salim-logo-orbit salim-logo-orbit--thin" cx="376" cy="315" rx="166" ry="57" />

          {/* Login card frame highlight */}
          <rect
            className="salim-frame-glow"
            x="35"
            y="590"
            width="682"
            height="697"
            rx="54"
          />
        </svg>

        <div className="salim-button-glint" />

        <div className="salim-dust">
          <i style={{ "--x": "7%", "--y": "20%", "--duration": "4.2s", "--drift": "10px" } as React.CSSProperties} />
          <i style={{ "--x": "88%", "--y": "17%", "--duration": "5s", "--drift": "-12px" } as React.CSSProperties} />
          <i style={{ "--x": "16%", "--y": "67%", "--duration": "4.6s", "--drift": "8px" } as React.CSSProperties} />
          <i style={{ "--x": "92%", "--y": "73%", "--duration": "3.9s", "--drift": "-8px" } as React.CSSProperties} />
          <i style={{ "--x": "48%", "--y": "11%", "--duration": "5.4s", "--drift": "7px" } as React.CSSProperties} />
          <i style={{ "--x": "63%", "--y": "91%", "--duration": "4.3s", "--drift": "-10px" } as React.CSSProperties} />
        </div>
      </div>
    </>
  );
}
