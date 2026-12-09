import { getSettings } from './settings';

/**
 * World's moments, heard: a gear's click, a segment's start and its
 * finish bell, a record's fanfare, a badge, a level, a challenge, the
 * Sparks coming in. All synthesised (nothing to download, nothing sent):
 * bells from inharmonic partials, brass from filtered saws, clicks from
 * noise, through a small room's reverb. Off unless the rider turns the
 * sounds on; as loud as their volume.
 */

interface Desk {
  ctx: AudioContext;
  /** Everything goes through it: the rider's volume */
  out: GainNode;
  /** The room: a share of each sound is sent to it */
  room: ConvolverNode;
  noise: AudioBuffer;
}

let desk: Desk | null = null;

/** A second and a half of decaying noise: a small, bright room */
function roomResponse(ctx: AudioContext): AudioBuffer {
  const length = Math.round(ctx.sampleRate * 1.5);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1)
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.2;
  }
  return buffer;
}

function open(): Desk | null {
  const settings = getSettings();
  if (!settings.sounds || settings.volume <= 0) return null;
  try {
    if (!desk) {
      const ctx = new AudioContext();
      const out = ctx.createGain();
      // A gentle limiter: a fanfare over a bell never clips
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.ratio.value = 8;
      out.connect(limiter).connect(ctx.destination);
      const room = ctx.createConvolver();
      room.buffer = roomResponse(ctx);
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      room.connect(wet).connect(out);
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      desk = { ctx, out, room, noise };
    }
    if (desk.ctx.state === 'suspended') void desk.ctx.resume();
    desk.out.gain.value = settings.volume;
    return desk;
  } catch {
    return null;
  }
}

/** Where a voice goes: straight out, and a share into the room */
function voice(d: Desk, pan = 0, roomShare = 0.5): GainNode {
  const gain = d.ctx.createGain();
  gain.gain.value = 0;
  const panner = d.ctx.createStereoPanner();
  panner.pan.value = pan;
  gain.connect(panner);
  panner.connect(d.out);
  const send = d.ctx.createGain();
  send.gain.value = roomShare;
  panner.connect(send).connect(d.room);
  return gain;
}

/** A sine with a short attack and a long release: no click */
function tone(d: Desk, hz: number, at: number, length: number, level = 0.16) {
  const gain = voice(d, 0, 0.35);
  const osc = d.ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = hz;
  const t = d.ctx.currentTime + at;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain);
  osc.start(t);
  osc.stop(t + length + 0.05);
}

/**
 * A bell: partials at the ratios of a small tuned bell (hum, prime,
 * tierce, quint, nominal...), the high ones dying first
 */
function bell(d: Desk, hz: number, at: number, level = 0.12, pan = 0) {
  const partials: [ratio: number, amp: number, decay: number][] = [
    [0.5, 0.35, 2.2],
    [1, 1, 1.6],
    [1.19, 0.45, 1.1],
    [1.5, 0.35, 0.9],
    [2, 0.5, 0.8],
    [2.74, 0.25, 0.5],
    [3.76, 0.15, 0.35],
  ];
  const t = d.ctx.currentTime + at;
  for (const [ratio, amp, decay] of partials) {
    const gain = voice(d, pan, 0.6);
    const osc = d.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = hz * ratio;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level * amp, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }
}

/**
 * A brass note: two detuned saws through a low-pass that opens on the
 * attack, as a horn's tone brightens when blown
 */
function brass(
  d: Desk,
  hz: number,
  at: number,
  length: number,
  level = 0.09,
  pan = 0,
) {
  const gain = voice(d, pan, 0.45);
  const filter = d.ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 2;
  const t = d.ctx.currentTime + at;
  filter.frequency.setValueAtTime(hz * 1.5, t);
  filter.frequency.linearRampToValueAtTime(hz * 6, t + 0.06);
  filter.frequency.exponentialRampToValueAtTime(hz * 3, t + length);
  filter.connect(gain);
  for (const detune of [-7, 7]) {
    const osc = d.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = hz;
    osc.detune.value = detune;
    osc.connect(filter);
    osc.start(t);
    osc.stop(t + length + 0.1);
  }
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.03);
  gain.gain.setValueAtTime(level * 0.8, t + length * 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length + 0.08);
}

/** A burst of filtered noise: clicks, ticks, swishes */
function burst(
  d: Desk,
  at: number,
  length: number,
  hz: number,
  q: number,
  level: number,
  pan = 0,
) {
  const gain = voice(d, pan, 0.15);
  const filter = d.ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = hz;
  filter.Q.value = q;
  const source = d.ctx.createBufferSource();
  source.buffer = d.noise;
  const t = d.ctx.currentTime + at;
  gain.gain.setValueAtTime(level, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  source.connect(filter).connect(gain);
  source.start(t, Math.random() * 0.8, length + 0.02);
}

/** A sparkle: a few high glints, scattered left and right */
function sparkle(d: Desk, at: number, count: number, level = 0.05) {
  for (let i = 0; i < count; i += 1)
    bell(
      d,
      1800 + Math.random() * 1600,
      at + i * (0.04 + Math.random() * 0.05),
      level,
      Math.random() * 1.4 - 0.7,
    );
}

// Notes, Hz
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const C6 = 1046.5;
const D6 = 1174.66;
const E6 = 1318.51;
const G6 = 1567.98;

/** The countdown: two soft blips, then a bell on "go" */
export function playCountdown(last: boolean) {
  const d = open();
  if (!d) return;
  if (last) bell(d, C6, 0, 0.13);
  else tone(d, A5, 0, 0.16, 0.13);
}

/** A block done: a bell chord, arpeggiated */
export function playBlockDone() {
  const d = open();
  if (!d) return;
  [C5, E5, G5].forEach((hz, i) => bell(d, hz * 2, i * 0.07, 0.09));
}

/**
 * A shift: the derailleur's click, then the chain settling on the cog a
 * moment after. Up a gear sounds a touch higher, as a smaller cog does
 */
export function playShift(up: boolean) {
  const d = open();
  if (!d) return;
  burst(d, 0, 0.03, up ? 3600 : 2900, 1.6, 1.5, 0.25);
  burst(d, 0.045, 0.035, up ? 2300 : 1900, 1.4, 0.8, 0.25);
}

/** A segment begins: a quick rising call, the start of a race */
export function playSegmentStart() {
  const d = open();
  if (!d) return;
  tone(d, G5, 0, 0.12, 0.1);
  tone(d, D6, 0.1, 0.3, 0.12);
}

/** A segment's finish line: the bell */
export function playSegmentFinish() {
  const d = open();
  if (!d) return;
  bell(d, G5, 0, 0.14);
  bell(d, G5, 0.32, 0.1);
}

/** A record on a segment: a short fanfare, ta-ta-ta-taaa */
export function playRecord() {
  const d = open();
  if (!d) return;
  [
    [C5, 0, 0.12],
    [E5, 0.13, 0.12],
    [G5, 0.26, 0.12],
    [C6, 0.39, 0.7],
  ].forEach(([hz, at, length]) => {
    brass(d, hz, at, length, 0.08, -0.15);
    brass(d, hz / 2, at, length, 0.05, 0.15);
  });
  sparkle(d, 0.42, 6);
}

/** A route's badge: the fanfare, longer, a bell over it, a shower of glints */
export function playBadge() {
  const d = open();
  if (!d) return;
  [
    [G5 / 2, 0, 0.18],
    [C5, 0.2, 0.18],
    [E5, 0.4, 0.18],
    [G5, 0.6, 0.36],
    [E5, 0.98, 0.16],
    [G5, 1.16, 1.1],
  ].forEach(([hz, at, length]) => {
    brass(d, hz, at, length, 0.075, -0.2);
    brass(d, hz * 1.5, at, length, 0.035, 0.2);
  });
  bell(d, C6, 1.16, 0.12);
  sparkle(d, 1.2, 12);
}

/** A level reached: an arpeggio climbing, a held chord, glints all over */
export function playLevelUp() {
  const d = open();
  if (!d) return;
  [C5, E5, G5, C6, E6, G6].forEach((hz, i) => tone(d, hz, i * 0.075, 0.5, 0.1));
  [C5, E5, G5].forEach((hz) => brass(d, hz, 0.48, 1.3, 0.055));
  bell(d, C6, 0.48, 0.13);
  sparkle(d, 0.55, 16, 0.045);
}

/** A challenge of the week done: three bright bells */
export function playChallenge() {
  const d = open();
  if (!d) return;
  [E6, G6, C6 * 2].forEach((hz, i) => bell(d, hz / 2, i * 0.11, 0.11));
  sparkle(d, 0.35, 5);
}

/** Sparks credited: two soft glints, never in the way */
export function playSparks() {
  const d = open();
  if (!d) return;
  bell(d, E6, 0, 0.035, -0.3);
  bell(d, G6, 0.07, 0.03, 0.3);
}

/** Something bought: coins, then a glint */
export function playPurchase() {
  const d = open();
  if (!d) return;
  for (let i = 0; i < 5; i += 1)
    burst(d, i * 0.055, 0.05, 5200 + Math.random() * 2000, 12, 0.12);
  bell(d, E6, 0.3, 0.09);
}
