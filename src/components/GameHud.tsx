import { Pause, Volume2, VolumeX } from 'lucide-react';
import {
  INSTRUMENTS,
  type CrowdMoodLabel,
  type HudSnapshot,
  type SongData,
} from '../game/types';

interface GameHudProps {
  song: SongData;
  hud: HudSnapshot;
  muted: boolean;
  activeLanes: boolean[];
  lastMoodTrend: 'up' | 'down' | 'flat';
  onToggleMute: () => void;
  onPause: () => void;
  onLaneDown: (lane: number) => void;
  onLaneUp: (lane: number) => void;
}

function getMoodBarColor(label: CrowdMoodLabel): string {
  switch (label) {
    case 'Ecstatic':
      return '#FFD46A';
    case 'Hyped':
      return '#F2A93B';
    case 'Grooving':
      return '#2EBFA5';
    case 'Restless':
      return '#94A3B8';
    case 'Fading':
      return '#E85D4A';
  }
}

function InstrumentIcon({ lane, color }: { lane: number; color: string }) {
  if (lane === 0) {
    // Drums
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke={color} strokeWidth="2">
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="3" fill={color} stroke="none" />
      </svg>
    );
  }
  if (lane === 1) {
    // Bass
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke={color} strokeWidth="2.2">
        <path d="M5 8h14L12 18 5 8Z" fill={color} fillOpacity="0.28" strokeLinejoin="round" />
      </svg>
    );
  }
  if (lane === 2) {
    // Keys
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke={color} strokeWidth="1.8">
        <rect x="4" y="6" width="16" height="12" rx="2" />
        <line x1="9.3" y1="6" x2="9.3" y2="18" />
        <line x1="14.7" y1="6" x2="14.7" y2="18" />
      </svg>
    );
  }
  // Guitar
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke={color} strokeWidth="2">
      <path d="M12 4l7 8-7 8-7-8 7-8Z" fill={color} fillOpacity="0.25" strokeLinejoin="round" />
    </svg>
  );
}

export function GameHud({
  song,
  hud,
  muted,
  activeLanes,
  lastMoodTrend,
  onToggleMute,
  onPause,
  onLaneDown,
  onLaneUp,
}: GameHudProps) {
  const moodColor = getMoodBarColor(hud.crowdLabel);
  const moodRounded = Math.round(hud.crowdMood);
  const progressPct = Math.max(0, Math.min(100, hud.progress * 100));

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      {/* Top Concert HUD Bar */}
      <header className="pointer-events-auto w-full px-4 sm:px-6 pt-3 pb-2 bg-gradient-to-b from-[#120E16]/90 via-[#120E16]/65 to-transparent">
        <div className="max-w-6xl mx-auto flex items-center gap-4 sm:gap-6">
          {/* Song & Progress */}
          <div className="min-w-0 shrink-0 hidden sm:flex flex-col gap-1 w-44">
            <div className="flex items-baseline gap-2 truncate">
              <span className="font-display text-base font-semibold text-[#F7EFE2] truncate">
                {song.title}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#C7B9A8]">
              <span className="truncate">{hud.sectionName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular whitespace-nowrap">{song.bpm} BPM</span>
            </div>
            <div className="h-1 w-full bg-[#F7EFE2]/12 rounded-full overflow-hidden">
              <div
                className="h-full transition-[width] duration-150"
                style={{ width: `${progressPct}%`, backgroundColor: song.accentColor }}
              />
            </div>
          </div>

          {/* Dynamic Crowd Satisfaction Meter (centerpiece!) */}
          <div className="flex-1 min-w-0 max-w-md mx-auto">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <span className="text-xs font-medium text-[#E8DDD0] whitespace-nowrap">
                Crowd Satisfaction
              </span>
              <div className="flex items-baseline gap-1.5 text-xs whitespace-nowrap">
                <span
                  className="font-semibold transition-colors duration-200"
                  style={{ color: moodColor }}
                >
                  {hud.crowdLabel}
                </span>
                <span aria-hidden="true" className="text-[#C7B9A8]/60">·</span>
                <span className="font-mono-tabular font-semibold text-[#F7EFE2]">
                  {moodRounded}%
                </span>
                {lastMoodTrend !== 'flat' && (
                  <span
                    className="font-mono-tabular text-[11px] font-bold"
                    style={{ color: lastMoodTrend === 'up' ? '#FFD46A' : '#E85D4A' }}
                    aria-hidden="true"
                  >
                    {lastMoodTrend === 'up' ? '▲' : '▼'}
                  </span>
                )}
              </div>
            </div>

            <div className="relative h-3.5 w-full rounded-full bg-[#1C1622] border border-[#F7EFE2]/15 overflow-hidden">
              <div
                className="h-full rounded-full transition-[width,background-color] duration-150 ease-out"
                style={{
                  width: `${Math.max(0, Math.min(100, hud.crowdMood))}%`,
                  backgroundColor: moodColor,
                  boxShadow: hud.crowdMood >= 82 ? '0 0 14px rgba(255, 212, 106, 0.7)' : 'none',
                }}
              />
              {/* Subtle tier threshold ticks: 20% (Restless), 42% (Grooving), 64% (Hyped), 82% (Ecstatic) */}
              {[20, 42, 64, 82].map((tick) => (
                <div
                  key={tick}
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-px bg-[#120E16]/75"
                  style={{ left: `${tick}%` }}
                />
              ))}
            </div>
          </div>

          {/* Score & Combo */}
          <div className="flex items-center gap-4 sm:gap-5 shrink-0">
            <div className="text-right hidden md:block">
              <div className="text-[11px] text-[#C7B9A8]">Combo</div>
              <div className="font-mono-tabular text-base font-bold text-[#F7EFE2] leading-tight">
                {hud.combo}
                <span className="text-xs font-semibold text-[#F2A93B] ml-1.5">
                  {hud.multiplier}×
                </span>
              </div>
            </div>

            <div className="text-right">
              <div className="text-[11px] text-[#C7B9A8]">Score</div>
              <div className="font-mono-tabular text-base sm:text-lg font-bold text-[#F7EFE2] leading-tight">
                {hud.score.toLocaleString()}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="w-10 h-10 flex items-center justify-center rounded-lg bg-[#241C2B]/80 hover:bg-[#32273C] border border-[#F7EFE2]/12 text-[#F7EFE2] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onPause}
                aria-label="Pause game"
                className="w-10 h-10 flex items-center justify-center rounded-lg bg-[#241C2B]/80 hover:bg-[#32273C] border border-[#F7EFE2]/12 text-[#F7EFE2] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Bottom Interactive Instrument Tap Pads */}
      <footer className="pointer-events-auto w-full px-3 sm:px-6 pb-3 pt-2 bg-gradient-to-t from-[#09060C]/95 via-[#09060C]/70 to-transparent">
        <div className="max-w-2xl mx-auto grid grid-cols-4 gap-2 sm:gap-3">
          {INSTRUMENTS.map((inst) => {
            const active = activeLanes[inst.lane];
            return (
              <button
                key={inst.id}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  onLaneDown(inst.lane);
                }}
                onPointerUp={(e) => {
                  e.preventDefault();
                  onLaneUp(inst.lane);
                }}
                onPointerCancel={() => onLaneUp(inst.lane)}
                onPointerLeave={() => onLaneUp(inst.lane)}
                aria-label={`Play ${inst.label} (${inst.keyLabel})`}
                className="group relative flex items-center justify-center gap-2 min-h-[52px] sm:min-h-[58px] px-2 sm:px-4 rounded-xl border transition-transform duration-75 select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7EFE2]"
                style={{
                  backgroundColor: active ? inst.color : `${inst.darkBg}E6`,
                  borderColor: active ? '#FFF4DE' : `${inst.color}88`,
                  transform: active ? 'scale(0.96) translateY(2px)' : 'scale(1)',
                  boxShadow: active ? `0 0 22px ${inst.glow}` : '0 2px 10px rgba(0,0,0,0.4)',
                }}
              >
                <InstrumentIcon lane={inst.lane} color={active ? '#140F17' : inst.color} />
                <div className="flex flex-col items-start leading-tight">
                  <span
                    className="text-xs sm:text-sm font-semibold whitespace-nowrap"
                    style={{ color: active ? '#140F17' : '#F7EFE2' }}
                  >
                    {inst.label}
                  </span>
                  <span
                    className="font-mono-tabular text-[11px] font-medium whitespace-nowrap"
                    style={{ color: active ? 'rgba(20,15,23,0.82)' : '#C7B9A8' }}
                  >
                    {inst.keyLabel} · {inst.altKeyLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </footer>
    </div>
  );
}
