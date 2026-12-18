import { getSettings } from './settings';

/** What is around the rider, each 0 to 1, for the ambience to follow */
export interface Surroundings {
  /** Fans close by: the cols' last few hundred metres */
  crowd: number;
  /** Inside a village */
  village: number;
  /** Under the trees */
  woods: number;
}

/** The ambience's loudness at full, before the rider's own volume */
const LEVEL = 0.5;

/** A 700×28 road wheel, m round */
const WHEEL_M = 2.13;
/** Engagement points of a common rear hub */
const PAWL_POINTS = 24;
/** Past this, clicks blur into a buzz anyway: no more are scheduled */
const MAX_TICKS_PER_S = 90;

/**
 * The freewheel's clicks a second at a speed: the hub's engagement points
 * at each turn of the wheel (a buzz past 30 km/h, as on a real bike)
 */
export function freewheelRate(speedMs: number): number {
  return Math.max(1, (Math.max(0, speedMs) / WHEEL_M) * PAWL_POINTS);
}

/**
 * The ride's sound, synthesised (nothing to download, nothing sent): the
 * wind growing with the speed and the tyres' hum on the tarmac, cicadas in
 * the open country, birds in the woods, the murmur of the fans and their
 * cheers and claps near a col's summit, voices in the villages. Off unless
 * the rider turns the sounds on; follows the setting live.
 */
export class Ambience {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** The wind at each ear: its own gusts, its own colour */
  private wind: { filter: BiquadFilterNode; gain: GainNode }[] = [];
  /** The low buffeting of the air on the helmet and the ears */
  private buffet: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  /** The thin whistle of fast air past the helmet's vents */
  private whistle: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private brown: AudioBuffer | null = null;
  private nextGust = 0;
  /** Each ear's gust now, 0.5 to 1.3 */
  private gusts = [1, 1];
  private hum: GainNode | null = null;
  private cicadas: GainNode | null = null;
  private crowd: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  /** When the freewheel's next click is due, in the audio clock */
  private nextTick = 0;
  private noise: AudioBuffer | null = null;
  private nextBird = 2;
  private nextCheer = 4;
  private nextClap = 0;
  private swell = 1;
  private nextSwell = 0;
  private cheerUntil = 0;
  private clock = 0;
  /** Seconds since the parameters were last set: ten times a second is enough */
  private since = 1;

  /** Builds the sound graph: once, the first time sounds are on */
  private start(): boolean {
    if (this.ctx) return true;
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(ctx.destination);
      // Two seconds of white noise, looped: the stuff of wind, tyres,
      // insects and crowds
      const length = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;

      // Brown noise (white, integrated): the deep rush of moving air,
      // most of its energy low, as a microphone in the wind hears it
      this.brown = ctx.createBuffer(1, length, ctx.sampleRate);
      const brown = this.brown.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i += 1) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        brown[i] = last * 3.5;
      }

      // The wind at each ear: a rush through a low-pass that opens with
      // the speed, each side gusting on its own
      for (const side of [-0.7, 0.7]) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 300;
        filter.Q.value = 0.3;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const pan = ctx.createStereoPanner();
        pan.pan.value = side;
        this.loop(this.brown)
          .connect(filter)
          .connect(gain)
          .connect(pan)
          .connect(this.master);
        this.wind.push({ filter, gain });
      }
      // The buffeting: the lowest of it, fluttering
      const buffetFilter = ctx.createBiquadFilter();
      buffetFilter.type = 'lowpass';
      buffetFilter.frequency.value = 110;
      const buffetGain = ctx.createGain();
      buffetGain.gain.value = 0;
      this.loop(this.brown)
        .connect(buffetFilter)
        .connect(buffetGain)
        .connect(this.master);
      this.buffet = { filter: buffetFilter, gain: buffetGain };
      // The whistle: a narrow band of hiss, wandering a little
      const whistleFilter = ctx.createBiquadFilter();
      whistleFilter.type = 'bandpass';
      whistleFilter.frequency.value = 2800;
      whistleFilter.Q.value = 4;
      const whistleGain = ctx.createGain();
      whistleGain.gain.value = 0;
      this.loop()
        .connect(whistleFilter)
        .connect(whistleGain)
        .connect(this.master);
      this.whistle = { filter: whistleFilter, gain: whistleGain };

      // The tyres: a low rumble
      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'bandpass';
      humFilter.frequency.value = 140;
      humFilter.Q.value = 1.2;
      this.hum = ctx.createGain();
      this.hum.gain.value = 0;
      this.loop().connect(humFilter).connect(this.hum).connect(this.master);

      // Cicadas: a high band of noise, pulsed fast by an oscillator
      const cicadaBand = ctx.createBiquadFilter();
      cicadaBand.type = 'bandpass';
      cicadaBand.frequency.value = 5400;
      cicadaBand.Q.value = 5;
      const pulse = ctx.createGain();
      pulse.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 23;
      const depth = ctx.createGain();
      depth.gain.value = 0.5;
      lfo.connect(depth).connect(pulse.gain);
      lfo.start();
      this.cicadas = ctx.createGain();
      this.cicadas.gain.value = 0;
      this.loop()
        .connect(cicadaBand)
        .connect(pulse)
        .connect(this.cicadas)
        .connect(this.master);

      // The crowd: voices, a band of noise in the speech range
      const crowdFilter = ctx.createBiquadFilter();
      crowdFilter.type = 'bandpass';
      crowdFilter.frequency.value = 700;
      crowdFilter.Q.value = 0.8;
      const crowdGain = ctx.createGain();
      crowdGain.gain.value = 0;
      this.loop().connect(crowdFilter).connect(crowdGain).connect(this.master);
      this.crowd = { gain: crowdGain, filter: crowdFilter };

      return true;
    } catch {
      this.ctx = null;
      return false;
    }
  }

  /** A looping source of the noise, started now */
  private loop(buffer = this.noise): AudioBufferSourceNode {
    const source = this.ctx!.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    // Each from its own point in the buffer: no two sound the same
    source.start(0, Math.random() * 2);
    return source;
  }

  /** A bird's call: a few quick whistles, somewhere left or right */
  private bird() {
    const ctx = this.ctx!;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.master!);
    const base = 2600 + Math.random() * 1800;
    const notes = 2 + Math.floor(Math.random() * 4);
    for (let n = 0; n < notes; n += 1) {
      const t = ctx.currentTime + n * (0.09 + Math.random() * 0.06);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(
        base * (1.2 + Math.random() * 0.4),
        t + 0.06,
      );
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.035, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      osc.connect(gain).connect(pan);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  /** A clap: a short burst of bright noise */
  private clap(level: number) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1400;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 2 - 1;
    source.connect(filter).connect(gain).connect(pan).connect(this.master!);
    source.start(t, Math.random() * 1.9, 0.09);
  }

  /** A pawl's click: a few milliseconds of bright noise */
  private tick(at: number, level: number) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 4200 + Math.random() * 600;
    filter.Q.value = 3;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.012);
    source.connect(filter).connect(gain).connect(this.master!);
    source.start(at, Math.random() * 1.9, 0.015);
  }

  /** A frame of the ride: the sound follows the speed and the place */
  update(
    dtS: number,
    speedMs: number,
    around: Surroundings,
    /** The drag left by riders ahead: in a wheel the wind is gentler */
    dragFactor = 1,
    /** Not pedalling, the freewheel ticks */
    cadenceRpm: number | null = null,
  ) {
    const { sounds: on, volume } = getSettings();
    if (!on || volume <= 0) {
      if (this.ctx && this.master)
        this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      return;
    }
    if (!this.start()) return;
    const ctx = this.ctx!;
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const ease = (param: AudioParam, value: number, s = 0.4) =>
      param.setTargetAtTime(value, now, s);
    this.clock += dtS;
    this.since += dtS;
    // Claps keep their own rhythm; the rest is set ten times a second
    if (around.crowd > 0.25 && this.clock > this.nextClap) {
      this.clap(0.05 + around.crowd * 0.12);
      this.nextClap = this.clock + 0.06 + (Math.random() * 0.25) / around.crowd;
    }
    // Coasting: the hub's pawls at each turn of the wheel, each click
    // scheduled ahead on the audio clock so none comes late
    const coasting = cadenceRpm !== null && cadenceRpm < 15 && speedMs > 1;
    if (coasting) {
      const gap = 1 / Math.min(MAX_TICKS_PER_S, freewheelRate(speedMs));
      this.nextTick = Math.max(this.nextTick, ctx.currentTime);
      while (this.nextTick < ctx.currentTime + 0.12) {
        this.tick(this.nextTick, 0.05 + Math.min(1, speedMs / 12) * 0.05);
        this.nextTick += gap * (0.96 + Math.random() * 0.08);
      }
    }
    if (this.since < 0.1) return;
    this.since = 0;
    ease(this.master!.gain, LEVEL * volume, 0.5);

    // Wind: nothing standing still, a roar at 50 km/h. Air noise grows
    // faster than the speed; in a wheel, sheltered, it drops
    const v = Math.min(1.2, speedMs / 14);
    const air = v * v * (0.55 + 0.45 * dragFactor);
    // Gusts: each ear its own, new ones every half second or so, eased
    // in and out over a few tenths: the wind is never steady
    if (this.clock > this.nextGust) {
      this.gusts = this.gusts.map(
        (gust) => gust * 0.4 + (0.5 + Math.random() * 0.8) * 0.6,
      );
      this.nextGust = this.clock + 0.25 + Math.random() * 0.9;
    }
    this.wind.forEach(({ gain, filter }, ear) => {
      const gust = this.gusts[ear];
      ease(gain.gain, 0.015 + air * 0.42 * gust, 0.25);
      ease(filter.frequency, 220 + v * 900 * (0.75 + gust * 0.35), 0.3);
    });
    // Buffeting, fluttering fast at speed
    const flutter = 0.6 + Math.random() * 0.8;
    ease(this.buffet!.gain.gain, air * 0.5 * flutter, 0.08);
    // The whistle only once fast, wandering in pitch
    ease(this.whistle!.gain.gain, Math.max(0, v - 0.55) * 0.05 * dragFactor);
    ease(
      this.whistle!.filter.frequency,
      2400 + v * 1200 + Math.random() * 300,
      0.6,
    );
    ease(this.hum!.gain, Math.min(1, v) * 0.1);

    // Cicadas in the open country, in swells, hushed in the villages
    if (this.clock > this.nextSwell) {
      this.swell = 0.35 + Math.random() * 0.65;
      this.nextSwell = this.clock + 3 + Math.random() * 6;
    }
    const open = (1 - around.village) * (1 - around.crowd * 0.7);
    ease(
      this.cicadas!.gain,
      0.05 * open * (1 - around.woods * 0.6) * this.swell,
      1.2,
    );

    // Birds in the woods and the hedges
    if (this.clock > this.nextBird) {
      const chance = 0.25 + around.woods * 0.75;
      if (Math.random() < chance * (1 - around.crowd)) this.bird();
      this.nextBird = this.clock + 1.2 + Math.random() * 4;
    }

    // Voices: the fans near a summit, the villagers in the streets; a
    // cheer now and then, as a rider comes by
    const voices = Math.max(around.crowd, around.village * 0.35);
    if (this.clock > this.nextCheer) {
      if (around.crowd > 0.2) this.cheerUntil = this.clock + 1.3;
      this.nextCheer = this.clock + 2.5 + Math.random() * 5;
    }
    const cheering = this.clock < this.cheerUntil;
    ease(this.crowd!.gain.gain, voices * (cheering ? 0.5 : 0.22), 0.3);
    ease(this.crowd!.filter.frequency, cheering ? 1100 : 700, 0.4);
  }

  /** The ride is over, or paused: silence */
  hush() {
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
