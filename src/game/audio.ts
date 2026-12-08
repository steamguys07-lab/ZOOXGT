import {
  CarModelId,
  DEFAULT_CAR_CONFIG,
  getCarPhysicsSpec,
  WorldId,
} from '../shared/types.ts';

function readStoredVolume(key: string, fallback: number): number {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const num = Number(raw);
    if (Number.isFinite(num)) return Math.max(0, Math.min(1, num));
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

function makeSoftClipCurve(amount = 2.4): Float32Array<ArrayBuffer> {
  const n = 512;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

interface CarEngineAudioProfile {
  combType: OscillatorType;
  harmType: OscillatorType;
  idleHz: number;
  rpmSpanHz: number;
  harmRatio: number;
  combMix: number;
  harmMix: number;
  subMix: number;
  filterBaseHz: number;
  filterSpanHz: number;
  filterQ: number;
  exhaustFreqBase: number;
  exhaustGainScale: number;
  isElectricOrHover?: boolean;
  isHover?: boolean;
  gears: number;
  backfireChance: number;
}

const CAR_ENGINE_PROFILES: Record<CarModelId, CarEngineAudioProfile> = {
  race: {
    combType: 'sawtooth',
    harmType: 'sawtooth',
    idleHz: 46,
    rpmSpanHz: 112,
    harmRatio: 2.0,
    combMix: 0.56,
    harmMix: 0.44,
    subMix: 0.42,
    filterBaseHz: 240,
    filterSpanHz: 780,
    filterQ: 2.2,
    exhaustFreqBase: 165,
    exhaustGainScale: 1.05,
    gears: 6,
    backfireChance: 1,
  },
  race_future: {
    combType: 'triangle',
    harmType: 'sine',
    idleHz: 62,
    rpmSpanHz: 185,
    harmRatio: 2.5,
    combMix: 0.34,
    harmMix: 0.58,
    subMix: 0.38,
    filterBaseHz: 340,
    filterSpanHz: 980,
    filterQ: 2.8,
    exhaustFreqBase: 260,
    exhaustGainScale: 0.52,
    isElectricOrHover: true,
    gears: 5,
    backfireChance: 0,
  },
  vortex_gt: {
    combType: 'sawtooth',
    harmType: 'triangle',
    idleHz: 39,
    rpmSpanHz: 118,
    harmRatio: 1.85,
    combMix: 0.52,
    harmMix: 0.42,
    subMix: 0.58,
    filterBaseHz: 210,
    filterSpanHz: 720,
    filterQ: 1.9,
    exhaustFreqBase: 145,
    exhaustGainScale: 1.12,
    gears: 6,
    backfireChance: 1,
  },
  hyperion_x: {
    combType: 'sawtooth',
    harmType: 'sine',
    idleHz: 52,
    rpmSpanHz: 165,
    harmRatio: 2.25,
    combMix: 0.44,
    harmMix: 0.52,
    subMix: 0.48,
    filterBaseHz: 290,
    filterSpanHz: 920,
    filterQ: 2.5,
    exhaustFreqBase: 210,
    exhaustGainScale: 0.78,
    isElectricOrHover: true,
    gears: 6,
    backfireChance: 0.3,
  },
  hover_delorean: {
    combType: 'sine',
    harmType: 'triangle',
    idleHz: 68,
    rpmSpanHz: 195,
    harmRatio: 1.98,
    combMix: 0.42,
    harmMix: 0.46,
    subMix: 0.55,
    filterBaseHz: 260,
    filterSpanHz: 840,
    filterQ: 3.1,
    exhaustFreqBase: 310,
    exhaustGainScale: 0.45,
    isElectricOrHover: true,
    isHover: true,
    gears: 5,
    backfireChance: 0,
  },
  sedan_sports: {
    combType: 'sawtooth',
    harmType: 'triangle',
    idleHz: 29,
    rpmSpanHz: 78,
    harmRatio: 1.5,
    combMix: 0.5,
    harmMix: 0.34,
    subMix: 0.68,
    filterBaseHz: 155,
    filterSpanHz: 460,
    filterQ: 1.4,
    exhaustFreqBase: 115,
    exhaustGainScale: 1.0,
    gears: 5,
    backfireChance: 1,
  },
  hatchback_sports: {
    combType: 'sawtooth',
    harmType: 'square',
    idleHz: 33,
    rpmSpanHz: 84,
    harmRatio: 1.33,
    combMix: 0.52,
    harmMix: 0.28,
    subMix: 0.55,
    filterBaseHz: 175,
    filterSpanHz: 520,
    filterQ: 1.75,
    exhaustFreqBase: 135,
    exhaustGainScale: 1.05,
    gears: 5,
    backfireChance: 1,
  },
  suv: {
    combType: 'sawtooth',
    harmType: 'triangle',
    idleHz: 22,
    rpmSpanHz: 56,
    harmRatio: 1.25,
    combMix: 0.46,
    harmMix: 0.26,
    subMix: 0.84,
    filterBaseHz: 120,
    filterSpanHz: 340,
    filterQ: 1.15,
    exhaustFreqBase: 92,
    exhaustGainScale: 1.15,
    gears: 5,
    backfireChance: 0.4,
  },
  truck: {
    combType: 'square',
    harmType: 'sawtooth',
    idleHz: 19,
    rpmSpanHz: 48,
    harmRatio: 1.2,
    combMix: 0.45,
    harmMix: 0.3,
    subMix: 0.92,
    filterBaseHz: 105,
    filterSpanHz: 295,
    filterQ: 1.05,
    exhaustFreqBase: 78,
    exhaustGainScale: 1.32,
    gears: 5,
    backfireChance: 0.5,
  },
  kart: {
    combType: 'sawtooth',
    harmType: 'square',
    idleHz: 54,
    rpmSpanHz: 116,
    harmRatio: 1.5,
    combMix: 0.62,
    harmMix: 0.32,
    subMix: 0.26,
    filterBaseHz: 260,
    filterSpanHz: 680,
    filterQ: 2.0,
    exhaustFreqBase: 185,
    exhaustGainScale: 0.85,
    gears: 4,
    backfireChance: 0.8,
  },
  police: {
    combType: 'sawtooth',
    harmType: 'triangle',
    idleHz: 27,
    rpmSpanHz: 82,
    harmRatio: 1.5,
    combMix: 0.5,
    harmMix: 0.36,
    subMix: 0.72,
    filterBaseHz: 165,
    filterSpanHz: 510,
    filterQ: 1.5,
    exhaustFreqBase: 120,
    exhaustGainScale: 1.08,
    gears: 5,
    backfireChance: 0.7,
  },
};

function getCarGearProfile(modelId: CarModelId): { gears: number; upThresholds: number[] } {
  const gears = CAR_ENGINE_PROFILES[modelId]?.gears ?? 5;
  if (gears <= 4) {
    return { gears: 4, upThresholds: [0, 0.28, 0.56, 0.82, 2.0] };
  }
  if (gears >= 6) {
    return { gears: 6, upThresholds: [0, 0.19, 0.37, 0.55, 0.72, 0.88, 2.0] };
  }
  return { gears: 5, upThresholds: [0, 0.22, 0.43, 0.65, 0.84, 2.0] };
}

type StepSchedulerFn = (step: number, time: number) => void;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Lookahead music scheduler state (immune to React route switches / GC / frame hitches)
  private musicTimer: number | null = null;
  private currentTrack: string | null = null;
  private stepIdx = 0;
  private nextNoteTime = 0;
  private stepDurationSec = 0.13;
  private stepCount = 32;
  private activeScheduler: StepSchedulerFn | null = null;

  // Continuous multi-layered Car Engine + Exhaust + Turbo + Tire Screech nodes
  private engineCombustionOsc: OscillatorNode | null = null;
  private engineHarmonicOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineCombustionGain: GainNode | null = null;
  private engineHarmonicGain: GainNode | null = null;
  private engineSubGain: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineBodyFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private engineExhaustSrc: AudioBufferSourceNode | null = null;
  private engineExhaustFilter: BiquadFilterNode | null = null;
  private engineExhaustGain: GainNode | null = null;

  private tireNoiseSrc: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;

  private currentGear = 1;
  private activeEngineModelId: CarModelId | null = null;
  private smoothRpm = 0.14;
  private prevThrottle = 0;
  private lastExhaustPopMs = 0;
  private lastGearShiftAudioMs = 0;
  private shiftDipUntilMs = 0;
  private lastBrakeSfxMs = 0;
  private lastCollisionSfxMs = 0;
  private visibilityHooked = false;
  private gestureHooked = false;

  public sfxVolume = readStoredVolume('cc_sfx_vol', 0.72);
  public musicVolume = readStoredVolume('cc_music_vol', 0.42);
  public muted = false;

  constructor() {
    this.hookGestureUnlock();
  }

  private hookGestureUnlock(): void {
    if (this.gestureHooked || typeof window === 'undefined') return;
    this.gestureHooked = true;
    const onGesture = () => {
      this.unlock();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true, capture: true });
    window.addEventListener('pointerup', onGesture, { passive: true, capture: true });
    window.addEventListener('touchend', onGesture, { passive: true, capture: true });
    window.addEventListener('click', onGesture, { passive: true, capture: true });
    window.addEventListener('keydown', onGesture, { passive: true, capture: true });
  }

  private flushMusicScheduler(): void {
    if (this.muted || this.musicVolume <= 0.01 || !this.activeScheduler) return;
    const c = this.ctx;
    if (!c || c.state !== 'running') return;

    if (this.nextNoteTime < c.currentTime - 0.12 || this.nextNoteTime <= 0) {
      this.nextNoteTime = c.currentTime + 0.025;
    }

    const scheduleAhead = 0.68;
    while (this.nextNoteTime < c.currentTime + scheduleAhead) {
      this.activeScheduler(this.stepIdx % this.stepCount, this.nextNoteTime);
      this.nextNoteTime += this.stepDurationSec;
      this.stepIdx += 1;
    }
  }

  private syncBusGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.musicGain) {
      const m = this.muted ? 0 : this.musicVolume;
      this.musicGain.gain.setTargetAtTime(m, now, 0.04);
    }
    if (this.sfxGain) {
      const s = this.muted ? 0 : this.sfxVolume;
      this.sfxGain.gain.setTargetAtTime(s, now, 0.03);
    }
  }

  public setMusicVolume(v: number): void {
    this.musicVolume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem('cc_music_vol', String(this.musicVolume));
    } catch {
      // Ignore storage errors
    }
    this.syncBusGains();
    if (this.musicVolume > 0.01) {
      this.unlock();
      this.flushMusicScheduler();
    }
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem('cc_sfx_vol', String(this.sfxVolume));
    } catch {
      // Ignore storage errors
    }
    this.syncBusGains();
    if (this.engineGain && this.ctx && (this.muted || this.sfxVolume <= 0.01)) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  private hookVisibilityResume(): void {
    if (this.visibilityHooked || typeof document === 'undefined') return;
    this.visibilityHooked = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.ctx && this.ctx.state === 'suspended') {
        this.ctx
          .resume()
          .then(() => this.flushMusicScheduler())
          .catch(() => {});
      }
    });
  }

  private ensureContext(allowCreate = true): AudioContext | null {
    this.hookVisibilityResume();
    this.hookGestureUnlock();
    if (!this.ctx && allowCreate && typeof window !== 'undefined') {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        const ctx = new AC();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -11;
        compressor.knee.value = 12;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.14;
        compressor.connect(ctx.destination);

        const musicGain = ctx.createGain();
        musicGain.gain.value = this.muted ? 0 : this.musicVolume;
        musicGain.connect(compressor);

        const sfxGain = ctx.createGain();
        sfxGain.gain.value = this.muted ? 0 : this.sfxVolume;
        sfxGain.connect(compressor);

        ctx.onstatechange = () => {
          if (ctx.state === 'running' && this.currentTrack && this.activeScheduler) {
            this.nextNoteTime = ctx.currentTime + 0.02;
            this.flushMusicScheduler();
          }
        };

        this.ctx = ctx;
        this.compressor = compressor;
        this.musicGain = musicGain;
        this.sfxGain = sfxGain;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (this.currentTrack && this.activeScheduler) {
            this.nextNoteTime = this.ctx!.currentTime + 0.02;
            this.flushMusicScheduler();
          }
        })
        .catch(() => {});
    }
    this.syncBusGains();
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Slightly warm pink-ish/white blend so noise textures never sound shrill
    let b0 = 0;
    let b1 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.72 * b0 + white * 0.28;
      b1 = 0.35 * b1 + white * 0.65;
      data[i] = Math.max(-1, Math.min(1, b0 * 0.45 + b1 * 0.55));
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public unlock(): void {
    const ctx = this.ensureContext(true);
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (this.currentTrack && this.activeScheduler) {
            this.nextNoteTime = ctx.currentTime + 0.02;
            this.flushMusicScheduler();
          }
        })
        .catch(() => {});
    } else if (ctx.state === 'running' && this.currentTrack && this.activeScheduler) {
      this.flushMusicScheduler();
    }
  }

  public isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  private playToneAt(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    when: number,
    bus: 'sfx' | 'music' = 'sfx',
    filterCutoff?: number,
  ): void {
    if (this.muted || volume <= 0.0005) return;
    const ctx = this.ensureContext(bus === 'sfx');
    if (!ctx || ctx.state !== 'running') return;
    const dest = bus === 'music' ? this.musicGain : this.sfxGain;
    if (!dest) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freq), when);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), when + duration);
    }

    const attack = Math.min(0.016, duration * 0.22);
    gain.gain.setValueAtTime(0.0005, when);
    gain.gain.linearRampToValueAtTime(volume, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0005, when + duration);

    if (filterCutoff) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterCutoff, when);
      filter.Q.value = 0.9;
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(dest);
    osc.start(when);
    osc.stop(when + duration + 0.03);
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    if (this.muted || this.sfxVolume <= 0.01 || volume <= 0.0005) return;
    const ctx = this.ensureContext(true);
    if (!ctx) return;
    this.playToneAt(freq, endFreq, duration, type, volume, ctx.currentTime + delay, 'sfx');
  }

  private playNoiseBurstAt(
    duration: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    volume: number,
    when: number,
    bus: 'sfx' | 'music' = 'sfx',
  ): void {
    if (this.muted || volume <= 0.0005) return;
    const ctx = this.ensureContext(bus === 'sfx');
    if (!ctx || ctx.state !== 'running') return;
    const dest = bus === 'music' ? this.musicGain : this.sfxGain;
    if (!dest) return;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    src.loop = false;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), when);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), when + duration);
    }

    const gain = ctx.createGain();
    const attack = Math.min(0.012, duration * 0.2);
    gain.gain.setValueAtTime(0.0005, when);
    gain.gain.linearRampToValueAtTime(volume, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0005, when + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    const offset = Math.random() * 0.6;
    src.start(when, offset, duration + 0.02);
  }

  private playNoiseBurst(
    duration: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    volume: number,
    delay = 0,
  ): void {
    if (this.muted || this.sfxVolume <= 0.01 || volume <= 0.0005) return;
    const ctx = this.ensureContext(true);
    if (!ctx) return;
    this.playNoiseBurstAt(
      duration,
      filterType,
      startFreq,
      endFreq,
      q,
      volume,
      ctx.currentTime + delay,
      'sfx',
    );
  }

  // Drum synthesizers for music scheduler
  private playKickAt(when: number, volume: number): void {
    this.playToneAt(138, 42, 0.14, 'sine', volume, when, 'music');
    this.playToneAt(220, 62, 0.045, 'triangle', volume * 0.45, when, 'music');
  }

  private playSnareAt(when: number, volume: number): void {
    this.playNoiseBurstAt(0.11, 'bandpass', 2100, 1100, 0.85, volume * 0.72, when, 'music');
    this.playToneAt(185, 110, 0.08, 'triangle', volume * 0.42, when, 'music');
  }

  private playHiHatAt(when: number, volume: number, open = false): void {
    this.playNoiseBurstAt(
      open ? 0.08 : 0.032,
      'bandpass',
      open ? 4200 : 4800,
      3600,
      1.1,
      volume,
      when,
      'music',
    );
  }

  private playChordPadAt(notes: number[], duration: number, volume: number, when: number): void {
    for (const n of notes) {
      this.playToneAt(n, n, duration, 'triangle', volume, when, 'music', 920);
    }
  }

  private playSynthLeadAt(
    freq: number,
    duration: number,
    volume: number,
    when: number,
    cutoff = 1350,
  ): void {
    this.playToneAt(freq, freq, duration, 'sine', volume * 0.62, when, 'music', cutoff);
    this.playToneAt(freq * 1.002, freq * 1.002, duration, 'triangle', volume * 0.42, when, 'music', cutoff);
  }

  private ensureEngineGraph(ctx: AudioContext): void {
    if (this.engineCombustionOsc && this.engineGain && this.sfxGain) return;
    const dest = this.sfxGain;
    if (!dest) return;

    // 1. Multi-harmonic combustion core + soft saturation + engine-bay lowpass
    const combOsc = ctx.createOscillator();
    const harmOsc = ctx.createOscillator();
    const subOsc = ctx.createOscillator();
    combOsc.type = 'sawtooth';
    harmOsc.type = 'triangle';
    subOsc.type = 'sine';

    const oscMix = ctx.createGain();
    oscMix.gain.value = 0.52;

    const combGain = ctx.createGain();
    combGain.gain.value = 0.48;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.34;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(2.2);
    shaper.oversample = '2x';

    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.Q.value = 1.35;
    bodyFilter.frequency.value = 180;

    const engGain = ctx.createGain();
    engGain.gain.value = 0;

    combOsc.connect(combGain);
    harmOsc.connect(harmGain);
    subOsc.connect(subGain);
    combGain.connect(oscMix);
    harmGain.connect(oscMix);
    subGain.connect(oscMix);
    oscMix.connect(shaper);
    shaper.connect(bodyFilter);
    bodyFilter.connect(engGain);
    engGain.connect(dest);

    // 2. Looping filtered exhaust rumble texture
    const exSrc = ctx.createBufferSource();
    exSrc.buffer = this.getNoiseBuffer(ctx);
    exSrc.loop = true;

    const exFilter = ctx.createBiquadFilter();
    exFilter.type = 'bandpass';
    exFilter.frequency.value = 135;
    exFilter.Q.value = 1.05;

    const exGain = ctx.createGain();
    exGain.gain.value = 0;

    exSrc.connect(exFilter);
    exFilter.connect(exGain);
    exGain.connect(dest);

    // 3. Soft low-mid tire road scrub / drift noise loop (non-piercing)
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = this.getNoiseBuffer(ctx);
    tireSrc.loop = true;

    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 520;
    tireFilter.Q.value = 1.35;

    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;

    tireSrc.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(dest);

    combOsc.start();
    harmOsc.start();
    subOsc.start();
    exSrc.start();
    tireSrc.start();

    this.engineCombustionOsc = combOsc;
    this.engineHarmonicOsc = harmOsc;
    this.engineSubOsc = subOsc;
    this.engineCombustionGain = combGain;
    this.engineHarmonicGain = harmGain;
    this.engineSubGain = subGain;
    this.engineShaper = shaper;
    this.engineBodyFilter = bodyFilter;
    this.engineGain = engGain;

    this.engineExhaustSrc = exSrc;
    this.engineExhaustFilter = exFilter;
    this.engineExhaustGain = exGain;

    this.tireNoiseSrc = tireSrc;
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;
  }

  public updateCarEngine(
    speed: number,
    throttle: number,
    turbo: boolean,
    braking: boolean,
    destroyed: boolean,
    drifting = false,
    physicsGear?: number,
    modelId: CarModelId = DEFAULT_CAR_CONFIG.modelId,
  ): void {
    if (this.muted || this.sfxVolume <= 0.01 || destroyed) {
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.engineGain?.gain.setTargetAtTime(0, now, 0.05);
        this.engineExhaustGain?.gain.setTargetAtTime(0, now, 0.05);
        this.tireGain?.gain.setTargetAtTime(0, now, 0.04);
      }
      return;
    }

    const ctx = this.ensureContext(true);
    if (!ctx || ctx.state !== 'running') return;
    this.ensureEngineGraph(ctx);

    const profile = CAR_ENGINE_PROFILES[modelId] || CAR_ENGINE_PROFILES.race;
    const now = ctx.currentTime;

    if (this.activeEngineModelId !== modelId) {
      this.activeEngineModelId = modelId;
      if (this.engineCombustionOsc) this.engineCombustionOsc.type = profile.combType;
      if (this.engineHarmonicOsc) this.engineHarmonicOsc.type = profile.harmType;
      this.engineCombustionGain?.gain.setTargetAtTime(profile.combMix, now, 0.04);
      this.engineHarmonicGain?.gain.setTargetAtTime(profile.harmMix, now, 0.04);
      this.engineSubGain?.gain.setTargetAtTime(profile.subMix, now, 0.04);
      this.engineBodyFilter?.Q.setTargetAtTime(profile.filterQ, now, 0.05);
    }

    const absSpeed = Math.min(72, Math.abs(speed));
    const thr = Math.max(0, Math.min(1, throttle));
    const nowMs = performance.now();

    const spec = getCarPhysicsSpec(modelId);
    const gearProfile = getCarGearProfile(modelId);
    const gearThresholds = gearProfile.upThresholds.map((frac) => frac * spec.topSpeedMs);
    const speedRatio = Math.min(1, absSpeed / Math.max(30, spec.topSpeedMs * 1.15));
    const maxGear = gearProfile.gears;

    const prevGear = this.currentGear;
    let nextGear = prevGear;
    if (typeof physicsGear === 'number') {
      nextGear = physicsGear === -1 ? 1 : Math.max(1, Math.min(maxGear, physicsGear));
    } else {
      const hyst = spec.topSpeedMs * 0.055;
      if (nextGear < maxGear && absSpeed > gearThresholds[nextGear] && thr > 0.15) {
        nextGear += 1;
      } else if (nextGear > 1 && absSpeed < Math.max(0, gearThresholds[nextGear - 1] - hyst)) {
        nextGear -= 1;
      }
      if (absSpeed < 1.2) nextGear = 1;
    }

    const gLow = gearThresholds[nextGear - 1] * 0.72;
    const gHigh = Math.max(gLow + 4, gearThresholds[nextGear]);
    const inGearFrac = profile.isElectricOrHover
      ? speedRatio
      : Math.max(0, Math.min(1, (absSpeed - gLow) / (gHigh - gLow)));

    const targetRpm = Math.min(
      1,
      0.14 + inGearFrac * 0.72 + thr * 0.13 + (turbo ? 0.1 : 0),
    );

    if (nextGear !== prevGear) {
      if (nextGear > prevGear && thr > 0.12 && absSpeed > 3.0) {
        if (nowMs - this.lastGearShiftAudioMs > 180) {
          this.lastGearShiftAudioMs = nowMs;
          this.shiftDipUntilMs = nowMs + 95;
          this.playGearShiftSound(true, modelId, profile);
        }
        if (!profile.isElectricOrHover) {
          this.smoothRpm = Math.min(this.smoothRpm, Math.max(0.28, targetRpm + 0.05));
        }
      } else if (nextGear < prevGear && absSpeed > 5.0) {
        if (nowMs - this.lastGearShiftAudioMs > 220) {
          this.lastGearShiftAudioMs = nowMs;
          this.playGearShiftSound(false, modelId, profile);
        }
        if (!profile.isElectricOrHover) {
          this.smoothRpm = Math.max(this.smoothRpm, Math.min(0.84, targetRpm + 0.08));
        }
      }
      this.currentGear = nextGear;
    }

    this.smoothRpm += (targetRpm - this.smoothRpm) * 0.24;

    // Deceleration exhaust crackle (combustion models) or turbo blow-off flutter
    if (
      profile.backfireChance > 0 &&
      this.prevThrottle > 0.45 &&
      thr < 0.08 &&
      absSpeed > 18 &&
      nowMs - this.lastExhaustPopMs > 560
    ) {
      this.lastExhaustPopMs = nowMs;
      if (Math.random() <= profile.backfireChance) {
        this.playNoiseBurst(0.075, 'lowpass', 240, 95, 1.1, 0.082);
        this.playNoiseBurst(0.055, 'lowpass', 270, 115, 1.1, 0.06, 0.07);
      }
    }
    this.prevThrottle = thr;

    const baseFreq = profile.idleHz + this.smoothRpm * profile.rpmSpanHz + (turbo ? 12 : 0);

    this.engineCombustionOsc?.frequency.setTargetAtTime(baseFreq, now, 0.036);
    this.engineHarmonicOsc?.frequency.setTargetAtTime(baseFreq * profile.harmRatio, now, 0.036);
    this.engineSubOsc?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.036);

    const filterFreq =
      profile.filterBaseHz + this.smoothRpm * profile.filterSpanHz + thr * 190 + (turbo ? 150 : 0);
    this.engineBodyFilter?.frequency.setTargetAtTime(filterFreq, now, 0.04);

    const isShiftingDip = !profile.isElectricOrHover && nowMs < this.shiftDipUntilMs;
    const shiftGainMult = isShiftingDip ? 0.56 : 1.0;

    const isIdle = absSpeed < 1.5 && thr < 0.08;
    const engLevel =
      (isIdle
        ? profile.isHover
          ? 0.056
          : 0.046
        : 0.068 + this.smoothRpm * 0.082 + thr * 0.038 + (turbo ? 0.022 : 0)) * shiftGainMult;
    this.engineGain?.gain.setTargetAtTime(engLevel, now, isShiftingDip ? 0.02 : 0.055);

    const exFreq = profile.exhaustFreqBase + this.smoothRpm * 195 + (turbo ? 160 : 0);
    this.engineExhaustFilter?.frequency.setTargetAtTime(exFreq, now, 0.045);
    const exLevel =
      (isIdle ? 0.015 : 0.028 + speedRatio * 0.05 + thr * 0.025 + (turbo ? 0.03 : 0)) *
      profile.exhaustGainScale *
      (isShiftingDip ? 0.65 : 1.0);
    this.engineExhaustGain?.gain.setTargetAtTime(exLevel, now, isShiftingDip ? 0.02 : 0.06);

    // Hover car emits smooth plasma wind wash when braking/drifting instead of rubber screech
    const scrubIntensity =
      (braking || drifting) && absSpeed > 6.5
        ? Math.min(1, (absSpeed - 6.5) / 28) * (drifting ? 1 : 0.68)
        : 0;
    this.tireFilter?.frequency.setTargetAtTime(
      profile.isHover ? 240 + speedRatio * 260 : 420 + speedRatio * 220,
      now,
      0.05,
    );
    this.tireGain?.gain.setTargetAtTime(
      scrubIntensity * (profile.isHover ? 0.032 : 0.054),
      now,
      0.045,
    );
  }

  public stopCarEngine(): void {
    const nodes: Array<{ stop?: () => void; disconnect: () => void } | null> = [
      this.engineCombustionOsc,
      this.engineHarmonicOsc,
      this.engineSubOsc,
      this.engineExhaustSrc,
      this.tireNoiseSrc,
    ];
    for (const n of nodes) {
      try {
        n?.stop?.();
        n?.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    const passiveNodes: Array<{ disconnect: () => void } | null> = [
      this.engineCombustionGain,
      this.engineHarmonicGain,
      this.engineSubGain,
      this.engineShaper,
      this.engineBodyFilter,
      this.engineGain,
      this.engineExhaustFilter,
      this.engineExhaustGain,
      this.tireFilter,
      this.tireGain,
    ];
    for (const p of passiveNodes) {
      try {
        p?.disconnect();
      } catch {
        // Ignore
      }
    }
    this.engineCombustionOsc = null;
    this.engineHarmonicOsc = null;
    this.engineSubOsc = null;
    this.engineCombustionGain = null;
    this.engineHarmonicGain = null;
    this.engineSubGain = null;
    this.engineShaper = null;
    this.engineBodyFilter = null;
    this.engineGain = null;
    this.engineExhaustSrc = null;
    this.engineExhaustFilter = null;
    this.engineExhaustGain = null;
    this.tireNoiseSrc = null;
    this.tireFilter = null;
    this.tireGain = null;
    this.currentGear = 1;
    this.activeEngineModelId = null;
    this.smoothRpm = 0.14;
    this.prevThrottle = 0;
    this.lastGearShiftAudioMs = 0;
    this.shiftDipUntilMs = 0;
  }

  private playGearShiftSound(
    isUpshift: boolean,
    modelId: CarModelId,
    profile: CarEngineAudioProfile,
  ): void {
    if (this.muted || this.sfxVolume <= 0.01) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;

    if (profile.isElectricOrHover) {
      // Clean futuristic relay/inverter step
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const startHz = isUpshift ? 320 : 250;
      const endHz = isUpshift ? 210 : 340;
      osc.frequency.setValueAtTime(startHz, now);
      osc.frequency.exponentialRampToValueAtTime(endHz, now + 0.07);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055 * this.sfxVolume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.08);
      return;
    }

    // 1) Mechanical transmission linkage thump / clutch engagement
    const clunkOsc = ctx.createOscillator();
    const clunkGain = ctx.createGain();
    clunkOsc.type = 'triangle';
    clunkOsc.frequency.setValueAtTime(isUpshift ? 135 : 110, now);
    clunkOsc.frequency.exponentialRampToValueAtTime(52, now + 0.055);
    clunkGain.gain.setValueAtTime(0.001, now);
    clunkGain.gain.linearRampToValueAtTime((isUpshift ? 0.11 : 0.075) * this.sfxVolume, now + 0.006);
    clunkGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    clunkOsc.connect(clunkGain);
    clunkGain.connect(this.sfxGain);
    clunkOsc.start(now);
    clunkOsc.stop(now + 0.07);

    // 2) Short crisp mechanical gate click
    this.playNoiseBurst(0.032, 'bandpass', isUpshift ? 820 : 620, 480, 1.8, isUpshift ? 0.085 : 0.055);

    // 3) Exhaust shift bark / sport pop (stronger on performance & race cars)
    if (isUpshift) {
      const sportBark =
        modelId === 'vortex_gt' ||
        modelId === 'race' ||
        modelId === 'race_future' ||
        modelId === 'sedan_sports' ||
        modelId === 'hatchback_sports' ||
        modelId === 'police';
      this.playNoiseBurst(
        sportBark ? 0.085 : 0.065,
        'lowpass',
        sportBark ? 340 : 250,
        130,
        1.15,
        sportBark ? 0.125 : 0.085,
        0.018,
      );
    } else {
      // Subtle rev-match throttle blip on downshift
      const blipOsc = ctx.createOscillator();
      const blipFilter = ctx.createBiquadFilter();
      const blipGain = ctx.createGain();
      blipOsc.type = 'sawtooth';
      const f0 = profile.idleHz + profile.rpmSpanHz * 0.42;
      const f1 = profile.idleHz + profile.rpmSpanHz * 0.68;
      blipOsc.frequency.setValueAtTime(f0, now);
      blipOsc.frequency.exponentialRampToValueAtTime(f1, now + 0.045);
      blipOsc.frequency.exponentialRampToValueAtTime(f0 * 1.12, now + 0.11);
      blipFilter.type = 'lowpass';
      blipFilter.frequency.setValueAtTime(profile.filterBaseHz + 360, now);
      blipGain.gain.setValueAtTime(0.001, now);
      blipGain.gain.linearRampToValueAtTime(0.075 * this.sfxVolume, now + 0.02);
      blipGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
      blipOsc.connect(blipFilter);
      blipFilter.connect(blipGain);
      blipGain.connect(this.sfxGain);
      blipOsc.start(now);
      blipOsc.stop(now + 0.12);
    }
  }

  public playJump(): void {
    this.playTone(240, 560, 0.16, 'sine', 0.22);
  }

  public playBounce(): void {
    this.playTone(210, 740, 0.26, 'triangle', 0.28);
  }

  public playStep(onIce = false): void {
    this.playNoiseBurst(0.045, 'bandpass', onIce ? 1400 : 420, 260, 1.2, 0.08);
  }

  public playRopeStrain(): void {
    this.playTone(130, 175, 0.12, 'sawtooth', 0.05);
  }

  public playHit(): void {
    this.playNoiseBurst(0.14, 'bandpass', 540, 140, 1.0, 0.28);
    this.playTone(145, 48, 0.18, 'triangle', 0.28);
  }

  public playKO(): void {
    this.playNoiseBurst(0.24, 'lowpass', 720, 140, 0.9, 0.26);
    this.playTone(360, 88, 0.36, 'sawtooth', 0.22);
  }

  public playRevive(): void {
    this.playTone(440, 587, 0.12, 'triangle', 0.22, 0);
    this.playTone(587, 880, 0.22, 'triangle', 0.24, 0.1);
  }

  public playCheckpoint(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.14, 'triangle', 0.2, idx * 0.07);
    });
  }

  public playInfect(): void {
    this.playTone(190, 95, 0.28, 'sawtooth', 0.22);
    this.playNoiseBurst(0.22, 'bandpass', 420, 160, 1.4, 0.2);
  }

  public playKnife(): void {
    this.playNoiseBurst(0.11, 'highpass', 1800, 3200, 1.2, 0.24);
    this.playTone(760, 190, 0.12, 'triangle', 0.2);
  }

  public playObjective(): void {
    const notes = [523.25, 659.25, 987.77];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.14, 'triangle', 0.22, idx * 0.07);
    });
  }

  public playBlackout(): void {
    this.playTone(280, 58, 0.55, 'sawtooth', 0.22);
    this.playNoiseBurst(0.38, 'lowpass', 380, 75, 1.0, 0.2);
  }

  public playPowerRestored(): void {
    this.playTone(220, 660, 0.32, 'triangle', 0.24);
  }

  public playRadar(): void {
    this.playTone(880, 1320, 0.16, 'sine', 0.2);
    this.playTone(1320, 880, 0.18, 'sine', 0.16, 0.16);
  }

  public playDoorLock(): void {
    this.playNoiseBurst(0.1, 'bandpass', 640, 240, 1.4, 0.22);
    this.playTone(210, 95, 0.16, 'triangle', 0.2);
  }

  public playHideEnter(): void {
    this.playTone(320, 180, 0.16, 'triangle', 0.2);
  }

  public playHideExit(): void {
    this.playTone(210, 420, 0.16, 'triangle', 0.2);
  }

  public playCapture(): void {
    this.playNoiseBurst(0.2, 'bandpass', 720, 210, 1.1, 0.24);
    this.playTone(460, 105, 0.28, 'sawtooth', 0.22);
  }

  public playHuntStart(): void {
    const notes = [330, 440, 587.3, 659.25];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.16, 'triangle', 0.22, idx * 0.08);
    });
  }

  public playVictory(): void {
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.22, 'triangle', 0.18, idx * 0.11);
    });
  }

  public playDefeat(): void {
    const notes = [349.2, 311.1, 277.2, 220.0];
    notes.forEach((n, idx) => {
      this.playTone(n, n * 0.96, 0.22, 'sine', 0.16, idx * 0.12);
    });
  }

  public playCarBox(): void {
    this.playTone(392.0, 523.25, 0.11, 'sine', 0.16, 0);
    this.playTone(523.25, 659.25, 0.13, 'triangle', 0.14, 0.06);
  }

  public playCarMissile(): void {
    // Low rocket ignition propulsion whoosh (no harsh buzz)
    this.playNoiseBurst(0.28, 'lowpass', 860, 240, 0.9, 0.22);
    this.playTone(210, 88, 0.22, 'triangle', 0.18);
  }

  public playCarTurbo(): void {
    // Deep pressurized intake surge + exhaust boost
    this.playNoiseBurst(0.3, 'bandpass', 320, 780, 1.0, 0.2);
    this.playTone(115, 290, 0.26, 'triangle', 0.15, 0.02);
  }

  public playCarLightning(): void {
    // Deep thunder rumble (no piercing highpass hiss)
    this.playNoiseBurst(0.32, 'lowpass', 780, 115, 0.85, 0.26);
    this.playTone(195, 58, 0.28, 'triangle', 0.2, 0.02);
  }

  public playCarShockwave(): void {
    // Low pneumatic bass pulse + radial air blast
    this.playTone(170, 42, 0.34, 'sine', 0.32);
    this.playNoiseBurst(0.28, 'lowpass', 620, 110, 0.85, 0.22);
  }

  public playCarRepair(): void {
    // Soft pneumatic wrench + warm repair tone
    this.playNoiseBurst(0.06, 'bandpass', 540, 320, 1.2, 0.12);
    this.playTone(329.63, 440, 0.12, 'sine', 0.16, 0.02);
    this.playTone(440, 587.33, 0.16, 'triangle', 0.15, 0.09);
  }

  public playCarShield(): void {
    this.playTone(261.63, 440, 0.22, 'sine', 0.18);
    this.playNoiseBurst(0.18, 'lowpass', 680, 360, 1.1, 0.1);
  }

  public playCarShieldBlock(): void {
    this.playNoiseBurst(0.14, 'lowpass', 760, 240, 1.2, 0.18);
    this.playTone(420, 220, 0.16, 'triangle', 0.18);
  }

  public playCarExplode(): void {
    // Deep cinematic chassis boom (no shrill highs)
    this.playTone(115, 28, 0.56, 'sine', 0.36);
    this.playNoiseBurst(0.62, 'lowpass', 720, 85, 0.75, 0.34);
    this.playNoiseBurst(0.26, 'bandpass', 420, 140, 1.0, 0.2, 0.04);
  }

  public playCarJump(): void {
    // Ramp launch: suspension spring + low air rush
    this.playNoiseBurst(0.16, 'lowpass', 640, 260, 0.9, 0.15);
    this.playTone(145, 280, 0.18, 'sine', 0.15);
  }

  public playCarLand(): void {
    // Heavy chassis + suspension + tire rubber thud
    this.playTone(112, 34, 0.16, 'sine', 0.32);
    this.playNoiseBurst(0.13, 'lowpass', 420, 100, 0.9, 0.24);
  }

  public playCarBrake(): void {
    const now = performance.now();
    if (now - this.lastBrakeSfxMs < 260) return;
    this.lastBrakeSfxMs = now;
    this.playNoiseBurst(0.11, 'bandpass', 520, 290, 1.3, 0.085);
  }

  public playCarCollision(): void {
    const now = performance.now();
    if (now - this.lastCollisionSfxMs < 160) return;
    this.lastCollisionSfxMs = now;
    // Realistic fender crunch + low chassis impact thud (no piercing highpass)
    this.playTone(125, 36, 0.18, 'sine', 0.32);
    this.playNoiseBurst(0.16, 'lowpass', 640, 140, 1.0, 0.28);
  }

  public playCarLap(): void {
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.14, 'sine', 0.16, idx * 0.07);
    });
  }

  public playCarOilSlip(): void {
    // Tire hydroplane / skid sweep
    this.playNoiseBurst(0.32, 'bandpass', 980, 320, 1.8, 0.16);
    this.playTone(460, 185, 0.28, 'triangle', 0.12);
  }

  public playCarKnockout(): void {
    // Dramatic elimination horn + deep boom
    this.playTone(130, 52, 0.55, 'sawtooth', 0.22);
    this.playTone(220, 110, 0.48, 'triangle', 0.18, 0.06);
    this.playNoiseBurst(0.42, 'lowpass', 580, 95, 0.85, 0.26);
  }

  public playIntroCameraWhoosh(): void {
    this.playNoiseBurst(0.28, 'bandpass', 240, 620, 0.9, 0.085);
    this.playTone(110, 155, 0.24, 'sine', 0.075);
  }

  public playIntroCarApproach(pitchScale = 1): void {
    const base = 76 * pitchScale;
    this.playTone(base, base * 1.78, 0.42, 'sawtooth', 0.09);
    this.playTone(base * 0.52, base * 0.96, 0.46, 'triangle', 0.14, 0.02);
    this.playNoiseBurst(0.38, 'lowpass', 580, 920, 0.85, 0.1);
  }

  public playIntroCarBrake(): void {
    // Tire bite + rubber scrub + subtle downshift pop
    this.playNoiseBurst(0.26, 'bandpass', 820, 340, 1.8, 0.13);
    this.playTone(135, 58, 0.22, 'triangle', 0.11);
  }

  public playCountdownBeep(isGo = false): void {
    if (isGo) {
      this.playTone(880, 1046.5, 0.28, 'triangle', 0.22);
      this.playTone(523.25, 659.25, 0.26, 'sine', 0.16, 0.03);
    } else {
      this.playTone(440, 440, 0.15, 'triangle', 0.18);
    }
  }

  private startSchedulerLoop(
    trackKey: string,
    stepDurationSec: number,
    stepCount: number,
    scheduler: StepSchedulerFn,
  ): void {
    if (this.currentTrack === trackKey && this.musicTimer !== null) {
      this.flushMusicScheduler();
      return;
    }
    this.clearMusicTimerOnly();
    this.currentTrack = trackKey;
    this.stepIdx = 0;
    this.stepDurationSec = stepDurationSec;
    this.stepCount = stepCount;
    this.activeScheduler = scheduler;

    const ctx = this.ensureContext(true);
    this.nextNoteTime = ctx ? ctx.currentTime + 0.025 : 0;
    this.flushMusicScheduler();

    // 65ms timer with 680ms hardware WebAudio lookahead buffer so screen/car switches never stutter audio
    this.musicTimer = window.setInterval(() => {
      this.flushMusicScheduler();
    }, 65);
  }

  public startMenuMusic(): void {
    // Keep menu music playing continuously across screens without interruption
    if (this.currentTrack === 'menu' && this.musicTimer !== null) return;

    // 128-step (~19s) relaxed, warm, non-repetitive chill lounge/motorsport progression
    // Bar progressions: Cmaj9 -> Am9 -> Fmaj9 -> G6 -> Dm9 -> Em7 -> Fmaj7 -> G6
    const chordRoots = [130.81, 110.0, 87.31, 98.0, 146.83, 164.81, 174.61, 196.0];
    const chordVoicings: number[][] = [
      [261.63, 329.63, 392.0, 493.88],  // Cmaj7
      [220.0, 261.63, 329.63, 392.0],   // Am7
      [174.61, 220.0, 261.63, 329.63],  // Fmaj7
      [196.0, 246.94, 293.66, 329.63],  // G6
      [293.66, 349.23, 440.0, 523.25],  // Dm9/7
      [246.94, 293.66, 329.63, 392.0],  // Em7
      [220.0, 261.63, 349.23, 440.0],   // Fmaj7 inv
      [246.94, 293.66, 392.0, 440.0],   // G6 inv
    ];

    // Gentle melodic motifs (soft mid-range notes with generous space & rests)
    const barMelodies: number[][] = [
      // Section A
      [523.25, 0, 493.88, 0, 392.0, 0, 440.0, 0, 392.0, 0, 0, 0, 329.63, 0, 0, 0],
      [440.0, 0, 392.0, 0, 329.63, 0, 392.0, 0, 293.66, 0, 0, 0, 0, 0, 329.63, 0],
      [349.23, 0, 440.0, 0, 523.25, 0, 493.88, 0, 440.0, 0, 0, 0, 392.0, 0, 0, 0],
      [392.0, 0, 0, 440.0, 392.0, 0, 329.63, 0, 293.66, 0, 0, 0, 0, 0, 0, 0],
      // Section B (fresh harmonic climb, softer sparse notes)
      [587.33, 0, 523.25, 0, 440.0, 0, 0, 0, 493.88, 0, 523.25, 0, 440.0, 0, 0, 0],
      [493.88, 0, 0, 392.0, 329.63, 0, 0, 0, 392.0, 0, 440.0, 0, 392.0, 0, 0, 0],
      [523.25, 0, 0, 493.88, 440.0, 0, 392.0, 0, 349.23, 0, 0, 0, 329.63, 0, 0, 0],
      [392.0, 0, 329.63, 0, 293.66, 0, 0, 0, 0, 0, 0, 0, 293.66, 0, 329.63, 0],
    ];

    this.startSchedulerLoop('menu', 0.148, 128, (step, t) => {
      const bar = Math.floor(step / 16);
      const beatStep = step % 16;

      // Soft warm kick & brushed percussion
      if (beatStep === 0 || beatStep === 10) {
        this.playKickAt(t, 0.18);
      }
      if (beatStep === 4 || beatStep === 12) {
        this.playNoiseBurstAt(0.075, 'lowpass', 950, 320, 0.9, 0.065, t, 'music');
      }
      if (beatStep % 2 === 1) {
        this.playHiHatAt(t, beatStep % 4 === 3 ? 0.022 : 0.012, false);
      }

      // Smooth deep bass on downbeat and gentle syncopation
      const root = chordRoots[bar];
      if (beatStep === 0 || beatStep === 6 || beatStep === 10) {
        this.playToneAt(root, root, beatStep === 0 ? 0.36 : 0.2, 'sine', 0.17, t, 'music', 380);
        this.playToneAt(root, root, 0.22, 'triangle', 0.06, t, 'music', 420);
      }

      // Warm sustained chord pad at bar start & bar mid
      if (beatStep === 0 || beatStep === 8) {
        this.playChordPadAt(chordVoicings[bar], 0.95, beatStep === 0 ? 0.048 : 0.032, t);
      }

      // Soft melodic voice (pure sine/triangle <= 1100Hz, never shrill)
      const note = barMelodies[bar]?.[beatStep] || 0;
      if (note > 0) {
        this.playToneAt(note, note, 0.32, 'sine', 0.075, t, 'music', 1100);
        this.playToneAt(note, note, 0.28, 'triangle', 0.025, t, 'music', 900);
      }
    });
  }

  public startWorldMusic(_worldId: WorldId): void {
    // No background music during gameplay (engine & racing SFX only)
    this.stopMusic();
  }

  public startPodiumMusic(): void {
    if (this.currentTrack === 'podium' && this.musicTimer !== null) return;

    const groove = [
      392.0, 0, 493.88, 523.25, 0, 587.33, 0, 523.25,
      440.0, 0, 523.25, 587.33, 0, 659.25, 0, 587.33,
      349.23, 0, 440.0, 523.25, 0, 587.33, 0, 523.25,
      392.0, 0, 493.88, 0, 587.33, 0, 0, 0,
    ];
    const bass = [130.81, 110.0, 87.31, 98.0];
    this.startSchedulerLoop('podium', 0.16, groove.length, (i, t) => {
      const note = groove[i];
      if (i % 4 === 0) this.playKickAt(t, 0.2);
      if (i % 8 === 4) this.playNoiseBurstAt(0.08, 'lowpass', 1100, 350, 0.9, 0.08, t, 'music');
      if (i % 2 === 1) this.playHiHatAt(t, 0.022, false);
      if (note > 0) {
        this.playSynthLeadAt(note, 0.22, 0.085, t, 1300);
      }
      if (i % 8 === 0) {
        const b = bass[Math.floor(i / 8) % bass.length];
        this.playToneAt(b, b, 0.45, 'sine', 0.16, t, 'music');
      }
    });
  }

  private clearMusicTimerOnly(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.activeScheduler = null;
  }

  public stopMusic(): void {
    this.clearMusicTimerOnly();
    this.currentTrack = null;
  }
}

export const soundEngine = new SoundEngine();
