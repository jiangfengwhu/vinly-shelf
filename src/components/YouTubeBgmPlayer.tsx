import { useEffect, useRef } from 'react';
import type { BgmTrack } from '../types/books';
import { analogAudio } from '../utils/analogAudio';

interface YouTubeBgmPlayerProps {
  track: BgmTrack;
  isPlaying: boolean;
  bgmEnabled: boolean;
  volume: number; // 0 to 1
  onYtStatusChange?: (status: 'idle' | 'ready' | 'fallback') => void;
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      height: string;
      width: string;
      videoId: string;
      host?: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (ev: { target: YTPlayerInstance }) => void;
        onError?: () => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace | null> | null = null;

function loadYouTubeApi(): Promise<YTNamespace | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const timeout = window.setTimeout(() => resolve(null), 5000);
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prevCallback?.();
      resolve(window.YT ?? null);
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(null);
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export function YouTubeBgmPlayer({
  track,
  isPlaying,
  bgmEnabled,
  volume,
  onYtStatusChange,
}: YouTubeBgmPlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const loadedVideoIdRef = useRef<string | null>(null);
  const stateRef = useRef({ isPlaying, bgmEnabled, volume, track });
  stateRef.current = { isPlaying, bgmEnabled, volume, track };

  useEffect(() => {
    let cancelled = false;

    async function syncPlayer() {
      const shouldPlayBgm = isPlaying && bgmEnabled && volume > 0.01;

      // Local built-in Analog Rhodes synth track
      if (!track.youtubeId) {
        if (playerRef.current && ytReadyRef.current) {
          try {
            playerRef.current.pauseVideo();
          } catch {
            // ignore
          }
        }
        analogAudio.setAmbientSynth(shouldPlayBgm, volume);
        onYtStatusChange?.('ready');
        return;
      }

      // Stop local synth while attempting YouTube Music embed
      analogAudio.setAmbientSynth(false, 0);

      if (!shouldPlayBgm && !playerRef.current) {
        onYtStatusChange?.('idle');
        return;
      }

      const YT = await loadYouTubeApi();
      if (cancelled) return;

      if (!YT || !hostRef.current) {
        // Fallback smoothly to warm local Rhodes synth if YouTube API is unavailable
        analogAudio.setAmbientSynth(shouldPlayBgm, volume);
        onYtStatusChange?.('fallback');
        return;
      }

      if (!playerRef.current) {
        const videoId = track.youtubeId;
        loadedVideoIdRef.current = videoId;
        const mountEl = document.createElement('div');
        hostRef.current.innerHTML = '';
        hostRef.current.appendChild(mountEl);

        playerRef.current = new YT.Player(mountEl, {
          height: '1',
          width: '1',
          videoId,
          host: 'https://www.youtube-nocookie.com',
          playerVars: {
            autoplay: 0,
            controls: 0,
            loop: 1,
            playlist: videoId,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
          },
          events: {
            onReady: (ev) => {
              ytReadyRef.current = true;
              const cur = stateRef.current;
              const ytVol = Math.round(Math.max(0, Math.min(1, cur.volume)) * 42);
              ev.target.setVolume(ytVol);
              if (cur.isPlaying && cur.bgmEnabled && cur.track.youtubeId) {
                ev.target.unMute();
                ev.target.playVideo();
              } else {
                ev.target.pauseVideo();
              }
              onYtStatusChange?.('ready');
            },
            onError: () => {
              ytReadyRef.current = false;
              const cur = stateRef.current;
              analogAudio.setAmbientSynth(cur.isPlaying && cur.bgmEnabled, cur.volume);
              onYtStatusChange?.('fallback');
            },
          },
        });
        return;
      }

      if (ytReadyRef.current) {
        try {
          const ytVol = Math.round(Math.max(0, Math.min(1, volume)) * 42);
          playerRef.current.setVolume(ytVol);
          if (loadedVideoIdRef.current !== track.youtubeId) {
            loadedVideoIdRef.current = track.youtubeId;
            playerRef.current.loadVideoById(track.youtubeId);
          }
          if (shouldPlayBgm) {
            playerRef.current.unMute();
            playerRef.current.playVideo();
          } else {
            playerRef.current.pauseVideo();
          }
        } catch {
          analogAudio.setAmbientSynth(shouldPlayBgm, volume);
          onYtStatusChange?.('fallback');
        }
      }
    }

    void syncPlayer();

    return () => {
      cancelled = true;
    };
  }, [track, isPlaying, bgmEnabled, volume, onYtStatusChange]);

  useEffect(() => {
    return () => {
      analogAudio.setAmbientSynth(false, 0);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none fixed -bottom-10 -left-10 h-px w-px overflow-hidden opacity-0"
    />
  );
}
