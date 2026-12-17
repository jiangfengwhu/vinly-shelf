/**
 * Lightweight Web Audio synthesizer for tactile analog vinyl sounds:
 * - Subtle record surface crackle / warm dust hiss
 * - Physical needle-drop thump and sleeve slide foley
 * - Warm lo-fi Rhodes electric piano chord progression (local fallback BGM)
 */
class AnalogAudioEngine {
  private ctx: AudioContext | null = null;
  private crackleNode: AudioBufferSourceNode | null = null;
  private crackleGain: GainNode | null = null;
  private synthTimer: number | null = null;
  private synthMasterGain: GainNode | null = null;
  private synthActive = false;
  private chordIndex = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public playSleeveSlide(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const duration = 0.42;
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      const env = Math.sin(t * Math.PI) * (1 - t * 0.35);
      data[i] = (Math.random() * 2 - 1) * env * 0.25;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(1400, ctx.currentTime + duration);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.value = 0.16;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  public playNeedleDrop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft low mechanical thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);

    // Tiny micro-crackle burst when stylus touches groove
    const popBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.06), ctx.sampleRate);
    const ch = popBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() < 0.04 ? (Math.random() * 2 - 1) * 0.6 : (Math.random() * 2 - 1) * 0.05) * (1 - i / ch.length);
    }
    const popSrc = ctx.createBufferSource();
    popSrc.buffer = popBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const popGain = ctx.createGain();
    popGain.gain.value = 0.14;
    popSrc.connect(hp);
    hp.connect(popGain);
    popGain.connect(ctx.destination);
    popSrc.start(now + 0.03);
  }

  public setCrackle(enabled: boolean): void {
    if (!enabled) {
      if (this.crackleGain && this.ctx) {
        this.crackleGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.crackleNode) {
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const out = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99 * b0 + white * 0.045;
        b1 = 0.95 * b1 + white * 0.02;
        const crackle = Math.random() < 0.0007 ? (Math.random() * 2 - 1) * 0.55 : 0;
        out[i] = (b0 + b1) * 0.16 + crackle;
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1600;
      bp.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start();

      this.crackleNode = src;
      this.crackleGain = gain;
    }

    if (this.crackleGain) {
      this.crackleGain.gain.setTargetAtTime(0.11, ctx.currentTime, 0.25);
    }
  }

  public setAmbientSynth(active: boolean, volume: number): void {
    if (!active && !this.synthMasterGain && !this.synthActive) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.synthMasterGain) {
      this.synthMasterGain = ctx.createGain();
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 920;
      this.synthMasterGain.connect(lpf);
      lpf.connect(ctx.destination);
      this.synthMasterGain.gain.value = 0;
    }

    const clampedVol = Math.max(0, Math.min(1, volume)) * 0.18;
    this.synthMasterGain.gain.setTargetAtTime(active ? clampedVol : 0, ctx.currentTime, 0.3);

    if (active && !this.synthActive) {
      this.synthActive = true;
      this.triggerNextChord();
      this.synthTimer = window.setInterval(() => {
        this.triggerNextChord();
      }, 3600);
    } else if (!active && this.synthActive) {
      this.synthActive = false;
      if (this.synthTimer !== null) {
        window.clearInterval(this.synthTimer);
        this.synthTimer = null;
      }
    }
  }

  private triggerNextChord(): void {
    if (!this.ctx || !this.synthMasterGain || !this.synthActive) return;
    // Warm jazz lo-fi progression: Fmaj7 -> Em7 -> Dm9 -> Cmaj7
    const chords = [
      [174.61, 220.0, 261.63, 329.63],
      [164.81, 196.0, 246.94, 293.66],
      [146.83, 174.61, 220.0, 261.63, 329.63],
      [130.81, 164.81, 196.0, 246.94],
    ];
    const chord = chords[this.chordIndex % chords.length];
    this.chordIndex += 1;
    const now = this.ctx.currentTime;

    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.synthMasterGain) return;
      const osc = this.ctx.createOscillator();
      const noteGain = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);

      noteGain.gain.setValueAtTime(0.0001, now + idx * 0.045);
      noteGain.gain.linearRampToValueAtTime(0.18 / chord.length, now + idx * 0.045 + 0.25);
      noteGain.gain.exponentialRampToValueAtTime(0.0008, now + 3.5);

      osc.connect(noteGain);
      noteGain.connect(this.synthMasterGain);
      osc.start(now + idx * 0.045);
      osc.stop(now + 3.55);
    });
  }

  public dispose(): void {
    this.setCrackle(false);
    this.setAmbientSynth(false, 0);
  }
}

export const analogAudio = new AnalogAudioEngine();
