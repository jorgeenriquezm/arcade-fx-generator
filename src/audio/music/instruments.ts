import { Filter, Noise, clamp, decayCurve, sawtooth, square } from '../dsp.ts';
import { oscillator } from '../sfx.ts';
import type { Voice } from './moods.ts';

export const INSTRUMENT_IDS = [
  'pulse',
  'triangle',
  'saw',
  'flute',
  'brass',
  'strings',
  'organ',
  'epiano',
  'guitar',
  'marimba',
  'bell',
  'synthbass',
] as const;
export type InstrumentId = (typeof INSTRUMENT_IDS)[number];

/** Da cada muestra de una nota, llamada en orden: `t` en segundos, `i` en muestras. */
type Sound = (t: number, i: number) => number;

export interface Instrument {
  /** Segundos que tarda en entrar y en apagarse al soltar la tecla */
  attack: number;
  release: number;
  voice: (hz: number, sampleRate: number) => Sound;
}

const TAU = 2 * Math.PI;

/** Una nota completa, con su cola. `gate` son las muestras que la tecla está pulsada. */
export function playNote(instrument: Instrument, hz: number, gate: number, sampleRate: number): Float32Array {
  const attack = Math.round(Math.min(instrument.attack * sampleRate, gate / 2));
  const release = Math.max(1, Math.round(instrument.release * sampleRate));
  const out = new Float32Array(gate + release);
  const sound = instrument.voice(hz, sampleRate);
  for (let i = 0; i < out.length; i++) {
    let v = sound(i / sampleRate, i);
    if (i < attack) v *= i / attack;
    if (i > gate) v *= decayCurve((i - gate) / release, 3);
    out[i] = v;
  }
  return out;
}

/** Vale 1 al empezar y se queda en un tercio cada `seconds`. Se llama una vez por muestra, en orden. */
function fading(seconds: number, sampleRate: number): () => number {
  const step = Math.exp(-1 / (seconds * sampleRate));
  let level = 1 / step;
  return () => (level *= step);
}

/** Un seno que se apaga solo. Son dos multiplicaciones por muestra: se pueden sumar muchos sin que cueste. */
function ringing(hz: number, level: number, seconds: number, sampleRate: number): () => number {
  if (hz > sampleRate * 0.45) return () => 0;
  const step = Math.exp(-1 / (seconds * sampleRate));
  const w = (TAU * hz) / sampleRate;
  const a = 2 * step * Math.cos(w);
  const b = step * step;
  let last = (-level * Math.sin(w)) / step;
  let before = (-level * Math.sin(2 * w)) / b;
  return () => {
    const now = a * last - b * before;
    before = last;
    return (last = now);
  };
}

/** Desviación del tono, en proporción: entra poco a poco, como la de un músico. */
function vibrato(t: number, semitones: number, rate: number, delay: number): number {
  if (t < delay) return 1;
  const depth = semitones * Math.min(1, (t - delay) / 0.25);
  return 2 ** ((depth * Math.sin(TAU * rate * (t - delay))) / 12);
}

/** Las voces de 8 bits: una onda, un filtro fijo y un golpe inicial. */
export const chip = (v: Voice): Instrument => ({
  attack: 0.003,
  release: v.release,
  voice: (hz, sampleRate) => {
    const filter = new Filter().set(v.cutoff, 0.7, sampleRate);
    const spread = 2 ** (v.detune / 12);
    const fallStep = Math.exp(-1 / (0.07 * sampleRate));
    let fall = 1 - v.sustain;
    let dt = hz / sampleRate;
    let phase = 0;
    let phase2 = 0;
    return (t, i) => {
      // Basta con mover el vibrato cada 32 muestras
      if (v.vibrato > 0 && (i & 31) === 0) dt = (hz * vibrato(t, v.vibrato, 5.6, 0.16)) / sampleRate;
      let s = oscillator(v.wave, phase, dt, v.duty);
      phase += dt;
      if (phase >= 1) phase -= 1;
      if (v.detune > 0) {
        const dt2 = dt * spread;
        s = (s + oscillator(v.wave, phase2, dt2, v.duty)) * 0.62;
        phase2 += dt2;
        if (phase2 >= 1) phase2 -= 1;
      }
      filter.tick(s);
      fall *= fallStep;
      return filter.low * (v.sustain + fall);
    };
  },
});

const CHIP: Voice = { wave: 'square', duty: 0.25, cutoff: 9000, sustain: 0.6, release: 0.05, vibrato: 0.12, detune: 0, gain: 1 };

/**
 * Varias sierras casi afinadas: suena a grupo. Las que van más despacio salen con ventaja, para que
 * todas coincidan al poco de empezar; si salieran al revés se anularían y la nota entraría floja.
 */
function ensemble(hz: number, sampleRate: number, cents: readonly number[]): (bend: number) => number {
  // En los agudos la misma desafinación tiembla demasiado deprisa
  const width = Math.min(1, Math.sqrt(300 / hz));
  const players = cents.map((c) => ({ dt: (hz * 2 ** ((c * width) / 1200)) / sampleRate, phase: (1 - c / 60) % 1 }));
  return (bend) => {
    let sum = 0;
    for (const p of players) {
      const dt = p.dt * bend;
      sum += sawtooth(p.phase, dt);
      p.phase += dt;
      if (p.phase >= 1) p.phase -= 1;
    }
    return sum / Math.sqrt(players.length);
  };
}

export const INSTRUMENTS: Record<InstrumentId, Instrument & { label: string }> = {
  pulse: { label: 'Pulso', ...chip(CHIP) },
  triangle: { label: 'Triangular', ...chip({ ...CHIP, wave: 'triangle', cutoff: 6000, sustain: 0.8, release: 0.07 }) },
  saw: { label: 'Sierra', ...chip({ ...CHIP, wave: 'sawtooth', cutoff: 6500, sustain: 0.7, release: 0.07, detune: 0.1 }) },

  // Casi un seno, con soplo: mucho al atacar y un hilo mientras suena
  flute: {
    label: 'Flauta',
    attack: 0.045,
    release: 0.08,
    voice: (hz, sampleRate) => {
      const air = new Noise(5);
      const breath = new Filter().set(hz * 1.5, 1.2, sampleRate);
      const puff = fading(0.03, sampleRate);
      let dt = hz / sampleRate;
      let phase = 0;
      return (t, i) => {
        if ((i & 31) === 0) dt = (hz * vibrato(t, 0.16, 5, 0.2)) / sampleRate;
        phase += dt;
        if (phase >= 1) phase -= 1;
        breath.tick(air.next(1));
        const w = TAU * phase;
        return Math.sin(w) + 0.24 * Math.sin(2 * w) + 0.09 * Math.sin(3 * w) + breath.band * (0.07 + 0.5 * puff());
      };
    },
  },

  // El filtro se abre al atacar: ese es el «bua» de los metales
  brass: {
    label: 'Metales',
    attack: 0.025,
    release: 0.08,
    voice: (hz, sampleRate) => {
      const filter = new Filter();
      const section = ensemble(hz, sampleRate, [-4, 4]);
      let bend = 1;
      return (t, i) => {
        if ((i & 15) === 0) {
          const open = t < 0.05 ? t / 0.05 : 0.6 + 0.4 * Math.exp((0.05 - t) / 0.2);
          filter.set(Math.min(hz * (1.5 + 6 * open), 11000), 0.9, sampleRate);
          bend = 2 ** ((-0.4 * Math.exp(-t / 0.022)) / 12) * vibrato(t, 0.12, 5.4, 0.25);
        }
        filter.tick(section(bend));
        return filter.low;
      };
    },
  },

  strings: {
    label: 'Cuerdas',
    attack: 0.09,
    release: 0.28,
    voice: (hz, sampleRate) => {
      const filter = new Filter().set(Math.min(900 + hz * 3, 7000), 0.6, sampleRate);
      const section = ensemble(hz, sampleRate, [-9, 0, 8]);
      let bend = 1;
      return (t, i) => {
        if ((i & 31) === 0) bend = vibrato(t, 0.09, 5.2, 0.15);
        filter.tick(section(bend));
        return filter.low;
      };
    },
  },

  // Tubos de distinto largo a la vez, con el temblor del altavoz giratorio
  organ: {
    label: 'Órgano',
    attack: 0.006,
    release: 0.05,
    voice: (hz, sampleRate) => {
      // Una vuelta de la tabla son dos de la nota, porque el tubo más grave suena una octava por debajo
      const table = new Float32Array(2049);
      for (const [cycles, level] of [[1, 0.4], [2, 1], [3, 0.3], [4, 0.6], [6, 0.3], [8, 0.35]]) {
        const pitch = (hz * cycles) / 2;
        if (pitch < 40 || pitch > sampleRate * 0.45) continue;
        for (let i = 0; i <= 2048; i++) table[i] += level * Math.sin((TAU * cycles * i) / 2048);
      }
      let step = 0;
      let level = 1;
      let at = 0;
      return (t, i) => {
        if ((i & 31) === 0) {
          const turn = TAU * 6.3 * t;
          step = ((1024 * hz) / sampleRate) * (1 + 0.0028 * Math.cos(turn));
          level = 1 + 0.07 * Math.sin(turn + 1);
        }
        const n = Math.floor(at);
        const v = table[n] + (table[n + 1] - table[n]) * (at - n);
        at += step;
        if (at >= 2048) at -= 2048;
        return v * level;
      };
    },
  },

  // Un seno que modula a otro: brillante al golpear y redondo después
  epiano: {
    label: 'Piano eléctrico',
    attack: 0.002,
    release: 0.12,
    voice: (hz, sampleRate) => {
      const body = fading(clamp(1.6 * (220 / hz) ** 0.4, 0.5, 2.6), sampleRate);
      const round = ringing(hz, 0.3, Infinity, sampleRate);
      const bright = ringing(hz, 1.2, 0.3, sampleRate);
      const tine = ringing(hz * 14, 0.16, 0.05, sampleRate);
      const w = (TAU * hz) / sampleRate;
      return (_, i) => Math.sin(w * i + round() + bright()) * body() + tine();
    },
  },

  // Cuerda pulsada de Karplus-Strong: un chasquido que da vueltas y se va apagando
  guitar: {
    label: 'Guitarra',
    attack: 0.001,
    release: 0.12,
    voice: (hz, sampleRate) => {
      const period = sampleRate / hz;
      // Las notas agudas pierden el brillo enseguida: se frenan menos en cada vuelta
      const damp = clamp(0.5 * (165 / hz) ** 0.45, 0.12, 0.5);
      const keep = 10 ** (-3 / (hz * clamp(3.2 * (110 / hz) ** 0.35, 1, 3.5)));
      const size = Math.max(2, Math.floor(period - damp - 0.1));
      // Lo que falta hasta el periodo exacto (menos de una muestra) lo pone un filtro que solo retrasa
      const rest = period - damp - size;
      const tune = (1 - rest) / (1 + rest);
      const line = pluck(size, Math.round(hz));
      let last = 0;
      let inBefore = 0;
      let outBefore = 0;
      return (_, i) => {
        const at = i % size;
        const now = line[at];
        const soft = (now * (1 - damp) + last * damp) * keep;
        last = now;
        outBefore = tune * soft + inBefore - tune * outBefore;
        inBefore = soft;
        line[at] = outBefore;
        return now;
      };
    },
  },

  // Una tabla de madera: la nota y dos parciales muy agudos que se apagan enseguida
  marimba: {
    label: 'Marimba',
    attack: 0.0015,
    release: 0.22,
    voice: (hz, sampleRate) => {
      const seconds = clamp(0.34 * (262 / hz) ** 0.5, 0.1, 0.6);
      const note = ringing(hz, 1, seconds, sampleRate);
      const wood = ringing(hz * 3.93, 0.32, seconds * 0.3, sampleRate);
      const knock = ringing(hz * 9.8, 0.14, seconds * 0.1, sampleRate);
      return () => note() + wood() + knock();
    },
  },

  // Los parciales no encajan con la nota: de ahí el tono metálico
  bell: {
    label: 'Campana',
    attack: 0.001,
    release: 0.7,
    voice: (hz, sampleRate) => {
      const body = fading(0.9, sampleRate);
      const metal = ringing(hz * 3.5, 1.9 * clamp((sampleRate * 0.45) / (hz * 11), 0, 1), 0.4, sampleRate);
      const octave = ringing(hz * 2.003, 0.3, 0.35, sampleRate);
      const w = (TAU * hz) / sampleRate;
      return (_, i) => Math.sin(w * i + metal()) * body() + octave();
    },
  },

  synthbass: {
    label: 'Bajo sintetizado',
    attack: 0.003,
    release: 0.04,
    voice: (hz, sampleRate) => {
      const filter = new Filter();
      const dt = hz / sampleRate;
      let phase = 0;
      return (t, i) => {
        if ((i & 15) === 0) filter.set(hz * 2.5 + Math.min(hz * 18, 5000) * Math.exp(-t / 0.09), 1.7, sampleRate);
        filter.tick(sawtooth(phase, dt) * 0.6 + square(phase, dt, 0.5) * 0.4);
        phase += dt;
        if (phase >= 1) phase -= 1;
        return filter.low * (0.7 + 0.3 * Math.exp(-t / 0.12));
      };
    },
  },
};

/** Lo que hay en la cuerda al soltarla: ruido suavizado, sin componente continua y siempre igual de fuerte. */
function pluck(size: number, seed: number): Float32Array {
  const noise = new Noise(seed);
  const raw = new Float32Array(size);
  let soft = 0;
  // Se recorre dos veces para que el principio y el final casen
  for (let i = 0; i < size * 2; i++) {
    soft += (noise.next(1) - soft) * 0.45;
    raw[i % size] = soft;
  }
  // Pulsar cerca del puente quita unos armónicos y realza otros
  const from = Math.max(1, Math.round(size * 0.18));
  const line = raw.map((v, i) => v - raw[(i + size - from) % size]);
  const mean = line.reduce((sum, v) => sum + v, 0) / size;
  const level = Math.sqrt(line.reduce((sum, v) => sum + (v - mean) ** 2, 0) / size) || 1;
  return line.map((v) => (v - mean) / level);
}
