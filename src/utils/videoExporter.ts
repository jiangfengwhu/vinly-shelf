import type { SubtitleCue } from '../types/books';
import { computeOrbitPlacement, cueKaraokeProgress, formatTimecode } from './playbackMath';

/**
 * Unified calm reading BGM track used identically by BOTH normal webpage playback
 * AND 1080p video exports (browser + CLI):
 * "Smooth Lovin" by Kevin MacLeod (incompetech.com), CC BY 4.0 — 75 BPM cozy jazz
 * piano, soft guitar & upright bass, pre-mastered for warm bookstore ambience.
 */
export const EXPORT_BGM_URL = '/audio/bgm-calm-night.mp3';

/**
 * Natural BGM linear gain shared identically between normal playback and video export.
 * "Smooth Lovin" is pre-mastered to -26.3 dBFS with balanced warm mids (-29.7 dBFS)
 * and silky highs (-42 dBFS). At 0.62 (-4.1 dB), it sits gently ~8 dB under narration
 * without any harsh EQ or abrupt volume shift when toggling recording.
 */
export const EXPORT_BGM_GAIN = 0.62;

let bgmPreloadPromise: Promise<ArrayBuffer | null> | null = null;

/**
 * Warms the browser cache & memory with the unified BGM MP3 in the background
 * so clicking Export decodes immediately inside the active user gesture.
 */
export function preloadExportBgm(): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (bgmPreloadPromise) return bgmPreloadPromise;

  bgmPreloadPromise = (async () => {
    const urls = [EXPORT_BGM_URL, './audio/bgm-calm-night.mp3'];
    for (const url of urls) {
      try {
        const resp = await fetch(url, { cache: 'force-cache' });
        const ctype = resp.headers.get('content-type') ?? '';
        if (!resp.ok || ctype.includes('text/html')) continue;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength >= 100_000) {
          return arr;
        }
      } catch {
        // try next candidate
      }
    }
    bgmPreloadPromise = null;
    return null;
  })();

  return bgmPreloadPromise;
}

export interface TurntableLoopSpec {
  fps: number;
  introFrames: number;
  loopFrames: number;
  loopOmegaRadPerSec: number;
  totalFrames: number;
}

/**
 * Computes exact deterministic frame counts and platter angular velocity
 * so the spinning vinyl turntable loops seamlessly (exact 2*PI per loop cycle)
 * after the opening camera push-in has fully settled.
 */
export function computeTurntableLoopSpec(
  fps: number,
  introSettleSec: number,
  totalDurationSec: number
): TurntableLoopSpec {
  const safeFps = Math.max(1, Math.min(120, Math.round(fps) || 30));
  const safeDuration = Math.max(0.5, Number.isFinite(totalDurationSec) ? totalDurationSec : 10);
  const totalFrames = Math.max(1, Math.ceil(safeDuration * safeFps));
  const introFrames = Math.min(totalFrames, Math.max(1, Math.round(introSettleSec * safeFps)));
  // Natural platter speed is 2.6 rad/s (1 revolution = 2*PI / 2.6 ≈ 2.4166s).
  // Rounding to integer frames (~72 frames at 30fps = 2.40s) gives a 0.0000 rad seam.
  const loopFrames = Math.max(12, Math.round(((Math.PI * 2) / 1.05) * safeFps));
  const loopOmegaRadPerSec = (Math.PI * 2) / (loopFrames / safeFps);
  return {
    fps: safeFps,
    introFrames,
    loopFrames,
    loopOmegaRadPerSec,
    totalFrames,
  };
}

export interface ExportFrameState {
  sceneMode: 'intro' | 'shelf' | 'loading' | 'listening';
  cues: SubtitleCue[];
  activeCueIndex: number;
  currentTime: number;
  accentColor: string;
  isDark: boolean;
  isPlaying: boolean;
  bookTitle?: string;
  bookAuthor?: string;
  totalDuration?: number;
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
export function drawOrbitListToCanvas(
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
  isPlaying: boolean,
  meta?: { bookTitle?: string; bookAuthor?: string; totalDuration?: number }
) {
  if (fadeAlpha <= 0.01 || cues.length === 0) return;

  const isPortrait = height > width;

  if (isPortrait) {
    drawPortraitOrbitListToCanvas(
      ctx,
      width,
      height,
      cues,
      smoothIndex,
      activeCueIndex,
      currentTime,
      needleLeanDeg,
      fadeAlpha,
      accentColor,
      isDark,
      isPlaying,
      meta
    );
    return;
  }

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
    ctx.font = `${isActive ? 600 : 500} ${fontSize}px "LXGW WenKai Screen", "Noto Serif CJK SC", "Noto Serif SC", Georgia, serif`;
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
      const progress = cueKaraokeProgress(cue, currentTime);
      if (progress > 0) {
        const totalChars = lines.reduce((n, l) => n + [...l].length, 0);
        let remaining = progress * totalChars;
        ctx.fillStyle = accentColor;
        lines.forEach((line, li) => {
          if (remaining <= 0) return;
          const chars = [...line];
          const lineY = startY + li * lineHeight;
          if (remaining >= chars.length) {
            ctx.fillText(line, 44, lineY);
          } else {
            const fullCount = Math.floor(remaining);
            const frac = remaining - fullCount;
            const prevW =
              fullCount > 0 ? ctx.measureText(chars.slice(0, fullCount).join('')).width : 0;
            const nextW = ctx.measureText(chars.slice(0, fullCount + 1).join('')).width;
            const clipW = prevW + (nextW - prevW) * frac;
            ctx.save();
            ctx.beginPath();
            ctx.rect(44, lineY - 6, clipW, lineHeight + 12);
            ctx.clip();
            ctx.fillText(line, 44, lineY);
            ctx.restore();
          }
          remaining -= chars.length;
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


function drawPortraitOrbitListToCanvas(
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
  isPlaying: boolean,
  meta?: { bookTitle?: string; bookAuthor?: string; totalDuration?: number }
) {
  const s = width / 1080; // scale factor (1.0 at 1080x1440, 1.333 at 1440x1920 2K)
  ctx.save();
  ctx.globalAlpha = fadeAlpha;

  // 1. Soft vertical darkroom backdrop gradient bridging upper 3D turntable & spacious lower subtitle stage
  const bgGrad = ctx.createLinearGradient(0, height * 0.42, 0, height * 0.66);
  if (isDark) {
    bgGrad.addColorStop(0, 'rgba(19, 19, 20, 0)');
    bgGrad.addColorStop(0.5, 'rgba(19, 19, 20, 0.82)');
    bgGrad.addColorStop(1, 'rgba(19, 19, 20, 0.97)');
  } else {
    bgGrad.addColorStop(0, 'rgba(245, 241, 232, 0)');
    bgGrad.addColorStop(0.5, 'rgba(245, 241, 232, 0.86)');
    bgGrad.addColorStop(1, 'rgba(245, 241, 232, 0.98)');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, height * 0.42, width, height * 0.58);

  // Subtle top vignette for crisp editorial header readability
  const topH = Math.round(140 * s);
  const topGrad = ctx.createLinearGradient(0, 0, 0, topH);
  topGrad.addColorStop(0, isDark ? 'rgba(14, 14, 15, 0.72)' : 'rgba(245, 241, 232, 0.72)');
  topGrad.addColorStop(1, 'rgba(14, 14, 15, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, topH);

  // 2. Editorial Magazine Header (top bar)
  const padX = Math.round(64 * s);
  const headerY = Math.round(48 * s);
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.round(15 * s)}px "IBM Plex Mono", monospace`;
  ctx.fillStyle = accentColor;
  ctx.fillText('SIDE A  ·  VINYL SHELF', padX, headerY);

  if (meta?.bookTitle) {
    const rightLabel = meta.bookAuthor
      ? `《${meta.bookTitle}》 · ${meta.bookAuthor}`
      : `《${meta.bookTitle}》`;
    ctx.font = `500 ${Math.round(17 * s)}px "LXGW WenKai Screen", "Noto Serif CJK SC", "Noto Serif SC", Georgia, serif`;
    ctx.fillStyle = isDark ? 'rgba(246, 239, 226, 0.84)' : 'rgba(31, 28, 24, 0.84)';
    const rw = ctx.measureText(rightLabel).width;
    ctx.fillText(rightLabel, width - padX - rw, headerY);
  }

  // Hairline rule under header
  ctx.strokeStyle = isDark ? 'rgba(245, 236, 220, 0.12)' : 'rgba(42, 36, 28, 0.12)';
  ctx.lineWidth = Math.max(1, 1 * s);
  ctx.beginPath();
  ctx.moveTo(padX, headerY + Math.round(24 * s));
  ctx.lineTo(width - padX, headerY + Math.round(24 * s));
  ctx.stroke();

  // 3. Spacious Lower Orbital Tuning Stage (airy vertical rhythm)
  const stageTop = Math.round(height * 0.50);
  const stageBottom = height - Math.round(92 * s);
  const stageHeight = stageBottom - stageTop;
  const centerY = Math.round(stageTop + stageHeight * 0.48);
  const radius = Math.round(370 * s);
  const stepAngle = 22.5; // wider angular separation so prev/active/next cues breathe generously
  const dialX = Math.round(46 * s);
  const arcCx = dialX - radius + Math.round(48 * s);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, stageTop, width, stageHeight);
  ctx.clip();

  // Calibrated circular tuning arcs
  ctx.strokeStyle = isDark ? 'rgba(245, 236, 220, 0.13)' : 'rgba(42, 36, 28, 0.15)';
  ctx.lineWidth = 1.4 * s;
  ctx.setLineDash([3 * s, 7 * s]);
  ctx.beginPath();
  ctx.arc(arcCx, centerY, radius, -0.76, 0.76);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = isDark ? 'rgba(245, 236, 220, 0.055)' : 'rgba(42, 36, 28, 0.075)';
  ctx.lineWidth = 1.1 * s;
  ctx.beginPath();
  ctx.arc(arcCx, centerY, radius - 18 * s, -0.76, 0.76);
  ctx.stroke();

  // Rotating ticks
  for (let step = -10; step <= 10; step++) {
    const deg = step * 5.6 - (smoothIndex % 1) * 5.6;
    const rad = (deg * Math.PI) / 180;
    const isMajor = step % 3 === 0;
    const innerR = radius - (isMajor ? 13 * s : 6 * s);
    const x1 = arcCx + Math.cos(rad) * innerR;
    const y1 = centerY + Math.sin(rad) * innerR;
    const x2 = arcCx + Math.cos(rad) * radius;
    const y2 = centerY + Math.sin(rad) * radius;
    const alpha = Math.max(0.08, 1 - Math.abs(step) / 11);

    ctx.strokeStyle =
      step === 0
        ? accentColor
        : isDark
          ? `rgba(240, 230, 212, ${alpha * 0.36})`
          : `rgba(42, 36, 28, ${alpha * 0.34})`;
    ctx.lineWidth = (isMajor ? 2 : 1.15) * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Focal pointer needle
  ctx.save();
  ctx.translate(dialX + 18 * s, centerY);
  ctx.rotate((needleLeanDeg * Math.PI) / 180);
  ctx.beginPath();
  ctx.arc(0, 0, 5.5 * s, 0, Math.PI * 2);
  ctx.lineWidth = 2.2 * s;
  ctx.strokeStyle = accentColor;
  ctx.stroke();
  if (isPlaying) {
    ctx.fillStyle = accentColor;
    ctx.fill();
  }
  const needleGrad = ctx.createLinearGradient(8 * s, 0, 48 * s, 0);
  needleGrad.addColorStop(0, accentColor);
  needleGrad.addColorStop(1, 'rgba(217, 164, 91, 0.10)');
  ctx.strokeStyle = needleGrad;
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(8 * s, 0);
  ctx.lineTo(48 * s, 0);
  ctx.stroke();
  ctx.restore();

  // Orbiting Chinese Subtitle Cues (generous margins & line-height)
  const textStartX = Math.round(146 * s);
  const rightMargin = Math.round(82 * s);
  const numGap = Math.round(46 * s);
  const maxTextW = width - textStartX - rightMargin;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const placement = computeOrbitPlacement(i, smoothIndex, radius, stepAngle, 2);
    if (!placement.isVisible) continue;

    const isActive = i === activeCueIndex;
    const offset = i - smoothIndex;
    // Extra vertical cushion around the active cue so surrounding lines never crowd it
    const extraPush = Math.abs(offset) > 0.05 ? Math.sign(offset) * Math.min(1, Math.abs(offset)) * (26 * s) : 0;
    const y = centerY + placement.y * 1.18 + extraPush;
    const x = textStartX + placement.x * 0.65;

    const distFromCenter = Math.abs(y - centerY) / (stageHeight * 0.5);
    const maskAlpha = Math.max(0, Math.min(1, 1 - Math.max(0, distFromCenter - 0.50) * 2.15));
    const itemAlpha = placement.opacity * maskAlpha * fadeAlpha;
    if (itemAlpha <= 0.02) continue;

    ctx.save();
    ctx.globalAlpha = itemAlpha;
    ctx.translate(x, y);
    ctx.scale(placement.scale, placement.scale);

    // Cue numeral
    ctx.font = `500 ${Math.round(16 * s)}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = isActive
      ? accentColor
      : isDark
        ? 'rgba(168, 162, 158, 0.62)'
        : 'rgba(120, 113, 108, 0.62)';
    ctx.textBaseline = 'top';

    const fontSize = Math.round((isActive ? 33 : 21) * s);
    const lineHeight = Math.round((isActive ? 52 : 33) * s);
    ctx.font = `${isActive ? 600 : 500} ${fontSize}px "LXGW WenKai Screen", "Noto Serif CJK SC", "Noto Serif SC", Georgia, serif`;

    const lines = wrapCjkText(ctx, cue.text, maxTextW - numGap);
    const blockH = lines.length * lineHeight;
    const startY = -blockH / 2 - (isActive ? Math.round(14 * s) : 0);

    // Draw numeral aligned neatly with the first line of text
    ctx.save();
    ctx.font = `500 ${Math.round(16 * s)}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = isActive
      ? accentColor
      : isDark
        ? 'rgba(168, 162, 158, 0.62)'
        : 'rgba(120, 113, 108, 0.62)';
    ctx.fillText(String(i + 1).padStart(2, '0'), 0, startY + Math.round((isActive ? 10 : 4) * s));
    ctx.restore();

    ctx.fillStyle = isActive
      ? isDark
        ? '#f6efe2'
        : '#1f1c18'
      : isDark
        ? 'rgba(180, 174, 166, 0.72)'
        : 'rgba(87, 83, 78, 0.72)';

    lines.forEach((line, li) => {
      ctx.fillText(line, numGap, startY + li * lineHeight);
    });

    if (isActive) {
      const progress = cueKaraokeProgress(cue, currentTime);
      if (progress > 0) {
        const totalChars = lines.reduce((n, l) => n + [...l].length, 0);
        let remaining = progress * totalChars;
        ctx.fillStyle = accentColor;
        lines.forEach((line, li) => {
          if (remaining <= 0) return;
          const chars = [...line];
          const lineY = startY + li * lineHeight;
          if (remaining >= chars.length) {
            ctx.fillText(line, numGap, lineY);
          } else {
            const fullCount = Math.floor(remaining);
            const frac = remaining - fullCount;
            const prevW =
              fullCount > 0 ? ctx.measureText(chars.slice(0, fullCount).join('')).width : 0;
            const nextW = ctx.measureText(chars.slice(0, fullCount + 1).join('')).width;
            const clipW = prevW + (nextW - prevW) * frac;
            ctx.save();
            ctx.beginPath();
            ctx.rect(numGap, lineY - Math.round(6 * s), clipW, lineHeight + Math.round(12 * s));
            ctx.clip();
            ctx.fillText(line, numGap, lineY);
            ctx.restore();
          }
          remaining -= chars.length;
        });
      }

      const metaY = startY + blockH + Math.round(18 * s);
      ctx.font = `500 ${Math.round(16 * s)}px "Plus Jakarta Sans", "Noto Sans SC", sans-serif`;
      ctx.fillStyle = accentColor;
      ctx.fillText(cue.chapter, numGap, metaY);
      const w1 = ctx.measureText(cue.chapter).width;

      ctx.fillStyle = isDark ? 'rgba(168, 162, 158, 0.82)' : 'rgba(120, 113, 108, 0.82)';
      const rest = `  ·  ${cue.keyIdea}  ·  ${formatTimecode(cue.startTime)} – ${formatTimecode(cue.endTime)}`;
      ctx.fillText(rest, numGap + w1, metaY);
    }

    ctx.restore();
  }

  ctx.restore(); // end orbital clip

  // 4. Minimal bottom audio progress bar + timecodes
  const barY = height - Math.round(48 * s);
  const barW = width - padX * 2;
  const totalSec = Math.max(1, meta?.totalDuration ?? 195);
  const ratio = Math.max(0, Math.min(1, currentTime / totalSec));

  ctx.fillStyle = isDark ? 'rgba(245, 236, 220, 0.14)' : 'rgba(42, 36, 28, 0.14)';
  ctx.fillRect(padX, barY, barW, Math.max(2, 2.5 * s));
  ctx.fillStyle = accentColor;
  ctx.fillRect(padX, barY, barW * ratio, Math.max(2, 2.5 * s));

  ctx.font = `500 ${Math.round(14 * s)}px "IBM Plex Mono", monospace`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = isDark ? 'rgba(180, 174, 166, 0.72)' : 'rgba(87, 83, 78, 0.72)';
  ctx.fillText(formatTimecode(currentTime), padX, barY + Math.round(10 * s));
  const totalLabel = formatTimecode(totalSec);
  const tw = ctx.measureText(totalLabel).width;
  ctx.fillText(totalLabel, width - padX - tw, barY + Math.round(10 * s));

  ctx.restore();
}

const NO_LINE_START_PUNCT = new Set([
  '》', '」', '』', '）', '】', '〉', '、', '，', '。', '！', '？', '；', '：', '”', '’',
  '.', ',', '!', '?', ';', ':', ')', ']', '}',
]);

function wrapCjkText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of text) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      if (NO_LINE_START_PUNCT.has(ch) && current.length > 1) {
        // Pull the last character down together with the closing punctuation
        const chars = [...current];
        const pulled = chars.pop()!;
        lines.push(chars.join(''));
        current = pulled + ch;
      } else {
        lines.push(current);
        current = ch;
      }
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  // Balance widow single punctuation/character lines
  if (lines.length >= 2 && [...lines[lines.length - 1]].length <= 2) {
    const prev = [...lines[lines.length - 2]];
    if (prev.length > 4) {
      lines[lines.length - 2] = prev.slice(0, -2).join('');
      lines[lines.length - 1] = prev.slice(-2).join('') + lines[lines.length - 1];
    }
  }
  return lines;
}

/**
 * Stateful 1920x1080 OrbitList overlay stepper shared by both the live browser
 * recorder and the fast deterministic offline export script.
 */
export class OrbitOverlayStepper {
  private smoothCueIndex = 0;
  private lastCueIndex = 0;
  private needleLean = 0;
  private listeningFade = 0;

  reset(initialCueIndex = 0): void {
    this.smoothCueIndex = initialCueIndex;
    this.lastCueIndex = initialCueIndex;
    this.needleLean = 0;
    this.listeningFade = 0;
  }

  stepAndDraw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: ExportFrameState,
    dt: number
  ): void {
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
      width,
      height,
      state.cues,
      this.smoothCueIndex,
      state.activeCueIndex,
      state.currentTime,
      this.needleLean,
      this.listeningFade,
      state.accentColor,
      state.isDark,
      state.isPlaying,
      {
        bookTitle: state.bookTitle,
        bookAuthor: state.bookAuthor,
        totalDuration: state.totalDuration,
      }
    );
  }
}

/**
 * Full 1080p (1920x1080) Video Exporter capturing the complete opening 3D animation,
 * right-side OrbitList subtitles, Mandarin narration, and studio-EQ'd in-repo BGM.
 */
export class StudioVideoExporter {
  private compositeCanvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private overlay = new OrbitOverlayStepper();
  private recorder: MediaRecorder | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private chunks: Blob[] = [];
  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private masterMixBus: AudioNode | null = null;
  private keepAliveOsc: OscillatorNode | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private audioSource: AudioBufferSourceNode | null = null;
  private bgmBuffer: AudioBuffer | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmTimer: number | null = null;
  private bgmGain: GainNode | null = null;
  private preparedAudioUrl: string | null = null;
  private narrationStarted = false;
  private isRecording = false;
  private extension = 'mp4';
  private filename = 'courage-to-be-disliked-1080p';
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

  get hasNarration(): boolean {
    return this.audioBuffer !== null;
  }

  /**
   * Fetches and decodes narration + BGM BEFORE resetting the opening 3D animation
   * so frame 0 of the intro and t=0 of BGM/narration start in tight lockstep.
   */
  async prepareAudio(
    audioUrl: string | undefined,
    onWarning?: (msg: string) => void
  ): Promise<void> {
    if (this.audioCtx) {
      try {
        await this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }

    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    this.audioCtx = ctx;
    this.audioDest = ctx.createMediaStreamDestination();

    // Soft brickwall compressor on the export mix bus so boosted BGM + narration never clip
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -6;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;
    compressor.connect(this.audioDest);

    // Live WYSIWYG speaker monitoring at 1:1 loudness so what the user hears while
    // recording is identical in track, tone, and volume to normal playback & the exported file.
    const monitorGain = ctx.createGain();
    monitorGain.gain.value = 1.0;
    compressor.connect(monitorGain);
    monitorGain.connect(ctx.destination);

    this.masterMixBus = compressor;

    // Ultra-quiet keeper signal guarantees Chromium's MP4 AAC muxer always receives
    // continuous PCM frames from t=0 and never drops or stalls the audio track.
    const keepOsc = ctx.createOscillator();
    const keepGain = ctx.createGain();
    keepOsc.frequency.value = 20;
    keepGain.gain.value = 0.00001;
    keepOsc.connect(keepGain);
    keepGain.connect(this.audioDest);
    keepOsc.start(ctx.currentTime);
    this.keepAliveOsc = keepOsc;

    this.audioBuffer = null;
    this.bgmBuffer = null;
    this.preparedAudioUrl = audioUrl ?? null;

    if (audioUrl) {
      try {
        const resp = await fetch(audioUrl);
        if (resp.ok) {
          const arr = await resp.arrayBuffer();
          this.audioBuffer = await ctx.decodeAudioData(arr.slice(0));
        }
      } catch {
        this.audioBuffer = null;
      }
    }

    // Real BGM file for the export mix (uses background-preloaded buffer when available)
    try {
      const preloaded = await preloadExportBgm();
      let rawBuf: ArrayBuffer | null = preloaded;
      if (!rawBuf) {
        const resp = await fetch(EXPORT_BGM_URL);
        const ctype = resp.headers.get('content-type') ?? '';
        if (!resp.ok || ctype.includes('text/html')) {
          throw new Error(`BGM fetch failed: HTTP ${resp.status} ${ctype}`);
        }
        rawBuf = await resp.arrayBuffer();
      }
      if (!rawBuf || rawBuf.byteLength < 100_000) {
        throw new Error(`BGM file too small: ${rawBuf?.byteLength ?? 0} bytes`);
      }
      const byteLen = rawBuf.byteLength;
      // slice(0) keeps the cached ArrayBuffer undetached for repeat exports
      this.bgmBuffer = await ctx.decodeAudioData(rawBuf.slice(0));
      console.log('[export] BGM loaded & decoded:', EXPORT_BGM_URL, byteLen, 'bytes');
    } catch (err) {
      this.bgmBuffer = null;
      console.error('[export] BGM NOT loaded, falling back to synth pad:', err);
      onWarning?.(
        'BGM 曲目未加载，导出将使用合成垫乐。请确认仓库内 src/assets/bgm/ 完整后重启 npm run dev'
      );
    }
  }

  async start(
    audioUrl: string | undefined,
    slug: string,
    onComplete: () => void,
    fps = 30,
    onWarning?: (msg: string) => void
  ): Promise<void> {
    if (this.isRecording) return;
    this.chunks = [];
    this.narrationStarted = false;
    this.overlay.reset(0);
    this.filename = `${slug}-1080p`;
    this.onComplete = onComplete;

    if (!this.audioCtx || this.preparedAudioUrl !== (audioUrl ?? null)) {
      await this.prepareAudio(audioUrl, onWarning);
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }

    const exportFps = Math.max(1, Math.min(120, Math.round(fps) || 30));

    // Prime frame 0 onto the compositing canvas BEFORE creating captureStream/MediaRecorder
    // so Chrome's MP4 muxer receives an immediate video frame alongside active PCM audio.
    this.ctx.fillStyle = '#131314';
    this.ctx.fillRect(0, 0, 1920, 1080);

    const videoStream = this.compositeCanvas.captureStream(exportFps);
    this.videoTrack = videoStream.getVideoTracks()[0] ?? null;
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (this.audioDest) {
      tracks.push(...this.audioDest.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(tracks);

    const { mimeType, extension } = selectBestExportMimeType();
    this.extension = extension;

    const options: MediaRecorderOptions = {
      videoBitsPerSecond: exportFps > 30 ? 12_000_000 : 7_500_000,
      audioBitsPerSecond: 192_000,
    };
    if (mimeType) {
      options.mimeType = mimeType;
    }

    this.recorder = new MediaRecorder(combinedStream, options);
    this.recorder.onerror = (ev) => {
      console.error('[export] MediaRecorder error:', ev);
    };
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

    // Start BGM + narration BEFORE recorder.start() so Chromium's MP4 AAC muxer
    // sees active mixed audio immediately on chunk 0.
    this.isRecording = true;
    if (this.bgmBuffer) {
      this.startFileBgm();
    } else {
      this.startAmbientBgmBed();
    }
    this.triggerNarrationAudio();

    this.recorder.start(250);
  }

  private startFileBgm(): void {
    if (!this.audioCtx || !this.masterMixBus || !this.bgmBuffer) return;
    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.05, now);
    gainNode.gain.linearRampToValueAtTime(EXPORT_BGM_GAIN, now + 1.4);
    gainNode.connect(this.masterMixBus);
    this.bgmGain = gainNode;

    const src = ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true;
    src.connect(gainNode);
    src.start(now);
    this.bgmSource = src;
  }

  private startAmbientBgmBed(): void {
    if (!this.audioCtx || !this.masterMixBus) return;
    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.05, now);
    master.gain.linearRampToValueAtTime(1.15, now + 1.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    master.connect(lp);
    lp.connect(this.masterMixBus);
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
      const t = this.audioCtx.currentTime;
      const notes = chords[step % chords.length];
      step += 1;
      notes.forEach((freq, idx) => {
        const osc = this.audioCtx!.createOscillator();
        const g = this.audioCtx!.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.36 / notes.length, t + 0.4);
        g.gain.exponentialRampToValueAtTime(0.02, t + 4.3);
        osc.connect(g);
        g.connect(this.bgmGain!);
        osc.start(t);
        osc.stop(t + 4.4);
      });
    };
    playChord();
    this.bgmTimer = window.setInterval(playChord, 4000);
  }

  triggerNarrationAudio(): void {
    if (!this.isRecording || this.narrationStarted || !this.audioCtx || !this.audioBuffer || !this.masterMixBus) {
      return;
    }
    this.narrationStarted = true;
    const src = this.audioCtx.createBufferSource();
    src.buffer = this.audioBuffer;
    src.connect(this.masterMixBus);
    src.start(this.audioCtx.currentTime);
    this.audioSource = src;
  }

  /**
   * Composites one crisp 1920x1080 frame synchronously after WebGL renders.
   */
  pushWebGLFrame(webglCanvas: HTMLCanvasElement, state: ExportFrameState, dt: number): void {
    if (!this.isRecording) return;

    const ctx = this.ctx;
    ctx.drawImage(webglCanvas, 0, 0, 1920, 1080);
    this.overlay.stepAndDraw(ctx, 1920, 1080, state, dt);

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
    try {
      this.keepAliveOsc?.stop();
    } catch {
      // ignore already stopped
    }
    this.keepAliveOsc = null;
    this.bgmBuffer = null;
    this.bgmGain = null;
    this.masterMixBus = null;
    this.preparedAudioUrl = null;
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
