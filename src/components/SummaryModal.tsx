import { Play, RotateCcw, ListMusic } from 'lucide-react';
import type { HudSnapshot, SongData } from '../game/types';

interface PauseModalProps {
  song: SongData;
  onResume: () => void;
  onRestart: () => void;
  onQuit: () => void;
}

export function PauseModal({ song, onResume, onRestart, onQuit }: PauseModalProps) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B080F]/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#1E1725] border border-[#F7EFE2]/14 p-6 shadow-2xl">
        <h2 className="font-display text-2xl font-bold text-[#F7EFE2]">Show Paused</h2>
        <p className="mt-1 text-sm text-[#C7B9A8]">
          {song.title} · <span className="font-mono-tabular">{song.bpm} BPM</span>
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-[#140F17] bg-[#F2A93B] hover:bg-[#FFD166] rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7EFE2]"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Resume</span>
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-[#F7EFE2] bg-[#2B2234] hover:bg-[#382C44] border border-[#F7EFE2]/12 rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Restart Song</span>
          </button>
          <button
            type="button"
            onClick={onQuit}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#C7B9A8] hover:text-[#F7EFE2] rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
          >
            <ListMusic className="w-4 h-4" />
            <span>Choose Song</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface SummaryModalProps {
  song: SongData;
  hud: HudSnapshot;
  cleared: boolean;
  onPlayAgain: () => void;
  onChooseSong: () => void;
}

export function SummaryModal({
  song,
  hud,
  cleared,
  onPlayAgain,
  onChooseSong,
}: SummaryModalProps) {
  const rankColor =
    !cleared
      ? '#E85D4A'
      : hud.rank === 'S'
      ? '#FFD46A'
      : hud.rank === 'A'
      ? '#2EBFA5'
      : hud.rank === 'B'
      ? '#5FA8D3'
      : '#E8DDD0';

  const headline = !cleared
    ? 'The crowd walked out.'
    : hud.rank === 'S'
    ? 'Standing ovation!'
    : hud.rank === 'A'
    ? 'Encore! They loved it.'
    : hud.rank === 'B'
    ? 'Solid live set.'
    : 'Show complete.';

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B080F]/78 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#1E1725] border border-[#F7EFE2]/14 p-6 sm:p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs text-[#C7B9A8]">
              {song.title} · {song.difficulty}
              {hud.newBest && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-[#FFD46A] font-semibold">New Best</span>
                </>
              )}
            </div>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#F7EFE2]">
              {headline}
            </h2>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[11px] text-[#C7B9A8]">Rank</div>
            <div
              className="font-display text-4xl font-bold leading-none mt-0.5"
              style={{ color: rankColor }}
            >
              {hud.rank}
            </div>
          </div>
        </div>

        {/* Clean Metrics Grid */}
        <div className="mt-6 grid grid-cols-2 gap-4 py-4 border-y border-[#F7EFE2]/10">
          <div>
            <div className="text-xs text-[#C7B9A8]">Final Score</div>
            <div className="font-mono-tabular text-2xl font-bold text-[#F7EFE2]">
              {hud.score.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#C7B9A8]">Accuracy</div>
            <div className="font-mono-tabular text-2xl font-bold text-[#F7EFE2]">
              {hud.accuracy.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-[#C7B9A8]">Max Combo</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#F7EFE2]">
              {hud.maxCombo}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#C7B9A8]">Peak Crowd Mood</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#F7EFE2]">
              {Math.round(hud.peakMood)}%
            </div>
          </div>
        </div>

        {/* Timing Breakdown (clean unboxed text) */}
        <div className="mt-4 flex items-center justify-between text-sm">
          <div className="text-[#FFD46A]">
            <span className="font-mono-tabular font-semibold">{hud.perfectCount}</span>{' '}
            <span className="text-xs text-[#C7B9A8]">Perfect</span>
          </div>
          <div className="text-[#2EBFA5]">
            <span className="font-mono-tabular font-semibold">{hud.goodCount}</span>{' '}
            <span className="text-xs text-[#C7B9A8]">Good</span>
          </div>
          <div className="text-[#E85D4A]">
            <span className="font-mono-tabular font-semibold">{hud.missCount}</span>{' '}
            <span className="text-xs text-[#C7B9A8]">Miss</span>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#140F17] bg-[#F2A93B] hover:bg-[#FFD166] rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7EFE2]"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Play Again</span>
          </button>
          <button
            type="button"
            onClick={onChooseSong}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-[#F7EFE2] bg-[#2B2234] hover:bg-[#382C44] border border-[#F7EFE2]/12 rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
          >
            <ListMusic className="w-4 h-4" />
            <span>Choose Song</span>
          </button>
        </div>
      </div>
    </div>
  );
}
