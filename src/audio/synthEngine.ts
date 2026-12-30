import type { BackingEvent, InstrumentId, NoteEvent, SongData } from '../game/types';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Polyphonic Web Audio synthesizer and lookahead scheduler.
 * AudioContext.currentTime is the authoritative clock for zero-drift rhythm sync.
 */
export class SynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crowdAmbienceSource: AudioBufferSourceNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;

  private muted = false;
  private song: SongData | null = null;
  private backingIndex = 0;
  private isPlaying = false;
  private isPaused = false;
  private songStartAudioTime = 0;
  private pausedSongTime = 0;
  private schedulerTimer: number | null = null;
  private lastClapBeat = -1;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public ensureUnlocked(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;

      // Gentle master limiter/compressor so stacked chords stay punchy and clean
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.005;
      comp.release.value = 0.12;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.72;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.92;

      this.crowdGain = this.ctx.createGain();
      this.crowdGain.gain.value = 0.0;

      this.musicGain.connect(comp);
      this.sfxGain.connect(comp);
      this.crowdGain.connect(comp);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(2.0);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm pink-ish noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buffer;
  }

  public startSong(song: SongData): void {
    const ctx = this.ensureUnlocked();
    this.stopSong();

    this.song = song;
    this.backingIndex = 0;
    this.lastClapBeat = -1;
    this.isPlaying = true;
    this.isPaused = false;
    this.pausedSongTime = 0;
    // Small cushion so beat 0 triggers cleanly
    this.songStartAudioTime = ctx.currentTime + 0.08;

    this.startCrowdAmbience();
    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), 25);
  }

  public pause(): void {
    if (!this.isPlaying || this.isPaused || !this.ctx) return;
    this.pausedSongTime = this.getSongTime();
    this.isPaused = true;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.crowdGain) {
      this.crowdGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.08);
    }
  }

  public resume(): void {
    if (!this.isPlaying || !this.isPaused || !this.ctx) return;
    this.isPaused = false;
    this.songStartAudioTime = this.ctx.currentTime - this.pausedSongTime;
    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), 25);
  }

  public stopSong(): void {
    this.isPlaying = false;
    this.isPaused = false;
    this.song = null;
    this.backingIndex = 0;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.stopCrowdAmbience();
  }

  public getSongTime(): number {
    if (!this.ctx || !this.isPlaying) return 0;
    if (this.isPaused) return this.pausedSongTime;
    return this.ctx.currentTime - this.songStartAudioTime;
  }

  public updateCrowdAmbience(mood: number, beatFloat: number): void {
    if (!this.ctx || !this.crowdGain || !this.crowdFilter || !this.isPlaying || this.isPaused) return;
    const now = this.ctx.currentTime;
    // Ambient room roar rises warmly as crowd gets ecstatic
    const normalized = Math.max(0, Math.min(1, (mood - 45) / 55));
    const targetVol = normalized * 0.14;
    this.crowdGain.gain.setTargetAtTime(targetVol, now, 0.25);
    this.crowdFilter.frequency.setTargetAtTime(520 + normalized * 1250, now, 0.25);

    // Crowd rhythmic handclaps on backbeats (beats 2 & 4) when mood >= 72%
    if (mood >= 72 && this.song) {
      const wholeBeat = Math.floor(beatFloat);
      if (wholeBeat > this.lastClapBeat && wholeBeat >= 0) {
        this.lastClapBeat = wholeBeat;
        if (wholeBeat % 2 === 1) {
          this.playCrowdClap(now, mood >= 85 ? 0.18 : 0.1);
        }
      }
    }
  }

  private startCrowdAmbience(): void {
    if (!this.ctx || !this.noiseBuffer || !this.crowdGain) return;
    this.stopCrowdAmbience();

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 680;
    filter.Q.value = 0.7;

    src.connect(filter);
    filter.connect(this.crowdGain);
    src.start();

    this.crowdAmbienceSource = src;
    this.crowdFilter = filter;
    this.crowdGain.gain.setValueAtTime(0.015, this.ctx.currentTime);
  }

  private stopCrowdAmbience(): void {
    if (this.crowdAmbienceSource) {
      try {
        this.crowdAmbienceSource.stop();
        this.crowdAmbienceSource.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.crowdAmbienceSource = null;
    }
    this.crowdFilter = null;
  }

  private scheduleAhead(): void {
    if (!this.song || !this.ctx || !this.isPlaying || this.isPaused) return;
    const lookAhead = 0.16;
    const currentSongTime = this.getSongTime();

    while (this.backingIndex < this.song.backing.length) {
      const ev = this.song.backing[this.backingIndex];
      if (ev.time <= currentSongTime + lookAhead) {
        const audioTime = this.songStartAudioTime + ev.time;
        if (audioTime >= this.ctx.currentTime - 0.04) {
          this.playBackingEvent(ev, Math.max(audioTime, this.ctx.currentTime));
        }
        this.backingIndex++;
      } else {
        break;
      }
    }
  }

  private playBackingEvent(ev: BackingEvent, time: number): void {
    if (!this.musicGain) return;
    switch (ev.type) {
      case 'kick':
        this.synthKick(time, ev.velocity * 0.55, this.musicGain);
        break;
      case 'snare':
        this.synthSnare(time, ev.velocity * 0.35, this.musicGain);
        break;
      case 'hat':
        this.synthHiHat(time, ev.velocity * 0.18, this.musicGain);
        break;
      case 'shaker':
        this.synthHiHat(time, ev.velocity * 0.12, this.musicGain, 0.03);
        break;
      case 'pad':
        if (ev.chord) {
          this.synthPad(time, ev.chord, ev.duration, ev.velocity * 0.14, this.musicGain);
        }
        break;
    }
  }

  public playPlayerNote(note: NoteEvent, accuracyQuality: 'PERFECT' | 'GOOD'): void {
    const ctx = this.ensureUnlocked();
    if (!this.sfxGain) return;
    const time = ctx.currentTime;
    const volScale = accuracyQuality === 'PERFECT' ? 1.0 : 0.78;
    this.triggerInstrumentVoice(note.instrument, note, time, volScale, this.sfxGain);
  }

  public playPreviewInstrument(instrument: InstrumentId): void {
    const ctx = this.ensureUnlocked();
    if (!this.sfxGain) return;
    const time = ctx.currentTime;
    const dummy: NoteEvent = {
      id: -1,
      time: 0,
      beat: 0,
      lane: 0,
      instrument,
      midi: instrument === 'drums' ? 38 : instrument === 'bass' ? 45 : 69,
      chord: [57, 60, 64, 67],
      duration: 0.32,
      velocity: 0.85,
      section: 'preview',
    };
    this.triggerInstrumentVoice(instrument, dummy, time, 0.85, this.sfxGain);
  }

  public playGhostTap(instrument: InstrumentId): void {
    const ctx = this.ensureUnlocked();
    if (!this.sfxGain) return;
    const t = ctx.currentTime;
    // Soft muted woody tap so players hear off-beat presses without wrecking the song
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = instrument === 'drums' ? 120 : instrument === 'bass' ? 95 : instrument === 'keys' ? 240 : 320;
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.055);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  public playMissThud(): void {
    const ctx = this.ensureUnlocked();
    if (!this.sfxGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(108, t);
    osc.frequency.exponentialRampToValueAtTime(62, t + 0.14);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;

    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  public playCountdownTick(go: boolean): void {
    const ctx = this.ensureUnlocked();
    if (!this.sfxGain) return;
    const t = ctx.currentTime;
    // Crisp wooden drumstick count-in click!
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = go ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(go ? 880 : 520, t);
    osc.frequency.exponentialRampToValueAtTime(go ? 660 : 380, t + 0.06);
    gain.gain.setValueAtTime(go ? 0.32 : 0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (go ? 0.18 : 0.09));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + (go ? 0.19 : 0.1));
  }

  public playCrowdCheer(intensity = 0.8): void {
    const ctx = this.ensureUnlocked();
    if (!this.noiseBuffer || !this.sfxGain) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, t);
    bp.frequency.exponentialRampToValueAtTime(1450, t + 0.28);
    bp.frequency.exponentialRampToValueAtTime(760, t + 1.5);
    bp.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.32 * intensity, t + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.7);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 1.75);
  }

  public playCrowdGroan(): void {
    const ctx = this.ensureUnlocked();
    if (!this.noiseBuffer || !this.sfxGain) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(340, t);
    lp.frequency.exponentialRampToValueAtTime(210, t + 0.55);
    lp.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.7);
  }

  private playCrowdClap(time: number, vol: number): void {
    if (!this.noiseBuffer || !this.sfxGain) return;
    for (let i = 0; i < 3; i++) {
      const offset = i * 0.012 * Math.random();
      const src = this.ctx!.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx!.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400 + i * 240;
      bp.Q.value = 1.4;

      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(0.001, time + offset);
      gain.gain.linearRampToValueAtTime(vol * 0.45, time + offset + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, time + offset + 0.065);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.sfxGain);
      src.start(time + offset);
      src.stop(time + offset + 0.075);
    }
  }

  private triggerInstrumentVoice(
    instrument: InstrumentId,
    note: NoteEvent,
    time: number,
    volScale: number,
    dest: AudioNode
  ): void {
    const vel = note.velocity * volScale;
    switch (instrument) {
      case 'drums': {
        if (note.midi === 38) {
          this.synthSnare(time, vel * 0.85, dest);
        } else if (note.midi === 49) {
          this.synthCrash(time, vel * 0.55, dest);
          this.synthKick(time, vel * 0.78, dest);
        } else if (note.midi === 42) {
          this.synthHiHat(time, vel * 0.55, dest, 0.08);
        } else {
          this.synthKick(time, vel * 0.92, dest);
        }
        break;
      }
      case 'bass':
        this.synthBass(time, note.midi ?? 40, note.duration, vel * 0.65, dest);
        break;
      case 'keys':
        this.synthKeysChord(time, note.chord ?? [60, 64, 67], Math.max(0.28, note.duration), vel * 0.34, dest);
        break;
      case 'guitar':
        if (note.chord && note.chord.length > 1) {
          this.synthGuitarChord(time, note.chord, Math.max(0.22, note.duration), vel * 0.32, dest);
        } else {
          this.synthGuitarLead(time, note.midi ?? 69, Math.max(0.2, note.duration), vel * 0.38, dest);
        }
        break;
    }
  }

  private synthKick(time: number, vel: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(148, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.14);

    gain.gain.setValueAtTime(Math.max(0.001, vel * 0.9), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.24);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + 0.25);
  }

  private synthSnare(time: number, vel: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    // Noise snap
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1100;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.001, vel * 0.65), time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

      src.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      src.start(time);
      src.stop(time + 0.17);
    }
    // Snare drum body
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215, time);
    osc.frequency.exponentialRampToValueAtTime(115, time + 0.08);
    oscGain.gain.setValueAtTime(Math.max(0.001, vel * 0.42), time);
    oscGain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    osc.connect(oscGain);
    oscGain.connect(dest);
    osc.start(time);
    osc.stop(time + 0.11);
  }

  private synthHiHat(time: number, vel: number, dest: AudioNode, dur = 0.045): void {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, vel), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(dest);
    src.start(time);
    src.stop(time + dur + 0.02);
  }

  private synthCrash(time: number, vel: number, dest: AudioNode): void {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4200;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, vel * 0.55), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.85);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(dest);
    src.start(time);
    src.stop(time + 0.9);
  }

  private synthBass(time: number, midi: number, dur: number, vel: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const freq = midiToFreq(midi);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, time);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 0.5, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, time);
    filter.frequency.exponentialRampToValueAtTime(240, time + Math.min(dur, 0.25));
    filter.Q.value = 2.5;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vel, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.08);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.1);
    osc2.stop(time + dur + 0.1);
  }

  private synthKeysChord(time: number, chord: number[], dur: number, vel: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const perNoteVel = vel / Math.max(1, Math.sqrt(chord.length));
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, time);
    filter.frequency.exponentialRampToValueAtTime(1100, time + dur + 0.12);
    filter.connect(dest);

    chord.forEach((midi, idx) => {
      const freq = midiToFreq(midi);
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.value = (idx - 1.5) * 3.5;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(perNoteVel, time + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.18);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.22);
    });
  }

  private synthGuitarLead(time: number, midi: number, dur: number, vel: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.setValueAtTime(freq, time);
    osc2.detune.value = 6;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3400, time);
    filter.frequency.exponentialRampToValueAtTime(1200, time + dur);
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vel, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.12);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc.start(time);
    osc2.start(time);
    osc.stop(time + dur + 0.15);
    osc2.stop(time + dur + 0.15);
  }

  private synthGuitarChord(time: number, chord: number[], dur: number, vel: number, dest: AudioNode): void {
    const perNoteVel = vel / Math.max(1, Math.sqrt(chord.length));
    chord.forEach((midi, idx) => {
      // Slight upward strum offset feels unmistakably like a guitar chord!
      this.synthGuitarLead(time + idx * 0.011, midi, dur, perNoteVel, dest);
    });
  }

  private synthPad(time: number, chord: number[], dur: number, vel: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const perNoteVel = vel / Math.max(1, chord.length);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 780;
    filter.connect(dest);

    chord.forEach((midi, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = midiToFreq(midi);
      osc.detune.value = (idx - 1) * 4;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(perNoteVel, time + 0.25);
      gain.gain.setValueAtTime(perNoteVel * 0.9, Math.max(time + 0.26, time + dur - 0.3));
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.2);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.25);
    });
  }

  public dispose(): void {
    this.stopSong();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
