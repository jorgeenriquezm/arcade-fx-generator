import {
  Filter,
  Noise,
  SAMPLE_RATE,
  clamp,
  decayCurve,
  loudness,
  midiToHz,
  peak,
  sawtooth,
  square,
  triangle,
} from './dsp.ts';
import type { CategoryId } from './categories.ts';

export const WAVES = ['square', 'triangle', 'sawtooth', 'noise'] as const;
export type Wave = (typeof WAVES)[number];

/** Rasgos sin control en pantalla: los elige cada categoría y dan el carácter al sonido. */
export interface Traits {
  /** Melodía: [semitonos sobre el tono, duración relativa] */
  notes: [number, number][];
  /** En qué punto (0–1) entra el salto */
  jumpAt: number;
  /** Por debajo de 1 el tono se mueve al principio; por encima, al final */
  slideCurve: number;
  /** Fracción de cada nota en la que sube el volumen */
  attack: number;
  /** Fracción de cada nota a todo volumen, tras el ataque */
  hold: number;
  /** Forma de la caída: 0 recta, 5 muy percusiva */
  decay: number;
  /** Ancho del pulso de la onda cuadrada */
  duty: number;
  /** Ruido mezclado con la onda (0–1) */
  noise: number;
  /** Golpe grave añadido (0–1) */
  thump: number;
  /** Suciedad digital (0–1) */
  crush: number;
  /** El ruido suena a soplo de aire en vez de a chisporroteo */
  airy: boolean;
  /** Segunda voz, a tantos semitonos; 0 = sin segunda voz */
  harmony: number;
  /** Velocidad del vibrato en Hz */
  vibratoRate: number;
  /** Volumen relativo: un paso no debe sonar como una explosión */
  gain: number;
  /** Semilla del ruido */
  seed: number;
}

/** Un efecto: la onda, los seis controles de pantalla y los rasgos ocultos. */
export interface Sfx {
  category: CategoryId;
  wave: Wave;
  /** Nota MIDI (69 = La, 440 Hz) */
  pitch: number;
  /** Semitonos que recorre el tono de principio a fin */
  slide: number;
  /** Segundos */
  duration: number;
  /** Semitonos que cambia la nota a mitad */
  jump: number;
  /** 0–1 */
  vibrato: number;
  /** 0 apagado – 1 estridente */
  brightness: number;
  traits: Traits;
}

export type SfxControl = 'pitch' | 'slide' | 'duration' | 'jump' | 'vibrato' | 'brightness';

export const RANGES: Record<SfxControl, { min: number; max: number }> = {
  pitch: { min: 28, max: 108 },
  slide: { min: -48, max: 48 },
  duration: { min: 0.03, max: 2.5 },
  jump: { min: -24, max: 24 },
  vibrato: { min: 0, max: 1 },
  brightness: { min: 0, max: 1 },
};

interface Segment {
  from: number;
  to: number;
  semitones: number;
}

function segments(notes: Traits['notes']): Segment[] {
  const total = notes.reduce((sum, [, len]) => sum + len, 0);
  let at = 0;
  return notes.map(([semitones, len], i) => {
    const from = at / total;
    at += len;
    return { from, to: i === notes.length - 1 ? 1 : at / total, semitones };
  });
}

/** Tono (nota MIDI con decimales) en el punto x (0–1) del sonido. */
function pitchAt(sfx: Sfx, seg: Segment, x: number): number {
  const { traits } = sfx;
  let midi = sfx.pitch + seg.semitones;
  if (sfx.slide !== 0) midi += sfx.slide * x ** traits.slideCurve;
  if (sfx.jump !== 0 && x >= traits.jumpAt) midi += sfx.jump;
  if (sfx.vibrato > 0) {
    const depth = 4 * sfx.vibrato ** 1.5;
    midi += depth * Math.sin(2 * Math.PI * traits.vibratoRate * x * sfx.duration);
  }
  return midi;
}

/** Recorrido del tono en `points` puntos, para dibujarlo en pantalla. */
export function pitchContour(sfx: Sfx, points: number): Float32Array {
  const segs = segments(sfx.traits.notes);
  const out = new Float32Array(points);
  let s = 0;
  for (let i = 0; i < points; i++) {
    const x = i / points;
    while (s < segs.length - 1 && x >= segs[s].to) s++;
    out[i] = pitchAt(sfx, segs[s], x);
  }
  return out;
}

const PEAK_LIMIT = 0.89;
const TARGET_LOUDNESS = 0.36;

/** Calcula el efecto completo. Mismos datos, mismas muestras: es lo que se oye y lo que se exporta. */
export function renderSfx(sfx: Sfx, sampleRate = SAMPLE_RATE): Float32Array {
  const { traits } = sfx;
  const n = Math.max(64, Math.round(sfx.duration * sampleRate));
  const out = new Float32Array(n);
  const segs = segments(traits.notes);
  const noise = new Noise(traits.seed);
  const air = new Filter();
  const minAttack = 0.0015;

  let seg = 0;
  let phase = 0;
  let phase2 = 0;
  let thumpPhase = 0;
  let held = 0;
  let holdLeft = 0;
  const holdSize = 1 + Math.round(traits.crush * 11);
  const levels = 2 ** (7 - traits.crush * 4);

  for (let i = 0; i < n; i++) {
    const x = i / n;
    while (seg < segs.length - 1 && x >= segs[seg].to) seg++;
    const s = segs[seg];
    const length = s.to - s.from;
    const u = (x - s.from) / length;

    const midi = pitchAt(sfx, s, x);
    const hz = clamp(midiToHz(midi), 20, 12000);
    const dt = hz / sampleRate;

    // --- Fuente
    let v: number;
    if (sfx.wave === 'noise') {
      if (traits.airy) {
        if ((i & 15) === 0) air.set(hz, 2, sampleRate);
        air.tick(noise.next(1));
        v = air.band;
      } else {
        v = noise.next(dt * 16);
      }
    } else {
      v = oscillator(sfx.wave, phase, dt, traits.duty);
      if (traits.harmony !== 0) {
        const dt2 = clamp(hz * 2 ** (traits.harmony / 12), 20, 12000) / sampleRate;
        v = v * 0.7 + oscillator(sfx.wave, phase2, dt2, traits.duty) * 0.4;
        phase2 += dt2;
        phase2 -= Math.floor(phase2);
      }
      if (traits.noise > 0) v = v * (1 - traits.noise * 0.6) + noise.next(dt * 16) * traits.noise;
    }
    phase += dt;
    phase -= Math.floor(phase);

    // --- Volumen
    const attack = Math.max(traits.attack, minAttack / (length * sfx.duration));
    let env: number;
    if (u < attack) {
      const a = u / attack;
      env = traits.attack > 0.05 ? a * a : a;
    } else {
      const start = Math.min(attack + traits.hold, 0.97);
      env = decayCurve((u - start) / (1 - start), traits.decay);
    }
    v *= env;

    if (traits.thump > 0) {
      const t = i / sampleRate;
      thumpPhase += (48 + 120 * Math.exp(-t / 0.035)) / sampleRate;
      v += Math.sin(2 * Math.PI * thumpPhase) * traits.thump * 1.3 * Math.exp((-t * 4.5) / Math.max(0.09, sfx.duration * 0.7));
    }

    // --- Suciedad: menos muestras y menos escalones
    if (traits.crush > 0) {
      if (holdLeft === 0) {
        held = Math.round(v * levels) / levels;
        holdLeft = holdSize;
      }
      holdLeft--;
      v = held;
    }
    out[i] = v;
  }

  applyBrightness(out, sfx.brightness, sampleRate);
  fadeEdges(out, sampleRate);
  normalize(out, traits.gain, sampleRate);
  return out;
}

export function oscillator(wave: Wave, phase: number, dt: number, duty: number): number {
  if (wave === 'triangle') return triangle(phase);
  if (wave === 'sawtooth') return sawtooth(phase, dt);
  return square(phase, dt, duty);
}

/** Hasta el 70 % abre un filtro de graves a agudos; desde ahí, además, realza los agudos. */
function applyBrightness(samples: Float32Array, brightness: number, sampleRate: number): void {
  const cutoff = 220 * 2 ** (6.5 * Math.min(1, brightness / 0.7));
  const lowpass = new Filter().set(cutoff, 0.7, sampleRate);
  const shelf = new Filter().set(2600, 0.7, sampleRate);
  const boost = Math.max(0, (brightness - 0.7) / 0.3) * 2.5;
  let dcIn = 0;
  let dcOut = 0;
  for (let i = 0; i < samples.length; i++) {
    lowpass.tick(samples[i]);
    let v = lowpass.low;
    if (boost > 0) {
      shelf.tick(v);
      v += shelf.high * boost;
    }
    // Quita la componente continua, que solo resta volumen y chasquea al cortar
    dcOut = v - dcIn + 0.9975 * dcOut;
    dcIn = v;
    samples[i] = dcOut;
  }
}

function fadeEdges(samples: Float32Array, sampleRate: number): void {
  const fadeIn = Math.min(samples.length >> 2, Math.round(sampleRate * 0.0008));
  const fadeOut = Math.min(samples.length >> 2, Math.round(sampleRate * 0.004));
  for (let i = 0; i < fadeIn; i++) samples[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) samples[samples.length - 1 - i] *= i / fadeOut;
}

function normalize(samples: Float32Array, gain: number, sampleRate: number): void {
  const top = peak(samples);
  if (top === 0) return;
  const scale = Math.min((TARGET_LOUDNESS * gain) / (loudness(samples, sampleRate) || 1), PEAK_LIMIT / top);
  for (let i = 0; i < samples.length; i++) samples[i] *= scale;
}
