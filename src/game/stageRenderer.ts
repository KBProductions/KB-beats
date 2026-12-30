import { STAGE_BACKDROP_URL } from './songs';
import {
  INSTRUMENTS,
  getCrowdMoodLabel,
  type CrowdMoodLabel,
  type FloatingCallout,
  type Judgment,
  type NoteEvent,
  type Particle,
  type SongData,
} from './types';

interface CrowdMember {
  row: number; // 0 = back, 1 = mid, 2 = front
  nx: number; // normalized x (0..1)
  scale: number;
  headRadius: number;
  shoulderW: number;
  phase: number;
  hairType: number; // 0..3
  hasLight: boolean;
  lightHue: string;
  baseColor: string;
  leaveOrder: number; // 0..1 threshold for stepping back when Fading
}

interface MoodGlyph {
  nx: number;
  yOffset: number;
  vy: number;
  symbol: string;
  color: string;
  life: number;
  maxLife: number;
  swayPhase: number;
}

export interface StageRenderState {
  song: SongData;
  songTime: number;
  beatFloat: number;
  notes: NoteEvent[];
  judgedNoteIds: Map<number, Judgment>;
  laneFlash: number[]; // 0..1 per lane (key press)
  laneHitGlow: number[]; // 0..1 per lane (accurate hit)
  laneMissShake: number[]; // 0..1 per lane (miss)
  crowdMood: number; // 0..100
  displayMood: number; // smoothed 0..100 for animations
  moodDeltaFlash: number; // -1..1 (negative = drop, positive = rise)
  combo: number;
  isFever: boolean;
  countdownText: string | null;
  moodTransitionBanner: { label: string; color: string; age: number } | null;
  callouts: FloatingCallout[];
  particles: Particle[];
  screenShake: number;
  reducedMotion: boolean;
  nowSec: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Deterministic pseudo-random helper so crowd layout never flickers
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class StageRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private backdropImg: HTMLImageElement | null = null;
  private backdropLoaded = false;
  private crowd: CrowdMember[] = [];
  private moodGlyphs: MoodGlyph[] = [];
  private lastGlyphSpawn = 0;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = context;
    this.initCrowd();
    this.loadBackdrop();
  }

  private loadBackdrop(): void {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      this.backdropImg = img;
      this.backdropLoaded = true;
    };
    img.src = STAGE_BACKDROP_URL;
  }

  private initCrowd(): void {
    const rand = mulberry32(4217);
    const members: CrowdMember[] = [];
    const rows = [
      { count: 26, scale: 0.78, color: '#1F1827' },
      { count: 24, scale: 0.94, color: '#17111E' },
      { count: 22, scale: 1.12, color: '#0F0B14' },
    ];
    const lightPalette = ['#FFE39F', '#FFCA6B', '#FFD5B0', '#FFF1CE'];

    rows.forEach((rowDef, rowIdx) => {
      for (let i = 0; i < rowDef.count; i++) {
        const baseX = (i + 0.5) / rowDef.count;
        const jitter = (rand() - 0.5) * 0.022;
        members.push({
          row: rowIdx,
          nx: clamp(baseX + jitter, 0.015, 0.985),
          scale: rowDef.scale * (0.9 + rand() * 0.2),
          headRadius: 11 + rand() * 3.5,
          shoulderW: 26 + rand() * 9,
          phase: rand() * Math.PI * 2,
          hairType: Math.floor(rand() * 4),
          hasLight: rand() < 0.42,
          lightHue: lightPalette[Math.floor(rand() * lightPalette.length)],
          baseColor: rowDef.color,
          leaveOrder: rand(),
        });
      }
    });

    this.crowd = members;
  }

  public resize(width: number, height: number): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(320, width);
    this.height = Math.max(360, height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  public getLaneStrikePoint(lane: number): { x: number; y: number } {
    const geom = this.computeHighwayGeometry();
    const t = (lane + 0.5) / 4;
    return {
      x: lerp(geom.botLeft, geom.botRight, t),
      y: geom.strikeY,
    };
  }

  private computeHighwayGeometry() {
    const w = this.width;
    const h = this.height;
    const topY = h * 0.43;
    const strikeY = h * 0.755;
    const botY = strikeY;

    const topWidth = Math.min(w * 0.28, 300);
    const botWidth = Math.min(w * 0.76, 680);

    const cx = w * 0.5;
    return {
      cx,
      topY,
      strikeY,
      botY,
      topLeft: cx - topWidth / 2,
      topRight: cx + topWidth / 2,
      botLeft: cx - botWidth / 2,
      botRight: cx + botWidth / 2,
      topWidth,
      botWidth,
    };
  }

  public render(state: StageRenderState): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const beatFrac = ((state.beatFloat % 1) + 1) % 1;
    const beatPulse = state.reducedMotion ? 0 : Math.pow(1 - beatFrac, 3.2);
    const mood = state.displayMood;
    const moodLabel = getCrowdMoodLabel(mood);

    ctx.save();

    // Subtle concert camera shake on heavy beat or miss
    if (!state.reducedMotion && state.screenShake > 0.01) {
      const mag = state.screenShake * 6;
      ctx.translate(
        Math.sin(state.nowSec * 65) * mag,
        Math.cos(state.nowSec * 52) * mag * 0.65
      );
    }

    // 1. Backdrop & Atmosphere
    this.drawBackdrop(ctx, w, h, mood, moodLabel, beatPulse, state.nowSec);

    // 2. Overhead Rig & Volumetric Spotlights
    this.drawSpotlights(ctx, w, h, mood, state, beatPulse);

    // 3. Stage Deck & Thumping Speakers
    this.drawStageDeckAndSpeakers(ctx, w, h, beatPulse, mood, state.laneHitGlow);

    // 4. Four Animated Band Musicians on Stage
    this.drawBandMusicians(ctx, w, h, state, beatPulse);

    // 5. Perspective Rhythm Highway & Notes
    this.drawHighway(ctx, state, beatPulse);

    // 6. Dynamic Animated Crowd Silhouettes (reacts directly to mood!)
    this.updateAndDrawMoodGlyphs(ctx, w, h, mood, moodLabel, state.nowSec, state.reducedMotion);
    this.drawCrowd(ctx, w, h, mood, moodLabel, state.beatFloat, beatPulse, state.nowSec, state.reducedMotion);

    // 7. Particles (sparks & fever confetti)
    this.drawParticles(ctx, state.particles);

    // 8. Hit Callouts (PERFECT / GOOD / MISS)
    this.drawCallouts(ctx, state);

    // 9. Mood Transition Banner above crowd barricade
    if (state.moodTransitionBanner) {
      this.drawMoodTransitionBanner(ctx, w, h, state.moodTransitionBanner);
    }

    // 10. Mood Delta Edge Tint (quick warm surge or crimson miss flash)
    if (Math.abs(state.moodDeltaFlash) > 0.03) {
      const a = Math.abs(state.moodDeltaFlash) * 0.22;
      const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(
        1,
        state.moodDeltaFlash > 0 ? `rgba(242, 169, 59, ${a})` : `rgba(220, 62, 62, ${a * 1.35})`
      );
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 11. Countdown overlay text inside canvas
    if (state.countdownText) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.min(110, w * 0.14)}px "Fraunces", Georgia, serif`;
      ctx.fillStyle = 'rgba(18, 14, 22, 0.55)';
      ctx.fillText(state.countdownText, w / 2 + 2, h * 0.42 + 4);
      ctx.fillStyle = '#FFE4A3';
      ctx.fillText(state.countdownText, w / 2, h * 0.42);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    mood: number,
    moodLabel: CrowdMoodLabel,
    beatPulse: number,
    nowSec: number
  ): void {
    // Rich warm base gradient (also serves as graceful fallback if image isn't ready)
    const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, '#120D18');
    baseGrad.addColorStop(0.38, '#231722');
    baseGrad.addColorStop(0.65, '#1D1419');
    baseGrad.addColorStop(1, '#0C0910');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    if (this.backdropLoaded && this.backdropImg) {
      // Crop inner 90% of the generated vintage poster image so zero cream border shows
      const iw = this.backdropImg.naturalWidth;
      const ih = this.backdropImg.naturalHeight;
      const sx = iw * 0.05;
      const sy = ih * 0.05;
      const sw = iw * 0.9;
      const sh = ih * 0.9;

      // Cover scaling
      const imgAspect = sw / sh;
      const canAspect = w / h;
      let dw = w;
      let dh = h;
      let dx = 0;
      let dy = 0;
      if (canAspect > imgAspect) {
        dw = w;
        dh = w / imgAspect;
        dy = (h - dh) * 0.35;
      } else {
        dh = h;
        dw = h * imgAspect;
        dx = (w - dw) * 0.5;
      }

      ctx.save();
      ctx.globalAlpha = 0.58 + clamp(mood / 100, 0, 1) * 0.24;
      ctx.drawImage(this.backdropImg, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();
    }

    // Dynamic venue lighting wash tied to crowd mood
    let tintColor = 'rgba(242, 169, 59, 0.08)';
    if (moodLabel === 'Ecstatic') {
      tintColor = `rgba(255, 194, 84, ${0.14 + beatPulse * 0.1})`;
    } else if (moodLabel === 'Hyped') {
      tintColor = `rgba(242, 169, 59, ${0.09 + beatPulse * 0.06})`;
    } else if (moodLabel === 'Grooving') {
      tintColor = 'rgba(65, 50, 75, 0.18)';
    } else if (moodLabel === 'Restless') {
      tintColor = 'rgba(26, 32, 48, 0.42)';
    } else {
      const flicker = 0.5 + 0.5 * Math.sin(nowSec * 9);
      tintColor = `rgba(110, 24, 34, ${0.38 + flicker * 0.12})`;
    }

    ctx.fillStyle = tintColor;
    ctx.fillRect(0, 0, w, h);

    // Subtle dark vignette at top for crisp HUD legibility
    const topVignette = ctx.createLinearGradient(0, 0, 0, h * 0.22);
    topVignette.addColorStop(0, 'rgba(12, 9, 16, 0.82)');
    topVignette.addColorStop(1, 'rgba(12, 9, 16, 0)');
    ctx.fillStyle = topVignette;
    ctx.fillRect(0, 0, w, h * 0.22);
  }

  private drawSpotlights(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    mood: number,
    state: StageRenderState,
    beatPulse: number
  ): void {
    const brightness = 0.22 + clamp(mood / 100, 0, 1) * 0.78;
    const anchorPositions = [0.22, 0.4, 0.6, 0.78];

    // Truss bar
    const trussY = h * 0.115;
    ctx.save();
    ctx.strokeStyle = 'rgba(42, 33, 46, 0.88)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.1, trussY);
    ctx.lineTo(w * 0.9, trussY);
    ctx.stroke();

    anchorPositions.forEach((nx, i) => {
      const inst = INSTRUMENTS[i];
      const topX = w * nx;
      const hitBoost = state.laneHitGlow[i] * 0.55;
      const missDim = 1 - state.laneMissShake[i] * 0.65;
      const sway = state.reducedMotion ? 0 : Math.sin(state.nowSec * (0.9 + i * 0.15) + i * 1.4) * (w * 0.035);
      const botX = w * (0.28 + i * 0.147) + sway;
      const botY = h * 0.5;
      const halfCone = w * 0.075 + beatPulse * 14 + hitBoost * 24;

      const alpha = clamp((0.08 + beatPulse * 0.06 + hitBoost * 0.18) * brightness * missDim, 0.02, 0.42);
      const grad = ctx.createLinearGradient(topX, trussY, botX, botY);
      const col = mood < 25 ? '130, 145, 170' : hexToRgb(inst.color);
      grad.addColorStop(0, `rgba(${col}, ${alpha * 1.5})`);
      grad.addColorStop(0.65, `rgba(${col}, ${alpha * 0.55})`);
      grad.addColorStop(1, `rgba(${col}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(topX - 10, trussY + 4);
      ctx.lineTo(topX + 10, trussY + 4);
      ctx.lineTo(botX + halfCone, botY);
      ctx.lineTo(botX - halfCone, botY);
      ctx.closePath();
      ctx.fill();

      // Lamp bulb housing
      ctx.fillStyle = `rgba(${col}, ${clamp(0.45 + alpha * 1.8, 0.3, 1)})`;
      ctx.beginPath();
      ctx.arc(topX, trussY + 6, 5.5 + hitBoost * 2.5, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
  }

  private drawStageDeckAndSpeakers(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    beatPulse: number,
    mood: number,
    laneHitGlow: number[]
  ): void {
    const deckY = h * 0.415;
    const deckH = h * 0.085;

    // Warm dark walnut stage floor band
    const deckGrad = ctx.createLinearGradient(0, deckY, 0, deckY + deckH);
    deckGrad.addColorStop(0, 'rgba(42, 28, 22, 0.88)');
    deckGrad.addColorStop(1, 'rgba(20, 14, 18, 0.96)');
    ctx.fillStyle = deckGrad;
    ctx.fillRect(0, deckY, w, deckH);

    // Subtle brass edge highlight on stage lip
    ctx.strokeStyle = `rgba(242, 169, 59, ${0.18 + (mood / 100) * 0.25 + beatPulse * 0.14})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, deckY);
    ctx.lineTo(w, deckY);
    ctx.stroke();

    // Left & Right speaker stacks that physically thump on kick beats!
    const thump = 1 + beatPulse * 0.06 + (laneHitGlow[0] + laneHitGlow[1]) * 0.025;
    const drawStack = (cx: number) => {
      const sw = clamp(w * 0.065, 42, 78);
      const sh = clamp(h * 0.19, 96, 152);
      ctx.save();
      ctx.translate(cx, deckY + 12);
      ctx.scale(thump, thump);
      ctx.fillStyle = '#141016';
      ctx.strokeStyle = 'rgba(242, 169, 59, 0.2)';
      ctx.lineWidth = 1.2;
      roundRect(ctx, -sw / 2, -sh, sw, sh, 6);
      ctx.fill();
      ctx.stroke();

      // Woofer cones
      [0.28, 0.68].forEach((frac) => {
        const r = sw * 0.31;
        const wy = -sh * frac;
        ctx.fillStyle = '#241E28';
        ctx.beginPath();
        ctx.arc(0, wy, r + beatPulse * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0E0B11';
        ctx.beginPath();
        ctx.arc(0, wy, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    };

    drawStack(w * 0.1);
    drawStack(w * 0.9);
  }

  private drawBandMusicians(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: StageRenderState,
    beatPulse: number
  ): void {
    const stageY = h * 0.43;
    const s = clamp(Math.min(w / 1180, h / 680), 0.56, 1.08);
    const positions = [w * 0.26, w * 0.415, w * 0.585, w * 0.74];

    const grooveFactor = clamp(0.25 + (state.displayMood / 100) * 0.85, 0.2, 1.15);

    positions.forEach((px, i) => {
      const inst = INSTRUMENTS[i];
      const hitGlow = state.laneHitGlow[i];
      const miss = state.laneMissShake[i];
      const bounce = state.reducedMotion
        ? 0
        : Math.abs(Math.sin(state.beatFloat * Math.PI + i * 0.45)) * 7 * grooveFactor + hitGlow * 12;
      const slump = miss * 12;
      const tilt = state.reducedMotion
        ? 0
        : Math.sin(state.beatFloat * Math.PI * 0.5 + i * 1.1) * 0.06 * grooveFactor + (miss > 0 ? 0.08 * miss : 0);

      ctx.save();
      ctx.translate(px, stageY + slump);
      ctx.scale(s, s);

      // Floor spotlight pool beneath musician
      const poolGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 56 + hitGlow * 18);
      const rgb = hexToRgb(inst.color);
      poolGrad.addColorStop(0, `rgba(${rgb}, ${0.22 + hitGlow * 0.42})`);
      poolGrad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = poolGrad;
      ctx.beginPath();
      ctx.ellipse(0, 2, 56 + hitGlow * 18, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Musician body group
      ctx.translate(0, -bounce);
      ctx.rotate(tilt);

      const silhouette = '#15101A';
      const rim = miss > 0.25 ? 'rgba(130, 120, 130, 0.35)' : `rgba(${rgb}, ${0.55 + hitGlow * 0.45})`;

      // Soft rim glow halo when playing accurately
      if (hitGlow > 0.08) {
        ctx.shadowColor = inst.color;
        ctx.shadowBlur = 16 * hitGlow;
      }

      if (i === 0) {
        // Drummer + Drum Kit
        // Bass drum center
        ctx.fillStyle = '#241B24';
        ctx.strokeStyle = rim;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, -24, 24 + beatPulse * 3 + hitGlow * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Drumhead inner emblem
        ctx.fillStyle = `rgba(${rgb}, ${0.3 + hitGlow * 0.5})`;
        ctx.beginPath();
        ctx.arc(0, -24, 9, 0, Math.PI * 2);
        ctx.fill();

        // Cymbals
        const cymbalTilt = Math.sin(state.nowSec * 14) * hitGlow * 0.14;
        [-38, 36].forEach((cx, ci) => {
          ctx.save();
          ctx.translate(cx, -58 + ci * 4);
          ctx.rotate(ci === 0 ? -0.15 + cymbalTilt : 0.16 - cymbalTilt);
          ctx.strokeStyle = '#6A5B50';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, 56 - ci * 4);
          ctx.stroke();
          ctx.fillStyle = hitGlow > 0.2 ? '#FFD17D' : '#C79B50';
          ctx.beginPath();
          ctx.ellipse(0, 0, 18, 4.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });

        // Drummer torso & head behind kit
        ctx.fillStyle = silhouette;
        ctx.strokeStyle = rim;
        ctx.lineWidth = 1.6;
        roundRect(ctx, -14, -76, 28, 34, 8);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -90, 11.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Drumsticks swinging on hit
        const stickAngle = -0.65 + hitGlow * 1.15;
        ctx.strokeStyle = '#F7EFE2';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-14, -62);
        ctx.lineTo(-14 - Math.cos(stickAngle) * 24, -62 - Math.sin(stickAngle) * 24);
        ctx.moveTo(14, -62);
        ctx.lineTo(14 + Math.cos(stickAngle - 0.15) * 24, -62 - Math.sin(stickAngle - 0.15) * 24);
        ctx.stroke();
      } else if (i === 1) {
        // Bassist
        // Legs
        ctx.fillStyle = silhouette;
        ctx.strokeStyle = rim;
        ctx.lineWidth = 1.6;
        roundRect(ctx, -14, -40, 11, 40, 4);
        ctx.fill();
        roundRect(ctx, 3, -40, 11, 40, 4);
        ctx.fill();
        // Torso
        roundRect(ctx, -16, -78, 32, 42, 9);
        ctx.fill();
        ctx.stroke();
        // Head
        ctx.beginPath();
        ctx.arc(0, -93, 11.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Electric Bass angled across chest
        ctx.save();
        ctx.translate(-2, -55);
        ctx.rotate(-0.42 - hitGlow * 0.14);
        ctx.fillStyle = inst.color;
        ctx.beginPath();
        ctx.ellipse(-6, 0, 16, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F7EFE2';
        ctx.fillRect(6, -2.5, 42, 5);
        ctx.restore();
      } else if (i === 2) {
        // Keyboardist
        // Stand
        ctx.strokeStyle = '#6A6270';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(26, -38);
        ctx.moveTo(26, 0);
        ctx.lineTo(-26, -38);
        ctx.stroke();
        // Player behind keys
        ctx.fillStyle = silhouette;
        ctx.strokeStyle = rim;
        ctx.lineWidth = 1.6;
        roundRect(ctx, -14, -76, 28, 38, 8);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -91, 11.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Electric Piano body
        ctx.fillStyle = '#1E1A24';
        ctx.strokeStyle = rim;
        roundRect(ctx, -38, -46, 76, 14, 4);
        ctx.fill();
        ctx.stroke();
        // Keys strip lighting up on hit
        for (let k = 0; k < 10; k++) {
          const lit = hitGlow > 0.15 && (k + Math.floor(state.nowSec * 12)) % 3 === 0;
          ctx.fillStyle = lit ? inst.color : '#F7EFE2';
          ctx.fillRect(-33 + k * 6.8, -44, 5.2, 7.5);
        }
      } else {
        // Lead Guitarist
        ctx.fillStyle = silhouette;
        ctx.strokeStyle = rim;
        ctx.lineWidth = 1.6;
        // Wide rock stance legs
        ctx.save();
        roundRect(ctx, -18, -40, 11, 40, 4);
        ctx.fill();
        roundRect(ctx, 7, -40, 11, 40, 4);
        ctx.fill();
        ctx.restore();
        // Torso
        roundRect(ctx, -16, -78, 32, 42, 9);
        ctx.fill();
        ctx.stroke();
        // Head
        ctx.beginPath();
        ctx.arc(0, -93, 11.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Guitar angled up-right heroically on hits!
        ctx.save();
        ctx.translate(2, -55);
        ctx.rotate(0.45 + hitGlow * 0.22);
        ctx.fillStyle = inst.color;
        ctx.beginPath();
        ctx.ellipse(-8, 2, 14, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F7EFE2';
        ctx.fillRect(4, -2.5, 38, 4.5);
        ctx.restore();
      }

      ctx.shadowBlur = 0;
      ctx.restore();
    });
  }

  private drawHighway(ctx: CanvasRenderingContext2D, state: StageRenderState, beatPulse: number): void {
    const geom = this.computeHighwayGeometry();
    const { topY, strikeY, botY, topLeft, topRight, botLeft, botRight } = geom;

    // 1. Dark translucent walnut-velvet runway trapezoid
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(topLeft, topY);
    ctx.lineTo(topRight, topY);
    ctx.lineTo(botRight, botY);
    ctx.lineTo(botLeft, botY);
    ctx.closePath();

    const deckGrad = ctx.createLinearGradient(0, topY, 0, botY);
    deckGrad.addColorStop(0, 'rgba(18, 14, 22, 0.35)');
    deckGrad.addColorStop(0.22, 'rgba(18, 14, 22, 0.84)');
    deckGrad.addColorStop(1, 'rgba(16, 11, 18, 0.94)');
    ctx.fillStyle = deckGrad;
    ctx.fill();

    // Brass outer rail borders
    ctx.strokeStyle = state.isFever
      ? `rgba(255, 210, 105, ${0.55 + beatPulse * 0.35})`
      : 'rgba(242, 169, 59, 0.32)';
    ctx.lineWidth = state.isFever ? 2.6 : 1.8;
    ctx.stroke();

    // Clip to highway interior for beat lines & lane highlights
    ctx.clip();

    // Lane flash / hit glow strips
    for (let lane = 0; lane < 4; lane++) {
      const f = Math.max(state.laneFlash[lane] * 0.25, state.laneHitGlow[lane] * 0.38);
      if (f > 0.01) {
        const inst = INSTRUMENTS[lane];
        const lx0 = lerp(topLeft, topRight, lane / 4);
        const lx1 = lerp(topLeft, topRight, (lane + 1) / 4);
        const bx0 = lerp(botLeft, botRight, lane / 4);
        const bx1 = lerp(botLeft, botRight, (lane + 1) / 4);
        const lg = ctx.createLinearGradient(0, topY, 0, botY);
        const rgb = hexToRgb(inst.color);
        lg.addColorStop(0, `rgba(${rgb}, 0)`);
        lg.addColorStop(0.55, `rgba(${rgb}, ${f * 0.45})`);
        lg.addColorStop(1, `rgba(${rgb}, ${f})`);
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(lx0, topY);
        ctx.lineTo(lx1, topY);
        ctx.lineTo(bx1, botY);
        ctx.lineTo(bx0, botY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Internal lane divider lines
    ctx.strokeStyle = 'rgba(247, 239, 226, 0.14)';
    ctx.lineWidth = 1;
    for (let l = 1; l < 4; l++) {
      const t = l / 4;
      ctx.beginPath();
      ctx.moveTo(lerp(topLeft, topRight, t), topY);
      ctx.lineTo(lerp(botLeft, botRight, t), botY);
      ctx.stroke();
    }

    // Perspective projection helper:
    // timeDiff = note.time - songTime (0 at strike line, >0 approaching from horizon)
    const lookAhead = 1.65; // seconds visible on highway
    const project = (timeDiff: number) => {
      const linearP = 1 - timeDiff / lookAhead; // 0 at horizon, 1 at strikeline
      // Gentle perspective curve so notes accelerate naturally toward player
      const persp = Math.pow(clamp(linearP, 0, 1.15), 1.68);
      const y = lerp(topY, strikeY, persp);
      const left = lerp(topLeft, botLeft, persp);
      const right = lerp(topRight, botRight, persp);
      const scale = lerp(0.42, 1.0, persp);
      return { y, left, right, width: right - left, scale, persp };
    };

    // Scrolling beat & measure lines synced to audio clock
    const secPerBeat = 60 / state.song.bpm;
    const firstBeat = Math.max(0, Math.floor(state.songTime / secPerBeat) - 1);
    const lastBeat = Math.ceil((state.songTime + lookAhead) / secPerBeat);
    for (let b = firstBeat; b <= lastBeat; b++) {
      const diff = b * secPerBeat - state.songTime;
      if (diff > lookAhead || diff < -0.14) continue;
      const p = project(diff);
      const isBar = b % 4 === 0;
      ctx.strokeStyle = isBar ? 'rgba(247, 239, 226, 0.28)' : 'rgba(247, 239, 226, 0.08)';
      ctx.lineWidth = isBar ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(p.left, p.y);
      ctx.lineTo(p.right, p.y);
      ctx.stroke();
    }

    ctx.restore();

    // 2. Strike line hit receptors (outside clip so bounce/glow pops cleanly)
    // Matches project(0) exactly (persp = 1 -> y = strikeY, left = botLeft, right = botRight)
    const receptorY = strikeY;
    ctx.strokeStyle = 'rgba(247, 239, 226, 0.48)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(botLeft, receptorY);
    ctx.lineTo(botRight, receptorY);
    ctx.stroke();

    const strikeLeft = botLeft;
    const strikeRight = botRight;

    for (let lane = 0; lane < 4; lane++) {
      const inst = INSTRUMENTS[lane];
      const cx = lerp(strikeLeft, strikeRight, (lane + 0.5) / 4);
      const laneW = (strikeRight - strikeLeft) / 4;
      const press = state.laneFlash[lane];
      const hit = state.laneHitGlow[lane];
      const rw = laneW * 0.68 * (1 + press * 0.08 + hit * 0.14);
      const rh = 20 * (1 + press * 0.1 + hit * 0.18);

      ctx.save();
      ctx.fillStyle = hit > 0.15 ? inst.color : press > 0.15 ? `rgba(${hexToRgb(inst.color)}, 0.45)` : 'rgba(18, 14, 22, 0.78)';
      ctx.strokeStyle = press > 0.1 || hit > 0.1 ? '#FFF4DE' : inst.color;
      ctx.lineWidth = press > 0.1 || hit > 0.1 ? 3 : 2;
      if (hit > 0.1) {
        ctx.shadowColor = inst.color;
        ctx.shadowBlur = 18 * hit;
      }
      ctx.beginPath();
      ctx.ellipse(cx, receptorY, rw / 2, rh / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();
    }

    // 3. Approaching note gems
    for (let i = state.notes.length - 1; i >= 0; i--) {
      const note = state.notes[i];
      if (state.judgedNoteIds.has(note.id)) continue;
      const diff = note.time - state.songTime;
      if (diff > lookAhead || diff < -0.18) continue;

      const p = project(diff);
      const laneFrac = (note.lane + 0.5) / 4;
      const nx = lerp(p.left, p.right, laneFrac);
      const laneW = p.width / 4;
      const inst = INSTRUMENTS[note.lane];
      const nw = laneW * 0.66;
      const nh = Math.max(9, 20 * p.scale);

      ctx.save();
      // Subtle glow
      const glowAlpha = clamp(p.persp * 0.65, 0.1, 0.65);
      ctx.shadowColor = inst.color;
      ctx.shadowBlur = 10 * p.scale;

      // Dark rim base for depth
      ctx.fillStyle = '#140F17';
      ctx.beginPath();
      ctx.ellipse(nx, p.y + 3 * p.scale, nw / 2, nh / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main luminous note cap
      ctx.fillStyle = inst.color;
      ctx.beginPath();
      ctx.ellipse(nx, p.y, nw / 2, nh / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Warm highlight specular top crescent
      ctx.shadowBlur = 0;
      ctx.strokeStyle = `rgba(255, 248, 232, ${0.5 + glowAlpha * 0.45})`;
      ctx.lineWidth = Math.max(1.2, 2.2 * p.scale);
      ctx.stroke();

      // Distinct geometric instrument emblem inside note (color-blind friendly!)
      ctx.fillStyle = '#140F17';
      this.drawInstrumentGlyph(ctx, note.lane, nx, p.y, nh * 0.34);

      ctx.restore();
    }
  }

  private drawInstrumentGlyph(ctx: CanvasRenderingContext2D, lane: number, x: number, y: number, r: number): void {
    if (r < 2.2) return;
    ctx.beginPath();
    if (lane === 0) {
      // Drums: solid dot ring
      ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
    } else if (lane === 1) {
      // Bass: crisp downward chevron / triangle
      ctx.moveTo(x - r, y - r * 0.55);
      ctx.lineTo(x + r, y - r * 0.55);
      ctx.lineTo(x, y + r * 0.8);
      ctx.closePath();
      ctx.fill();
    } else if (lane === 2) {
      // Keys: 3 crisp piano bars
      const bw = Math.max(1.6, r * 0.52);
      ctx.fillRect(x - r * 1.15, y - r * 0.65, bw, r * 1.3);
      ctx.fillRect(x - bw / 2, y - r * 0.65, bw, r * 1.3);
      ctx.fillRect(x + r * 1.15 - bw, y - r * 0.65, bw, r * 1.3);
    } else {
      // Guitar: diamond pick shape
      ctx.moveTo(x, y - r * 0.95);
      ctx.lineTo(x + r * 1.05, y);
      ctx.lineTo(x, y + r * 0.95);
      ctx.lineTo(x - r * 1.05, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  private updateAndDrawMoodGlyphs(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    mood: number,
    moodLabel: CrowdMoodLabel,
    nowSec: number,
    reducedMotion: boolean
  ): void {
    if (reducedMotion) return;

    const spawnInterval =
      moodLabel === 'Ecstatic' ? 0.24 : moodLabel === 'Hyped' ? 0.55 : moodLabel === 'Restless' ? 0.85 : moodLabel === 'Fading' ? 0.45 : 2.5;

    if (nowSec - this.lastGlyphSpawn > spawnInterval && moodLabel !== 'Grooving') {
      this.lastGlyphSpawn = nowSec;
      const nx = 0.08 + Math.random() * 0.84;
      if (moodLabel === 'Ecstatic' || moodLabel === 'Hyped') {
        const syms = moodLabel === 'Ecstatic' ? ['♪', '♫', '♥', '★'] : ['♪', '♫'];
        this.moodGlyphs.push({
          nx,
          yOffset: 0,
          vy: 28 + Math.random() * 24,
          symbol: syms[Math.floor(Math.random() * syms.length)],
          color: moodLabel === 'Ecstatic' ? '#FFD77A' : '#F2A93B',
          life: 0,
          maxLife: 1.65,
          swayPhase: Math.random() * Math.PI * 2,
        });
      } else if (moodLabel === 'Restless') {
        this.moodGlyphs.push({
          nx,
          yOffset: 0,
          vy: 16 + Math.random() * 10,
          symbol: '?',
          color: '#94A3B8',
          life: 0,
          maxLife: 1.4,
          swayPhase: Math.random() * Math.PI * 2,
        });
      } else if (moodLabel === 'Fading') {
        this.moodGlyphs.push({
          nx,
          yOffset: 0,
          vy: 20 + Math.random() * 14,
          symbol: Math.random() < 0.5 ? '!' : '×',
          color: '#E85D4A',
          life: 0,
          maxLife: 1.25,
          swayPhase: Math.random() * Math.PI * 2,
        });
      }
    }

    const baseY = h * 0.84;
    for (let i = this.moodGlyphs.length - 1; i >= 0; i--) {
      const g = this.moodGlyphs[i];
      g.life += 0.016;
      g.yOffset += g.vy * 0.016;
      if (g.life >= g.maxLife) {
        this.moodGlyphs.splice(i, 1);
        continue;
      }
      const p = g.life / g.maxLife;
      const alpha = Math.sin(p * Math.PI) * (mood >= 64 ? 0.85 : 0.72);
      const x = g.nx * w + Math.sin(nowSec * 3.5 + g.swayPhase) * 10;
      const y = baseY - g.yOffset;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = g.color;
      ctx.fillText(g.symbol, x, y);
      ctx.restore();
    }
  }

  private drawCrowd(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    mood: number,
    moodLabel: CrowdMoodLabel,
    beatFloat: number,
    beatPulse: number,
    nowSec: number,
    reducedMotion: boolean
  ): void {
    // Barricade accent line reflecting crowd mood
    const barY = h * 0.825;
    let barColor = 'rgba(242, 169, 59, 0.35)';
    if (moodLabel === 'Ecstatic') barColor = `rgba(255, 218, 120, ${0.65 + beatPulse * 0.3})`;
    else if (moodLabel === 'Hyped') barColor = `rgba(242, 169, 59, ${0.45 + beatPulse * 0.25})`;
    else if (moodLabel === 'Restless') barColor = 'rgba(100, 116, 139, 0.35)';
    else if (moodLabel === 'Fading') {
      barColor = `rgba(232, 93, 74, ${0.4 + 0.4 * Math.sin(nowSec * 8)})`;
    }

    // Soft moody floor wash behind crowd heads
    const floorWash = ctx.createLinearGradient(0, barY - 12, 0, h);
    floorWash.addColorStop(0, 'rgba(12, 9, 16, 0)');
    floorWash.addColorStop(0.28, 'rgba(12, 9, 16, 0.85)');
    floorWash.addColorStop(1, '#09060C');
    ctx.fillStyle = floorWash;
    ctx.fillRect(0, barY - 12, w, h - barY + 12);

    ctx.strokeStyle = barColor;
    ctx.lineWidth = moodLabel === 'Ecstatic' || moodLabel === 'Fading' ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, barY);
    ctx.lineTo(w, barY);
    ctx.stroke();

    // Crowd fade fraction when leaving (Fading mood)
    const activeThreshold = moodLabel === 'Fading' ? clamp(mood / 24, 0.22, 1) : 1;

    // Draw 3 rows of silhouettes back-to-front
    for (const m of this.crowd) {
      // Smoothly step back & dim some fans when crowd is fading
      const leaving = m.leaveOrder > activeThreshold;
      const dropBack = leaving ? 26 : 0;
      const rowBaseY = h * (0.885 + m.row * 0.048) + dropBack;

      let bounceY = 0;
      let swayX = 0;
      let armsMode: 'up_wave' | 'clap' | 'one_hand' | 'none' | 'crossed' | 'away' = 'none';
      let showLight = false;

      if (!reducedMotion) {
        if (moodLabel === 'Ecstatic') {
          bounceY = Math.abs(Math.sin(beatFloat * Math.PI + m.phase * 0.15)) * (16 + m.row * 5);
          swayX = Math.sin(beatFloat * Math.PI * 0.5 + m.phase) * 5;
          armsMode = 'up_wave';
          showLight = m.hasLight;
        } else if (moodLabel === 'Hyped') {
          bounceY = Math.abs(Math.sin(beatFloat * Math.PI + m.phase * 0.25)) * (9 + m.row * 3);
          swayX = Math.sin(beatFloat * Math.PI * 0.5 + m.phase) * 4;
          armsMode = m.hairType % 2 === 0 ? 'clap' : 'one_hand';
          showLight = m.hasLight && m.row === 0;
        } else if (moodLabel === 'Grooving') {
          bounceY = Math.abs(Math.sin(beatFloat * Math.PI + m.phase)) * 4;
          swayX = Math.sin(nowSec * 2.2 + m.phase) * 4;
          armsMode = m.hairType === 0 ? 'one_hand' : 'none';
        } else if (moodLabel === 'Restless') {
          bounceY = -2;
          swayX = Math.sin(nowSec * 0.9 + m.phase) * 2;
          armsMode = 'crossed';
        } else {
          // Fading
          bounceY = -4 - (leaving ? 8 : 0);
          swayX = Math.sin(nowSec * 3.8 + m.phase) * 3.5; // shaking head!
          armsMode = 'away';
        }
      }

      const cx = m.nx * w + swayX;
      const headY = rowBaseY - m.headRadius * 1.9 * m.scale - bounceY;
      const r = m.headRadius * m.scale;
      const sw = m.shoulderW * m.scale;

      ctx.save();
      ctx.globalAlpha = leaving ? 0.42 : 1;

      // Subtle rim color behind shoulders so crowd pops cleanly against stage floor
      const rimGlow =
        moodLabel === 'Ecstatic'
          ? 'rgba(255, 206, 108, 0.35)'
          : moodLabel === 'Hyped'
          ? 'rgba(242, 169, 59, 0.22)'
          : moodLabel === 'Fading'
          ? 'rgba(232, 93, 74, 0.28)'
          : 'rgba(180, 170, 195, 0.12)';

      // Arms
      ctx.strokeStyle = m.baseColor;
      ctx.lineWidth = Math.max(4, 5.5 * m.scale);
      ctx.lineCap = 'round';
      if (armsMode === 'up_wave') {
        const wave = Math.sin(nowSec * 6.5 + m.phase) * 8;
        ctx.beginPath();
        ctx.moveTo(cx - sw * 0.42, headY + r * 1.2);
        ctx.lineTo(cx - sw * 0.56 + wave, headY - r * 1.8);
        ctx.moveTo(cx + sw * 0.42, headY + r * 1.2);
        ctx.lineTo(cx + sw * 0.56 + wave, headY - r * 1.9);
        ctx.stroke();

        // Warm golden phone light / lighter swaying overhead!
        if (showLight) {
          const lx = cx + sw * 0.56 + wave;
          const ly = headY - r * 2.05;
          const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, 14 * m.scale);
          lg.addColorStop(0, m.lightHue);
          lg.addColorStop(0.35, 'rgba(255, 212, 118, 0.45)');
          lg.addColorStop(1, 'rgba(255, 212, 118, 0)');
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.arc(lx, ly, 14 * m.scale, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (armsMode === 'clap') {
        const clapOffset = beatPulse * 6;
        ctx.beginPath();
        ctx.moveTo(cx - sw * 0.42, headY + r * 1.2);
        ctx.lineTo(cx - clapOffset, headY - r * 1.35);
        ctx.moveTo(cx + sw * 0.42, headY + r * 1.2);
        ctx.lineTo(cx + clapOffset, headY - r * 1.35);
        ctx.stroke();
      } else if (armsMode === 'one_hand') {
        const wave = Math.sin(nowSec * 3.8 + m.phase) * 5;
        ctx.beginPath();
        ctx.moveTo(cx + sw * 0.4, headY + r * 1.2);
        ctx.lineTo(cx + sw * 0.5 + wave, headY - r * 1.3);
        ctx.stroke();
        if (showLight) {
          const lx = cx + sw * 0.5 + wave;
          const ly = headY - r * 1.45;
          ctx.fillStyle = m.lightHue;
          ctx.beginPath();
          ctx.arc(lx, ly, 3.2 * m.scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Shoulders silhouette + subtle top rim
      ctx.fillStyle = m.baseColor;
      ctx.beginPath();
      ctx.ellipse(cx, headY + r * 2.55, sw * 0.62, r * 1.9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Head
      ctx.strokeStyle = rimGlow;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, headY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Subtle hair variation for lively crowd diversity
      if (m.hairType === 1) {
        ctx.fillStyle = m.baseColor;
        ctx.beginPath();
        ctx.arc(cx, headY - r * 0.4, r * 0.62, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.hairType === 2) {
        ctx.fillStyle = m.baseColor;
        ctx.beginPath();
        ctx.arc(cx - r * 0.85, headY - r * 0.1, r * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]): void {
    for (const p of particles) {
      const alpha = clamp(1 - p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.shape === 'confetti') {
        ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
      } else if (p.shape === 'spark') {
        ctx.fillRect(-p.size * 1.4, -p.size * 0.28, p.size * 2.8, p.size * 0.56);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawCallouts(ctx: CanvasRenderingContext2D, state: StageRenderState): void {
    const now = state.nowSec;
    for (const c of state.callouts) {
      const age = now - c.createdAt;
      if (age > 0.68) continue;
      const t = age / 0.68;
      const pt = this.getLaneStrikePoint(c.lane);
      const y = pt.y - 38 - t * 34;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      const scale = t < 0.12 ? 0.82 + (t / 0.12) * 0.26 : 1.0;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(pt.x, y);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(14, 10, 18, 0.82)';
      ctx.fillText(c.text, 1, 2);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      if (c.subtext) {
        ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = '#F7EFE2';
        ctx.fillText(c.subtext, 0, 17);
      }
      ctx.restore();
    }
  }

  private drawMoodTransitionBanner(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    banner: { label: string; color: string; age: number }
  ): void {
    const dur = 1.9;
    if (banner.age > dur) return;
    const t = banner.age / dur;
    const alpha = t < 0.15 ? t / 0.15 : t > 0.75 ? (1 - t) / 0.25 : 1;
    const rise = t < 0.15 ? (1 - t / 0.15) * 14 : 0;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px "Fraunces", Georgia, serif';
    const y = h * 0.31 + rise;
    ctx.fillStyle = 'rgba(14, 10, 18, 0.72)';
    ctx.fillText(banner.label, w / 2 + 1, y + 2);
    ctx.fillStyle = banner.color;
    ctx.fillText(banner.label, w / 2, y);
    ctx.restore();
  }
}

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
