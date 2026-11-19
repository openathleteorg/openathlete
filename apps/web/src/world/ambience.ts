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
  private wind: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private hum: GainNode | null = null;
  private cicadas: GainNode | null = null;
  private crowd: { gain: GainNode; filter: BiquadFilterNode } | null = null;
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

      // Wind: noise through a low-pass that opens with the speed
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 300;
      windFilter.Q.value = 0.4;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      this.loop().connect(windFilter).connect(windGain).connect(this.master);
      this.wind = { filter: windFilter, gain: windGain };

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
  private loop(): AudioBufferSourceNode {
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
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

  /** A frame of the ride: the sound follows the speed and the place */
  update(dtS: number, speedMs: number, around: Surroundings) {
    const on = getSettings().sounds;
    if (!on) {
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
    if (this.since < 0.1) return;
    this.since = 0;
    ease(this.master!.gain, LEVEL, 0.5);

    // Wind and tyres: nothing standing still, a rush at 50 km/h
    const v = Math.min(1, speedMs / 16);
    ease(this.wind!.gain.gain, 0.02 + v * v * 0.5);
    ease(this.wind!.filter.frequency, 250 + v * 1400);
    ease(this.hum!.gain, v * 0.12);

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
