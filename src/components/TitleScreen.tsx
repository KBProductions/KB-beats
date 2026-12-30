import { Volume2, VolumeX, Play } from 'lucide-react';
import { STAGE_BACKDROP_URL } from '../game/songs';
import { INSTRUMENTS, type HighScoreRecord, type InstrumentId, type SongData } from '../game/types';

interface TitleScreenProps {
  songs: SongData[];
  selectedSongId: string;
  highScores: Record<string, HighScoreRecord>;
  muted: boolean;
  onSelectSong: (id: string) => void;
  onStartGame: () => void;
  onToggleMute: () => void;
  onPreviewInstrument: (instrument: InstrumentId) => void;
}

export function TitleScreen({
  songs,
  selectedSongId,
  highScores,
  muted,
  onSelectSong,
  onStartGame,
  onToggleMute,
  onPreviewInstrument,
}: TitleScreenProps) {
  const selectedSong = songs.find((s) => s.id === selectedSongId) ?? songs[0];

  return (
    <div className="relative h-full w-full overflow-y-auto bg-[#120E16]">
      {/* Cropped theatrical backdrop */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <img
          src={STAGE_BACKDROP_URL}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-[1.09] opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#120E16]/85 via-[#120E16]/72 to-[#0D0911]" />
      </div>

      {/* Main Content */}
      <div className="relative z-10 min-h-full max-w-5xl mx-auto px-5 sm:px-8 py-6 sm:py-8 flex flex-col justify-between gap-6">
        {/* Clean Header Row */}
        <header className="flex items-center justify-between gap-8">
          <span className="font-display text-2xl font-bold tracking-tight text-[#F7EFE2] whitespace-nowrap shrink-0">
            Encore
          </span>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#E8DDD0] hover:text-[#F7EFE2] bg-[#211A28]/80 hover:bg-[#2C2335] border border-[#F7EFE2]/12 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{muted ? 'Muted' : 'Sound On'}</span>
          </button>
        </header>

        {/* Hero Heading + Start Action */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6 pt-2">
          <div className="max-w-xl">
            <h1 className="font-display text-[clamp(2.5rem,5vw,4rem)] font-bold leading-[1.05] tracking-tight text-[#F7EFE2] [text-wrap:balance]">
              Keep the crowd on its feet.
            </h1>
            <p className="mt-3 text-base text-[#D3C6B6] leading-relaxed max-w-lg">
              Play drums, bass, keys, and guitar in time with the band. Accurate hits lift crowd satisfaction toward Ecstatic — misses drop it fast.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onStartGame}
              className="inline-flex items-center justify-center gap-2.5 px-7 py-3.5 text-base font-semibold text-[#140F17] bg-[#F2A93B] hover:bg-[#FFD166] rounded-xl shadow-[0_8px_28px_rgba(242,169,59,0.28)] transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7EFE2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#120E16]"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Start Show</span>
            </button>
            <div className="text-xs text-[#C7B9A8] whitespace-nowrap">
              {selectedSong.title} · <span className="font-mono-tabular">{selectedSong.bpm} BPM</span> · {selectedSong.difficulty}
            </div>
          </div>
        </section>

        {/* Setlist Poster Cards */}
        <section aria-label="Choose a song">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#E8DDD0]">Setlist</h2>
            <span className="text-xs text-[#C7B9A8]">Select a track to perform</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {songs.map((song) => {
              const isSelected = song.id === selectedSongId;
              const best = highScores[song.id];
              return (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => onSelectSong(song.id)}
                  className="group text-left rounded-2xl overflow-hidden border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
                  style={{
                    backgroundColor: isSelected ? '#241C2B' : '#1B1521',
                    borderColor: isSelected ? song.accentColor : 'rgba(247,239,226,0.12)',
                    boxShadow: isSelected ? `0 0 0 1px ${song.accentColor}66, 0 12px 30px rgba(0,0,0,0.45)` : 'none',
                  }}
                >
                  {/* Poster Artwork (scaled slightly to cleanly crop generated outer border) */}
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#140F18]">
                    <img
                      src={song.posterUrl}
                      alt={`${song.title} concert artwork`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover scale-[1.09] transition-transform duration-300 group-hover:scale-[1.13]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1B1521] via-transparent to-transparent" />
                  </div>

                  {/* Clean Metadata (no pills!) */}
                  <div className="p-4 flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display text-lg font-semibold text-[#F7EFE2] truncate">
                        {song.title}
                      </span>
                      {best && (
                        <span
                          className="font-mono-tabular text-xs font-bold shrink-0"
                          style={{ color: song.accentColor }}
                        >
                          Rank {best.rank}
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-[#C7B9A8] flex items-center gap-1.5 flex-wrap">
                      <span>{song.genre}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{song.bpm} BPM</span>
                      <span aria-hidden="true">·</span>
                      <span>{song.difficulty}</span>
                    </div>

                    <p className="text-xs text-[#B4A696] leading-relaxed mt-0.5 line-clamp-2">
                      {song.description}
                    </p>

                    <div className="pt-2 mt-1 border-t border-[#F7EFE2]/8 flex items-center justify-between text-xs">
                      <span className="text-[#C7B9A8]">Best score</span>
                      <span className="font-mono-tabular font-semibold text-[#F7EFE2]">
                        {best ? best.score.toLocaleString() : '—'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Interactive Instrument Soundcheck Strip */}
        <footer className="pt-2 border-t border-[#F7EFE2]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-[#C7B9A8]">
            Controls — tap lanes or press keys when notes cross the stage line (try them for a soundcheck):
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {INSTRUMENTS.map((inst) => (
              <button
                key={inst.id}
                type="button"
                onClick={() => onPreviewInstrument(inst.id)}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#F7EFE2] bg-[#1E1725] hover:bg-[#2B2234] border border-[#F7EFE2]/12 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: inst.color }}
                />
                <span>{inst.label}</span>
                <span aria-hidden="true" className="text-[#C7B9A8]/60">·</span>
                <span className="font-mono-tabular text-[#C7B9A8]">{inst.keyLabel}</span>
              </button>
            ))}
          </div>
        </footer>
      </div>
    </div>
  );
}
