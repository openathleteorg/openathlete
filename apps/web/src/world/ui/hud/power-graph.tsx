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
 * The watts ridden along the bottom edge of the screen, drawn like a chart
 * recorder's trace: a smooth line over the last five minutes, the ground
 * under it tinted by power zone and fading downwards and to the left, the
 * FTP a faint dashed line. Without an FTP, in the world's mint. No panel:
 * it sits on the world, the edge of the screen its floor
 */
export function PowerGraph({
  samples,
  ftpW,
  powerW,
}: {
  /** A watt figure a second, from the start */
  samples: number[];
  ftpW: number | null;
  /** The power now, for the zone's badge */
  powerW: number | null;
}) {
  const count = samples.length;
  const drawn = useMemo(() => {
    const raw = samples.slice(-(WINDOW + 4));
    // Smoothed over five seconds: a trace, not a comb
    const smooth = raw
      .map((_, i) => {
        const from = Math.max(0, i - 2);
        const to = Math.min(raw.length - 1, i + 2);
        let sum = 0;
        for (let k = from; k <= to; k += 1) sum += raw[k];
        return sum / (to - from + 1);
      })
      .slice(-WINDOW);
    const top = Math.max(ftpW ? ftpW * 1.6 : 0, 100, ...smooth) * 1.08;
    const offset = WINDOW - smooth.length;
    const point = (i: number): [number, number] => [
      offset + i,
      HEIGHT - (smooth[i] / top) * HEIGHT,
    ];
    // The line: a curve through the points (Catmull-Rom as Béziers)
    let line = '';
    for (let i = 0; i < smooth.length; i += 1) {
      const [x, y] = point(i);
      if (i === 0) {
        line = `M${x} ${y.toFixed(2)}`;
        continue;
      }
      const [x0, y0] = point(Math.max(0, i - 2));
      const [x1, y1] = point(i - 1);
      const [x3, y3] = point(Math.min(smooth.length - 1, i + 1));
      line += `C${(x1 + (x - x0) / 6).toFixed(2)} ${(y1 + (y - y0) / 6).toFixed(2)} ${(x - (x3 - x1) / 6).toFixed(2)} ${(y - (y3 - y1) / 6).toFixed(2)} ${x} ${y.toFixed(2)}`;
    }
    // The ground under it, one run of points per zone
    const runs: { zone: number; d: string }[] = [];
    let start = 0;
    const zoneAt = (i: number) => (ftpW ? zoneOf(smooth[i], ftpW) : 2);
    for (let i = 1; i <= smooth.length; i += 1) {
      if (i < smooth.length && zoneAt(i) === zoneAt(start)) continue;
      const end = Math.min(i, smooth.length - 1);
      let d = `M${point(start)[0]} ${HEIGHT}`;
      for (let k = start; k <= end; k += 1) {
        const [x, y] = point(k);
        d += `L${x} ${y.toFixed(2)}`;
      }
      d += `L${point(end)[0]} ${HEIGHT}Z`;
      runs.push({ zone: zoneAt(start), d });
      start = i;
    }
    const last = smooth.length ? point(smooth.length - 1) : null;
    return {
      line,
      runs,
      last,
      ftp: ftpW ? HEIGHT - (ftpW / top) * HEIGHT : null,
    };
    // Rebuilt when a second is added
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, ftpW]);

  const zone = ftpW && powerW !== null ? zoneOf(powerW, ftpW) : null;
  const tint = (i: number) => (ftpW ? ZONES[i].colour : '#4cffa9');
  return (
    <div
      className="pointer-events-none relative h-[13vh] max-h-[9em] min-h-[4.5em] [@media(max-height:500px)]:h-[3.2em] [@media(max-height:500px)]:min-h-0"
      style={{
        // Fading in from the left, the oldest seconds into the world
        maskImage: 'linear-gradient(to right, transparent, #000 18%)',
        WebkitMaskImage: 'linear-gradient(to right, transparent, #000 18%)',
      }}
    >
      <svg
        viewBox={`0 0 ${WINDOW} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden
      >
        <defs>
          {ZONES.map((_, i) => (
            <linearGradient
              key={i}
              id={`w-power-${i}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0" stopColor={tint(i)} stopOpacity="0.55" />
              <stop offset="1" stopColor={tint(i)} stopOpacity="0.06" />
            </linearGradient>
          ))}
        </defs>
        {drawn.runs.map((run, i) => (
          <path key={i} d={run.d} fill={`url(#w-power-${run.zone})`} />
        ))}
        {drawn.ftp !== null && (
          <line
            x1={0}
            x2={WINDOW}
            y1={drawn.ftp}
            y2={drawn.ftp}
            stroke="#eef2ff"
            strokeOpacity={0.35}
            strokeDasharray="5 7"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {/* The trace: a soft glow under a crisp line */}
        <path
          d={drawn.line}
          fill="none"
          stroke="#eef2ff"
          strokeOpacity={0.25}
          strokeWidth={7}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={drawn.line}
          fill="none"
          stroke="#ffffff"
          strokeWidth={2.2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* The pen: where the trace is being drawn now */}
      {drawn.last && (
        <span
          className="absolute size-[0.7em] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0.8em_#fff]"
          style={{
            left: `${(drawn.last[0] / WINDOW) * 100}%`,
            top: `${(drawn.last[1] / HEIGHT) * 100}%`,
          }}
        />
      )}
      {drawn.ftp !== null && (
        <span
          className="absolute left-[20%] -translate-y-full text-[0.62em] font-semibold tracking-wider text-[var(--w-text-soft)] [text-shadow:0_1px_3px_rgb(5_12_52/0.8)]"
          style={{ top: `${drawn.ftp}%` }}
        >
          FTP
        </span>
      )}
      {zone !== null && zone >= 0 && (
        <span
          className="w-display absolute top-0 right-[2.4vw] rounded-full px-[0.6em] py-[0.1em] text-[0.75em] font-bold text-[#050c34]"
          style={{ background: ZONES[zone].colour }}
        >
          Z{zone + 1}
        </span>
      )}
    </div>
  );
}
