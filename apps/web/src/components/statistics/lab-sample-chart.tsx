/** The kind of chart the Lab draws, with made-up data, as a glimpse */
export function LabSampleChart({ variant }: { variant: 0 | 1 }) {
  const line =
    variant === 0
      ? 'M0,70 C40,66 70,52 110,46 S180,30 220,26 S280,18 320,14'
      : 'M0,24 C50,28 80,40 120,44 S190,58 230,60 S290,66 320,70';
  const band =
    variant === 0
      ? 'M0,82 C40,78 70,64 110,58 S180,42 220,38 S280,30 320,26 L320,4 C280,8 220,14 180,18 S110,34 70,40 S20,56 0,58 Z'
      : 'M0,12 C50,16 80,28 120,32 S190,46 230,48 S290,54 320,58 L320,82 C290,78 230,72 190,70 S120,56 80,52 S20,38 0,36 Z';
  return (
    <svg
      viewBox="0 0 320 90"
      preserveAspectRatio="none"
      className="h-36 w-full text-primary"
    >
      {[22, 45, 68].map((y) => (
        <line
          key={y}
          x1="0"
          x2="320"
          y1={y}
          y2={y}
          className="stroke-border"
          strokeWidth="1"
        />
      ))}
      <path d={band} className="fill-current opacity-15" />
      <path d={line} className="stroke-current" strokeWidth="2.5" fill="none" />
    </svg>
  );
}
