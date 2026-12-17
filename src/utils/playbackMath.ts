import type { SubtitleCue, StagePhase } from '../types/books';

export interface ChapterSummary {
  chapter: string;
  firstCueIndex: number;
  startTime: number;
  cueCount: number;
}

export interface OrbitPlacement {
  offset: number;
  angleDeg: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  isActive: boolean;
  isVisible: boolean;
}

/**
 * Finds the active subtitle cue index for a given playback time in seconds.
 */
export function findActiveCueIndex(cues: readonly SubtitleCue[], currentTime: number): number {
  if (cues.length === 0) return 0;
  const clamped = Math.max(0, Number.isFinite(currentTime) ? currentTime : 0);

  // Return the last cue that has started. During a gap between cues
  // (e.g. the breathing pause after the welcome line) this keeps the
  // previous cue active instead of falling back to cue 0, which made
  // the orbit jump 2 -> 1 -> 3 at the gap.
  let active = 0;
  for (let i = 0; i < cues.length; i++) {
    if (clamped >= cues[i].startTime) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Karaoke fill progress (0..1) for a cue at playback time t: the fraction of
 * the cue's text that has been spoken, assuming an even speaking rate across
 * the cue window. Clamped so gaps after the cue hold it fully filled.
 */
export function cueKaraokeProgress(cue: SubtitleCue, currentTime: number): number {
  const span = cue.endTime - cue.startTime;
  if (!Number.isFinite(currentTime) || span <= 0) return 0;
  return Math.max(0, Math.min(1, (currentTime - cue.startTime) / span));
}

/**
 * Formats seconds into MM:SS tabular timecode.
 */
export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes orbital arc coordinates and visual falloff for each item in OrbitList.
 * Items curve around a virtual circle centered to the left of the reading track.
 */
export function computeOrbitPlacement(
  index: number,
  activeIndex: number,
  radius: number,
  stepAngleDeg = 18,
  visibleSpan = 3
): OrbitPlacement {
  const offset = index - activeIndex;
  const absOffset = Math.abs(offset);
  const isVisible = absOffset <= visibleSpan + 1;

  // Clamp angle subtly beyond visible range so items enter/exit gracefully along the arc
  const clampedOffset = Math.max(-(visibleSpan + 1.5), Math.min(visibleSpan + 1.5, offset));
  const angleDeg = clampedOffset * stepAngleDeg;
  const rad = (angleDeg * Math.PI) / 180;

  // Center of the orbit sits to the left; at angle 0 the item is at rightmost apex (x = 0, y = 0)
  // Moving away from 0 curves gracefully inward to the left (negative x) and vertically (y)
  const x = (Math.cos(rad) - 1) * radius;
  const y = Math.sin(rad) * radius;

  const scale = Math.max(0.76, 1 - absOffset * 0.075);
  // Continuous falloff: activeIndex may be fractional (video exporter passes a
  // smoothed index). Integer offsets keep the original values exactly
  // (0→1, 1→0.62, 2→0.34, 3→0.16, ≥4→0); fractional offsets interpolate.
  // The previous exact-integer checks returned opacity 0 for every fractional
  // offset, which made exported videos lose the right-side subtitles entirely.
  const opacityStops = [1, 0.62, 0.34, 0.16, 0];
  let opacity = 0;
  if (absOffset < opacityStops.length - 1) {
    const lo = Math.floor(absOffset);
    const frac = absOffset - lo;
    opacity = opacityStops[lo] + (opacityStops[lo + 1] - opacityStops[lo]) * frac;
  }

  return {
    offset,
    angleDeg,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    scale: Number(scale.toFixed(3)),
    opacity: Number(opacity.toFixed(3)),
    isActive: offset === 0,
    isVisible,
  };
}

/**
 * Computes the physical turntable tonearm angle in degrees.
 * 0 deg = resting parked on cradle; 21 deg = outer LP groove; 36 deg = inner run-out groove.
 */
export function computeTonearmAngle(
  stagePhase: StagePhase,
  isPlaying: boolean,
  progress: number
): number {
  if (stagePhase === 'shelf') return 0;
  if (stagePhase === 'inserting') return 6;
  if (!isPlaying) return 8;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return Number((21 + clamped * 15).toFixed(2));
}

/**
 * Groups subtitle cues into distinct chapter markers for quick navigation.
 */
export function getChaptersFromCues(cues: readonly SubtitleCue[]): ChapterSummary[] {
  const map = new Map<string, ChapterSummary>();
  cues.forEach((cue, idx) => {
    const existing = map.get(cue.chapter);
    if (!existing) {
      map.set(cue.chapter, {
        chapter: cue.chapter,
        firstCueIndex: idx,
        startTime: cue.startTime,
        cueCount: 1,
      });
    } else {
      existing.cueCount += 1;
    }
  });
  return Array.from(map.values());
}

/**
 * Clamps an index to [0, length - 1] cleanly.
 */
export function clampCueIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(total - 1, Math.round(index)));
}
