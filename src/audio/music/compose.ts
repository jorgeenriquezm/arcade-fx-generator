import { clamp } from '../dsp.ts';
import { Rng, randomSeed, subSeed } from '../rng.ts';
import { MOODS, type MoodId } from './moods.ts';
import {
  DEFAULT_INSTRUMENTS,
  MELODIC_TRACKS,
  ROWS,
  STEPS_PER_BAR,
  TRACKS,
  chordsOf,
  fitDrums,
  fitNotes,
  isChordTone,
  totalSteps,
  type Bars,
  type Note,
  type Song,
  type TrackId,
} from './song.ts';

/**
 * Compositor. Trabaja con ritmos escritos a mano y ordenados por densidad, y con motivos: una idea
 * de un compás que se repite, se cambia o se contrasta. Todo sale de semillas, así que mover un
 * control transforma la misma canción en vez de sacar otra distinta.
 */

export interface SongParams {
  mood: MoodId;
  bpm: number;
  energy: number;
  variation: number;
  bars: Bars;
}

const KEYS = [0, 2, 3, 5, 7] as const;

/** Nivel de densidad 0–4. El desfase hace que cada pista cambie en un punto distinto del control. */
const level = (energy: number, shift = 0): number => clamp(Math.floor(energy * 5 + shift), 0, 4);

const onsets = (pattern: string): number[] => [...pattern].flatMap((c, i) => (c === 'x' ? [i] : []));

// ---------------------------------------------------------------- melodía

const LEAD_RHYTHMS: readonly (readonly string[])[] = [
  ['x.......x.......', 'x.........x.....', 'x.....x.........', 'x.......x...x...', 'x...........x...'],
  ['x...x...x.......', 'x.....x.x.......', 'x...x.x.x.......', 'x..x..x.....x...', 'x.....x...x.x...', '..x...x.x.......'],
  ['x...x.x.x...x...', 'x.x.x...x.x.....', 'x..x..x.x...x...', 'x.x...x.x.x...x.', 'x..x..x...x.x...', '..x.x.x.x...x...'],
  ['x.x.x.x.x...x.x.', 'x..xx.x.x..x..x.', 'x.x.xx..x.x.x...', 'x.xx..x.x.xx....', 'x..x..x.x.x.x.x.', '..x.x.xxx.x.x...'],
  ['x.xxx.x.x.xxx.x.', 'xxx.x.x.xxx.x.x.', 'x.x.xxx.x.xxx.xx', 'x..xx.xxx..xx.x.', 'x.xxx.xxx.x.x.xx', 'xx.xx.x.xx.xx.x.'],
];

/** Un compás de melodía: cuándo suena y cuánto se mueve cada nota respecto a la anterior */
interface Motif {
  steps: number[];
  moves: number[];
}

function makeMotif(song: Song, r: Rng): Motif {
  const { melody } = MOODS[song.mood];
  const steps = onsets(r.pick(LEAD_RHYTHMS[level(song.energy)]));
  let dir = r.chance(melody.rise) ? 1 : -1;
  let leapt = false;
  const moves = steps.map((_, i) => {
    if (i === 0) return r.int(-1, 2);
    if (leapt) {
      // Tras un salto, un paso en sentido contrario: es lo que hace cantable una melodía
      leapt = false;
      dir = -dir;
      return dir;
    }
    if (r.chance(melody.repeat)) return 0;
    if (!r.chance(0.62)) dir = r.chance(melody.rise) ? 1 : -1;
    if (r.chance(melody.leap)) {
      leapt = true;
      return dir * r.pick([2, 3, 4]);
    }
    return dir * (r.chance(0.8) ? 1 : 2);
  });
  return { steps, moves };
}

/** Qué motivo toca en cada compás: letras iguales se repiten y ' cambia el final. */
function formOf(bars: Bars, variation: number): string[] {
  const forms: Record<Bars, readonly string[]> = {
    2: ["A A", "A A'", "A A'", 'A B', 'A B'],
    4: ['A A A A', "A A A A'", "A A' B A'", "A B A C", 'A B C D'],
    8: [
      'A A A A A A A A',
      "A A A A' A A A A'",
      "A A' B A' A A' B C",
      "A B A C D D' A C",
      'A B C D E F C G',
    ],
  };
  return forms[bars][clamp(Math.floor(variation * 5), 0, 4)].split(' ');
}

const LEAD_MIN = 1;
const LEAD_MAX = ROWS - 1;

/** Nota del acorde más cercana; a igual distancia, la que sigue en la dirección `dir`. */
function nearestChordTone(degree: number, chord: number, min: number, max: number, dir = -1): number {
  for (let d = 0; d < 7; d++) {
    for (const candidate of [degree + dir * d, degree - dir * d]) {
      if (candidate >= min && candidate <= max && isChordTone(candidate, chord)) return candidate;
    }
  }
  return clamp(degree, min, max);
}

function composeLead(song: Song, chords: number[]): Note[] {
  const { melody } = MOODS[song.mood];
  const seed = song.seeds.lead;
  const form = formOf(song.bars, song.variation);
  const notes: Note[] = [];

  form.forEach((part, bar) => {
    const letter = part.charCodeAt(0) - 65;
    let motif = makeMotif(song, new Rng(subSeed(seed, letter)));
    if (part.endsWith("'")) {
      // Misma idea con otro final
      const other = makeMotif(song, new Rng(subSeed(seed, letter, 50)));
      motif = {
        steps: [...motif.steps.filter((s) => s < 8), ...other.steps.filter((s) => s >= 8)],
        moves: [
          ...motif.moves.slice(0, motif.steps.filter((s) => s < 8).length),
          ...other.moves.slice(other.steps.filter((s) => s < 8).length),
        ],
      };
    }

    // La frase se eleva hacia el tercer compás y vuelve
    const arc = [0, 1, 2, 0][bar % 4] * (song.variation > 0.3 ? 1 : 0);
    let degree = melody.register + arc;
    const barStart = bar * STEPS_PER_BAR;

    motif.steps.forEach((step, i) => {
      const at = barStart + step;
      const chord = chords[Math.floor(at / 8)];
      degree += motif.moves[i];
      if (degree > LEAD_MAX) degree = 2 * LEAD_MAX - degree;
      if (degree < LEAD_MIN) degree = 2 * LEAD_MIN - degree;
      // En los tiempos fuertes, notas del acorde; entre medias, notas de paso
      if (i === 0 || step % 4 === 0) {
        // De un compás a otro, como mucho una sexta
        const before = notes.at(-1)?.degree ?? degree;
        degree = clamp(degree, before - 5, before + 5);
        degree = nearestChordTone(degree, chord, LEAD_MIN, LEAD_MAX, motif.moves[i] < 0 ? -1 : 1);
      }
      const next = motif.steps[i + 1] ?? STEPS_PER_BAR;
      const gap = Math.min(next - step, 8);
      notes.push({ start: at, length: Math.max(1, Math.round(gap * melody.legato)), degree });
    });
  });

  return song.variation >= 0.2 ? closeLoop(notes, song, chords) : notes;
}

/** Remata el último compás para que el final lleve de vuelta al principio. */
function closeLoop(notes: Note[], song: Song, chords: number[]): Note[] {
  if (notes.length < 3) return notes;
  const r = new Rng(subSeed(song.seeds.lead, 99));
  const total = totalSteps(song);
  const last = notes[notes.length - 1];
  if (r.chance(0.5)) {
    // Reposo: la frase acaba en una nota larga del acorde
    const from = total - 8;
    const head = notes.filter((n) => n.start < from).map((n) => ({ ...n, length: Math.min(n.length, from - n.start) }));
    const degree = nearestChordTone(head.at(-1)?.degree ?? last.degree, chords[chords.length - 1], LEAD_MIN, LEAD_MAX);
    return [...head, { start: from, length: 6, degree }];
  }
  // Impulso: la última nota queda justo al lado de la primera
  const target = notes[0].degree;
  const degree = clamp(target + (last.degree >= target ? 1 : -1), LEAD_MIN, LEAD_MAX);
  return [...notes.slice(0, -1), { ...last, degree }];
}

// ---------------------------------------------------------------- acompañamiento

interface ArpPattern {
  /** Cada cuántos pasos cae una nota */
  every: number;
  /** Primer paso */
  from: number;
  length: number;
  /** Qué nota del acorde toca cada vez */
  order: readonly number[];
}

const HARMONY: readonly (readonly ArpPattern[])[] = [
  [
    { every: 8, from: 0, length: 8, order: [1, 2] },
    { every: 8, from: 0, length: 8, order: [2, 1] },
    { every: 16, from: 0, length: 14, order: [1] },
  ],
  [
    { every: 4, from: 0, length: 3, order: [0, 1, 2, 1] },
    { every: 4, from: 0, length: 4, order: [0, 2, 1, 2] },
    { every: 4, from: 2, length: 2, order: [2, 1] },
  ],
  [
    { every: 2, from: 0, length: 2, order: [0, 1, 2, 1] },
    { every: 2, from: 0, length: 1, order: [0, 2, 1, 2] },
    { every: 4, from: 2, length: 1, order: [2, 2, 1, 2] },
  ],
  [
    { every: 2, from: 0, length: 1, order: [0, 1, 2, 3] },
    { every: 2, from: 0, length: 1, order: [0, 2, 3, 2] },
    { every: 2, from: 0, length: 2, order: [3, 2, 1, 2] },
  ],
  [
    { every: 1, from: 0, length: 1, order: [0, 1, 2, 3] },
    { every: 1, from: 0, length: 1, order: [0, 2, 1, 3] },
    { every: 1, from: 0, length: 1, order: [0, 1, 2, 1] },
  ],
];

function composeHarmony(song: Song, chords: number[]): Note[] {
  const options = HARMONY[level(song.energy, 0.3)];
  const r = new Rng(subSeed(song.seeds.harmony, 1));
  const main = r.pick(options);
  const other = r.pick(options);
  const notes: Note[] = [];
  let base = 5;

  for (let bar = 0; bar < song.bars; bar++) {
    const pattern = song.variation >= 0.55 && bar % 4 >= 2 ? other : main;
    let count = 0;
    let previous = -1;
    for (let step = pattern.from; step < STEPS_PER_BAR; step += pattern.every) {
      const at = bar * STEPS_PER_BAR + step;
      const chord = chords[Math.floor(at / 8)];
      if (chord !== previous) {
        // Cada acorde se coloca lo más cerca posible del anterior
        base = nearestChordTone(clamp(base, 4, 7), chord, 3, 9);
        previous = chord;
      }
      const tones = [base];
      while (tones.length < 4) {
        let d = tones[tones.length - 1] + 1;
        while (!isChordTone(d, chord)) d++;
        tones.push(d);
      }
      const degree = Math.min(tones[pattern.order[count % pattern.order.length]], ROWS - 1);
      count++;
      notes.push({ start: at, length: Math.min(pattern.length, totalSteps(song) - at), degree });
    }
  }
  return notes;
}

// ---------------------------------------------------------------- bajo

/** R fundamental, 5 quinta, O octava, A nota de paso al siguiente acorde, - sigue sonando, . silencio */
const BASS: readonly (readonly string[])[] = [
  ['R-------R-------', 'R---------------', 'R-----------5---'],
  ['R---..5-R---..5-', 'R-----R-5-----R-', 'R---R---5---R---'],
  ['R-R-5-R-R-R-5-A-', 'R--R--R-R--R--5-', 'R-..R-5-R-..O-A-'],
  ['R.ROR.ROR.ROR.OA', 'R-O-R-O-R-O-R-A-', 'R.R.O.R.5.R.O.A.', 'R.RRR.RRR.RR5.A.'],
  ['R.RRR.RRR.RRR.OA', 'RORORORORORORORA', 'RRORRRORRRORRROA', 'RROR5ROR5RORO5RA'],
];

function composeBass(song: Song, chords: number[]): Note[] {
  const options = BASS[level(song.energy, 0.15)];
  const r = new Rng(subSeed(song.seeds.bass, 1));
  const main = r.pick(options);
  const other = r.pick(options);
  const total = totalSteps(song);
  const notes: Note[] = [];

  for (let at = 0; at < total; at++) {
    const bar = Math.floor(at / STEPS_PER_BAR);
    const pattern = song.variation >= 0.45 && bar % 4 === 3 ? other : main;
    const symbol = pattern[at % STEPS_PER_BAR];
    if (symbol === '.') continue;
    if (symbol === '-') {
      const held = notes.at(-1);
      if (held) held.length = at - held.start + 1;
      continue;
    }
    const chord = chords[Math.floor(at / 8)];
    const next = chords[Math.floor(at / 8 + 1) % chords.length];
    // En los acordes altos la quinta va por debajo, para que el bajo no se meta en el acompañamiento
    const fifth = chord >= 3 ? chord - 3 : chord + 4;
    let degree = chord;
    if (symbol === '5') degree = fifth;
    else if (symbol === 'O') degree = chord >= 5 ? fifth : chord + 7;
    else if (symbol === 'A') degree = next === chord ? fifth : next + (chord > next || next === 0 ? 1 : -1);
    notes.push({ start: at, length: 1, degree: clamp(degree, 0, ROWS - 1) });
  }
  return notes;
}

// ---------------------------------------------------------------- batería

const NONE = '................';
const KICK: readonly (readonly string[])[] = [
  [NONE, 'x...............'],
  ['x.......x.......', 'x.......x.x.....'],
  ['x.....x.x.......', 'x..x....x.x.....', 'x.......x..x....'],
  ['x...x...x...x...', 'x.x...x.x.x.....', 'x..x..x.x.x.....'],
  ['x..x..x.x..x..x.', 'x...x...x...x.x.', 'x.x..xx.x.x..xx.'],
];
const SNARE: readonly (readonly string[])[] = [
  [NONE],
  ['............x...', '....x.......x...'],
  ['....x.......x...'],
  ['....x.......x...', '....x.......x..x', '....x..x....x...'],
  ['....x..x.x..x...', '....x.......x.xx', '....x..x....x..x'],
];
const HAT: readonly (readonly string[])[] = [
  [NONE, 'x.......x.......'],
  ['x...x...x...x...', '..x...x...x...x.'],
  ['x.x.x.x.x.x.x.x.', '..x...x...x...x.'],
  ['x.x.x.x.x.x.x.x.', 'x.xxx.xxx.xxx.xx'],
  ['xxxxxxxxxxxxxxxx', 'x.xxx.xxx.xxx.xx'],
];
const FILLS = ['....x.xx', '..x.x.xx', '....xxxx', '..x..x.x'];

function composeDrums(song: Song): number[] {
  const total = totalSteps(song);
  const out = new Array<number>(total).fill(0);
  if (song.energy < 0.08) return out;
  const r = new Rng(subSeed(song.seeds.drums, 1));
  const lv = level(song.energy, -0.2);
  const pick = (table: readonly (readonly string[])[]): string => r.pick(table[lv]);
  const main = { kick: pick(KICK), snare: pick(SNARE), hat: pick(HAT) };
  const other = { kick: pick(KICK), snare: main.snare, hat: main.hat };
  const fill = r.pick(FILLS);

  for (let at = 0; at < total; at++) {
    const bar = Math.floor(at / STEPS_PER_BAR);
    const step = at % STEPS_PER_BAR;
    const pattern = song.variation >= 0.4 && bar % 2 === 1 ? other : main;
    if (pattern.kick[step] === 'x') out[at] |= 1;
    if (pattern.snare[step] === 'x') out[at] |= 2;
    if (pattern.hat[step] === 'x') out[at] |= 4;
    // Redoble al final del loop (y a mitad, si es largo y muy variado)
    const closes = bar === song.bars - 1 || (bar === 3 && song.bars === 8 && song.variation >= 0.6);
    if (lv >= 1 && song.variation >= 0.25 && closes && step >= 8 && fill[step - 8] === 'x') {
      out[at] = (out[at] & 1) | 2;
    }
  }
  if (lv >= 3) out[0] |= 8;
  return out;
}

// ---------------------------------------------------------------- operaciones de la app

const perTrack = <T>(value: () => T): Record<TrackId, T> => ({
  lead: value(),
  harmony: value(),
  bass: value(),
  drums: value(),
});

/** Escribe las pistas que no están bloqueadas. */
function compose(song: Song): Song {
  const chords = chordsOf(song);
  const total = totalSteps(song);
  const keep = <T>(track: TrackId, current: T, make: () => T): T => (song.locked[track] ? current : make());
  return {
    ...song,
    notes: {
      lead: keep('lead', song.notes.lead, () => composeLead(song, chords)),
      harmony: keep('harmony', song.notes.harmony, () => composeHarmony(song, chords)),
      bass: keep('bass', song.notes.bass, () => composeBass(song, chords)),
    },
    drums: keep('drums', song.drums, () => composeDrums(song)).slice(0, total),
  };
}

export function createSong(params: SongParams, seed = randomSeed()): Song {
  const r = new Rng(seed);
  return compose({
    ...params,
    key: r.pick(KEYS),
    progression: [r.int(0, 59), r.int(0, 59)],
    seeds: perTrack(() => Math.floor(r.next() * 0xffffffff)),
    instruments: DEFAULT_INSTRUMENTS,
    locked: perTrack(() => false),
    muted: perTrack(() => false),
    notes: { lead: [], harmony: [], bass: [] },
    drums: [],
  });
}

/** Otra canción con los mismos controles. Lo bloqueado se queda, y también sus acordes. */
export function rerollSong(song: Song, seed = randomSeed()): Song {
  const r = new Rng(seed);
  const seeds = { ...song.seeds };
  for (const { id } of TRACKS) {
    const fresh = Math.floor(r.next() * 0xffffffff);
    if (!song.locked[id]) seeds[id] = fresh;
  }
  const tied = MELODIC_TRACKS.some((t) => song.locked[t]);
  return compose({
    ...song,
    seeds,
    key: tied ? song.key : r.pick(KEYS),
    progression: tied ? song.progression : [r.int(0, 59), r.int(0, 59)],
  });
}

/** Cambia solo una pista. */
export function rerollTrack(song: Song, track: TrackId, seed = randomSeed()): Song {
  const others = perTrack(() => true);
  others[track] = false;
  const next = compose({ ...song, seeds: { ...song.seeds, [track]: seed }, locked: others });
  return { ...next, locked: song.locked };
}

/** Mueve uno o varios parámetros: las pistas libres se adaptan y las bloqueadas no se tocan. */
export function setParams(song: Song, patch: Partial<SongParams>): Song {
  const next = { ...song, ...patch };
  if (next.bars !== song.bars) {
    const from = totalSteps(song);
    const to = totalSteps(next);
    next.notes = {
      lead: fitNotes(song.notes.lead, from, to),
      harmony: fitNotes(song.notes.harmony, from, to),
      bass: fitNotes(song.notes.bass, from, to),
    };
    next.drums = fitDrums(song.drums, to);
  }
  return compose(next);
}

/** Al elegir ánimo, el tempo y la energía se colocan donde mejor le sientan. */
export const setMood = (song: Song, mood: MoodId): Song =>
  setParams(song, { mood, bpm: MOODS[mood].bpm, energy: MOODS[mood].energy });
