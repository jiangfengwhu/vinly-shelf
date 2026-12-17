import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { SubtitleCue } from '../types/books';
import {
  clampCueIndex,
  computeOrbitPlacement,
  cueKaraokeProgress,
  formatTimecode,
} from '../utils/playbackMath';

interface OrbitListProps {
  items: SubtitleCue[];
  activeIndex: number;
  currentTime: number;
  onSelectCue: (index: number) => void;
  accentColor: string;
  isDark: boolean;
  isPlaying: boolean;
}

/**
 * RareUI-inspired OrbitList component adapted for synchronized book commentary subtitles.
 * Items curve around a calibrated circular tuning arc with a physics-reactive pointer needle,
 * supporting click-to-seek, wheel scrub, touch drag, and keyboard navigation (Arrow/Home/End).
 */
export function OrbitList({
  items,
  activeIndex,
  currentTime,
  onSelectCue,
  accentColor,
  isDark,
  isPlaying,
}: OrbitListProps) {
  const prefersReducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prevIndexRef = useRef(activeIndex);
  const wheelCooldownRef = useRef(0);
  const dragStartYRef = useRef<number | null>(null);

  const [needleLean, setNeedleLean] = useState(0);
  const [isCompact, setIsCompact] = useState(false);

  // Measure container width so orbital radius adapts smoothly between desktop and mobile
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 600;
      setIsCompact(width < 460);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reactive pointer needle leans against movement direction, then swings back to level rest
  useEffect(() => {
    const delta = activeIndex - prevIndexRef.current;
    prevIndexRef.current = activeIndex;
    if (delta === 0 || prefersReducedMotion) return;

    const direction = delta > 0 ? -1 : 1;
    const magnitude = Math.min(18, 10 + Math.abs(delta) * 3);
    setNeedleLean(direction * magnitude);

    const timer = window.setTimeout(() => {
      setNeedleLean(0);
    }, 220);

    return () => window.clearTimeout(timer);
  }, [activeIndex, prefersReducedMotion]);

  const radius = isCompact ? 185 : 335;
  const stepAngle = isCompact ? 20 : 16.5;

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const now = Date.now();
    if (now - wheelCooldownRef.current < 160) return;
    if (Math.abs(e.deltaY) < 12) return;
    e.preventDefault();
    wheelCooldownRef.current = now;
    const next = clampCueIndex(activeIndex + (e.deltaY > 0 ? 1 : -1), items.length);
    if (next !== activeIndex) {
      onSelectCue(next);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only initiate drag scrubbing on non-button background drags
    if ((e.target as HTMLElement).closest('button')) return;
    dragStartYRef.current = e.clientY;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    if (Math.abs(dy) >= 42) {
      const step = dy < 0 ? 1 : -1;
      const next = clampCueIndex(activeIndex + step, items.length);
      dragStartYRef.current = e.clientY;
      if (next !== activeIndex) {
        onSelectCue(next);
      }
    }
  };

  const handlePointerUp = () => {
    dragStartYRef.current = null;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectCue(clampCueIndex(activeIndex + 1, items.length));
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectCue(clampCueIndex(activeIndex - 1, items.length));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSelectCue(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSelectCue(items.length - 1);
    }
  };

  // Generate tick marks along the circular tuning dial arc
  const dialTicks = Array.from({ length: 25 }, (_, i) => i - 12);

  return (
    <div
      ref={containerRef}
      role="listbox"
      aria-label="解说轨道字幕列表"
      tabIndex={0}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onKeyDown={handleKeyDown}
      data-testid="orbit-list"
      data-active-index={activeIndex}
      className={`relative flex w-full select-none items-center overflow-hidden rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
        isCompact ? 'h-[290px]' : 'h-[500px] lg:h-[580px]'
      }`}
    >
      {/* Masked Orbital Content Stage so items dissolve seamlessly into room lighting */}
      <div
        className="relative flex h-full w-full items-center"
        style={{
          maskImage:
            'linear-gradient(to bottom, transparent 0%, black 16%, black 84%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, black 16%, black 84%, transparent 100%)',
        }}
      >

      {/* Orbital Calibrated Tuning Arc (left focal track) */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-1/2 z-10 h-[520px] w-[140px] -translate-y-1/2 overflow-visible"
        viewBox="0 0 140 520"
      >
        {/* Outer fine orbital arc */}
        <circle
          cx={-radius + (isCompact ? 34 : 58)}
          cy={260}
          r={radius}
          fill="none"
          stroke={isDark ? 'rgba(245, 236, 220, 0.11)' : 'rgba(42, 36, 28, 0.14)'}
          strokeWidth="1"
          strokeDasharray="2 5"
        />
        {/* Inner companion arc */}
        <circle
          cx={-radius + (isCompact ? 34 : 58)}
          cy={260}
          r={radius - 16}
          fill="none"
          stroke={isDark ? 'rgba(245, 236, 220, 0.05)' : 'rgba(42, 36, 28, 0.07)'}
          strokeWidth="1"
        />
        {/* Rotating calibrated ticks */}
        {dialTicks.map((step) => {
          const deg = step * 5.2 - (activeIndex % 1) * 5.2;
          const rad = (deg * Math.PI) / 180;
          const cx = -radius + (isCompact ? 34 : 58);
          const cy = 260;
          const isMajor = step % 3 === 0;
          const innerR = radius - (isMajor ? 10 : 5);
          const x1 = cx + Math.cos(rad) * innerR;
          const y1 = cy + Math.sin(rad) * innerR;
          const x2 = cx + Math.cos(rad) * radius;
          const y2 = cy + Math.sin(rad) * radius;
          const opacity = Math.max(0.08, 1 - Math.abs(step) / 13);
          return (
            <line
              key={step}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={
                step === 0
                  ? accentColor
                  : isDark
                    ? `rgba(240, 230, 212, ${opacity * 0.36})`
                    : `rgba(42, 36, 28, ${opacity * 0.34})`
              }
              strokeWidth={isMajor ? 1.5 : 1}
              strokeLinecap="round"
            />
          );
        })}
      </svg>

      {/* Physics-Reactive Focal Pointer Needle (RareUI OrbitList signature) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 z-30 flex -translate-y-1/2 items-center ${
          isCompact ? 'left-3' : 'left-5'
        }`}
      >
        <motion.div
          animate={{ rotate: needleLean }}
          transition={{
            type: 'spring',
            stiffness: 340,
            damping: 18,
            mass: 0.7,
          }}
          style={{ transformOrigin: '0% 50%' }}
          className="flex items-center"
        >
          <span
            className="h-2.5 w-2.5 rounded-full border-2"
            style={{
              borderColor: accentColor,
              backgroundColor: isPlaying ? accentColor : 'transparent',
            }}
          />
          <span
            className="block h-[2px] w-7 rounded-r-full sm:w-10"
            style={{
              background: `linear-gradient(90deg, ${accentColor}, ${accentColor}40)`,
            }}
          />
        </motion.div>
      </div>

      {/* Orbiting Subtitle Cues */}
      <div
        className={`relative h-full w-full ${
          isCompact ? 'pl-14 pr-3' : 'pl-20 pr-6 sm:pl-24'
        }`}
      >
        {items.map((cue, index) => {
          const placement = computeOrbitPlacement(
            index,
            activeIndex,
            radius,
            stepAngle,
            isCompact ? 2 : 3
          );

          if (!placement.isVisible) return null;

          const isActive = placement.isActive;

          return (
            <motion.button
              key={cue.id}
              type="button"
              role="option"
              aria-selected={isActive}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => onSelectCue(index)}
              initial={false}
              animate={{
                x: placement.x,
                y: placement.y,
                scale: placement.scale,
                opacity: placement.opacity,
              }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.1 }
                  : {
                      type: 'spring',
                      stiffness: 240,
                      damping: 26,
                      mass: 0.85,
                    }
              }
              style={{
                top: '50%',
                transformOrigin: 'left center',
              }}
              className={`group absolute left-14 right-3 -translate-y-1/2 cursor-pointer text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-500 sm:left-24 sm:right-6 ${
                isActive ? 'z-20' : 'z-10'
              }`}
            >
              <div className="flex items-start gap-3">
                {/* Cue index numeral */}
                <span
                  className={`font-mono-tabular mt-1.5 shrink-0 text-xs transition-colors ${
                    isActive
                      ? ''
                      : isDark
                        ? 'text-stone-500 group-hover:text-stone-300'
                        : 'text-stone-400 group-hover:text-stone-600'
                  }`}
                  style={isActive ? { color: accentColor } : undefined}
                >
                  {String(index + 1).padStart(2, '0')}
                </span>

                <div className="min-w-0 flex-1">
                  {/* Subtitle main line */}
                  <p
                    className={`font-editorial text-balance leading-snug tracking-[0.01em] transition-colors ${
                      isActive
                        ? isCompact
                          ? 'text-lg font-semibold sm:text-xl'
                          : 'text-[22px] font-semibold lg:text-[26px]'
                        : isCompact
                          ? 'text-sm font-medium'
                          : 'text-base font-medium lg:text-lg'
                    } ${
                      isActive
                        ? isDark
                          ? 'text-[#f6efe2]'
                          : 'text-[#1f1c18]'
                        : isDark
                          ? 'text-stone-400 group-hover:text-stone-200'
                          : 'text-stone-500 group-hover:text-stone-800'
                    }`}
                  >
                    {isActive
                      ? // Karaoke progress fill: spoken characters turn accent
                        // color in reading order, matching the canvas export.
                        (() => {
                          const chars = [...cue.text];
                          const filled = cueKaraokeProgress(cue, currentTime) * chars.length;
                          return chars.map((ch, ci) => (
                            <span
                              key={ci}
                              style={
                                ci < filled ? { color: accentColor } : undefined
                              }
                            >
                              {ch}
                            </span>
                          ));
                        })()
                      : cue.text}
                  </p>

                  {/* Active cue metadata (clean unboxed typographic separators, zero pills) */}
                  <motion.div
                    initial={false}
                    animate={{
                      opacity: isActive ? 1 : 0,
                      y: isActive ? 0 : 6,
                    }}
                    transition={{ duration: 0.22 }}
                    className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${
                      isActive ? 'pointer-events-auto' : 'pointer-events-none h-0 overflow-hidden'
                    } ${isDark ? 'text-stone-400' : 'text-stone-500'}`}
                  >
                    <span style={{ color: accentColor }} className="font-medium">
                      {cue.chapter}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{cue.keyIdea}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      {formatTimecode(cue.startTime)} – {formatTimecode(cue.endTime)}
                    </span>
                  </motion.div>
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>
      </div>
    </div>
  );
}
