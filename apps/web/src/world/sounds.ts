import { getSettings } from './settings';

/**
 * World's few sounds, synthesised: soft beeps for the countdown, a chord at
 * the end of a block. Off unless the rider turns them on.
 */
let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!getSettings().sounds) return null;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context;
  } catch {
    return null;
  }
}

/** A sine tone with a short attack and release: no click */
function tone(ctx: AudioContext, hz: number, startS: number, lengthS: number) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = hz;
  const t = ctx.currentTime + startS;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + lengthS);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(t);
  oscillator.stop(t + lengthS + 0.05);
}

/** The countdown: two low beeps, then a higher one on "go" */
export function playCountdown(last: boolean) {
  const ctx = audio();
  if (ctx) tone(ctx, last ? 880 : 660, 0, 0.18);
}

/** A block done: a major chord, arpeggiated */
export function playBlockDone() {
  const ctx = audio();
  if (!ctx) return;
  [523.25, 659.25, 783.99].forEach((hz, i) => tone(ctx, hz, i * 0.07, 0.6));
}
