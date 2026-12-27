import type { Wave } from '../sfx.ts';

export const MOOD_IDS = ['happy', 'epic', 'tense', 'mystery', 'sad'] as const;
export type MoodId = (typeof MOOD_IDS)[number];

/** Instrumento de una pista */
export interface Voice {
  wave: Exclude<Wave, 'noise'>;
  duty: number;
  /** Corte del filtro en Hz: menos es más suave */
  cutoff: number;
  /** Volumen que mantiene la nota tras el golpe inicial (0–1) */
  sustain: number;
  /** Segundos que tarda en apagarse al soltarla */
  release: number;
  /** Semitonos */
  vibrato: number;
  /** Segundo oscilador desafinado (en semitonos) que ensancha el sonido; 0 = sin él */
  detune: number;
  gain: number;
}

export interface Mood {
  label: string;
  /** Valores que mejor le van; el usuario puede moverlos después */
  bpm: number;
  energy: number;
  /** Siete notas, en semitonos desde la tónica */
  scale: readonly number[];
  /** Ruedas de cuatro acordes, como grados de la escala (0 = tónica) */
  progressions: readonly (readonly number[])[];
  melody: {
    /** Fila alrededor de la que se mueve */
    register: number;
    /** Probabilidad de saltar en vez de ir a la nota de al lado */
    leap: number;
    /** Probabilidad de repetir nota */
    repeat: number;
    /** Tendencia a subir (>0.5) o bajar (<0.5) */
    rise: number;
    /** Cuánto ocupa cada nota de su hueco: 1 ligado, 0.5 picado */
    legato: number;
  };
  voices: { lead: Voice; harmony: Voice; bass: Voice };
  /** Eco de la melodía y el acompañamiento */
  echo: { steps: number; gain: number };
}

const MINOR = [0, 2, 3, 5, 7, 8, 10] as const;

export const MOODS: Record<MoodId, Mood> = {
  happy: {
    label: 'Alegre',
    bpm: 132,
    energy: 0.55,
    scale: [0, 2, 4, 5, 7, 9, 11],
    progressions: [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 4, 0], [0, 3, 0, 4], [0, 2, 3, 4], [3, 4, 0, 5]],
    melody: { register: 7, leap: 0.3, repeat: 0.1, rise: 0.55, legato: 0.65 },
    voices: {
      lead: { wave: 'square', duty: 0.25, cutoff: 9000, sustain: 0.55, release: 0.05, vibrato: 0.12, detune: 0, gain: 0.27 },
      harmony: { wave: 'square', duty: 0.5, cutoff: 3200, sustain: 0.35, release: 0.04, vibrato: 0, detune: 0, gain: 0.15 },
      bass: { wave: 'triangle', duty: 0.5, cutoff: 5000, sustain: 0.85, release: 0.03, vibrato: 0, detune: 0, gain: 0.38 },
    },
    echo: { steps: 3, gain: 0.18 },
  },
  epic: {
    label: 'Épico',
    bpm: 144,
    energy: 0.7,
    scale: MINOR,
    progressions: [[0, 5, 2, 6], [0, 6, 5, 6], [0, 5, 6, 0], [0, 3, 5, 6], [5, 6, 0, 0]],
    melody: { register: 7, leap: 0.28, repeat: 0.18, rise: 0.6, legato: 0.85 },
    voices: {
      lead: { wave: 'sawtooth', duty: 0.5, cutoff: 6500, sustain: 0.7, release: 0.07, vibrato: 0.18, detune: 0.1, gain: 0.34 },
      harmony: { wave: 'square', duty: 0.25, cutoff: 3600, sustain: 0.45, release: 0.04, vibrato: 0, detune: 0, gain: 0.16 },
      bass: { wave: 'square', duty: 0.5, cutoff: 1100, sustain: 0.75, release: 0.03, vibrato: 0, detune: 0, gain: 0.23 },
    },
    echo: { steps: 3, gain: 0.2 },
  },
  tense: {
    label: 'Tenso',
    bpm: 156,
    energy: 0.75,
    // Frigio: la segunda nota queda a medio tono de la tónica y no deja descansar
    scale: [0, 1, 3, 5, 7, 8, 10],
    progressions: [[0, 0, 1, 0], [0, 1, 0, 6], [0, 5, 1, 0], [0, 0, 5, 1]],
    melody: { register: 7, leap: 0.12, repeat: 0.32, rise: 0.5, legato: 0.55 },
    voices: {
      lead: { wave: 'square', duty: 0.125, cutoff: 8000, sustain: 0.5, release: 0.03, vibrato: 0, detune: 0, gain: 0.31 },
      harmony: { wave: 'sawtooth', duty: 0.5, cutoff: 2400, sustain: 0.35, release: 0.03, vibrato: 0, detune: 0, gain: 0.21 },
      bass: { wave: 'sawtooth', duty: 0.5, cutoff: 850, sustain: 0.65, release: 0.02, vibrato: 0, detune: 0, gain: 0.37 },
    },
    echo: { steps: 2, gain: 0.12 },
  },
  mystery: {
    label: 'Misterioso',
    bpm: 100,
    energy: 0.35,
    // Menor armónica: el salto entre la sexta y la séptima da el aire exótico
    scale: [0, 2, 3, 5, 7, 8, 11],
    progressions: [[0, 5, 0, 4], [0, 3, 0, 4], [0, 5, 3, 4], [0, 0, 5, 4]],
    melody: { register: 8, leap: 0.34, repeat: 0.08, rise: 0.48, legato: 0.8 },
    voices: {
      lead: { wave: 'triangle', duty: 0.5, cutoff: 6000, sustain: 0.7, release: 0.16, vibrato: 0.22, detune: 0, gain: 0.36 },
      harmony: { wave: 'square', duty: 0.125, cutoff: 2600, sustain: 0.3, release: 0.1, vibrato: 0, detune: 0, gain: 0.2 },
      bass: { wave: 'triangle', duty: 0.5, cutoff: 3000, sustain: 0.8, release: 0.06, vibrato: 0, detune: 0, gain: 0.4 },
    },
    echo: { steps: 3, gain: 0.42 },
  },
  sad: {
    label: 'Triste',
    bpm: 84,
    energy: 0.25,
    scale: MINOR,
    progressions: [[0, 5, 2, 4], [0, 3, 5, 4], [0, 4, 5, 3], [0, 6, 5, 4]],
    melody: { register: 8, leap: 0.16, repeat: 0.12, rise: 0.36, legato: 1 },
    voices: {
      lead: { wave: 'square', duty: 0.5, cutoff: 2800, sustain: 0.65, release: 0.14, vibrato: 0.2, detune: 0, gain: 0.23 },
      harmony: { wave: 'triangle', duty: 0.5, cutoff: 4000, sustain: 0.5, release: 0.12, vibrato: 0, detune: 0, gain: 0.24 },
      bass: { wave: 'triangle', duty: 0.5, cutoff: 3000, sustain: 0.85, release: 0.08, vibrato: 0, detune: 0, gain: 0.38 },
    },
    echo: { steps: 4, gain: 0.26 },
  },
};
