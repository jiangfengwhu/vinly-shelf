import { useEffect, useRef } from 'react';
import type { BgmTrack } from '../types/books';
import { analogAudio } from '../utils/analogAudio';
import { EXPORT_BGM_URL } from '../utils/videoExporter';

interface YouTubeBgmPlayerProps {
  track: BgmTrack;
  isPlaying: boolean;
  bgmEnabled: boolean;
  volume: number; // 0 to 1
  onYtStatusChange?: (status: 'idle' | 'ready' | 'fallback') => void;
}

/**
 * Unified calm reading BGM player.
 * Plays the exact same local calm 75 BPM jazz piano track (/audio/bgm-smooth-lovin.mp3)
 * that StudioVideoExporter and the CLI exporter mix into 1080p videos, so normal
 * listening and video recording sound 100% identical with zero track switching.
 */
export function YouTubeBgmPlayer({
  track,
  isPlaying,
  bgmEnabled,
  volume,
  onYtStatusChange,
}: YouTubeBgmPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const failedRef = useRef(false);
  const shouldPlayRef = useRef(false);
  const volumeRef = useRef(volume);

  const shouldPlay = isPlaying && bgmEnabled && volume > 0.01;
  shouldPlayRef.current = shouldPlay;
  volumeRef.current = volume;

  useEffect(() => {
    // Explicit local Rhodes synth track
    if (!track.youtubeId && track.id === 'analog-rhodes') {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      analogAudio.setAmbientSynth(shouldPlay, volume);
      onYtStatusChange?.('ready');
      return;
    }

    if (failedRef.current) {
      analogAudio.setAmbientSynth(shouldPlay, volume);
      onYtStatusChange?.('fallback');
      return;
    }

    analogAudio.setAmbientSynth(false, 0);

    const el = audioRef.current;
    if (!el) return;

    const clampedVol = Math.max(0, Math.min(1, volume));
    el.volume = clampedVol;

    if (!shouldPlay) {
      if (!el.paused) {
        el.pause();
      }
      onYtStatusChange?.('idle');
      return;
    }

    const tryPlay = () => {
      if (!shouldPlayRef.current || failedRef.current || !audioRef.current) return;
      audioRef.current.volume = Math.max(0, Math.min(1, volumeRef.current));
      void audioRef.current
        .play()
        .then(() => {
          onYtStatusChange?.('ready');
        })
        .catch(() => {
          // Browser autoplay policy until first user gesture; unlock listener below retries
        });
    };

    tryPlay();

    const unlockOnGesture = () => {
      tryPlay();
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture);

    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, [track, shouldPlay, volume, onYtStatusChange]);

  useEffect(() => {
    return () => {
      analogAudio.setAmbientSynth(false, 0);
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  return (
    <audio
      ref={audioRef}
      src={EXPORT_BGM_URL}
      loop
      preload="auto"
      aria-hidden="true"
      onError={() => {
        failedRef.current = true;
        analogAudio.setAmbientSynth(shouldPlayRef.current, volumeRef.current);
        onYtStatusChange?.('fallback');
      }}
    />
  );
}
