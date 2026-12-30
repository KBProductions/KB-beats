import type { HighScoreRecord } from './types';

const SCORES_KEY = 'encore_high_scores_v1';
const SETTINGS_KEY = 'encore_settings_v1';

export interface GameSettings {
  muted: boolean;
}

export function loadHighScores(): Record<string, HighScoreRecord> {
  try {
    const raw = localStorage.getItem(SCORES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, HighScoreRecord>;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

export function saveHighScore(songId: string, record: HighScoreRecord): boolean {
  const existing = loadHighScores();
  const prev = existing[songId];
  const isBetter =
    !prev ||
    record.score > prev.score ||
    (record.cleared && !prev.cleared);

  if (isBetter) {
    existing[songId] = record;
    try {
      localStorage.setItem(SCORES_KEY, JSON.stringify(existing));
    } catch {
      // Ignore storage write errors
    }
  }
  return isBetter;
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { muted: false };
    const parsed = JSON.parse(raw);
    return { muted: Boolean(parsed?.muted) };
  } catch {
    return { muted: false };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage write errors
  }
}
