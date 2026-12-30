import type { BackingEvent, InstrumentId, NoteEvent, SongData, SongSectionMarker } from './types';
import { LANE_BY_INSTRUMENT } from './types';

interface ChordBar {
  root: number; // bass midi root
  chord: number[]; // keys voicing midi
  riff: number[]; // 4-step guitar melody options
}

function buildSongFromBlueprint(config: {
  id: string;
  title: string;
  genre: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  bpm: number;
  leadInBeats: number;
  posterUrl: string;
  accentColor: string;
  description: string;
  progression: ChordBar[];
  sections: { name: string; bars: number; energy: number }[];
  patternFn: (
    sectionName: string,
    barInSection: number,
    globalBar: number,
    barStartBeat: number,
    chord: ChordBar,
    addNote: (beat: number, instrument: InstrumentId, opts?: { midi?: number; chord?: number[]; durationBeats?: number; velocity?: number }) => void,
    addBacking: (beat: number, type: BackingEvent['type'], opts?: { midi?: number; chord?: number[]; durationBeats?: number; velocity?: number }) => void
  ) => void;
}): SongData {
  const secPerBeat = 60 / config.bpm;
  const leadIn = config.leadInBeats * secPerBeat;
  const notes: NoteEvent[] = [];
  const backing: BackingEvent[] = [];
  const sectionMarkers: SongSectionMarker[] = [];

  let nextId = 1;
  let globalBar = 0;

  for (const sec of config.sections) {
    const secStartBeat = config.leadInBeats + globalBar * 4;
    sectionMarkers.push({
      beat: secStartBeat,
      time: secStartBeat * secPerBeat,
      name: sec.name,
      energy: sec.energy,
    });

    for (let b = 0; b < sec.bars; b++) {
      const chord = config.progression[globalBar % config.progression.length];
      const barStartBeat = config.leadInBeats + globalBar * 4;

      const addNote = (
        beat: number,
        instrument: InstrumentId,
        opts: { midi?: number; chord?: number[]; durationBeats?: number; velocity?: number } = {}
      ) => {
        notes.push({
          id: nextId++,
          beat,
          time: beat * secPerBeat,
          lane: LANE_BY_INSTRUMENT[instrument],
          instrument,
          midi: opts.midi,
          chord: opts.chord,
          duration: (opts.durationBeats ?? 0.5) * secPerBeat,
          velocity: opts.velocity ?? 0.85,
          section: sec.name,
        });
      };

      const addBacking = (
        beat: number,
        type: BackingEvent['type'],
        opts: { midi?: number; chord?: number[]; durationBeats?: number; velocity?: number } = {}
      ) => {
        backing.push({
          time: beat * secPerBeat,
          type,
          midi: opts.midi,
          chord: opts.chord,
          duration: (opts.durationBeats ?? 0.4) * secPerBeat,
          velocity: opts.velocity ?? 0.65,
        });
      };

      // Soft harmonic pad bed under every bar so the song always sounds lush & musical
      addBacking(barStartBeat, 'pad', {
        chord: chord.chord.slice(0, 3),
        durationBeats: 3.9,
        velocity: 0.42 + sec.energy * 0.25,
      });

      config.patternFn(sec.name, b, globalBar, barStartBeat, chord, addNote, addBacking);
      globalBar++;
    }
  }

  // Sort chronologically
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  backing.sort((a, b) => a.time - b.time);

  const totalBeats = config.leadInBeats + globalBar * 4 + 4;
  return {
    id: config.id,
    title: config.title,
    genre: config.genre,
    difficulty: config.difficulty,
    bpm: config.bpm,
    duration: totalBeats * secPerBeat,
    leadIn,
    posterUrl: config.posterUrl,
    accentColor: config.accentColor,
    description: config.description,
    notes,
    backing,
    sections: sectionMarkers,
  };
}

// Track 1: Sunset Boulevard — 104 BPM Funk-Pop (Easy, bright, F major -> Dm -> Bb -> C)
const sunsetBoulevard = buildSongFromBlueprint({
  id: 'sunset-boulevard',
  title: 'Sunset Boulevard',
  genre: 'Funk-Pop',
  difficulty: 'Easy',
  bpm: 104,
  leadInBeats: 4,
  posterUrl: '/src/assets/images/poster_sunset_boulevard_1798636398891.jpg',
  accentColor: '#F2A93B',
  description: 'Warm golden grooves with steady drums, bouncy bass, and sunny guitar chords.',
  progression: [
    { root: 41, chord: [57, 60, 65, 69], riff: [69, 72, 74, 72] }, // Fmaj7
    { root: 38, chord: [57, 62, 65, 69], riff: [69, 65, 69, 72] }, // Dm7
    { root: 46, chord: [58, 62, 65, 69], riff: [70, 69, 65, 62] }, // Bbmaj7
    { root: 48, chord: [55, 60, 64, 67], riff: [67, 72, 74, 76] }, // C
  ],
  sections: [
    { name: 'Intro', bars: 4, energy: 0.45 },
    { name: 'Verse', bars: 8, energy: 0.65 },
    { name: 'Chorus', bars: 8, energy: 0.9 },
    { name: 'Bridge', bars: 4, energy: 0.6 },
    { name: 'Final Chorus', bars: 8, energy: 1.0 },
  ],
  patternFn(sec, b, _gb, t, c, addNote, addBacking) {
    // Backing gentle hi-hat pulse
    for (let i = 0; i < 4; i++) {
      addBacking(t + i + 0.5, 'hat', { velocity: sec.includes('Chorus') ? 0.55 : 0.38 });
    }
    if (sec === 'Intro') {
      addNote(t, 'drums', { midi: b === 0 ? 49 : 36, velocity: 0.85 });
      addNote(t + 2, 'drums', { midi: 38, velocity: 0.85 });
      addNote(t + 1, 'keys', { chord: c.chord, durationBeats: 1.5, velocity: 0.8 });
      addNote(t + 3, 'bass', { midi: c.root, durationBeats: 0.9, velocity: 0.8 });
      return;
    }

    if (sec === 'Verse') {
      addNote(t, 'drums', { midi: 36, velocity: 0.9 });
      addNote(t + 1, 'bass', { midi: c.root, durationBeats: 0.85, velocity: 0.88 });
      addNote(t + 2, 'drums', { midi: 38, velocity: 0.9 });
      addNote(t + 3, 'keys', { chord: c.chord, durationBeats: 0.9, velocity: 0.84 });
      if (b % 2 === 1) {
        addNote(t + 3.5, 'guitar', { midi: c.riff[b % 4], durationBeats: 0.6, velocity: 0.85 });
      }
      addBacking(t, 'kick', { velocity: 0.3 });
      return;
    }

    if (sec === 'Bridge') {
      addNote(t, 'keys', { chord: c.chord, durationBeats: 1.6, velocity: 0.86 });
      addNote(t + 1.5, 'guitar', { midi: c.riff[0], durationBeats: 0.55, velocity: 0.84 });
      addNote(t + 2, 'bass', { midi: c.root, durationBeats: 0.9, velocity: 0.86 });
      addNote(t + 3, 'guitar', { midi: c.riff[2], durationBeats: 0.8, velocity: 0.88 });
      addBacking(t, 'kick', { velocity: 0.5 });
      addBacking(t + 2, 'snare', { velocity: 0.45 });
      return;
    }

    // Chorus / Final Chorus
    addNote(t, 'drums', { midi: b === 0 ? 49 : 36, velocity: 0.95 });
    addNote(t + 1, 'bass', { midi: c.root, durationBeats: 0.75, velocity: 0.92 });
    addNote(t + 1.5, 'guitar', { midi: c.riff[0], durationBeats: 0.45, velocity: 0.86 });
    addNote(t + 2, 'drums', { midi: 38, velocity: 0.95 });
    addNote(t + 2.5, 'keys', { chord: c.chord, durationBeats: 0.7, velocity: 0.88 });
    addNote(t + 3.5, 'guitar', {
      chord: sec === 'Final Chorus' ? c.chord : undefined,
      midi: c.riff[3],
      durationBeats: 0.6,
      velocity: 0.9,
    });
    if (sec === 'Final Chorus' && b % 2 === 1) {
      addNote(t + 3, 'bass', { midi: c.root + 7, durationBeats: 0.45, velocity: 0.88 });
    }
    addBacking(t, 'kick', { velocity: 0.45 });
    addBacking(t + 2, 'snare', { velocity: 0.4 });
  },
});

// Track 2: Velvet Midnight — 118 BPM Indie Soul-Rock (Medium, A minor -> F -> C -> G)
const velvetMidnight = buildSongFromBlueprint({
  id: 'velvet-midnight',
  title: 'Velvet Midnight',
  genre: 'Soul-Rock',
  difficulty: 'Medium',
  bpm: 118,
  leadInBeats: 4,
  posterUrl: '/src/assets/images/poster_velvet_midnight_1798636399445.jpg',
  accentColor: '#2EBFA5',
  description: 'Late-night theater energy with driving basslines, lush Rhodes keys, and sharp guitar riffs.',
  progression: [
    { root: 45, chord: [57, 60, 64, 69], riff: [76, 72, 69, 72] }, // Am7
    { root: 41, chord: [57, 60, 65, 69], riff: [72, 69, 65, 69] }, // Fmaj7
    { root: 48, chord: [55, 60, 64, 67], riff: [72, 74, 76, 79] }, // C
    { root: 43, chord: [55, 59, 62, 67], riff: [74, 71, 67, 71] }, // G
  ],
  sections: [
    { name: 'Intro', bars: 4, energy: 0.5 },
    { name: 'Verse', bars: 8, energy: 0.7 },
    { name: 'Chorus', bars: 8, energy: 0.92 },
    { name: 'Guitar Solo', bars: 8, energy: 0.96 },
    { name: 'Final Chorus', bars: 8, energy: 1.0 },
  ],
  patternFn(sec, b, _gb, t, c, addNote, addBacking) {
    for (let i = 0; i < 4; i++) {
      addBacking(t + i, 'shaker', { velocity: 0.4 });
      addBacking(t + i + 0.5, 'hat', { velocity: 0.55 });
    }

    if (sec === 'Intro') {
      addNote(t, 'bass', { midi: c.root, durationBeats: 0.85, velocity: 0.88 });
      addNote(t + 1, 'drums', { midi: 36, velocity: 0.88 });
      addNote(t + 2, 'keys', { chord: c.chord, durationBeats: 1.1, velocity: 0.86 });
      addNote(t + 3, 'drums', { midi: 38, velocity: 0.88 });
      return;
    }

    if (sec === 'Verse') {
      addNote(t, 'drums', { midi: 36, velocity: 0.9 });
      addNote(t + 0.5, 'bass', { midi: c.root, durationBeats: 0.55, velocity: 0.88 });
      addNote(t + 1.5, 'keys', { chord: c.chord, durationBeats: 0.7, velocity: 0.85 });
      addNote(t + 2, 'drums', { midi: 38, velocity: 0.92 });
      addNote(t + 2.5, 'bass', { midi: c.root + 12, durationBeats: 0.45, velocity: 0.86 });
      addNote(t + 3, 'guitar', { midi: c.riff[b % 4], durationBeats: 0.65, velocity: 0.88 });
      addBacking(t, 'kick', { velocity: 0.42 });
      return;
    }

    if (sec === 'Guitar Solo') {
      addNote(t, 'drums', { midi: b === 0 ? 49 : 36, velocity: 0.94 });
      addNote(t + 0.5, 'guitar', { midi: c.riff[0], durationBeats: 0.42, velocity: 0.94 });
      addNote(t + 1, 'guitar', { midi: c.riff[1], durationBeats: 0.42, velocity: 0.92 });
      addNote(t + 1.5, 'guitar', { midi: c.riff[2], durationBeats: 0.45, velocity: 0.95 });
      addNote(t + 2, 'drums', { midi: 38, velocity: 0.94 });
      addNote(t + 2.5, 'keys', { chord: c.chord, durationBeats: 0.65, velocity: 0.84 });
      addNote(t + 3, 'guitar', { midi: c.riff[3], durationBeats: 0.48, velocity: 0.96 });
      addNote(t + 3.5, 'bass', { midi: c.root + 7, durationBeats: 0.4, velocity: 0.88 });
      addBacking(t, 'kick', { velocity: 0.55 });
      addBacking(t + 2, 'snare', { velocity: 0.5 });
      return;
    }

    // Chorus / Final Chorus
    addNote(t, 'drums', { midi: b === 0 ? 49 : 36, velocity: 0.96 });
    addNote(t + 0.5, 'bass', { midi: c.root, durationBeats: 0.45, velocity: 0.92 });
    addNote(t + 1, 'keys', { chord: c.chord, durationBeats: 0.65, velocity: 0.9 });
    addNote(t + 1.5, 'guitar', { midi: c.riff[0], durationBeats: 0.45, velocity: 0.9 });
    addNote(t + 2, 'drums', { midi: 38, velocity: 0.96 });
    addNote(t + 2.5, 'bass', { midi: c.root + 5, durationBeats: 0.4, velocity: 0.9 });
    addNote(t + 3, 'keys', { chord: c.chord, durationBeats: 0.55, velocity: 0.88 });
    addNote(t + 3.5, 'guitar', {
      chord: b % 2 === 1 ? c.chord : undefined,
      midi: c.riff[2],
      durationBeats: 0.5,
      velocity: 0.94,
    });
    if (sec === 'Final Chorus' && b % 2 === 0) {
      addNote(t + 2, 'guitar', { midi: c.riff[3], durationBeats: 0.45, velocity: 0.86 }); // Energetic double hit!
    }
    addBacking(t, 'kick', { velocity: 0.5 });
    addBacking(t + 2, 'snare', { velocity: 0.45 });
  },
});

// Track 3: Golden Encore — 132 BPM Big-Band Disco-Funk (Hard, Em -> C -> G -> D)
const goldenEncore = buildSongFromBlueprint({
  id: 'golden-encore',
  title: 'Golden Encore',
  genre: 'Disco-Funk',
  difficulty: 'Hard',
  bpm: 132,
  leadInBeats: 4,
  posterUrl: '/src/assets/images/poster_golden_encore_1798636399185.jpg',
  accentColor: '#E85D4A',
  description: 'Fast four-on-the-floor finale with octave bass leaps, shimmering keys, and blazing solos.',
  progression: [
    { root: 40, chord: [55, 59, 64, 67], riff: [76, 74, 71, 76] }, // Em7
    { root: 48, chord: [55, 60, 64, 67], riff: [72, 76, 79, 76] }, // Cmaj7
    { root: 43, chord: [55, 59, 62, 67], riff: [74, 79, 74, 71] }, // G
    { root: 38, chord: [54, 57, 62, 66], riff: [74, 69, 74, 78] }, // D
  ],
  sections: [
    { name: 'Intro', bars: 4, energy: 0.6 },
    { name: 'Verse', bars: 8, energy: 0.78 },
    { name: 'Chorus', bars: 8, energy: 0.96 },
    { name: 'Encore Break', bars: 8, energy: 0.9 },
    { name: 'Grand Finale', bars: 10, energy: 1.0 },
  ],
  patternFn(sec, b, _gb, t, c, addNote, addBacking) {
    // Classic disco four-on-the-floor pulse
    for (let i = 0; i < 4; i++) {
      addBacking(t + i, 'kick', { velocity: 0.42 });
      addBacking(t + i + 0.5, 'hat', { velocity: 0.62 });
    }
    addBacking(t + 1, 'snare', { velocity: 0.45 });
    addBacking(t + 3, 'snare', { velocity: 0.45 });

    if (sec === 'Intro') {
      addNote(t, 'drums', { midi: b === 0 ? 49 : 36, velocity: 0.92 });
      addNote(t + 1, 'keys', { chord: c.chord, durationBeats: 0.6, velocity: 0.88 });
      addNote(t + 2, 'bass', { midi: c.root, durationBeats: 0.5, velocity: 0.9 });
      addNote(t + 2.5, 'bass', { midi: c.root + 12, durationBeats: 0.4, velocity: 0.86 });
      addNote(t + 3, 'drums', { midi: 38, velocity: 0.94 });
      return;
    }

    if (sec === 'Verse') {
      addNote(t, 'drums', { midi: 36, velocity: 0.94 });
      addNote(t + 0.5, 'bass', { midi: c.root, durationBeats: 0.4, velocity: 0.92 });
      addNote(t + 1, 'keys', { chord: c.chord, durationBeats: 0.45, velocity: 0.88 });
      addNote(t + 1.5, 'guitar', { midi: c.riff[0], durationBeats: 0.4, velocity: 0.9 });
      addNote(t + 2, 'drums', { midi: 38, velocity: 0.94 });
      addNote(t + 2.5, 'bass', { midi: c.root + 12, durationBeats: 0.4, velocity: 0.9 });
      addNote(t + 3, 'guitar', { midi: c.riff[2], durationBeats: 0.4, velocity: 0.92 });
      addNote(t + 3.5, 'keys', { chord: c.chord, durationBeats: 0.4, velocity: 0.88 });
      return;
    }

    if (sec === 'Encore Break') {
      addNote(t, 'drums', { midi: 36, velocity: 0.96 });
      addNote(t + 0.5, 'drums', { midi: 42, velocity: 0.86 });
      addNote(t + 1, 'bass', { midi: c.root, durationBeats: 0.4, velocity: 0.92 });
      addNote(t + 1.5, 'bass', { midi: c.root + 12, durationBeats: 0.35, velocity: 0.9 });
      addNote(t + 2, 'keys', { chord: c.chord, durationBeats: 0.5, velocity: 0.92 });
      addNote(t + 2.5, 'guitar', { midi: c.riff[1], durationBeats: 0.35, velocity: 0.94 });
      addNote(t + 3, 'guitar', { midi: c.riff[2], durationBeats: 0.35, velocity: 0.95 });
      addNote(t + 3.5, 'guitar', { midi: c.riff[3], durationBeats: 0.45, velocity: 0.96 });
      return;
    }

    // Chorus / Grand Finale — exciting rhythmic power chords!
    addNote(t, 'drums', { midi: b === 0 ? 49 : 36, velocity: 0.98 });
    addNote(t + 0.5, 'bass', { midi: c.root, durationBeats: 0.38, velocity: 0.94 });
    addNote(t + 1, 'keys', { chord: c.chord, durationBeats: 0.42, velocity: 0.92 });
    addNote(t + 1.5, 'guitar', { midi: c.riff[0], durationBeats: 0.38, velocity: 0.92 });
    addNote(t + 2, 'drums', { midi: 38, velocity: 0.98 });
    if (sec === 'Grand Finale') {
      addNote(t + 2, 'keys', { chord: c.chord, durationBeats: 0.4, velocity: 0.86 }); // Double chord hit!
    }
    addNote(t + 2.5, 'bass', { midi: c.root + 12, durationBeats: 0.38, velocity: 0.92 });
    addNote(t + 3, 'guitar', { chord: c.chord, durationBeats: 0.42, velocity: 0.94 });
    addNote(t + 3.5, 'drums', { midi: 36, velocity: 0.92 });
    if (b === 7 || (sec === 'Grand Finale' && b === 9)) {
      addNote(t + 3.75, 'drums', { midi: 49, velocity: 1.0 });
    }
  },
});

export const SONGS: SongData[] = [sunsetBoulevard, velvetMidnight, goldenEncore];

export const STAGE_BACKDROP_URL = '/src/assets/images/concert_stage_backdrop_1798636399295.jpg';
