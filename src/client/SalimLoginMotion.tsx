import React from './samiReactShim.ts';

/**
 * SalimLoginMotion
 * Transparent, pointer-events-none animated overlay aligned to the
 * 877x1792 (752x1536 aspect) Salim login artwork.
 *
 * Styles are defined in /assets/sami-login-fx.css so re-renders of the
 * parent login form never re-inject <style> or interrupt running animations.
 */

type CandleSpec = readonly [
  left: string,
  bottom: string,
  width: string,
  height: string,
  color: string,
  speed: string,
  delay: string,
];

const CANDLE_SPECS: readonly CandleSpec[] = [
  // Upper-left background candlestick zone
  ['2.2%', '77%', '5px', '46px', '#00e879', '2.5s', '-0.4s'],
  ['5.6%', '78%', '5px', '30px', '#ff3d50', '3.1s', '-1.1s'],
  ['9.0%', '79%', '5px', '42px', '#00df70', '2.8s', '-0.7s'],
  // Upper-right background candlestick zone (above the golden bull)
  ['82.5%', '90%', '5px', '34px', '#00e879', '2.7s', '-1.5s'],
  ['89.5%', '91%', '5px', '44px', '#ff4056', '3.3s', '-0.3s'],
  ['94.5%', '92%', '5px', '28px', '#00e879', '2.4s', '-1.8s'],
];

type DustSpec = readonly [
  x: string,
  y: string,
  duration: string,
  drift: string,
  delay: string,
];

const DUST_SPECS: readonly DustSpec[] = [
  ['7%', '20%', '4.2s', '10px', '0s'],
  ['88%', '17%', '5.0s', '-12px', '-1.3s'],
  ['2.8%', '56%', '4.6s', '8px', '-0.8s'],
  ['96.6%', '68%', '3.9s', '-8px', '-2.1s'],
  ['48%', '10%', '5.4s', '7px', '-1.7s'],
  ['63%', '91%', '4.3s', '-10px', '-0.5s'],
];

const MAP_ROUTE_A = 'M 35 155 Q 180 60 300 112 T 510 128';
const MAP_ROUTE_B = 'M 510 128 Q 300 60 180 115 T 35 155';
const MAP_ROUTE_C = 'M 95 205 Q 270 90 440 160';
const MAP_ROUTE_D = 'M 180 70 Q 340 18 535 95';

const SalimLoginMotionBase: React.FC = () => {
  return (
    <div className="salim-motion-layer" aria-hidden="true">
      {/* Animated background candlesticks strictly in chart corners */}
      <div className="salim-candles">
        {CANDLE_SPECS.map(([left, bottom, width, height, color, speed, delay], i) => (
          <span
            className="salim-candle"
            key={i}
            style={
              {
                left,
                bottom,
                width,
                height,
                '--candle-color': color,
                '--speed': speed,
                '--delay': delay,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* Precision vector layer matching 752x1536 (877x1792) artwork proportions */}
      <svg
        className="salim-motion-svg"
        viewBox="0 0 752 1536"
        preserveAspectRatio="none"
        focusable="false"
      >
        {/* World map financial communication routes & cross-Android SVG motion dots */}
        <path className="salim-map-route" d={MAP_ROUTE_A} />
        <path className="salim-map-route" d={MAP_ROUTE_C} />
        <path className="salim-map-route" d={MAP_ROUTE_D} />

        <circle className="salim-data-dot" r="3.4">
          <animateMotion dur="5.5s" repeatCount="indefinite" path={MAP_ROUTE_A} />
          <animate
            attributeName="opacity"
            values="0.15;1;1;0.15"
            keyTimes="0;0.12;0.88;1"
            dur="5.5s"
            repeatCount="indefinite"
          />
        </circle>

        <circle className="salim-data-dot" r="3.0">
          <animateMotion
            dur="6.2s"
            begin="-2.7s"
            repeatCount="indefinite"
            path={MAP_ROUTE_B}
          />
          <animate
            attributeName="opacity"
            values="0.15;1;1;0.15"
            keyTimes="0;0.12;0.88;1"
            dur="6.2s"
            begin="-2.7s"
            repeatCount="indefinite"
          />
        </circle>

        <circle className="salim-data-dot" r="2.7">
          <animateMotion
            dur="4.8s"
            begin="-1.4s"
            repeatCount="indefinite"
            path={MAP_ROUTE_C}
          />
          <animate
            attributeName="opacity"
            values="0.15;1;1;0.15"
            keyTimes="0;0.12;0.88;1"
            dur="4.8s"
            begin="-1.4s"
            repeatCount="indefinite"
          />
        </circle>

        {/* Dual golden light trails gliding along the tilted ring around the Salim logo */}
        <g transform="rotate(5.5 376 362)">
          <ellipse
            className="salim-logo-orbit"
            cx="376"
            cy="362"
            rx="168"
            ry="46"
            pathLength={1000}
          />
          <ellipse
            className="salim-logo-orbit salim-logo-orbit--thin"
            cx="376"
            cy="362"
            rx="178"
            ry="54"
            pathLength={1000}
          />
        </g>

        {/* Traveling luminous gold accent along the outer login card border */}
        <rect
          className="salim-frame-glow"
          x="35"
          y="590"
          width="682"
          height="697"
          rx="54"
          pathLength={1000}
        />
      </svg>

      {/* Gold sheen position-aligned to the login button zone */}
      <div className="salim-button-glint" />

      {/* Floating ambient gold dust particles around the artwork edges */}
      <div className="salim-dust">
        {DUST_SPECS.map(([x, y, duration, drift, delay], idx) => (
          <i
            key={idx}
            style={
              {
                '--x': x,
                '--y': y,
                '--duration': duration,
                '--drift': drift,
                '--delay': delay,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
};

export const SalimLoginMotion = React.memo(SalimLoginMotionBase);
export default SalimLoginMotion;
