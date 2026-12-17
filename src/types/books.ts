export interface SubtitleCue {
  id: string;
  chapter: string;
  text: string;
  keyIdea: string;
  startTime: number;
  endTime: number;
}

export interface BookRecord {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  year: string;
  catalogNo: string;
  coverImage: string;
  spineColor: string;
  accentColor: string;
  labelBg: string;
  labelText: string;
  summary: string;
  audioUrl?: string;
  totalDuration: number;
  isFeaturedTts?: boolean;
  cues: SubtitleCue[];
}

export interface BgmTrack {
  id: string;
  title: string;
  artist: string;
  mood: string;
  youtubeId: string | null;
  youtubeMusicUrl?: string;
}

export type StagePhase = 'shelf' | 'inserting' | 'playing';

export type LampMode = 'dark' | 'light';
