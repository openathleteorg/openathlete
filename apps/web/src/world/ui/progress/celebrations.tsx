import { m } from '@/paraglide/messages';
import { useEffect, useMemo } from 'react';

import type { RouteDefinition } from '../../island/routes';
import { BadgeMedal } from './badge-medal';
import { SparkIcon } from './spark';

const COLOURS = ['#6ec1fc', '#d078f7', '#ff8c5c', '#4cffa9', '#ffd166'];

/** A burst of the logo's colours from the middle of its parent */
export function Confetti({ count = 26 }: { count?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const reach = 60 + Math.random() * 90;
        return {
          colour: COLOURS[i % COLOURS.length],
          x: Math.cos(angle) * reach,
          y: Math.sin(angle) * reach - 30,
          turn: Math.random() * 720 - 360,
          delay: Math.random() * 0.12,
          round: i % 3 === 0,
        };
      }),
    [count],
  );
  return (
    <span
      className="pointer-events-none absolute inset-0 block overflow-visible"
      aria-hidden
    >
      {bits.map((bit, i) => (
        <span
          key={i}
          className="w-confetti absolute top-1/2 left-1/2"
          style={
            {
              width: bit.round ? 7 : 5,
              height: bit.round ? 7 : 10,
              borderRadius: bit.round ? 9 : 1.5,
              background: bit.colour,
              '--x': `${bit.x}px`,
              '--y': `${bit.y}px`,
              '--turn': `${bit.turn}deg`,
              animationDelay: `${bit.delay}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
}

/**
 * A route ridden in full for the first time: its badge comes up in the
 * middle of the screen with a glint, rays and confetti, its name, the
 * Sparks it pays. It goes by itself, and lets the ride go on under it
 */
export function BadgeCelebration({
  kind,
  name,
  sparks,
  onDone,
}: {
  kind: RouteDefinition['kind'];
  name: string;
  sparks: number;
  onDone: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, 6500);
    return () => clearTimeout(timer);
  }, [onDone]);
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 grid place-items-center"
      role="status"
      aria-live="polite"
    >
      {/* A dark glow behind, for the words over any sky or profile */}
      <div
        className="w-badge-in absolute inset-0 bg-[radial-gradient(closest-side,rgb(5_12_52/0.82),rgb(5_12_52/0.55)_55%,transparent)]"
        aria-hidden
      />
      <div className="w-badge-in relative grid justify-items-center gap-[0.6em] text-center">
        {/* Rays turning slowly behind the medal */}
        <div className="w-badge-rays absolute top-[4.5em] left-1/2 size-[18em] -translate-x-1/2 -translate-y-1/2" />
        <div className="relative">
          <Confetti count={40} />
          <BadgeMedal
            kind={kind}
            won
            className="w-badge-medal relative w-[8em]"
          />
        </div>
        <p className="w-display relative text-[0.8em] font-bold tracking-[0.2em] text-[var(--w-mango)] uppercase">
          {m.world_badge_unlocked()}
        </p>
        <h2 className="w-display relative text-[2em] leading-tight font-bold [text-shadow:var(--w-echo)]">
          {name}
        </h2>
        <p className="relative text-[0.95em] text-[var(--w-text-soft)]">
          {m.world_badge_route_done()}
        </p>
        <span className="w-display w-record-pop relative flex items-center gap-[0.3em] rounded-full bg-[var(--w-panel)] px-[0.9em] py-[0.3em] text-[1.2em] font-bold text-[#4cffa9]">
          +{sparks}
          <SparkIcon />
        </span>
      </div>
    </div>
  );
}
