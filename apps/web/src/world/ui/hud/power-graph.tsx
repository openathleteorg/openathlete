import { useMemo } from 'react';

/** Seconds of the ride the graph shows, the latest at its right */
const WINDOW = 300;
const HEIGHT = 100;

/**
 * The power zones, as a share of FTP, with the colours the riders know
 * from the trainer apps: grey, blue, green, yellow, orange, red
 */
const ZONES = [
  { below: 0.55, colour: '#8f98c2' },
  { below: 0.75, colour: '#3e8ef7' },
  { below: 0.9, colour: '#43d675' },
  { below: 1.05, colour: '#ffd23f' },
  { below: 1.2, colour: '#ff8a3d' },
  { below: Infinity, colour: '#ff4e5b' },
] as const;

function zoneOf(powerW: number, ftpW: number) {
  const share = powerW / ftpW;
  return ZONES.findIndex((zone) => share < zone.below);
}

/**
 * The watts ridden, second by second, along the bottom of the screen:
 * each bar coloured by its power zone, the FTP a dashed line. Without an
 * FTP, in the world's mint
 */
export function PowerGraph({
  samples,
  ftpW,
  powerW,
}: {
  /** A watt figure a second, from the start */
  samples: number[];
  ftpW: number | null;
  /** The power now, for the label */
  powerW: number | null;
}) {
  const count = samples.length;
  const drawn = useMemo(() => {
    const shown = samples.slice(-WINDOW);
    const top = Math.max(ftpW ? ftpW * 1.6 : 0, 100, ...shown) * 1.05;
    // One path per zone: a few hundred bars, six elements
    const paths = ZONES.map(() => '');
    const offset = WINDOW - shown.length;
    shown.forEach((w, i) => {
      const h = Math.max(1.5, (w / top) * HEIGHT);
      const zone = ftpW ? zoneOf(w, ftpW) : 2;
      paths[zone] +=
        `M${offset + i + 0.5} ${HEIGHT}V${(HEIGHT - h).toFixed(1)}`;
    });
    return { paths, ftp: ftpW ? HEIGHT - (ftpW / top) * HEIGHT : null };
    // Rebuilt when a second is added
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, ftpW]);

  const zone = ftpW && powerW !== null ? zoneOf(powerW, ftpW) : null;
  return (
    <div className="w-panel relative overflow-hidden rounded-[1.1em] px-[0.9em] pt-[0.5em] pb-[0.4em]">
      <div className="relative h-[4.2em] max-sm:h-[3.2em] [@media(max-height:500px)]:h-[2.2em]">
        <svg
          viewBox={`0 0 ${WINDOW} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
          aria-hidden
        >
          {drawn.paths.map((d, i) =>
            d ? (
              <path
                key={i}
                d={d}
                stroke={ftpW ? ZONES[i].colour : '#4cffa9'}
                strokeWidth={1.02}
                shapeRendering="crispEdges"
              />
            ) : null,
          )}
          {drawn.ftp !== null && (
            <line
              x1={0}
              x2={WINDOW}
              y1={drawn.ftp}
              y2={drawn.ftp}
              stroke="#eef2ff"
              strokeOpacity={0.45}
              strokeDasharray="6 6"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {drawn.ftp !== null && (
          <span
            className="absolute left-0 -translate-y-full text-[0.62em] font-semibold tracking-wider text-[var(--w-mute)]"
            style={{ top: `${drawn.ftp}%` }}
          >
            FTP
          </span>
        )}
        {zone !== null && zone >= 0 && (
          <span
            className="w-display absolute top-0 right-0 rounded-full px-[0.6em] py-[0.1em] text-[0.75em] font-bold text-[#050c34]"
            style={{ background: ZONES[zone].colour }}
          >
            Z{zone + 1}
          </span>
        )}
      </div>
    </div>
  );
}
