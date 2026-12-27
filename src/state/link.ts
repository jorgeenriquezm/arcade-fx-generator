import { MELODIC_TRACKS, TRACKS, type MelodicTrack, type Note, type Song, type TrackId } from '../audio/music/song.ts';
import type { Sfx } from '../audio/sfx.ts';
import { cleanName, readProject, type BankItem, type Project } from './bank.ts';
import { parseSfx, parseSong } from './validate.ts';

/**
 * Enlaces con el sonido entero dentro: no hacen falta servidor ni cuentas. Va detrás de la
 * almohadilla, que el navegador no envía al abrir la página.
 */

export type Shared =
  | { kind: 'sfx'; name: string; sfx: Sfx }
  | { kind: 'song'; name: string; song: Song }
  | { kind: 'project'; project: Project };

/** El 1 es la versión: si cambia lo de abajo, un enlace antiguo se debe seguir leyendo como entonces. */
const PREFIX = '#abrir=1';

export const isLink = (hash: string): boolean => hash.startsWith('#abrir=');

// ---------------------------------------------------------------- empaquetado

// Para que el enlace sea corto, cada sonido va como una lista de valores sin nombres, siempre en este orden

const CONTROLS = ['pitch', 'slide', 'duration', 'jump', 'vibrato', 'brightness'] as const;
const TRAITS = [
  'jumpAt',
  'slideCurve',
  'attack',
  'hold',
  'decay',
  'duty',
  'noise',
  'thump',
  'crush',
  'harmony',
  'vibratoRate',
  'gain',
  'seed',
] as const;

type Packed = unknown[];

/** Reparte una lista entre unas claves. */
const named = (keys: readonly string[], values: Packed): Record<string, unknown> => Object.fromEntries(keys.map((key, i) => [key, values[i]]));

const packSfx = (sfx: Sfx): Packed => [
  sfx.category,
  sfx.wave,
  Number(sfx.traits.airy),
  ...CONTROLS.map((key) => sfx[key]),
  ...TRAITS.map((key) => sfx.traits[key]),
  ...sfx.traits.notes.flat(),
];

function unpackSfx([category, wave, airy, ...rest]: Packed): Sfx | null {
  const controls = rest.splice(0, CONTROLS.length);
  const traits = rest.splice(0, TRAITS.length);
  const notes = Array.from({ length: rest.length >> 1 }, (_, i) => [rest[i * 2], rest[i * 2 + 1]]);
  return parseSfx({ category, wave, ...named(CONTROLS, controls), traits: { ...named(TRAITS, traits), airy: airy === 1, notes } });
}

const TRACK_IDS = TRACKS.map((t) => t.id);

/** Cuatro interruptores en un número. */
const packFlags = (flags: Record<TrackId, boolean>): number => TRACK_IDS.reduce((sum, id, i) => sum | (Number(flags[id]) << i), 0);
const unpackFlags = (bits: unknown): Record<string, boolean> => Object.fromEntries(TRACK_IDS.map((id, i) => [id, ((Number(bits) >> i) & 1) === 1]));

/** Cada nota: silencio que la precede, longitud y fila. */
function packNotes(notes: readonly Note[]): number[] {
  let end = 0;
  return notes.flatMap(({ start, length, degree }) => {
    const gap = start - end;
    end = start + length;
    return [gap, length, degree];
  });
}

function unpackNotes(packed: unknown): Note[] {
  const values = Array.isArray(packed) ? packed.map(Number) : [];
  const notes: Note[] = [];
  let at = 0;
  for (let i = 0; i + 2 < values.length; i += 3) {
    const [gap, length, degree] = values.slice(i, i + 3);
    notes.push({ start: at + gap, length, degree });
    at += gap + length;
  }
  return notes;
}

const packSong = (song: Song): Packed => [
  song.mood,
  song.bars,
  song.bpm,
  song.energy,
  song.variation,
  song.key,
  song.progression,
  TRACK_IDS.map((id) => song.seeds[id]),
  TRACK_IDS.map((id) => song.instruments[id]),
  packFlags(song.locked),
  packFlags(song.muted),
  song.drums.map((hits) => hits.toString(16)).join(''),
  ...MELODIC_TRACKS.map((id) => packNotes(song.notes[id])),
];

function unpackSong([mood, bars, bpm, energy, variation, key, progression, seeds, instruments, locked, muted, drums, ...notes]: Packed): Song | null {
  return parseSong({
    mood,
    bars,
    bpm,
    energy,
    variation,
    key,
    progression,
    seeds: named(TRACK_IDS, seeds as Packed),
    instruments: named(TRACK_IDS, instruments as Packed),
    locked: unpackFlags(locked),
    muted: unpackFlags(muted),
    drums: [...String(drums)].map((hits) => parseInt(hits, 16)),
    notes: Object.fromEntries(MELODIC_TRACKS.map((id: MelodicTrack, i) => [id, unpackNotes(notes[i])])),
  });
}

const packItem = (item: BankItem): Packed => [item.kind, item.name, item.kind === 'sfx' ? packSfx(item.sfx) : packSong(item.song)];

const pack = (shared: Shared): Packed =>
  shared.kind === 'project'
    ? ['project', shared.project.name, shared.project.items.map(packItem)]
    : packItem({ id: '', ...shared });

function unpack([kind, name, content]: Packed): Shared | null {
  if (kind === 'project') {
    const items = (content as Packed[]).map(([itemKind, itemName, data]) => ({
      kind: itemKind,
      name: itemName,
      ...(itemKind === 'sfx' ? { sfx: unpackSfx(data as Packed) } : { song: unpackSong(data as Packed) }),
    }));
    const project = readProject({ name, items });
    return project && { kind, project };
  }
  const clean = cleanName(String(name));
  if (kind === 'sfx') {
    const sfx = unpackSfx(content as Packed);
    return sfx && { kind, name: clean, sfx };
  }
  const song = kind === 'song' ? unpackSong(content as Packed) : null;
  return song && { kind: 'song', name: clean, song };
}

// ---------------------------------------------------------------- compresión

/** Un proyecto enorme ocupa unos 100 kB. Más que esto es un enlace hecho para atascar la página. */
const MAX_BYTES = 1_000_000;

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('Demasiado grande');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

const through = (data: Uint8Array<ArrayBuffer>, step: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  readAll(new Blob([data]).stream().pipeThrough(step));

/** Base64 con los caracteres que se pueden poner en una dirección. */
const toText = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

const fromText = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

// ---------------------------------------------------------------- enlaces

/** El final de la dirección (desde la almohadilla) que abre este sonido, canción o proyecto. */
export async function encodeLink(shared: Shared): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(pack(shared)));
  return PREFIX + toText(await through(json, new CompressionStream('deflate')));
}

/** Lee un enlace. Devuelve null si está cortado, estropeado o no es de los nuestros. */
export async function decodeLink(hash: string): Promise<Shared | null> {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    // Al pasar por un chat se pueden colar puntos, paréntesis o espacios
    const text = hash.slice(PREFIX.length).replace(/[^\w-]/g, '');
    const json = new TextDecoder().decode(await through(fromText(text), new DecompressionStream('deflate')));
    return unpack(JSON.parse(json) as Packed);
  } catch {
    return null;
  }
}
