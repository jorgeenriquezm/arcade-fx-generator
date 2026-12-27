import { CATEGORIES, isCategory } from '../audio/categories.ts';
import { clamp } from '../audio/dsp.ts';
import { KIT_IDS } from '../audio/music/drums.ts';
import { INSTRUMENT_IDS } from '../audio/music/instruments.ts';
import { MOOD_IDS } from '../audio/music/moods.ts';
import {
  BAR_OPTIONS,
  BPM,
  MELODIC_TRACKS,
  ROWS,
  TRACKS,
  chordsOf,
  putNote,
  totalSteps,
  type Instruments,
  type Note,
  type Song,
  type TrackId,
} from '../audio/music/song.ts';
import { RANGES, WAVES, type Sfx, type SfxControl, type Traits } from '../audio/sfx.ts';
import type { BankItem, Library, Project } from './bank.ts';

/**
 * Lo que se lee del navegador o de un archivo puede estar roto o editado a mano. Aquí se convierte
 * en datos válidos o se descarta, para que el resto de la app no tenga que desconfiar.
 */

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

const int = (v: unknown, min: number, max: number, fallback: number): number =>
  Math.round(num(v, min, max, fallback));

const MAX_SEED = 0xffffffff;

export function parseSfx(v: unknown): Sfx | null {
  if (!isObject(v) || !isObject(v.traits)) return null;
  const wave = WAVES.find((w) => w === v.wave);
  if (!wave) return null;
  const control = (key: SfxControl, fallback: number): number => num(v[key], RANGES[key].min, RANGES[key].max, fallback);
  const t = v.traits;
  const notes = (Array.isArray(t.notes) ? t.notes : [])
    .filter((n): n is [number, number] => Array.isArray(n) && Number.isFinite(n[0]) && Number.isFinite(n[1]) && n[1] > 0)
    .slice(0, 64)
    .map(([semitones, length]): [number, number] => [clamp(semitones, -48, 48), clamp(length, 0.05, 64)]);
  const traits: Traits = {
    notes: notes.length ? notes : [[0, 1]],
    jumpAt: num(t.jumpAt, 0, 1, 0.5),
    slideCurve: num(t.slideCurve, 0.1, 5, 1),
    attack: num(t.attack, 0, 0.9, 0),
    hold: num(t.hold, 0, 1, 0.2),
    decay: num(t.decay, 0, 12, 3),
    duty: num(t.duty, 0.05, 0.95, 0.5),
    noise: num(t.noise, 0, 1, 0),
    thump: num(t.thump, 0, 1, 0),
    crush: num(t.crush, 0, 1, 0),
    airy: t.airy === true,
    harmony: num(t.harmony, -24, 24, 0),
    vibratoRate: num(t.vibratoRate, 0.5, 60, 7),
    gain: num(t.gain, 0.05, 1, 0.8),
    seed: int(t.seed, 0, MAX_SEED, 1),
  };
  return {
    category: isCategory(v.category) ? v.category : CATEGORIES[0].id,
    wave,
    pitch: control('pitch', 69),
    slide: control('slide', 0),
    duration: control('duration', 0.3),
    jump: Math.round(control('jump', 0)),
    vibrato: control('vibrato', 0),
    brightness: control('brightness', 0.6),
    traits,
  };
}

export function parseSong(v: unknown): Song | null {
  if (!isObject(v) || !isObject(v.notes)) return null;
  const mood = MOOD_IDS.find((m) => m === v.mood);
  const bars = BAR_OPTIONS.find((b) => b === v.bars);
  if (!mood || !bars) return null;
  const total = totalSteps({ bars });

  const track = (raw: unknown): Note[] => {
    let notes: Note[] = [];
    for (const n of (Array.isArray(raw) ? raw : []).slice(0, total)) {
      if (!isObject(n) || typeof n.start !== 'number' || !Number.isFinite(n.start)) continue;
      const start = Math.round(n.start);
      if (start < 0 || start >= total) continue;
      notes = putNote(notes, {
        start,
        length: int(n.length, 1, total - start, 1),
        degree: int(n.degree, 0, ROWS - 1, 0),
      });
    }
    return notes;
  };
  const perTrack = <T>(raw: unknown, read: (value: unknown) => T): Record<TrackId, T> => {
    const source = isObject(raw) ? raw : {};
    return Object.fromEntries(TRACKS.map(({ id }) => [id, read(source[id])])) as Record<TrackId, T>;
  };

  // Las canciones guardadas antes de que hubiera instrumentos no traen este campo
  const played = isObject(v.instruments) ? v.instruments : {};
  const instruments = {
    ...Object.fromEntries(MELODIC_TRACKS.map((id) => [id, INSTRUMENT_IDS.find((i) => i === played[id]) ?? 'mood'])),
    drums: KIT_IDS.find((k) => k === played.drums) ?? 'console',
  } as Instruments;

  const progression = Array.isArray(v.progression) ? v.progression : [];
  const notes = v.notes;
  const drums = Array.isArray(v.drums) ? v.drums : [];
  const song: Song = {
    mood,
    bars,
    bpm: int(v.bpm, BPM.min, BPM.max, 120),
    energy: num(v.energy, 0, 1, 0.5),
    variation: num(v.variation, 0, 1, 0.4),
    key: int(v.key, 0, 11, 0),
    progression: [int(progression[0], 0, 9999, 0), int(progression[1], 0, 9999, 0)],
    seeds: perTrack(v.seeds, (s) => int(s, 0, MAX_SEED, 1)),
    instruments,
    locked: perTrack(v.locked, (b) => b === true),
    muted: perTrack(v.muted, (b) => b === true),
    notes: Object.fromEntries(MELODIC_TRACKS.map((id) => [id, track(notes[id])])) as Song['notes'],
    drums: Array.from({ length: total }, (_, i) => int(drums[i], 0, 15, 0)),
  };
  return chordsOf(song).length > 0 ? song : null;
}

const text = (v: unknown, fallback: string): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : fallback);

function parseItem(v: unknown): Omit<BankItem, 'id'> & { id?: string } | null {
  if (!isObject(v)) return null;
  const id = typeof v.id === 'string' ? v.id : undefined;
  if (v.kind === 'sfx') {
    const sfx = parseSfx(v.sfx);
    return sfx && { id, name: text(v.name, sfx.category), kind: 'sfx', sfx } as Omit<BankItem, 'id'>;
  }
  if (v.kind === 'song') {
    const song = parseSong(v.song);
    return song && { id, name: text(v.name, 'tema'), kind: 'song', song } as Omit<BankItem, 'id'>;
  }
  return null;
}

/** `rename` recibe cada nombre y los ya usados, y devuelve uno válido y único. */
export function parseProject(
  v: unknown,
  newId: () => string,
  rename: (name: string, used: readonly BankItem[]) => string,
): Project | null {
  if (!isObject(v) || !Array.isArray(v.items)) return null;
  const items: BankItem[] = [];
  for (const raw of v.items.slice(0, 500)) {
    const item = parseItem(raw);
    if (!item) continue;
    const id = item.id && !items.some((i) => i.id === item.id) ? item.id : newId();
    items.push({ ...item, id, name: rename(item.name, items) } as BankItem);
  }
  return { id: typeof v.id === 'string' && v.id ? v.id : newId(), name: text(v.name, 'Proyecto'), items };
}

export function parseLibrary(
  v: unknown,
  newId: () => string,
  rename: (name: string, used: readonly BankItem[]) => string,
): Library | null {
  if (!isObject(v) || !Array.isArray(v.projects)) return null;
  const projects = v.projects.map((p) => parseProject(p, newId, rename)).filter((p): p is Project => p !== null);
  if (!projects.length) return null;
  const current = projects.some((p) => p.id === v.current) ? (v.current as string) : projects[0].id;
  return { projects, current };
}
