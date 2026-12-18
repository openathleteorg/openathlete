import { m } from '@/paraglide/messages';

/**
 * Three seconds before a block: the number arrives with its trail, and says
 * what comes.
 */
export function Countdown({
  seconds,
  next,
}: {
  seconds: number;
  next: string;
}) {
  return (
    <div
      className="absolute top-[34%] left-1/2 grid -translate-x-1/2 -translate-y-1/2 justify-items-center"
      role="timer"
      aria-label={m.world_countdown_label({ seconds, next })}
    >
      <div key={seconds} className="w-count" aria-hidden>
        {seconds}
      </div>
      <div
        className="w-panel w-display mt-[1em] px-[1.1em] py-[0.6em] text-[1.15em] font-semibold"
        aria-hidden
      >
        {next}
      </div>
    </div>
  );
}
