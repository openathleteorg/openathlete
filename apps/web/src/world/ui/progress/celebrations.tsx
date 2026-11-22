import { m } from '@/paraglide/messages';
import { useEffect, useMemo } from 'react';

import type { WorldCompleted, WorldItem } from '@openathlete/shared';

import type { RouteDefinition } from '../../island/routes';
import { playBadge, playChallenge, playLevelUp } from '../../sounds';
import { CalendarIcon, StarIcon } from '../kit/icons';
import { BadgeMedal } from './badge-medal';
import { CHALLENGE_LOOK, challengeLabel } from './challenge-look';
import { itemName } from './item-labels';
import { ItemThumb } from './item-thumb';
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
  useEffect(playBadge, []);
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

/**
 * A level reached: the number in a golden star, rays and confetti, and
 * what the level opens. Like a badge, it goes by itself over the ride
 */
export function LevelUpCelebration({
  level,
  rewards,
  onDone,
}: {
  level: number;
  rewards: WorldItem[];
  onDone: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, 6000);
    return () => clearTimeout(timer);
  }, [onDone]);
  useEffect(playLevelUp, []);
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 grid place-items-center"
      role="status"
      aria-live="polite"
    >
      <div
        className="w-badge-in absolute inset-0 bg-[radial-gradient(closest-side,rgb(5_12_52/0.82),rgb(5_12_52/0.55)_55%,transparent)]"
        aria-hidden
      />
      <div className="w-badge-in relative grid justify-items-center gap-[0.6em] text-center">
        <div className="w-badge-rays absolute top-[4em] left-1/2 size-[18em] -translate-x-1/2 -translate-y-1/2" />
        <div className="relative grid size-[9.5em] place-items-center">
          <Confetti count={40} />
          <StarIcon
            className="w-badge-medal absolute inset-0 size-full text-[#ffd166] drop-shadow-[0_0.3em_0.8em_rgb(255_140_92/0.55)] [&_path]:fill-[rgb(255_209_102/0.22)]"
            strokeWidth={1.4}
          />
          <span className="w-display relative pt-[0.25em] text-[3em] leading-none font-bold text-[#ffd166] [text-shadow:var(--w-echo)]">
            {level}
          </span>
        </div>
        <p className="w-display relative text-[0.8em] font-bold tracking-[0.2em] text-[var(--w-mango)] uppercase">
          {m.world_level_up()}
        </p>
        <h2 className="w-display relative text-[2em] leading-tight font-bold [text-shadow:var(--w-echo)]">
          {m.world_level_label({ level })}
        </h2>
        {rewards.length > 0 && (
          <ul className="relative flex max-w-[26em] flex-wrap justify-center gap-[0.5em]">
            {rewards.map((item) => (
              <li
                key={item.id}
                className="w-record-pop flex items-center gap-[0.4em] rounded-full bg-[var(--w-panel)] py-[0.25em] pr-[0.8em] pl-[0.3em] text-[0.85em] font-semibold"
              >
                <ItemThumb item={item} />
                {item.price === 0
                  ? m.world_level_reward({ item: itemName(item) })
                  : m.world_level_opens({ item: itemName(item) })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * A challenge of the week done, or the week's goal: a card slides in at
 * the top, its icon, what was done, the Sparks it paid
 */
export function GoalToast({
  goal,
  onDone,
}: {
  goal: WorldCompleted;
  onDone: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, 4500);
    return () => clearTimeout(timer);
  }, [onDone]);
  useEffect(playChallenge, []);
  const { kind } = goal;
  const week = kind === 'week';
  const look =
    kind === 'week'
      ? { icon: <CalendarIcon />, color: 'var(--w-mango)' }
      : CHALLENGE_LOOK[kind];
  const label =
    kind === 'week'
      ? m.world_week_days({ days: goal.target, goal: goal.target })
      : challengeLabel(kind, goal.target);
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-[10.5em] z-20 flex justify-center px-4"
      role="status"
      aria-live="polite"
    >
      <div className="w-panel w-slide-in relative flex items-center gap-[0.8em] rounded-[1.2em] py-[0.7em] pr-[1em] pl-[0.7em]">
        <Confetti count={18} />
        <span
          className="grid size-[2.6em] shrink-0 place-items-center rounded-[0.8em] bg-[rgb(238_242_255/0.08)] [&>svg]:size-[1.4em]"
          style={{ color: look.color }}
        >
          {look.icon}
        </span>
        <span className="grid min-w-0">
          <span className="w-label text-[var(--w-mango)]">
            {week ? m.world_week_goal_done() : m.world_challenge_done()}
          </span>
          <span className="w-display truncate text-[1.05em] font-bold">
            {label}
          </span>
        </span>
        <span className="w-display w-record-pop flex items-center gap-[0.25em] text-[1.15em] font-bold text-[#4cffa9]">
          +{goal.sparks}
          <SparkIcon />
        </span>
      </div>
    </div>
  );
}
