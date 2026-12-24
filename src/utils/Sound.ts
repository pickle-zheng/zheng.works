const MUTE_KEY = "zw-muted";

export class Sound {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  engineGain: GainNode | null = null;
  engineOscillators: OscillatorNode[] = [];
  engineFilter: BiquadFilterNode | null = null;
  slideGain: GainNode | null = null;
  slideFilter: BiquadFilterNode | null = null;
  slideSource: AudioBufferSourceNode | null = null;
  slideOscGain: GainNode | null = null;
  slideOscillators: OscillatorNode[] = [];
  noiseBuffer: AudioBuffer | null = null;
  muted: boolean;
  lastImpact = 0;

  constructor() {
    this.muted =
      typeof window !== "undefined" &&
      window.localStorage.getItem(MUTE_KEY) === "1";
  }

  // Browsers only allow audio to start from a user gesture.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.frequency.value = 400;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    for (const [type, detune] of [
      ["sawtooth", 0],
      ["square", 7]
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = 45;
      osc.detune.value = detune;
      osc.connect(this.engineFilter);
      osc.start();
      this.engineOscillators.push(osc);
    }

    const length = ctx.sampleRate * 0.4;
    this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    const slideHighpass = ctx.createBiquadFilter();
    slideHighpass.type = "highpass";
    slideHighpass.frequency.value = 380;
    this.slideFilter = ctx.createBiquadFilter();
    this.slideFilter.type = "lowpass";
    this.slideFilter.frequency.value = 2200;
    this.slideGain = ctx.createGain();
    this.slideGain.gain.value = 0;
    this.slideSource = ctx.createBufferSource();
    this.slideSource.buffer = this.noiseBuffer;
    this.slideSource.loop = true;
    this.slideSource.connect(slideHighpass);
    slideHighpass.connect(this.slideFilter);
    this.slideFilter.connect(this.slideGain);
    this.slideGain.connect(this.master);
    this.slideSource.start();

    this.slideOscGain = ctx.createGain();
    this.slideOscGain.gain.value = 0;
    this.slideOscGain.connect(this.master);
    for (const [type, freq, detune] of [
      ["sawtooth", 540, 0],
      ["triangle", 760, 9]
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(this.slideOscGain);
      osc.start();
      this.slideOscillators.push(osc);
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(
        muted ? 0 : 0.5,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  // rpm is 0..1 within the current gear.
  setEngine(rpm: number, throttle: boolean, shifting = false) {
    if (!this.ctx || !this.engineGain || !this.engineFilter) return;
    const t = this.ctx.currentTime;
    const r = Math.min(Math.max(rpm, 0), 1);
    const freq = 42 + r * 145;
    this.engineOscillators.forEach((osc) =>
      osc.frequency.setTargetAtTime(freq, t, shifting ? 0.04 : 0.06)
    );
    this.engineFilter.frequency.setTargetAtTime(
      shifting ? 280 : 320 + r * 1500 + (throttle ? 320 : 0),
      t,
      0.06
    );
    this.engineGain.gain.setTargetAtTime(
      shifting ? 0.04 : 0.05 + r * 0.13 + (throttle ? 0.04 : 0),
      t,
      0.05
    );
  }

  // intensity is 0..1 while the tires are sliding under braking.
  setSlide(intensity: number) {
    if (!this.ctx || !this.slideGain || !this.slideFilter || !this.slideOscGain) {
      return;
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    const t = this.ctx.currentTime;
    const amount = Math.min(Math.max(intensity, 0), 1);
    const fade = amount > 0 ? 0.025 : 0.07;
    this.slideGain.gain.setTargetAtTime(amount * 0.42, t, fade);
    this.slideOscGain.gain.setTargetAtTime(amount * 0.08, t, fade);
    this.slideFilter.frequency.setTargetAtTime(1600 + amount * 900, t, 0.05);
    this.slideOscillators.forEach((osc, i) =>
      osc.frequency.setTargetAtTime(
        (i === 0 ? 500 : 720) + amount * 180,
        t,
        0.05
      )
    );
  }

  // Subtle exhaust/clutch thump on gear changes.
  shift(upshift: boolean) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = upshift ? 240 : 180;
    filter.Q.value = 1.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(upshift ? 0.22 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    noise.connect(filter).connect(gain).connect(this.master);
    noise.start(now);
    noise.stop(now + 0.1);
  }

  // strength is roughly the impact velocity in m/s.
  impact(strength: number) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpact < 0.12 || strength < 2) return;
    this.lastImpact = now;
    const volume = Math.min(strength / 12, 1);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 500 + volume * 900;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume * 0.9, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    noise.connect(filter).connect(gain).connect(this.master);
    noise.start(now);
    noise.stop(now + 0.35);
  }

  private tones(
    notes: number[],
    spacing: number,
    duration: number,
    type: OscillatorType = "sine"
  ) {
    if (!this.ctx || !this.master) return;
    const start = this.ctx.currentTime;
    notes.forEach((freq, i) => {
      const t = start + i * spacing;
      const osc = this.ctx!.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain).connect(this.master!);
      osc.start(t);
      osc.stop(t + duration + 0.05);
    });
  }

  collect() {
    this.tones([880, 1320], 0.08, 0.25);
  }

  goal() {
    this.tones([523, 659, 784, 1047], 0.11, 0.4, "triangle");
  }

  dispose() {
    this.engineOscillators.forEach((osc) => osc.stop());
    this.slideOscillators.forEach((osc) => osc.stop());
    this.slideSource?.stop();
    this.ctx?.close();
    this.ctx = null;
  }
}
