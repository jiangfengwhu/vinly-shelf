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
import {
  EXPORT_BGM_GAIN,
  OrbitOverlayStepper,
  StudioVideoExporter,
  computeTurntableLoopSpec,
  preloadExportBgm,
} from './utils/videoExporter';
import { ReadingShelfCanvas, type SceneMode } from './components/ReadingShelfCanvas';
import { OrbitList } from './components/OrbitList';
import { YouTubeBgmPlayer } from './components/YouTubeBgmPlayer';

const BODY_CONTENT_START_SEC = INTRO_TOTAL_DURATION_SEC + 0.02;

function isFastExportMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('fastExport') === '1';
}

function getInitialBook(): BookRecord {
  if (typeof window === 'undefined') return BOOK_RECORDS[0];
  const bookId = new URLSearchParams(window.location.search).get('book');
  if (bookId) {
    const found = BOOK_RECORDS.find((b) => b.id === bookId);
    if (found) return found;
  }
  return BOOK_RECORDS[0];
}

function getInitialSceneMode(): SceneMode {
  if (typeof window === 'undefined') return 'intro';
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') return 'listening';
  if (params.get('mode') === 'shelf') return 'shelf';
  return 'intro';
}

export default function App() {
  const prefersReducedMotion = useReducedMotion();

  const fastExportMode = isFastExportMode();
  const [lampMode, setLampMode] = useState<LampMode>('dark');
  const [activeBook, setActiveBook] = useState<BookRecord>(getInitialBook);
  const [sceneMode, setSceneMode] = useState<SceneMode>(getInitialSceneMode);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(() =>
    getInitialSceneMode() === 'listening' ? BODY_CONTENT_START_SEC : 0
  );
  const [duration, setDuration] = useState<number>(() => getInitialBook().totalDuration);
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
    if (!fastExportMode) {
      void preloadExportBgm();
    }
  }, [fastExportMode]);

  useEffect(() => {
    analogAudio.setCrackle(sceneMode === 'listening' && isPlaying && !isExporting1080p);
  }, [sceneMode, isPlaying, isExporting1080p]);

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
    if (sceneMode !== 'intro' || fastExportMode) return;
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

    const targetBook = activeBook ?? BOOK_RECORDS[0];
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setActiveBook(targetBook);
    setDuration(targetBook.totalDuration);

    if (!exporterRef.current) {
      exporterRef.current = new StudioVideoExporter();
    }

    setIsExporting1080p(true);

    try {
      // Pre-fetch & decode BGM + narration BEFORE restarting the 3D intro
      // so frame 0 of the opening animation and t=0 of the audio mix start in lockstep.
      await exporterRef.current.prepareAudio(targetBook.audioUrl, (msg) => {
        console.warn('[export]', msg);
      });

      setSceneMode('intro');
      setIntroReplayToken((n) => n + 1);

      await exporterRef.current.start(
        targetBook.audioUrl,
        targetBook.id,
        () => {
          setIsExporting1080p(false);
        },
        30,
        (msg) => {
          console.warn('[export]', msg);
        }
      );
      void startPlayback(targetBook, 0);
    } catch {
      setIsExporting1080p(false);
    }
  }, [activeBook, isExporting1080p, startPlayback]);

  // Deterministic fast 1080p 30fps export runner (only mounted when ?fastExport=1)
  useEffect(() => {
    if (!fastExportMode) return;

    interface FastExportConfig {
      bookId?: string;
      fps?: number;
      durationSec?: number;
      full3d?: boolean;
      renderScale?: number;
      jpegQuality?: number;
      frameEndpoint?: string;
      width?: number;
      height?: number;
    }

    const win = window as unknown as {
      __shelfExportCtrl?: {
        isSoftwareGl: boolean;
        waitCovers: () => Promise<void>;
        reset1080p: (bookId?: string, renderScale?: number, width?: number, height?: number) => void;
        stepFrame: (
          dt: number,
          opts?: {
            sceneMode?: SceneMode;
            isPlaying?: boolean;
            progress?: number;
            platterOmega?: number;
            skipRender?: boolean;
          }
        ) => HTMLCanvasElement;
      };
      __runFastExport?: (cfg?: FastExportConfig) => Promise<{
        totalFrames: number;
        rendered3dFrames: number;
        loopFrames: number;
        bookId: string;
        durationSec: number;
        renderScale: number;
        isSoftwareGl: boolean;
      }>;
    };

    const canvasToJpegBlob = (canvas: HTMLCanvasElement, quality: number) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('canvas.toBlob returned null'))),
          'image/jpeg',
          quality
        );
      });

    win.__runFastExport = async (cfg: FastExportConfig = {}) => {
      const ctrl = win.__shelfExportCtrl;
      if (!ctrl) throw new Error('__shelfExportCtrl not initialized');

      const book =
        (cfg.bookId ? BOOK_RECORDS.find((b) => b.id === cfg.bookId) : undefined) ??
        BOOK_RECORDS[0];
      const fps = Math.max(1, Math.min(60, Math.round(cfg.fps ?? 30)));
      const durationSec = Math.max(
        1,
        Math.min(book.totalDuration, cfg.durationSec ?? book.totalDuration)
      );
      const jpegQuality = cfg.jpegQuality ?? 0.93;
      const endpoint = cfg.frameEndpoint ?? '/__frame';
      const full3d = Boolean(cfg.full3d);
      const renderScale =
        typeof cfg.renderScale === 'number' && cfg.renderScale > 0
          ? Math.max(0.5, Math.min(1, cfg.renderScale))
          : ctrl.isSoftwareGl
            ? 0.72
            : 1.0;

      // Wait briefly for fonts & all 16 real book cover textures without blocking offline containers
      await Promise.all([
        Promise.race([
          document.fonts?.ready ?? Promise.resolve(),
          new Promise((r) => window.setTimeout(r, 2000)),
        ]),
        Promise.race([ctrl.waitCovers(), new Promise((r) => window.setTimeout(r, 4000))]),
      ]);

      const outW = Math.max(320, Math.round(cfg.width ?? 1920));
      const outH = Math.max(320, Math.round(cfg.height ?? 1080));
      ctrl.reset1080p(book.id, renderScale, outW, outH);

      const composite = document.createElement('canvas');
      composite.width = outW;
      composite.height = outH;
      const ctx = composite.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const overlay = new OrbitOverlayStepper();
      overlay.reset(0);

      // By t = 7.75s (1.64s past INTRO_TOTAL_DURATION_SEC = 6.11s), camera dolly,
      // tonearm swing, and OrbitList fade-in are >99.5% settled — clean handoff point.
      const INTRO_SETTLE_SEC = INTRO_TOTAL_DURATION_SEC + 1.64;
      const spec = computeTurntableLoopSpec(fps, INTRO_SETTLE_SEC, durationSec);
      const dt = 1 / spec.fps;
      let rendered3dFrames = 0;

      const sendBlob = async (blob: Blob, frameIdx: number) => {
        const resp = await fetch(`${endpoint}?i=${frameIdx}&total=${spec.totalFrames}`, {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: blob,
        });
        if (!resp.ok) {
          throw new Error(`Frame ${frameIdx} upload failed: HTTP ${resp.status}`);
        }
      };

      const sendComposite = async (frameIdx: number) => {
        const blob = await canvasToJpegBlob(composite, jpegQuality);
        await sendBlob(blob, frameIdx);
      };

      const introLimit = full3d ? spec.totalFrames : spec.introFrames;
      let staticOverviewBlob: Blob | null = null;

      // Phase 1: Full 3D opening choreography + smooth push-in & OrbitList fade-in
      for (let i = 0; i < introLimit; i++) {
        const t = i * dt;
        const mode: SceneMode = t < INTRO_TOTAL_DURATION_SEC ? 'intro' : 'listening';
        const progressVal = Math.max(0, Math.min(1, t / book.totalDuration));

        // During the static initial overview hold (0..0.60s), advance internal clock
        // with skipRender: true and reuse frame 0's JPEG blob (zero wasted GPU/CPU draw!).
        if (!full3d && t < 0.30 && staticOverviewBlob) {
          ctrl.stepFrame(dt, {
            sceneMode: 'intro',
            isPlaying: true,
            progress: progressVal,
            skipRender: true,
          });
          await sendBlob(staticOverviewBlob, i);
          continue;
        }

        const webglCanvas = ctrl.stepFrame(dt, {
          sceneMode: mode,
          isPlaying: true,
          progress: progressVal,
        });
        rendered3dFrames += 1;

        ctx.drawImage(webglCanvas, 0, 0, outW, outH);
        const cueIdx = findActiveCueIndex(book.cues, t);
        overlay.stepAndDraw(
          ctx,
          outW,
          outH,
          {
            sceneMode: mode,
            cues: book.cues,
            activeCueIndex: cueIdx,
            currentTime: t,
            accentColor: book.accentColor,
            isDark: true,
            isPlaying: true,
            bookTitle: book.title,
            bookAuthor: book.author,
            totalDuration: book.totalDuration,
          },
          dt
        );
        const blob = await canvasToJpegBlob(composite, jpegQuality);
        if (i === 0) staticOverviewBlob = blob;
        await sendBlob(blob, i);
      }

      // Phase 2: Capture ONE exact 360-degree spinning-turntable 3D loop (~72 frames),
      // then composite the remaining 5,000+ frames in pure 2D Canvas (<15ms/frame!).
      let capturedLoopFrames = 0;
      if (!full3d && introLimit < spec.totalFrames) {
        const loopBlobs: Blob[] = [];
        const baseProgress = Math.max(0, Math.min(1, (introLimit * dt) / book.totalDuration));
        for (let l = 0; l < spec.loopFrames; l++) {
          const webglCanvas = ctrl.stepFrame(dt, {
            sceneMode: 'listening',
            isPlaying: true,
            progress: baseProgress,
            platterOmega: spec.loopOmegaRadPerSec,
          });
          rendered3dFrames += 1;
          ctx.drawImage(webglCanvas, 0, 0, outW, outH);
          loopBlobs.push(await canvasToJpegBlob(composite, 0.98));
        }
        capturedLoopFrames = loopBlobs.length;

        for (let i = introLimit; i < spec.totalFrames; i++) {
          const t = i * dt;
          const loopIdx = (i - introLimit) % capturedLoopFrames;
          const bmp = await createImageBitmap(loopBlobs[loopIdx]);
          ctx.drawImage(bmp, 0, 0, outW, outH);
          bmp.close();

          const cueIdx = findActiveCueIndex(book.cues, t);
          overlay.stepAndDraw(
            ctx,
            outW,
            outH,
            {
              sceneMode: 'listening',
              cues: book.cues,
              activeCueIndex: cueIdx,
              currentTime: t,
              accentColor: book.accentColor,
              isDark: true,
              isPlaying: true,
              bookTitle: book.title,
              bookAuthor: book.author,
              totalDuration: book.totalDuration,
            },
            dt
          );
          await sendComposite(i);
        }
      }

      return {
        totalFrames: spec.totalFrames,
        rendered3dFrames,
        loopFrames: capturedLoopFrames,
        bookId: book.id,
        durationSec,
        renderScale,
        isSoftwareGl: ctrl.isSoftwareGl,
      };
    };

    return () => {
      delete win.__runFastExport;
    };
  }, [fastExportMode]);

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
        muted={isExporting1080p}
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

      {!fastExportMode && (
        <YouTubeBgmPlayer
          track={BGM_TRACKS[0]}
          isPlaying={!isExporting1080p && (sceneMode === 'intro' || (sceneMode === 'listening' && isPlaying))}
          bgmEnabled={!isExporting1080p}
          volume={EXPORT_BGM_GAIN}
        />
      )}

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
