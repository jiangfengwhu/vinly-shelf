/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Film, Square } from 'lucide-react';
import { BGM_TRACKS, BOOK_RECORDS } from './data/books';
import type { BookRecord, LampMode } from './types/books';
import { INTRO_TOTAL_DURATION_SEC } from './scene/cameraChoreography';
import { clampCueIndex, findActiveCueIndex } from './utils/playbackMath';
import { analogAudio } from './utils/analogAudio';
import { StudioVideoExporter } from './utils/videoExporter';
import { ReadingShelfCanvas, type SceneMode } from './components/ReadingShelfCanvas';
import { OrbitList } from './components/OrbitList';
import { YouTubeBgmPlayer } from './components/YouTubeBgmPlayer';

const BODY_CONTENT_START_SEC = INTRO_TOTAL_DURATION_SEC + 0.02;

function getInitialSceneMode(): SceneMode {
  if (typeof window === 'undefined') return 'intro';
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') return 'listening';
  if (params.get('mode') === 'shelf') return 'shelf';
  return 'intro';
}

export default function App() {
  const prefersReducedMotion = useReducedMotion();

  const [lampMode, setLampMode] = useState<LampMode>('dark');
  const [activeBook, setActiveBook] = useState<BookRecord>(BOOK_RECORDS[0]);
  const [sceneMode, setSceneMode] = useState<SceneMode>(getInitialSceneMode);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(() =>
    getInitialSceneMode() === 'listening' ? BODY_CONTENT_START_SEC : 0
  );
  const [duration, setDuration] = useState<number>(BOOK_RECORDS[0].totalDuration);
  const [isExporting1080p, setIsExporting1080p] = useState<boolean>(false);
  const [introReplayToken, setIntroReplayToken] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadTimerRef = useRef<number | null>(null);
  const synthClockRef = useRef<number | null>(null);
  const lastSpokenCueRef = useRef<string | null>(null);
  const introStartTsRef = useRef<number>(performance.now());
  const exporterRef = useRef<StudioVideoExporter | null>(null);
  const exportStateRef = useRef({
    sceneMode,
    cues: activeBook.cues,
    activeCueIndex: 0,
    currentTime: 0,
    accentColor: activeBook.accentColor,
    isDark: true,
    isPlaying: false,
  });

  const isDark = lampMode === 'dark';
  const activeCueIndex = findActiveCueIndex(activeBook.cues, currentTime);
  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  exportStateRef.current = {
    sceneMode,
    cues: activeBook.cues,
    activeCueIndex,
    currentTime,
    accentColor: activeBook.accentColor,
    isDark,
    isPlaying,
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    analogAudio.setCrackle(sceneMode === 'listening' && isPlaying);
  }, [sceneMode, isPlaying]);

  useEffect(() => {
    return () => {
      if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
      if (synthClockRef.current !== null) window.clearInterval(synthClockRef.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      exporterRef.current?.stop();
      analogAudio.dispose();
    };
  }, []);

  useEffect(() => {
    if (synthClockRef.current !== null) {
      window.clearInterval(synthClockRef.current);
      synthClockRef.current = null;
    }

    if (activeBook.audioUrl || sceneMode !== 'listening' || !isPlaying) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && !isPlaying) {
        window.speechSynthesis.cancel();
        lastSpokenCueRef.current = null;
      }
      return;
    }

    let lastTick = performance.now();
    synthClockRef.current = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTick) / 1000;
      lastTick = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= activeBook.totalDuration) {
          setIsPlaying(false);
          if (exporterRef.current?.active) {
            exporterRef.current.stop();
          }
          return activeBook.totalDuration;
        }
        return next;
      });
    }, 80);

    return () => {
      if (synthClockRef.current !== null) {
        window.clearInterval(synthClockRef.current);
        synthClockRef.current = null;
      }
    };
  }, [activeBook, sceneMode, isPlaying]);

  useEffect(() => {
    if (activeBook.audioUrl || sceneMode !== 'listening' || !isPlaying) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const cue = activeBook.cues[activeCueIndex];
    if (!cue || lastSpokenCueRef.current === cue.id) return;
    lastSpokenCueRef.current = cue.id;

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(cue.text);
      utter.lang = 'zh-CN';
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore in headless browsers
    }
  }, [activeBook, sceneMode, isPlaying, activeCueIndex]);

  useEffect(() => {
    if (!activeBook.audioUrl || (sceneMode !== 'intro' && sceneMode !== 'listening') || !isPlaying) {
      return;
    }
    let rafId = 0;
    const sync = () => {
      const el = audioRef.current;
      if (el && !el.paused) {
        setCurrentTime(el.currentTime);
      }
      rafId = window.requestAnimationFrame(sync);
    };
    rafId = window.requestAnimationFrame(sync);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeBook.audioUrl, sceneMode, isPlaying]);

  const startPlayback = useCallback(async (book: BookRecord, startAt = 0) => {
    if (book.audioUrl && audioRef.current) {
      const el = audioRef.current;
      if (Math.abs(el.currentTime - startAt) > 0.25) {
        el.currentTime = startAt;
      }
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      setCurrentTime(startAt);
      lastSpokenCueRef.current = null;
      setIsPlaying(true);
    }
  }, []);

  useEffect(() => {
    if (sceneMode !== 'intro') return;
    introStartTsRef.current = performance.now();

    const tryStartWelcome = () => {
      const el = audioRef.current;
      if (!el || !BOOK_RECORDS[0].audioUrl) return;
      const elapsedSec = Math.max(0, (performance.now() - introStartTsRef.current) / 1000);
      if (el.paused) {
        el.currentTime = Math.min(elapsedSec, BOOK_RECORDS[0].totalDuration - 0.5);
        void el
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => {
            // Browser autoplay policy; unlock listener handles first gesture
          });
      }
    };

    tryStartWelcome();

    const unlockOnGesture = () => {
      tryStartWelcome();
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture);

    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, [sceneMode, introReplayToken]);

  const handleIntroFinished = useCallback(() => {
    setSceneMode('listening');
    setActiveBook(BOOK_RECORDS[0]);
    setDuration(BOOK_RECORDS[0].totalDuration);

    const el = audioRef.current;
    if (el && !el.paused && el.currentTime >= 4.2) {
      setCurrentTime(Math.max(el.currentTime, BODY_CONTENT_START_SEC));
      setIsPlaying(true);
      return;
    }

    setCurrentTime(BODY_CONTENT_START_SEC);
    void startPlayback(BOOK_RECORDS[0], BODY_CONTENT_START_SEC);
  }, [startPlayback]);

  const handleIntroInterrupted = useCallback(() => {
    if (exporterRef.current?.active) return;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
    setSceneMode('shelf');
  }, []);

  const handleLoadBookToTurntable = useCallback(
    (book: BookRecord, fromUserGesture: boolean) => {
      if (loadTimerRef.current !== null) {
        window.clearTimeout(loadTimerRef.current);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      lastSpokenCueRef.current = null;

      setActiveBook(book);
      setDuration(book.totalDuration);
      setCurrentTime(0);
      setIsPlaying(false);
      setSceneMode('loading');

      if (book.audioUrl && audioRef.current) {
        const el = audioRef.current;
        if (el.getAttribute('src') !== book.audioUrl) {
          el.src = book.audioUrl;
        }
        el.currentTime = 0;
        el.load();
      }

      const settleDelay = prefersReducedMotion ? 180 : 1050;
      loadTimerRef.current = window.setTimeout(() => {
        setSceneMode('listening');
        if (fromUserGesture) {
          analogAudio.playNeedleDrop();
        }
        void startPlayback(book, 0);
      }, settleDelay);
    },
    [prefersReducedMotion, startPlayback]
  );

  const handleReturnToShelf = useCallback(() => {
    if (loadTimerRef.current !== null) {
      window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setSceneMode('shelf');
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (sceneMode !== 'listening') return;

    if (activeBook.audioUrl && audioRef.current) {
      const el = audioRef.current;
      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
      } else {
        if (el.ended || currentTime >= duration - 0.15) {
          el.currentTime = 0;
          setCurrentTime(0);
        } else if (Math.abs(el.currentTime - currentTime) > 0.35) {
          el.currentTime = currentTime;
        }
        analogAudio.playNeedleDrop();
        void el
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setIsPlaying(false));
      }
      return;
    }

    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (currentTime >= activeBook.totalDuration - 0.15) {
        setCurrentTime(0);
      }
      analogAudio.playNeedleDrop();
      lastSpokenCueRef.current = null;
      setIsPlaying(true);
    }
  }, [sceneMode, activeBook, isPlaying, currentTime, duration]);

  const handleSelectCue = useCallback(
    (index: number) => {
      const clampedIdx = clampCueIndex(index, activeBook.cues.length);
      const targetCue = activeBook.cues[clampedIdx];
      if (!targetCue) return;
      const t = targetCue.startTime + 0.02;
      setCurrentTime(t);
      lastSpokenCueRef.current = null;
      if (activeBook.audioUrl && audioRef.current) {
        audioRef.current.currentTime = t;
      }
      if (!isPlaying) {
        void startPlayback(activeBook, t);
      }
    },
    [activeBook, isPlaying, startPlayback]
  );

  const handleToggleLamp = useCallback(() => {
    setLampMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleToggle1080pExport = useCallback(async () => {
    if (isExporting1080p) {
      exporterRef.current?.stop();
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setActiveBook(BOOK_RECORDS[0]);
    setDuration(BOOK_RECORDS[0].totalDuration);

    if (!exporterRef.current) {
      exporterRef.current = new StudioVideoExporter();
    }

    setIsExporting1080p(true);
    setSceneMode('intro');
    setIntroReplayToken((n) => n + 1);

    try {
      await exporterRef.current.start(
        BOOK_RECORDS[0].audioUrl,
        BOOK_RECORDS[0].id,
        () => {
          setIsExporting1080p(false);
        },
        60,
        (msg) => {
          console.warn('[export]', msg);
          window.alert(msg);
        }
      );
      void startPlayback(BOOK_RECORDS[0], 0);
    } catch {
      setIsExporting1080p(false);
    }
  }, [isExporting1080p, startPlayback]);

  const handleFrameRendered = useCallback((webglCanvas: HTMLCanvasElement, dt: number) => {
    if (exporterRef.current?.active) {
      exporterRef.current.pushWebGLFrame(webglCanvas, exportStateRef.current, dt);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape' && sceneMode === 'listening' && !isExporting1080p) {
        handleReturnToShelf();
      } else if (e.key === ' ' && sceneMode === 'listening') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key.toLowerCase() === 'l') {
        handleToggleLamp();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sceneMode, isExporting1080p, handleReturnToShelf, handleTogglePlay, handleToggleLamp]);

  return (
    <div
      data-stage={sceneMode}
      data-exporting={isExporting1080p ? 'true' : 'false'}
      data-active-cue={activeCueIndex + 1}
      className={`relative h-[100dvh] w-screen overflow-hidden ${
        isDark ? 'bg-[#131314] text-[#f3ece0]' : 'bg-[#e8e4db] text-[#1f1c18]'
      }`}
    >
      <audio
        ref={audioRef}
        src={activeBook.audioUrl}
        preload="auto"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(duration);
          if (exporterRef.current?.active) {
            window.setTimeout(() => exporterRef.current?.stop(), 600);
          }
        }}
      />

      <YouTubeBgmPlayer
        track={BGM_TRACKS[0]}
        isPlaying={sceneMode === 'intro' || (sceneMode === 'listening' && isPlaying)}
        bgmEnabled={true}
        volume={0.28}
      />

      <ReadingShelfCanvas
        books={BOOK_RECORDS}
        activeBook={activeBook}
        sceneMode={sceneMode}
        isPlaying={isPlaying}
        progress={progress}
        playbackRate={1}
        lampMode={lampMode}
        isExporting1080p={isExporting1080p}
        introReplayToken={introReplayToken}
        onFrameRendered={handleFrameRendered}
        onIntroFinished={handleIntroFinished}
        onIntroInterrupted={handleIntroInterrupted}
        onSelectBook={setActiveBook}
        onLoadBookToTurntable={handleLoadBookToTurntable}
        onTogglePlay={handleTogglePlay}
        onToggleLamp={handleToggleLamp}
        onReturnToShelf={handleReturnToShelf}
      />

      <AnimatePresence>
        {sceneMode === 'listening' && (
          <motion.main
            aria-label="书籍解说沉浸字幕"
            initial={prefersReducedMotion ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 18 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex items-center px-3 lg:inset-y-0 lg:left-auto lg:right-0 lg:bottom-0 lg:w-[50%] lg:px-6 xl:w-[47%] xl:pr-10"
          >
            <div className="pointer-events-auto w-full">
              <OrbitList
                items={activeBook.cues}
                activeIndex={activeCueIndex}
                currentTime={currentTime}
                onSelectCue={handleSelectCue}
                accentColor={activeBook.accentColor}
                isDark={isDark}
                isPlaying={isPlaying}
              />
            </div>
          </motion.main>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => void handleToggle1080pExport()}
        aria-label={isExporting1080p ? '停止并下载 1080p 视频' : '导出 1080p 完整视频'}
        title={isExporting1080p ? '停止并保存 1080p 视频' : '导出 1080p 完整视频'}
        className={`fixed right-4 top-4 z-30 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-opacity focus-visible:outline-2 focus-visible:outline-amber-500 ${
          isExporting1080p
            ? 'bg-red-600/90 text-white opacity-95'
            : isDark
              ? 'bg-white/[0.06] text-stone-300 opacity-25 hover:opacity-95'
              : 'bg-black/[0.06] text-stone-700 opacity-25 hover:opacity-95'
        }`}
      >
        {isExporting1080p ? (
          <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        ) : (
          <Film className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
