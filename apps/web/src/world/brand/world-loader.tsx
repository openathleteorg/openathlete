import './world-brand.css';

/**
 * World's loader: a bike rolling on its road, the logo's four colours
 * streaming behind it. Every part moves by a transform or an opacity
 * alone: the browser animates those off the main thread, so the wheels
 * keep turning while the page builds the 3D world, which holds it for
 * moments at a time. Decorative: the text beside it says what is loading.
 */
export function WorldLoader({ small = false }: { small?: boolean }) {
  return (
    <div className={small ? 'w-loader w-loader-small' : 'w-loader'} aria-hidden>
      <div className="w-loader-streaks">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="w-loader-bike">
        <span className="w-loader-wheel w-loader-rear" />
        <span className="w-loader-wheel w-loader-front" />
        <svg viewBox="0 0 160 96" className="w-loader-frame">
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Rear triangle, main triangle, fork */}
            <path d="M34 64 L74 64 L62 30 Z" />
            <path d="M74 64 L112 32 L62 30" />
            <path d="M112 32 L107 20 M112 32 L126 64" />
            {/* Seatpost and saddle, stem and drop bar */}
            <path d="M62 30 L59 20 M50 19 L68 19" />
            <path d="M107 20 L118 18 Q127 19 124 28" />
          </g>
          <circle cx="74" cy="64" r="6" fill="currentColor" />
        </svg>
      </div>
      <div className="w-loader-road">
        <span />
      </div>
    </div>
  );
}
