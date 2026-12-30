/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SynthEngine } from './audio/synthEngine';
import { GameHud } from './components/GameHud';
import { PauseModal, SummaryModal } from './components/SummaryModal';
import { TitleScreen } from './components/TitleScreen';
import { SONGS } from './game/songs';
import { StageRenderer } from './game/stageRenderer';
import { loadHighScores, loadSettings, saveHighScore, saveSettings } from './game/storage';
import {
  INSTRUMENTS,
  computeRank,
  getCrowdMoodLabel,
  type CrowdMoodLabel,
  type FloatingCallout,
  type GameState,
  type HighScoreRecord,
  type HudSnapshot,
  type InstrumentId,
  type Judgment,
  type Particle,
  type SongData,
} from './game/types';

const PERFECT_WINDOW = 0.085;
const GOOD_WINDOW = 0.165;
const GHOST_TAP_WINDOW = 0.22;

const INITIAL_MOOD = 60;

const KEY_TO_LANE: Record<string, number> = {
  KeyA: 0,
  ArrowLeft: 0,
  KeyJ: 0,
  Digit1: 0,
  KeyS: 1,
  ArrowDown: 1,
  KeyK: 1,
  Digit2: 1,
  KeyD: 2,
  ArrowUp: 2,
  KeyL: 2,
  Digit3: 2,
  KeyF: 3,
  ArrowRight: 3,
  Semicolon: 3,
  Digit4: 3,
};

function makeEmptyHud(): HudSnapshot {
  return {
    score: 0,
    combo: 0,
    maxCombo: 0,
    multiplier: 1,
    crowdMood: INITIAL_MOOD,
    crowdLabel: getCrowdMoodLabel(INITIAL_MOOD),
    perfectCount: 0,
    goodCount: 0,
    missCount: 0,
    accuracy: 100,
    progress: 0,
    sectionName: 'Intro',
    isFever: false,
    lastJudgment: null,
    peakMood: INITIAL_MOOD,
    rank: 'A',
    newBest: false,
  };
}

function getMoodOrder(label: CrowdMoodLabel): number {
  switch (label) {
    case 'Fading':
      return 0;
    case 'Restless':
      return 1;
    case 'Grooving':
      return 2;
    case 'Hyped':
      return 3;
    case 'Ecstatic':
      return 4;
  }
}

export default function App() {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [selectedSongId, setSelectedSongId] = useState<string>(SONGS[0].id);
  const [highScores, setHighScores] = useState<Record<string, HighScoreRecord>>(() => loadHighScores());
  const [muted, setMuted] = useState<boolean>(() => loadSettings().muted);
  const [hud, setHud] = useState<HudSnapshot>(() => makeEmptyHud());
  const [activeLanes, setActiveLanes] = useState<boolean[]>([false, false, false, false]);
  const [lastMoodTrend, setLastMoodTrend] = useState<'up' | 'down' | 'flat'>('flat');

  const selectedSong: SongData = useMemo(
    () => SONGS.find((s) => s.id === selectedSongId) ?? SONGS[0],
    [selectedSongId]
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<StageRenderer | null>(null);
  const synthRef = useRef<SynthEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const trendTimerRef = useRef<number | null>(null);
  const gameStateRef = useRef<GameState>(gameState);
  const songRef = useRef<SongData>(selectedSong);

  // Mutable high-frequency simulation state kept outside React renders for 60fps smoothness
  const simRef = useRef({
    score: 0,
    combo: 0,
    maxCombo: 0,
    crowdMood: INITIAL_MOOD,
    displayMood: INITIAL_MOOD,
    peakMood: INITIAL_MOOD,
    perfectCount: 0,
    goodCount: 0,
    missCount: 0,
    judgedNoteIds: new Map<number, Judgment>(),
    laneFlash: [0, 0, 0, 0],
    laneHitGlow: [0, 0, 0, 0],
    laneMissShake: [0, 0, 0, 0],
    moodDeltaFlash: 0,
    screenShake: 0,
    callouts: [] as FloatingCallout[],
    particles: [] as Particle[],
    lastMoodLabel: getCrowdMoodLabel(INITIAL_MOOD) as CrowdMoodLabel,
    lastBannerAt: -10,
    moodTransitionBanner: null as { label: string; color: string; age: number } | null,
    lastHudPush: 0,
    lastFrameSec: 0,
    lastCountdownBeat: -1,
    lastConfettiSpawn: 0,
    judgmentSeq: 0,
    heldLanes: [false, false, false, false],
    reducedMotion: false,
  });

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    songRef.current = selectedSong;
  }, [selectedSong]);

  // Initialize synth engine once
  useEffect(() => {
    const engine = new SynthEngine();
    engine.setMuted(loadSettings().muted);
    synthRef.current = engine;
    simRef.current.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (trendTimerRef.current !== null) window.clearTimeout(trendTimerRef.current);
      engine.dispose();
      synthRef.current = null;
    };
  }, []);

  // Keep canvas attached & sized cleanly
  useEffect(() => {
    if (gameState === 'TITLE_MENU') {
      rendererRef.current = null;
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!rendererRef.current) {
      rendererRef.current = new StageRenderer(canvas);
    }
    const updateSize = () => {
      const rect = canvas.getBoundingClientRect();
      rendererRef.current?.resize(rect.width || window.innerWidth, rect.height || window.innerHeight);
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [gameState]);

  const flashMoodTrend = useCallback((dir: 'up' | 'down') => {
    setLastMoodTrend(dir);
    if (trendTimerRef.current !== null) window.clearTimeout(trendTimerRef.current);
    trendTimerRef.current = window.setTimeout(() => {
      setLastMoodTrend('flat');
    }, 520);
  }, []);

  const spawnBurst = useCallback((lane: number, color: string, count: number, isPerfect: boolean) => {
    const renderer = rendererRef.current;
    if (!renderer || simRef.current.reducedMotion) return;
    const pt = renderer.getLaneStrikePoint(lane);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (isPerfect ? 120 : 80) + Math.random() * (isPerfect ? 220 : 140);
      simRef.current.particles.push({
        x: pt.x,
        y: pt.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (isPerfect ? 90 : 40),
        size: isPerfect ? 6 + Math.random() * 5 : 4 + Math.random() * 4,
        color: i % 3 === 0 ? '#FFF1CE' : color,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.25,
        gravity: 340,
        shape: isPerfect ? 'spark' : 'circle',
        rotation: angle,
        vRot: (Math.random() - 0.5) * 8,
      });
    }
  }, []);

  const applyMoodChange = useCallback(
    (delta: number, nowSec: number) => {
      const sim = simRef.current;
      const prevMood = sim.crowdMood;
      const prevLabel = getCrowdMoodLabel(prevMood);
      sim.crowdMood = Math.max(0, Math.min(100, prevMood + delta));
      sim.peakMood = Math.max(sim.peakMood, sim.crowdMood);
      sim.moodDeltaFlash = delta > 0 ? Math.min(1, 0.35 + delta * 0.08) : Math.max(-1, -0.45 + delta * 0.06);
      flashMoodTrend(delta > 0 ? 'up' : 'down');

      const nextLabel = getCrowdMoodLabel(sim.crowdMood);
      if (nextLabel !== prevLabel && nowSec - sim.lastBannerAt > 2.2) {
        const up = getMoodOrder(nextLabel) > getMoodOrder(prevLabel);
        sim.lastBannerAt = nowSec;
        sim.lastMoodLabel = nextLabel;

        const bannerMap: Record<CrowdMoodLabel, { text: string; color: string }> = {
          Ecstatic: { text: 'The crowd is Ecstatic!', color: '#FFD46A' },
          Hyped: { text: up ? 'Crowd energy rising!' : 'Crowd cooling slightly', color: '#F2A93B' },
          Grooving: { text: up ? 'Crowd is warming up!' : 'Crowd is losing momentum', color: '#2EBFA5' },
          Restless: { text: 'Crowd is getting restless...', color: '#94A3B8' },
          Fading: { text: 'Crowd is turning away!', color: '#E85D4A' },
        };

        const info = bannerMap[nextLabel];
        sim.moodTransitionBanner = { label: info.text, color: info.color, age: 0 };

        if (nextLabel === 'Ecstatic' || (nextLabel === 'Hyped' && up)) {
          synthRef.current?.playCrowdCheer(nextLabel === 'Ecstatic' ? 0.95 : 0.6);
        } else if (nextLabel === 'Fading' || (nextLabel === 'Restless' && !up)) {
          synthRef.current?.playCrowdGroan();
        }
      }
    },
    [flashMoodTrend]
  );

  const computeHudSnapshot = useCallback((song: SongData, songTime: number, newBest = false): HudSnapshot => {
    const sim = simRef.current;
    const totalJudged = sim.perfectCount + sim.goodCount + sim.missCount;
    const accuracy =
      totalJudged === 0
        ? 100
        : ((sim.perfectCount * 1.0 + sim.goodCount * 0.65) / totalJudged) * 100;
    const multiplier = sim.combo >= 28 ? 4 : sim.combo >= 16 ? 3 : sim.combo >= 8 ? 2 : 1;

    let sectionName = song.sections[0]?.name ?? 'Intro';
    for (let i = song.sections.length - 1; i >= 0; i--) {
      if (songTime >= song.sections[i].time) {
        sectionName = song.sections[i].name;
        break;
      }
    }

    const cleared = gameStateRef.current !== 'GAME_OVER';
    return {
      score: sim.score,
      combo: sim.combo,
      maxCombo: sim.maxCombo,
      multiplier,
      crowdMood: sim.crowdMood,
      crowdLabel: getCrowdMoodLabel(sim.crowdMood),
      perfectCount: sim.perfectCount,
      goodCount: sim.goodCount,
      missCount: sim.missCount,
      accuracy,
      progress: Math.max(0, Math.min(1, songTime / song.duration)),
      sectionName,
      isFever: sim.crowdMood >= 82,
      lastJudgment: null,
      peakMood: sim.peakMood,
      rank: computeRank(accuracy, cleared),
      newBest,
    };
  }, []);

  const finishSong = useCallback(
    (cleared: boolean) => {
      const song = songRef.current;
      const synth = synthRef.current;
      synth?.stopSong();

      const sim = simRef.current;
      const totalJudged = sim.perfectCount + sim.goodCount + sim.missCount;
      const accuracy =
        totalJudged === 0
          ? 0
          : ((sim.perfectCount * 1.0 + sim.goodCount * 0.65) / totalJudged) * 100;
      const rank = computeRank(accuracy, cleared);
      const newBest = saveHighScore(song.id, {
        score: sim.score,
        accuracy,
        maxCombo: sim.maxCombo,
        rank,
        cleared,
      });
      setHighScores(loadHighScores());

      if (cleared) {
        synth?.playCrowdCheer(1.0);
      } else {
        synth?.playCrowdGroan();
      }

      const nextState: GameState = cleared ? 'ROUND_SUMMARY' : 'GAME_OVER';
      gameStateRef.current = nextState;
      setGameState(nextState);
      setHud({
        ...computeHudSnapshot(song, song.duration, newBest),
        rank,
        accuracy,
        newBest,
      });
    },
    [computeHudSnapshot]
  );

  const handleLanePress = useCallback(
    (lane: number) => {
      const state = gameStateRef.current;
      if (state !== 'PLAYING' && state !== 'COUNTDOWN') return;

      const sim = simRef.current;
      if (sim.heldLanes[lane]) return;
      sim.heldLanes[lane] = true;
      sim.laneFlash[lane] = 1.0;
      setActiveLanes([...sim.heldLanes]);

      const synth = synthRef.current;
      const song = songRef.current;
      const songTime = synth?.getSongTime() ?? 0;
      const nowSec = performance.now() / 1000;
      const inst = INSTRUMENTS[lane];

      // Find closest unjudged note in this lane
      let bestNote = null;
      let bestAbsDiff = Infinity;

      for (const note of song.notes) {
        if (note.lane !== lane) continue;
        if (sim.judgedNoteIds.has(note.id)) continue;
        const diff = note.time - songTime;
        const abs = Math.abs(diff);
        if (abs < bestAbsDiff) {
          bestAbsDiff = abs;
          bestNote = note;
        }
        if (diff > GHOST_TAP_WINDOW + 0.05) break; // notes are sorted
      }

      if (bestNote && bestAbsDiff <= GOOD_WINDOW) {
        const isPerfect = bestAbsDiff <= PERFECT_WINDOW;
        const judgment: Judgment = isPerfect ? 'PERFECT' : 'GOOD';
        sim.judgedNoteIds.set(bestNote.id, judgment);
        sim.combo += 1;
        sim.maxCombo = Math.max(sim.maxCombo, sim.combo);

        const mult = sim.combo >= 28 ? 4 : sim.combo >= 16 ? 3 : sim.combo >= 8 ? 2 : 1;
        const pts = (isPerfect ? 300 : 150) * mult;
        sim.score += pts;

        if (isPerfect) {
          sim.perfectCount += 1;
          // Higher combo boosts crowd hype slightly faster!
          const bonus = sim.combo >= 12 ? 5.8 : 4.8;
          applyMoodChange(bonus, nowSec);
          sim.screenShake = Math.max(sim.screenShake, 0.25);
        } else {
          sim.goodCount += 1;
          applyMoodChange(2.0, nowSec);
        }

        sim.laneHitGlow[lane] = isPerfect ? 1.0 : 0.72;
        sim.laneMissShake[lane] = 0;
        sim.judgmentSeq += 1;

        synth?.playPlayerNote(bestNote, judgment);
        spawnBurst(lane, inst.color, isPerfect ? 14 : 7, isPerfect);

        sim.callouts.push({
          text: isPerfect ? 'PERFECT' : 'GOOD',
          subtext: sim.combo >= 4 ? `${sim.combo} combo` : undefined,
          lane,
          color: isPerfect ? '#FFD46A' : '#2EBFA5',
          createdAt: nowSec,
        });

        setHud(computeHudSnapshot(song, songTime));
      } else {
        // Off-beat ghost tap: soft woody feedback + small mood penalty if pressing blindly
        synth?.playGhostTap(inst.id);
        if (songTime > song.leadIn - 0.15) {
          applyMoodChange(-2.2, nowSec);
          sim.laneMissShake[lane] = 0.45;
          setHud(computeHudSnapshot(song, songTime));
        }
      }
    },
    [applyMoodChange, computeHudSnapshot, spawnBurst]
  );

  const handleLaneRelease = useCallback((lane: number) => {
    const sim = simRef.current;
    if (!sim.heldLanes[lane]) return;
    sim.heldLanes[lane] = false;
    setActiveLanes([...sim.heldLanes]);
  }, []);

  const startSong = useCallback(
    (songToPlay?: SongData) => {
      const target = songToPlay ?? songRef.current;
      const synth = synthRef.current;
      if (!synth) return;

      const sim = simRef.current;
      sim.score = 0;
      sim.combo = 0;
      sim.maxCombo = 0;
      sim.crowdMood = INITIAL_MOOD;
      sim.displayMood = INITIAL_MOOD;
      sim.peakMood = INITIAL_MOOD;
      sim.perfectCount = 0;
      sim.goodCount = 0;
      sim.missCount = 0;
      sim.judgedNoteIds = new Map();
      sim.laneFlash = [0, 0, 0, 0];
      sim.laneHitGlow = [0, 0, 0, 0];
      sim.laneMissShake = [0, 0, 0, 0];
      sim.moodDeltaFlash = 0;
      sim.screenShake = 0;
      sim.callouts = [];
      sim.particles = [];
      sim.lastMoodLabel = getCrowdMoodLabel(INITIAL_MOOD);
      sim.lastBannerAt = -10;
      sim.moodTransitionBanner = null;
      sim.lastCountdownBeat = -1;
      sim.lastFrameSec = performance.now() / 1000;
      sim.lastHudPush = 0;
      sim.heldLanes = [false, false, false, false];
      setActiveLanes([false, false, false, false]);
      setLastMoodTrend('flat');

      setHud(makeEmptyHud());
      synth.startSong(target);
      gameStateRef.current = 'PLAYING';
      setGameState('PLAYING');
    },
    []
  );

  const togglePause = useCallback(() => {
    const state = gameStateRef.current;
    if (state === 'PLAYING') {
      synthRef.current?.pause();
      gameStateRef.current = 'PAUSED';
      setGameState('PAUSED');
    } else if (state === 'PAUSED') {
      synthRef.current?.resume();
      simRef.current.lastFrameSec = performance.now() / 1000;
      gameStateRef.current = 'PLAYING';
      setGameState('PLAYING');
    }
  }, []);

  const quitToTitle = useCallback(() => {
    synthRef.current?.stopSong();
    gameStateRef.current = 'TITLE_MENU';
    setGameState('TITLE_MENU');
    setActiveLanes([false, false, false, false]);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      synthRef.current?.setMuted(next);
      saveSettings({ muted: next });
      return next;
    });
  }, []);

  const handlePreviewInstrument = useCallback((instrument: InstrumentId) => {
    synthRef.current?.playPreviewInstrument(instrument);
  }, []);

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (e.code === 'KeyM') {
        toggleMute();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (gameStateRef.current === 'PLAYING' || gameStateRef.current === 'PAUSED') {
          e.preventDefault();
          togglePause();
        }
        return;
      }

      if (e.code === 'Space' && gameStateRef.current === 'PAUSED') {
        e.preventDefault();
        togglePause();
        return;
      }

      const lane = KEY_TO_LANE[e.code];
      if (lane !== undefined && gameStateRef.current === 'PLAYING') {
        e.preventDefault();
        handleLanePress(lane);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lane = KEY_TO_LANE[e.code];
      if (lane !== undefined) {
        handleLaneRelease(lane);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleLanePress, handleLaneRelease, toggleMute, togglePause]);

  // Main requestAnimationFrame loop (synced to AudioContext.currentTime)
  useEffect(() => {
    if (gameState === 'TITLE_MENU') return;

    const tick = (nowMs: number) => {
      const nowSec = nowMs / 1000;
      const sim = simRef.current;
      const dt = Math.min(0.05, Math.max(0.001, nowSec - sim.lastFrameSec));
      sim.lastFrameSec = nowSec;

      const synth = synthRef.current;
      const renderer = rendererRef.current;
      const song = songRef.current;
      const songTime = synth?.getSongTime() ?? 0;
      const secPerBeat = 60 / song.bpm;
      const beatFloat = songTime / secPerBeat;

      // Active gameplay updates
      if (gameStateRef.current === 'PLAYING') {
        // Count-in wooden clicks during the 4-beat intro lead-in
        if (songTime >= 0 && songTime < song.leadIn) {
          const wholeBeat = Math.floor(beatFloat);
          if (wholeBeat > sim.lastCountdownBeat && wholeBeat < 4) {
            sim.lastCountdownBeat = wholeBeat;
            synth?.playCountdownTick(wholeBeat === 3);
          }
        }

        // Check for missed notes passing past the late window
        for (const note of song.notes) {
          if (sim.judgedNoteIds.has(note.id)) continue;
          if (songTime - note.time > GOOD_WINDOW) {
            sim.judgedNoteIds.set(note.id, 'MISS');
            sim.missCount += 1;
            sim.combo = 0;
            sim.laneMissShake[note.lane] = 1.0;
            sim.screenShake = Math.max(sim.screenShake, 0.42);
            applyMoodChange(-9.5, nowSec);
            synth?.playMissThud();
            sim.callouts.push({
              text: 'MISS',
              lane: note.lane,
              color: '#E85D4A',
              createdAt: nowSec,
            });

            if (sim.crowdMood <= 0) {
              finishSong(false);
              break;
            }
          } else if (note.time > songTime) {
            break;
          }
        }

        // Drive ambient crowd soundscape (applause & handclaps)
        synth?.updateCrowdAmbience(sim.crowdMood, beatFloat);

        // Confetti burst when crowd is Ecstatic (>= 82%)
        if (!sim.reducedMotion && sim.crowdMood >= 82 && nowSec - sim.lastConfettiSpawn > 0.08) {
          sim.lastConfettiSpawn = nowSec;
          const colors = ['#FFD46A', '#F2A93B', '#E85D4A', '#2EBFA5', '#FFF1CE'];
          sim.particles.push({
            x: Math.random() * window.innerWidth,
            y: -12,
            vx: (Math.random() - 0.5) * 65,
            vy: 85 + Math.random() * 85,
            size: 7 + Math.random() * 5,
            color: colors[Math.floor(Math.random() * colors.length)],
            life: 0,
            maxLife: 3.4,
            gravity: 16,
            shape: 'confetti',
            rotation: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 6,
          });
        }

        // Check song completion
        if (songTime >= song.duration && gameStateRef.current === 'PLAYING') {
          finishSong(true);
        }

        // Push React HUD updates at ~20Hz
        if (nowSec - sim.lastHudPush > 0.05) {
          sim.lastHudPush = nowSec;
          setHud(computeHudSnapshot(song, songTime));
        }
      }

      // Smooth visual decays (runs softly during summary too so confetti keeps drifting!)
      sim.displayMood += (sim.crowdMood - sim.displayMood) * Math.min(1, dt * 6.5);
      sim.moodDeltaFlash *= Math.pow(0.06, dt);
      sim.screenShake *= Math.pow(0.008, dt);

      for (let i = 0; i < 4; i++) {
        sim.laneFlash[i] = sim.heldLanes[i] ? Math.max(sim.laneFlash[i], 0.85) : sim.laneFlash[i] * Math.pow(0.004, dt);
        sim.laneHitGlow[i] *= Math.pow(0.015, dt);
        sim.laneMissShake[i] *= Math.pow(0.04, dt);
      }

      if (sim.moodTransitionBanner) {
        sim.moodTransitionBanner.age += dt;
        if (sim.moodTransitionBanner.age > 2.0) {
          sim.moodTransitionBanner = null;
        }
      }

      // Update particles
      for (let i = sim.particles.length - 1; i >= 0; i--) {
        const p = sim.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          sim.particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vRot * dt;
      }

      // Prune old callouts
      while (sim.callouts.length > 0 && nowSec - sim.callouts[0].createdAt > 0.7) {
        sim.callouts.shift();
      }

      // Determine countdown label during the 4-beat lead-in
      let countdownText: string | null = null;
      if (gameStateRef.current === 'PLAYING' && songTime >= 0 && songTime < song.leadIn) {
        const remaining = 4 - Math.floor(beatFloat);
        countdownText = remaining > 1 ? String(remaining - 1) : 'PLAY';
      }

      // Render canvas frame
      if (renderer) {
        renderer.render({
          song,
          songTime,
          beatFloat,
          notes: song.notes,
          judgedNoteIds: sim.judgedNoteIds,
          laneFlash: sim.laneFlash,
          laneHitGlow: sim.laneHitGlow,
          laneMissShake: sim.laneMissShake,
          crowdMood: sim.crowdMood,
          displayMood: sim.displayMood,
          moodDeltaFlash: sim.moodDeltaFlash,
          combo: sim.combo,
          isFever: sim.crowdMood >= 82,
          countdownText,
          moodTransitionBanner: sim.moodTransitionBanner,
          callouts: sim.callouts,
          particles: sim.particles,
          screenShake: sim.screenShake,
          reducedMotion: sim.reducedMotion,
          nowSec,
        });
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    simRef.current.lastFrameSec = performance.now() / 1000;
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [gameState, applyMoodChange, computeHudSnapshot, finishSong]);

  if (gameState === 'TITLE_MENU') {
    return (
      <TitleScreen
        songs={SONGS}
        selectedSongId={selectedSongId}
        highScores={highScores}
        muted={muted}
        onSelectSong={setSelectedSongId}
        onStartGame={() => startSong(selectedSong)}
        onToggleMute={toggleMute}
        onPreviewInstrument={handlePreviewInstrument}
      />
    );
  }

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#120E16] select-none">
      <canvas ref={canvasRef} className="block h-full w-full" aria-label="Concert rhythm stage" />

      <GameHud
        song={selectedSong}
        hud={hud}
        muted={muted}
        activeLanes={activeLanes}
        lastMoodTrend={lastMoodTrend}
        onToggleMute={toggleMute}
        onPause={togglePause}
        onLaneDown={handleLanePress}
        onLaneUp={handleLaneRelease}
      />

      {gameState === 'PAUSED' && (
        <PauseModal
          song={selectedSong}
          onResume={togglePause}
          onRestart={() => startSong(selectedSong)}
          onQuit={quitToTitle}
        />
      )}

      {(gameState === 'ROUND_SUMMARY' || gameState === 'GAME_OVER') && (
        <SummaryModal
          song={selectedSong}
          hud={hud}
          cleared={gameState === 'ROUND_SUMMARY'}
          onPlayAgain={() => startSong(selectedSong)}
          onChooseSong={quitToTitle}
        />
      )}
    </main>
  );
}
