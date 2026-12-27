import type { KitId } from './drums.ts';
import type { InstrumentId } from './instruments.ts';
import { MOODS, type MoodId } from './moods.ts';

export const STEPS_PER_BAR = 16;
/** Filas de la rejilla: dos octavas de la escala y la tónica de arriba */
export const ROWS = 15;

export const MELODIC_TRACKS = ['lead', 'harmony', 'bass'] as const;
export type MelodicTrack = (typeof MELODIC_TRACKS)[number];
export type TrackId = MelodicTrack | 'drums';

export const TRACKS: { id: TrackId; label: string }[] = [
  { id: 'lead', label: 'Melodía' },
  { id: 'harmony', label: 'Armonía' },
  { id: 'bass', label: 'Bajo' },
  { id: 'drums', label: 'Batería' },
];

/** Cada paso de batería es un número con un bit por instrumento */
export const DRUMS = [
  { bit: 8, label: 'Plato' },
  { bit: 4, label: 'Charles' },
  { bit: 2, label: 'Caja' },
  { bit: 1, label: 'Bombo' },
] as const;

export const BAR_OPTIONS = [2, 4, 8] as const;
export type Bars = (typeof BAR_OPTIONS)[number];

export const BPM = { min: 60, max: 200 } as const;

/** Una nota. Las pistas son de una sola voz, como las de una consola de 8 bits. */
export interface Note {
  /** Paso en que empieza (semicorcheas desde el principio del loop) */
  start: number;
  length: number;
  /** Fila de la rejilla: grado de la escala, 0 = tónica grave */
  degree: number;
}

/** Con qué suena cada pista. `mood` es la voz que trae el ánimo, y cambia con él. */
export type Instruments = Record<MelodicTrack, InstrumentId | 'mood'> & { drums: KitId };

export const DEFAULT_INSTRUMENTS: Instruments = { lead: 'mood', harmony: 'mood', bass: 'mood', drums: 'console' };

export interface Song {
  // --- Los cinco parámetros
  mood: MoodId;
  bpm: number;
  energy: number;
  variation: number;
  bars: Bars;
  // --- Lo que decide el azar
  /** Transposición en semitonos sobre Do */
  key: number;
  /** Ruedas de acordes del ánimo: la principal y la de contraste */
  progression: [number, number];
  seeds: Record<TrackId, number>;
  // --- Lo que toca el usuario
  instruments: Instruments;
  locked: Record<TrackId, boolean>;
  muted: Record<TrackId, boolean>;
  notes: Record<MelodicTrack, Note[]>;
  drums: number[];
}

export const totalSteps = (song: Pick<Song, 'bars'>): number => song.bars * STEPS_PER_BAR;

/** Nota MIDI de la fila más grave de cada pista, en Do */
const BASE: Record<MelodicTrack, number> = { lead: 60, harmony: 48, bass: 36 };

export function degreeToMidi(song: Pick<Song, 'mood' | 'key'>, track: MelodicTrack, degree: number): number {
  const { scale } = MOODS[song.mood];
  return BASE[track] + song.key + 12 * Math.floor(degree / 7) + scale[degree % 7];
}

const NOTE_NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];

export const noteName = (midi: number): string => NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12];

/** Un acorde por cada medio compás (grado de la escala sobre el que se construye). */
export function chordsOf(song: Pick<Song, 'mood' | 'bars' | 'variation' | 'progression'>): number[] {
  const { progressions } = MOODS[song.mood];
  const main = progressions[song.progression[0] % progressions.length];
  const contrast = progressions[song.progression[1] % progressions.length];
  if (song.bars === 2) return [...main];
  const whole = (chords: readonly number[]): number[] => chords.flatMap((c) => [c, c]);
  if (song.bars === 4) return whole(main);
  return [...whole(main), ...whole(song.variation >= 0.5 ? contrast : main)];
}

export const isChordTone = (degree: number, chord: number): boolean => {
  const d = (((degree - chord) % 7) + 7) % 7;
  return d === 0 || d === 2 || d === 4;
};

// ---------------------------------------------------------------- edición

export const noteAt = (notes: readonly Note[], step: number): Note | undefined =>
  notes.find((n) => step >= n.start && step < n.start + n.length);

/** Pone una nota; como la pista es de una voz, recorta o quita las que pisa. */
export function putNote(notes: readonly Note[], note: Note): Note[] {
  const end = note.start + note.length;
  const kept = notes.flatMap((n) => {
    if (n.start >= note.start && n.start < end) return [];
    if (n.start < note.start && n.start + n.length > note.start) return [{ ...n, length: note.start - n.start }];
    return [n];
  });
  return [...kept, note].sort((a, b) => a.start - b.start);
}

export const removeNote = (notes: readonly Note[], note: Note): Note[] => notes.filter((n) => n !== note);

/** Ajusta una pista a otra longitud: repite lo que hay o corta lo que sobra. */
export function fitNotes(notes: readonly Note[], from: number, to: number): Note[] {
  const out: Note[] = [];
  for (let offset = 0; offset < to; offset += from) {
    for (const n of notes) {
      const start = n.start + offset;
      if (start < to) out.push({ ...n, start, length: Math.min(n.length, to - start) });
    }
  }
  return out;
}

export const fitDrums = (drums: readonly number[], to: number): number[] =>
  Array.from({ length: to }, (_, i) => drums[i % drums.length] ?? 0);
