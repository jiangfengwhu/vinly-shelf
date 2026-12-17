import type { SubtitleCue } from '../types/books';
import { computeOrbitPlacement, cueKaraokeProgress, formatTimecode } from './playbackMath';

/**
 * Real BGM file mixed into exports. The page preview BGM is a cross-origin
 * YouTube iframe that cannot be captured, so exports use this local track:
 * "Backed Vibes (clean)" by Kevin MacLeod (incompetech.com), CC BY 4.0 —
 * see README for the attribution line to put in the post description.
 */
export const EXPORT_BGM_URL = '/audio/bgm-backed-vibes-clean.mp3';

export interface ExportFrameState {
  sceneMode: 'intro' | 'shelf' | 'loading' | 'listening';
  cues: SubtitleCue[];
  activeCueIndex: number;
  currentTime: number;
  accentColor: string;
  isDark: boolean;
  isPlaying: boolean;
}

export function selectBestExportMimeType(): { mimeType: string; extension: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', extension: 'webm' };
}

/**
 * Draws the RareUI-inspired OrbitList circular tuning dial & Chinese subtitles
 * directly onto the right half of a 1920x1080 compositing canvas for crisp 1080p video export.
 */
function drawOrbitListToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cues: SubtitleCue[],
  smoothIndex: number,
  activeCueIndex: number,
  currentTime: number,
  needleLeanDeg: number,
  fadeAlpha: number,
  accentColor: string,
  isDark: boolean,
  isPlaying: boolean
) {
  if (fadeAlpha <= 0.01 || cues.length === 0) return;

  const panelLeft = Math.round(width * 0.515);
  const panelWidth = width - panelLeft - 72;
  const centerY = height / 2;
  const radius = 420;
  const stepAngle = 16.5;
  const arcCx = panelLeft - radius + 72;

  ctx.save();
  ctx.globalAlpha = fadeAlpha;

  // Clip vertical orbital stage cleanly
  const stageTop = centerY - 360;
  const stageHeight = 720;
  ctx.beginPath();
  ctx.rect(panelLeft - 40, stageTop, panelWidth + 80, stageHeight);
  ctx.clip();

  // 1. Calibrated circular tuning arcs
  ctx.strokeStyle = isDark ? 'rgba(245, 236, 220, 0.13)' : 'rgba(42, 36, 28, 0.15)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 7]);
  ctx.beginPath();
  ctx.arc(arcCx, centerY, radius, -0.85, 0.85);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = isDark ? 'rgba(245, 236, 220, 0.06)' : 'rgba(42, 36, 28, 0.08)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(arcCx, centerY, radius - 20, -0.85, 0.85);
  ctx.stroke();

  // 2. Rotating calibrated ticks along the arc
  for (let step = -12; step <= 12; step++) {
    const deg = step * 5.2 - (smoothIndex % 1) * 5.2;
    const rad = (deg * Math.PI) / 180;
    const isMajor = step % 3 === 0;
    const innerR = radius - (isMajor ? 14 : 7);
    const x1 = arcCx + Math.cos(rad) * innerR;
    const y1 = centerY + Math.sin(rad) * innerR;
    const x2 = arcCx + Math.cos(rad) * radius;
    const y2 = centerY + Math.sin(rad) * radius;
    const alpha = Math.max(0.08, 1 - Math.abs(step) / 13);

    ctx.strokeStyle =
      step === 0
        ? accentColor
        : isDark
          ? `rgba(240, 230, 212, ${alpha * 0.38})`
          : `rgba(42, 36, 28, ${alpha * 0.35})`;
    ctx.lineWidth = isMajor ? 2 : 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // 3. Physics-reactive focal pointer needle
  ctx.save();
  ctx.translate(panelLeft + 24, centerY);
  ctx.rotate((needleLeanDeg * Math.PI) / 180);

  ctx.beginPath();
  ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accentColor;
  ctx.stroke();
  if (isPlaying) {
    ctx.fillStyle = accentColor;
    ctx.fill();
  }

  const needleGrad = ctx.createLinearGradient(8, 0, 64, 0);
  needleGrad.addColorStop(0, accentColor);
  needleGrad.addColorStop(1, 'rgba(217, 164, 91, 0.15)');
  ctx.strokeStyle = needleGrad;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(64, 0);
  ctx.stroke();
  ctx.restore();

  // 4. Orbiting Chinese Subtitle Cues
  const textStartX = panelLeft + 114;
  const maxTextW = panelWidth - 130;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const placement = computeOrbitPlacement(i, smoothIndex, radius, stepAngle, 3);
    if (!placement.isVisible) continue;

    const isActive = i === activeCueIndex;
    const y = centerY + placement.y;
    const x = textStartX + placement.x;

    // Top/bottom atmospheric edge dissolve
    const distFromCenter = Math.abs(placement.y) / 340;
    const maskAlpha = Math.max(0, Math.min(1, 1 - Math.max(0, distFromCenter - 0.52) * 2.1));
    const itemAlpha = placement.opacity * maskAlpha * fadeAlpha;
    if (itemAlpha <= 0.02) continue;

    ctx.save();
    ctx.globalAlpha = itemAlpha;
    ctx.translate(x, y);
    ctx.scale(placement.scale, placement.scale);

    // Cue numeral
    ctx.font = '500 16px "IBM Plex Mono", monospace';
    ctx.fillStyle = isActive
      ? accentColor
      : isDark
        ? 'rgba(168, 162, 158, 0.72)'
        : 'rgba(120, 113, 108, 0.72)';
    ctx.textBaseline = 'top';
    ctx.fillText(String(i + 1).padStart(2, '0'), 0, isActive ? -14 : -10);

    // Wrapped Chinese subtitle line
    const fontSize = isActive ? 34 : 22;
    const lineHeight = isActive ? 46 : 30;
    ctx.font = `${isActive ? 600 : 500} ${fontSize}px "Noto Serif SC", Georgia, serif`;
    ctx.fillStyle = isActive
      ? isDark
        ? '#f6efe2'
        : '#1f1c18'
      : isDark
        ? 'rgba(180, 174, 166, 0.85)'
        : 'rgba(87, 83, 78, 0.85)';

    const lines = wrapCjkText(ctx, cue.text, maxTextW - 44);
    const blockH = lines.length * lineHeight;
    const startY = -blockH / 2 - (isActive ? 10 : 0);

    lines.forEach((line, li) => {
      ctx.fillText(line, 44, startY + li * lineHeight);
    });

    if (isActive) {
      // Karaoke progress fill: re-draw the spoken fraction of the active cue
      // in the accent color, character by character in reading order across
      // wrapped lines, with a fractional clip on the character being spoken.
      const progress = cueKaraokeProgress(cue, currentTime);
      if (progress > 0) {
        const totalChars = lines.reduce((n, l) => n + [...l].length, 0);
        let remaining = progress * totalChars;
        ctx.fillStyle = accentColor;
        lines.forEach((line, li) => {
          if (remaining <= 0) return;
          const chars = [...line];
          const lineY = startY + li * lineHeight;
          let cx = 44;
          for (const ch of chars) {
            if (remaining <= 0) break;
            const w = ctx.measureText(ch).width;
            if (remaining >= 1) {
              ctx.fillText(ch, cx, lineY);
            } else {
              ctx.save();
              ctx.beginPath();
              ctx.rect(cx, lineY - 4, w * remaining, lineHeight + 8);
              ctx.clip();
              ctx.fillText(ch, cx, lineY);
              ctx.restore();
            }
            cx += w;
            remaining -= 1;
          }
        });
      }
    }

    if (isActive) {
      const metaY = startY + blockH + 10;
      ctx.font = '500 16px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
      ctx.fillStyle = accentColor;
      ctx.fillText(cue.chapter, 44, metaY);
      const w1 = ctx.measureText(cue.chapter).width;

      ctx.fillStyle = isDark ? 'rgba(168, 162, 158, 0.85)' : 'rgba(120, 113, 108, 0.85)';
      const rest = `  ·  ${cue.keyIdea}  ·  ${formatTimecode(cue.startTime)} – ${formatTimecode(cue.endTime)}`;
      ctx.fillText(rest, 44 + w1, metaY);
    }

    ctx.restore();
  }

  ctx.restore();
}

function wrapCjkText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of text) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  // Balance widow single punctuation/character lines
  if (lines.length >= 2 && lines[lines.length - 1].length <= 2) {
    const prev = lines[lines.length - 2];
    if (prev.length > 4) {
      lines[lines.length - 2] = prev.slice(0, -2);
      lines[lines.length - 1] = prev.slice(-2) + lines[lines.length - 1];
    }
  }
  return lines;
}

/**
 * Full 1080p (1920x1080) Video Exporter capturing the complete opening 3D animation,
 * right-side OrbitList subtitles, and synchronized Mandarin narration WAV audio track.
 */
export class StudioVideoExporter {
  private compositeCanvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private recorder: MediaRecorder | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private chunks: Blob[] = [];
  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private audioSource: AudioBufferSourceNode | null = null;
  private bgmBuffer: AudioBuffer | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmTimer: number | null = null;
  private bgmGain: GainNode | null = null;
  private narrationStarted = false;
  private isRecording = false;
  private smoothCueIndex = 1;
  private lastCueIndex = 1;
  private needleLean = 0;
  private listeningFade = 0;
  private extension = 'webm';
  private filename = 'rich-dad-poor-dad-1080p';
  private onComplete?: () => void;

  constructor() {
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCanvas.width = 1920;
    this.compositeCanvas.height = 1080;
    this.ctx = this.compositeCanvas.getContext('2d')!;
  }

  get active(): boolean {
    return this.isRecording;
  }

  async start(
    audioUrl: string | undefined,
    slug: string,
    onComplete: () => void,
    fps = 60,
    onWarning?: (msg: string) => void
  ): Promise<void> {
    if (this.isRecording) return;
    this.chunks = [];
    this.narrationStarted = false;
    this.smoothCueIndex = 1;
    this.lastCueIndex = 1;
    this.needleLean = 0;
    this.listeningFade = 0;
    this.filename = `${slug}-1080p`;
    this.onComplete = onComplete;

    // Prepare Web Audio destination so real TTS narration is muxed into the 1080p video file
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctor) {
      this.audioCtx = new Ctor();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      this.audioDest = this.audioCtx.createMediaStreamDestination();

      if (audioUrl) {
        try {
          const resp = await fetch(audioUrl);
          if (resp.ok) {
            const arr = await resp.arrayBuffer();
            this.audioBuffer = await this.audioCtx.decodeAudioData(arr);
          }
        } catch {
          this.audioBuffer = null;
        }
      }

      // Real BGM file for the export mix; synth pad stays as fallback.
      // Never fail silently: a missing file (SPA fallback returns HTML
      // with HTTP 200) used to decode-fail into an inaudible pad.
      try {
        const resp = await fetch(EXPORT_BGM_URL);
        const ctype = resp.headers.get('content-type') ?? '';
        if (!resp.ok || ctype.includes('text/html')) {
          throw new Error(`BGM fetch failed: HTTP ${resp.status} ${ctype}`);
        }
        const arr = await resp.arrayBuffer();
        if (arr.byteLength < 100000) {
          throw new Error(`BGM file too small: ${arr.byteLength} bytes`);
        }
        const byteLen = arr.byteLength;
        this.bgmBuffer = await this.audioCtx.decodeAudioData(arr);
        console.log('[export] BGM loaded:', EXPORT_BGM_URL, byteLen, 'bytes');
      } catch (err) {
        this.bgmBuffer = null;
        console.error('[export] BGM NOT loaded, falling back to synth pad:', err);
        onWarning?.(
          'BGM 曲目未加载，导出将只有合成垫乐。请确认已联网并重启 npm run dev（会自动下载），或手动运行 node scripts/fetch-bgm.mjs'
        );
      }
    }

    const exportFps = Math.max(1, Math.min(120, Math.round(fps) || 60));
    // Manual frame capture: captureStream(0) + requestFrame() per pushed frame
    // so every composited frame is recorded at its real timestamp (60fps on a
    // 60Hz render loop), instead of the browser sampling the canvas at its
    // own cadence and dropping frames under load.
    const videoStream = this.compositeCanvas.captureStream(0);
    this.videoTrack = videoStream.getVideoTracks()[0] ?? null;
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (this.audioDest) {
      tracks.push(...this.audioDest.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(tracks);

    const { mimeType, extension } = selectBestExportMimeType();
    this.extension = extension;

    const options: MediaRecorderOptions = {
      // ~8 Mbps at 30fps, scaled up for 60fps so per-frame quality holds.
      videoBitsPerSecond: exportFps > 30 ? 14_000_000 : 8_000_000,
      audioBitsPerSecond: 192_000,
    };
    if (mimeType) {
      options.mimeType = mimeType;
    }

    this.recorder = new MediaRecorder(combinedStream, options);
    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };
    this.recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: mimeType || 'video/webm' });
      this.downloadBlob(blob);
      this.cleanup();
      this.onComplete?.();
    };

    this.isRecording = true;
    this.recorder.start(250);

    if (this.bgmBuffer) {
      this.startFileBgm();
    } else {
      this.startAmbientBgmBed();
    }
    this.triggerNarrationAudio();
  }

  private startFileBgm(): void {
    if (!this.audioCtx || !this.audioDest || !this.bgmBuffer) return;
    const ctx = this.audioCtx;
    const master = ctx.createGain();
    // Track mean level is -14.8dBFS, narration mean -22.7dBFS; gain 0.10
    // (-20dB) puts the BGM ~12dB under the narration — present, not competing.
    // 2s fade-in under the welcome line; stop() fades it out via bgmGain.
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 2);
    master.connect(this.audioDest);
    this.bgmGain = master;

    const src = ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true; // 228s track covers a 195s episode; loop is a safety net
    src.connect(master);
    src.start(0);
    this.bgmSource = src;
  }

  private startAmbientBgmBed(): void {
    if (!this.audioCtx || !this.audioDest) return;
    const ctx = this.audioCtx;
    const master = ctx.createGain();
    // Page BGM is a cross-origin YouTube iframe and cannot be captured into
    // the export track, so this synth pad is the exported BGM. It used to sit
    // at gain 0.085 (peak ~-36dBFS, inaudible under narration); 0.65 puts the
    // pad roughly 18dB under narration peaks — audible, never competing.
    // Fade in over 2s so it does not start abruptly under the welcome line.
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.65, ctx.currentTime + 2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1600;
    master.connect(lp);
    lp.connect(this.audioDest);
    this.bgmGain = master;

    const chords = [
      [174.61, 220.0, 261.63, 329.63],
      [146.83, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 349.23],
      [130.81, 196.0, 246.94, 329.63],
    ];
    let step = 0;
    const playChord = () => {
      if (!this.isRecording || !this.audioCtx || !this.bgmGain) return;
      const now = this.audioCtx.currentTime;
      const notes = chords[step % chords.length];
      step += 1;
      notes.forEach((freq, idx) => {
        const osc = this.audioCtx!.createOscillator();
        const g = this.audioCtx!.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.3 / notes.length, now + 0.45);
        // Sustain at 0.012 instead of decaying to silence, so the bed stays
        // present between chord changes (simulated RMS ~-33dBFS vs narration
        // RMS ~-23dBFS).
        g.gain.exponentialRampToValueAtTime(0.012, now + 4.3);
        osc.connect(g);
        g.connect(this.bgmGain!);
        osc.start(now);
        osc.stop(now + 4.4);
      });
    };
    playChord();
    this.bgmTimer = window.setInterval(playChord, 4000);
  }

  triggerNarrationAudio(): void {
    if (!this.isRecording || this.narrationStarted || !this.audioCtx || !this.audioBuffer || !this.audioDest) {
      return;
    }
    this.narrationStarted = true;
    const src = this.audioCtx.createBufferSource();
    src.buffer = this.audioBuffer;
    src.connect(this.audioDest);
    src.start(0);
    this.audioSource = src;
  }

  /**
   * Composites one crisp 1920x1080 frame synchronously after WebGL renders.
   */
  pushWebGLFrame(webglCanvas: HTMLCanvasElement, state: ExportFrameState, dt: number): void {
    if (!this.isRecording) return;

    const ctx = this.ctx;
    ctx.drawImage(webglCanvas, 0, 0, 1920, 1080);

    // Smoothly fade OrbitList subtitles in once camera arrives at listening stage
    const targetFade = state.sceneMode === 'listening' ? 1 : 0;
    this.listeningFade += (targetFade - this.listeningFade) * Math.min(1, dt * 4.5);

    if (state.activeCueIndex !== this.lastCueIndex) {
      const delta = state.activeCueIndex - this.lastCueIndex;
      this.lastCueIndex = state.activeCueIndex;
      this.needleLean = (delta > 0 ? -1 : 1) * Math.min(16, 10 + Math.abs(delta) * 3);
    }
    this.smoothCueIndex += (state.activeCueIndex - this.smoothCueIndex) * Math.min(1, dt * 8);
    this.needleLean += (0 - this.needleLean) * Math.min(1, dt * 9);

    drawOrbitListToCanvas(
      ctx,
      1920,
      1080,
      state.cues,
      this.smoothCueIndex,
      state.activeCueIndex,
      state.currentTime,
      this.needleLean,
      this.listeningFade,
      state.accentColor,
      state.isDark,
      state.isPlaying
    );

    const track = this.videoTrack as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | null;
    track?.requestFrame?.();
  }

  stop(): void {
    if (!this.isRecording || !this.recorder) return;
    this.isRecording = false;
    // Fade the BGM bed out instead of cutting it mid-chord.
    if (this.audioCtx && this.bgmGain) {
      const now = this.audioCtx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setValueAtTime(this.bgmGain.gain.value, now);
      this.bgmGain.gain.linearRampToValueAtTime(0.0001, now + 0.55);
    }
    const recorder = this.recorder;
    window.setTimeout(() => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    }, 600);
  }

  private downloadBlob(blob: Blob): void {
    if (blob.size === 0) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.filename}.${this.extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  private cleanup(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    try {
      this.audioSource?.stop();
    } catch {
      // ignore already stopped
    }
    this.audioSource = null;
    try {
      this.bgmSource?.stop();
    } catch {
      // ignore already stopped
    }
    this.bgmSource = null;
    this.bgmBuffer = null;
    this.bgmGain = null;
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.audioDest = null;
    this.audioBuffer = null;
    this.videoTrack = null;
    this.recorder = null;
    this.chunks = [];
    this.isRecording = false;
  }
}
