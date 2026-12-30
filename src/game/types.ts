export type InstrumentId = 'drums' | 'bass' | 'keys' | 'guitar';

export type GameState = 'TITLE_MENU' | 'COUNTDOWN' | 'PLAYING' | 'PAUSED' | 'ROUND_SUMMARY' | 'GAME_OVER';

export type Judgment = 'PERFECT' | 'GOOD' | 'MISS';

export type CrowdMoodLabel = 'Ecstatic' | 'Hyped' | 'Grooving' | 'Restless' | 'Fading';

export type RankLetter = 'S' | 'A' | 'B' | 'C' | 'D';

export interface InstrumentMeta {
  id: InstrumentId;
  lane: number;
  label: string;
  keyLabel: string;
  altKeyLabel: string;
  color: string;
  glow: string;
  darkBg: string;
}

export const INSTRUMENTS: InstrumentMeta[] = [
  {
    id: 'drums',
    lane: 0,
    label: 'Drums',
    keyLabel: 'A',
    altKeyLabel: '←',
    color: '#E85D4A',
    glow: 'rgba(232, 93, 74, 0.55)',
    darkBg: '#2B1514',
  },
  {
    id: 'bass',
    lane: 1,
    label: 'Bass',
    keyLabel: 'S',
    altKeyLabel: '↓',
    color: '#F2A93B',
    glow: 'rgba(242, 169, 59, 0.55)',
    darkBg: '#2B2011',
  },
  {
    id: 'keys',
    lane: 2,
    label: 'Keys',
    keyLabel: 'D',
    altKeyLabel: '↑',
    color: '#2EBFA5',
    glow: 'rgba(46, 191, 165, 0.55)',
    darkBg: '#102724',
  },
  {
    id: 'guitar',
    lane: 3,
    label: 'Guitar',
    keyLabel: 'F',
    altKeyLabel: '→',
    color: '#5FA8D3',
    glow: 'rgba(95, 168, 211, 0.55)',
    darkBg: '#12222C',
  },
];

export const LANE_BY_INSTRUMENT: Record<InstrumentId, number> = {
  drums: 0,
  bass: 1,
  keys: 2,
  guitar: 3,
};

export interface NoteEvent {
  id: number;
  time: number; // seconds from song start
  beat: number; // beat index from song start
  lane: number; // 0..3
  instrument: InstrumentId;
  midi?: number; // single pitch for bass/guitar/drums subtype (36=kick, 38=snare, 42=hat, 49=crash)
  chord?: number[]; // chord pitches for keys/guitar
  duration: number; // seconds
  velocity: number; // 0..1
  section: string;
  // runtime judgment state (tracked separately in engine state for clean reset)
}

export interface BackingEvent {
  time: number;
  type: 'kick' | 'snare' | 'hat' | 'pad' | 'shaker';
  midi?: number;
  chord?: number[];
  duration: number;
  velocity: number;
}

export interface SongSectionMarker {
  beat: number;
  time: number;
  name: string;
  energy: number; // 0.35..1.0
}

export interface SongData {
  id: string;
  title: string;
  genre: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  bpm: number;
  duration: number; // total song length in seconds
  leadIn: number; // seconds before first playable note
  posterUrl: string;
  accentColor: string;
  description: string;
  notes: NoteEvent[];
  backing: BackingEvent[];
  sections: SongSectionMarker[];
}

export interface HighScoreRecord {
  score: number;
  accuracy: number;
  maxCombo: number;
  rank: RankLetter;
  cleared: boolean;
}

export interface HudSnapshot {
  score: number;
  combo: number;
  maxCombo: number;
  multiplier: number;
  crowdMood: number; // 0..100
  crowdLabel: CrowdMoodLabel;
  perfectCount: number;
  goodCount: number;
  missCount: number;
  accuracy: number;
  progress: number; // 0..1
  sectionName: string;
  isFever: boolean;
  lastJudgment: {
    judgment: Judgment;
    lane: number;
    seq: number;
  } | null;
  peakMood: number;
  rank: RankLetter;
  newBest: boolean;
}

export interface HitEffect {
  lane: number;
  judgment: Judgment;
  time: number;
  color: string;
}

export interface FloatingCallout {
  text: string;
  subtext?: string;
  lane: number;
  color: string;
  createdAt: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'spark' | 'confetti';
  rotation: number;
  vRot: number;
}

export function getCrowdMoodLabel(mood: number): CrowdMoodLabel {
  if (mood >= 82) return 'Ecstatic';
  if (mood >= 64) return 'Hyped';
  if (mood >= 42) return 'Grooving';
  if (mood >= 20) return 'Restless';
  return 'Fading';
}

export function computeRank(accuracy: number, cleared: boolean): RankLetter {
  if (!cleared) return 'D';
  if (accuracy >= 94) return 'S';
  if (accuracy >= 84) return 'A';
  if (accuracy >= 70) return 'B';
  if (accuracy >= 55) return 'C';
  return 'D';
}
