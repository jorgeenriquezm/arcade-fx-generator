import { Rng, randomSeed } from './rng.ts';
import { RANGES, type Sfx, type Traits, type Wave } from './sfx.ts';
import { clamp } from './dsp.ts';

/** El id es también el nombre por defecto en el banco, o sea, la clave que se usa en el juego. */
export const CATEGORIES = [
  { id: 'coin', label: 'Coin' },
  { id: '1up', label: '1up' },
  { id: 'jump', label: 'Jump' },
  { id: 'hurt', label: 'Hurt' },
  { id: 'shoot', label: 'Shoot' },
  { id: 'explosion', label: 'Explosion' },
  { id: 'powerup', label: 'Power-up' },
  { id: 'click', label: 'Click' },
  { id: 'confirm', label: 'Confirmar' },
  { id: 'cancel', label: 'Cancelar' },
  { id: 'error', label: 'Error' },
  { id: 'beep', label: 'Pitido' },
  { id: 'whistle', label: 'Silbato' },
  { id: 'whoosh', label: 'Whoosh' },
  { id: 'step', label: 'Paso' },
  { id: 'hit', label: 'Golpe' },
  { id: 'bounce', label: 'Rebote' },
  { id: 'door', label: 'Puerta' },
  { id: 'alarm', label: 'Alarma' },
  { id: 'victory', label: 'Victoria' },
  { id: 'gameover', label: 'Game over' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export const isCategory = (id: unknown): id is CategoryId => CATEGORIES.some((c) => c.id === id);

const DEFAULT_TRAITS: Traits = {
  notes: [[0, 1]],
  jumpAt: 0.5,
  slideCurve: 1,
  attack: 0,
  hold: 0.2,
  decay: 3,
  duty: 0.5,
  noise: 0,
  thump: 0,
  crush: 0,
  airy: false,
  harmony: 0,
  vibratoRate: 7,
  gain: 0.8,
  seed: 1,
};

interface Recipe {
  wave: Wave;
  pitch: number;
  duration: number;
  brightness: number;
  slide?: number;
  jump?: number;
  vibrato?: number;
  traits?: Partial<Traits>;
}

type Notes = Traits['notes'];

/** Notas iguales salvo la última, que se alarga. */
const tune = (semitones: readonly number[], last: number): Notes =>
  semitones.map((s, i) => [s, i === semitones.length - 1 ? last : 1]);

const beats = (notes: Notes): number => notes.reduce((sum, [, len]) => sum + len, 0);

/**
 * Una receta por categoría. Cada una se mueve dentro de unos márgenes: siempre suena a lo que es,
 * pero nunca igual.
 */
const RECIPES: Record<CategoryId, (r: Rng) => Recipe> = {
  // Dos notas: la primera muy corta y la segunda que se queda sonando
  coin: (r) => {
    const duration = r.range(0.28, 0.5);
    const jumpAt = r.range(0.055, 0.09) / duration;
    return {
      wave: r.chance(0.8) ? 'square' : 'triangle',
      pitch: r.int(76, 86),
      duration,
      jump: r.pick([4, 5, 5, 5, 7, 7, 12]),
      brightness: r.range(0.58, 0.76),
      traits: { jumpAt, hold: jumpAt + 0.05, decay: r.range(3, 5), duty: r.pick([0.5, 0.25]), gain: 0.75 },
    };
  },

  '1up': (r) => {
    const notes = tune(
      r.pick([
        [0, 4, 7, 12, 16, 19],
        [0, 7, 4, 12, 7, 16],
        [0, 4, 7, 12, 7, 12, 16],
        [0, 5, 9, 12, 17],
        [0, 2, 4, 7, 12, 16],
      ]),
      r.range(2.4, 3.4),
    );
    return {
      wave: 'square',
      pitch: r.int(70, 78),
      duration: beats(notes) * r.range(0.06, 0.082),
      brightness: r.range(0.58, 0.74),
      traits: { notes, hold: 0.5, decay: 2.5, duty: r.pick([0.25, 0.5, 0.125]), gain: 0.75 },
    };
  },

  jump: (r) => ({
    wave: r.pick(['square', 'square', 'square', 'triangle', 'sawtooth']),
    pitch: r.range(50, 66),
    slide: r.range(10, 24),
    duration: r.range(0.16, 0.34),
    brightness: r.range(0.48, 0.68),
    traits: {
      slideCurve: r.range(0.7, 1.3),
      hold: r.range(0.35, 0.6),
      decay: r.range(1.8, 3.2),
      duty: r.pick([0.25, 0.5]),
      gain: 0.75,
    },
  }),

  hurt: (r) => ({
    wave: r.pick(['sawtooth', 'square']),
    pitch: r.range(52, 68),
    slide: -r.range(12, 30),
    duration: r.range(0.15, 0.34),
    vibrato: r.chance(0.5) ? r.range(0.15, 0.4) : 0,
    brightness: r.range(0.48, 0.66),
    traits: {
      noise: r.range(0.25, 0.55),
      crush: r.range(0.15, 0.45),
      hold: 0.15,
      decay: r.range(2.2, 3.6),
      vibratoRate: r.range(20, 32),
      gain: 0.9,
    },
  }),

  shoot: (r) => ({
    wave: r.pick(['square', 'square', 'sawtooth']),
    pitch: r.range(84, 100),
    slide: -r.range(26, 48),
    duration: r.range(0.12, 0.3),
    brightness: r.range(0.55, 0.8),
    traits: {
      slideCurve: r.range(0.45, 0.8),
      hold: r.range(0.1, 0.3),
      decay: r.range(2, 3.5),
      duty: r.pick([0.125, 0.25, 0.5]),
      noise: r.chance(0.4) ? r.range(0.05, 0.15) : 0,
      gain: 0.75,
    },
  }),

  explosion: (r) => ({
    wave: 'noise',
    pitch: r.range(50, 68),
    slide: -r.range(14, 28),
    duration: r.range(0.6, 1.4),
    // A veces un segundo estallido
    jump: r.chance(0.35) ? r.pick([-9, -6, 6, 9]) : 0,
    brightness: r.range(0.38, 0.58),
    traits: {
      slideCurve: r.range(0.6, 1),
      jumpAt: r.range(0.12, 0.35),
      thump: r.range(0.5, 1),
      crush: r.range(0.1, 0.45),
      hold: r.range(0.04, 0.12),
      decay: r.range(2.8, 4.2),
      gain: 1,
    },
  }),

  powerup: (r) => {
    const duty = r.pick([0.25, 0.5]);
    if (r.chance(0.6)) {
      // Arpegio que se repite cada vez más arriba
      const shape = r.pick([[0, 4, 7, 12], [0, 7, 12], [0, 4, 7]]);
      const rise = r.pick([2, 3, 5]);
      const notes = tune([0, 1, 2].flatMap((k) => shape.map((s) => s + k * rise)), 2.5);
      return {
        wave: r.pick(['square', 'square', 'sawtooth']),
        pitch: r.int(62, 70),
        duration: beats(notes) * r.range(0.036, 0.055),
        brightness: r.range(0.55, 0.72),
        traits: { notes, hold: 0.65, decay: 1.5, duty, gain: 0.75 },
      };
    }
    return {
      wave: r.pick(['square', 'triangle']),
      pitch: r.range(55, 64),
      slide: r.range(19, 31),
      duration: r.range(0.45, 0.8),
      vibrato: r.range(0.35, 0.6),
      brightness: r.range(0.52, 0.7),
      traits: { vibratoRate: r.range(10, 16), hold: 0.6, decay: 1.6, duty, gain: 0.75 },
    };
  },

  click: (r) => ({
    wave: r.pick(['square', 'triangle', 'square', 'noise']),
    pitch: r.range(78, 96),
    slide: r.range(-12, 8),
    duration: r.range(0.032, 0.058),
    brightness: r.range(0.42, 0.66),
    traits: { hold: r.range(0.05, 0.25), decay: r.range(3, 5), gain: 0.6 },
  }),

  confirm: (r) => {
    const notes = tune(r.pick([[0, 7], [0, 5], [0, 12], [0, 4, 7], [0, 4, 7, 12]]), r.range(2, 3));
    return {
      wave: r.pick(['square', 'triangle']),
      pitch: r.int(69, 79),
      duration: beats(notes) * r.range(0.052, 0.08),
      brightness: r.range(0.48, 0.68),
      traits: { notes, hold: 0.4, decay: r.range(2.2, 3.4), duty: r.pick([0.25, 0.5]), gain: 0.7 },
    };
  },

  cancel: (r) => {
    const notes = tune(r.pick([[0, -5], [0, -7], [0, -4], [0, -2, -7]]), r.range(1.8, 2.8));
    return {
      wave: r.pick(['square', 'triangle']),
      pitch: r.int(64, 73),
      duration: beats(notes) * r.range(0.06, 0.09),
      brightness: r.range(0.4, 0.56),
      traits: { notes, hold: 0.4, decay: r.range(2, 3), duty: r.pick([0.25, 0.5]), gain: 0.7 },
    };
  },

  // Dos zumbidos graves con una segunda voz que desafina a propósito
  error: (r) => {
    const notes: Notes = r.chance(0.6) ? [[0, 1], [0, 1.4]] : [[0, 1], [r.pick([-1, -4, -5]), 1.8]];
    return {
      wave: r.pick(['square', 'sawtooth']),
      pitch: r.int(42, 50),
      duration: r.range(0.26, 0.42),
      brightness: r.range(0.44, 0.6),
      traits: { notes, hold: 0.72, decay: 0.8, harmony: r.pick([1, 6, 1]), gain: 0.8 },
    };
  },

  beep: (r) => ({
    wave: r.pick(['square', 'triangle']),
    pitch: r.int(69, 88),
    duration: r.range(0.09, 0.36),
    brightness: r.range(0.42, 0.64),
    traits: { hold: 0.82, decay: 0.6, duty: r.pick([0.25, 0.5]), gain: 0.65 },
  }),

  // Silbato de árbitro: casi un seno agudo, con el temblor de la bolita
  whistle: (r) => ({
    wave: 'triangle',
    pitch: r.range(94, 100),
    slide: r.range(0.5, 2.5),
    duration: r.range(0.35, 0.85),
    vibrato: r.range(0.28, 0.42),
    brightness: r.range(0.52, 0.6),
    traits: {
      notes: r.chance(0.45) ? [[0, 1], [0, r.range(1.8, 2.8)]] : [[0, 1]],
      noise: r.range(0.06, 0.14),
      vibratoRate: r.range(26, 36),
      attack: 0.03,
      hold: 0.78,
      decay: 1,
      gain: 0.65,
    },
  }),

  whoosh: (r) => ({
    wave: 'noise',
    pitch: r.range(70, 88),
    slide: r.pick([-1, 1]) * r.range(16, 30),
    duration: r.range(0.18, 0.55),
    brightness: r.range(0.52, 0.68),
    traits: { airy: true, attack: r.range(0.3, 0.5), hold: 0.05, decay: r.range(1.4, 2.6), gain: 0.65 },
  }),

  step: (r) => ({
    wave: 'noise',
    pitch: r.range(42, 60),
    slide: -r.range(4, 14),
    duration: r.range(0.05, 0.1),
    brightness: r.range(0.28, 0.46),
    traits: { thump: r.range(0.2, 0.5), hold: 0.04, decay: r.range(3, 4.5), gain: 0.55 },
  }),

  hit: (r) => ({
    wave: r.pick(['triangle', 'square']),
    pitch: r.range(48, 60),
    slide: -r.range(14, 26),
    duration: r.range(0.11, 0.24),
    brightness: r.range(0.42, 0.6),
    traits: {
      slideCurve: r.range(0.5, 0.8),
      noise: r.range(0.4, 0.7),
      thump: r.range(0.4, 0.8),
      crush: r.chance(0.5) ? r.range(0.1, 0.25) : 0,
      hold: 0.06,
      decay: r.range(2.8, 4.2),
      gain: 0.95,
    },
  }),

  bounce: (r) => ({
    wave: r.pick(['triangle', 'triangle', 'square']),
    pitch: r.range(45, 57),
    slide: r.range(12, 22),
    duration: r.range(0.13, 0.26),
    brightness: r.range(0.34, 0.5),
    traits: { slideCurve: r.range(0.5, 0.9), hold: r.range(0.1, 0.25), decay: r.range(2.2, 3.4), thump: 0.25, gain: 0.8 },
  }),

  door: (r) => {
    const creak = r.chance(0.35);
    const rise = r.pick([1, 2]);
    // Chirrido a saltitos y portazo, o un "cla-clonc" de dos golpes
    const notes: Notes = creak
      ? [...Array.from({ length: r.int(5, 8) }, (_, i): [number, number] => [i * rise, 1]), [-12, 4]]
      : [[0, 1], [r.pick([-3, -5, 4]), r.range(1.6, 2.4)]];
    return {
      wave: r.pick(['square', 'sawtooth']),
      pitch: r.range(36, 45),
      slide: creak ? 0 : -r.range(3, 9),
      duration: creak ? beats(notes) * r.range(0.036, 0.05) : r.range(0.28, 0.5),
      brightness: r.range(0.38, 0.54),
      traits: {
        notes,
        noise: creak ? 0.3 : r.range(0.45, 0.7),
        crush: r.range(0.3, 0.5),
        thump: creak ? 0 : r.range(0.3, 0.5),
        hold: 0.12,
        decay: r.range(2.6, 3.6),
        gain: 0.85,
      },
    };
  },

  alarm: (r) => {
    const base = { duty: r.pick([0.25, 0.5]), gain: 0.75 };
    if (r.chance(0.35)) {
      // Sirena continua
      return {
        wave: r.pick(['square', 'sawtooth']),
        pitch: r.range(70, 80),
        duration: r.range(1, 1.6),
        vibrato: r.range(0.85, 1),
        brightness: r.range(0.48, 0.64),
        traits: { ...base, vibratoRate: r.range(2.5, 5), hold: 0.9, decay: 0.5 },
      };
    }
    const second = r.pick([-3, -4, -5, -7, 5]);
    const notes: Notes = Array.from({ length: r.pick([6, 8]) }, (_, i) => [i % 2 ? second : 0, 1]);
    return {
      wave: 'square',
      pitch: r.int(72, 84),
      duration: notes.length * r.range(0.12, 0.19),
      brightness: r.range(0.48, 0.66),
      traits: { ...base, notes, hold: 0.9, decay: 0.2 },
    };
  },

  victory: (r) => {
    const notes = r.pick<Notes>([
      [[0, 1], [4, 1], [7, 1], [12, 4]],
      [[0, 1], [0, 1], [0, 1], [5, 2], [9, 1], [12, 4]],
      [[0, 1.5], [4, 0.5], [7, 1], [12, 2], [7, 1], [12, 4]],
      [[0, 1], [2, 1], [4, 1], [7, 2], [4, 1], [7, 1], [12, 4]],
      [[7, 1], [7, 1], [7, 1], [12, 2], [9, 1], [16, 4]],
    ]);
    return {
      wave: r.pick(['square', 'square', 'sawtooth']),
      pitch: r.int(65, 73),
      duration: beats(notes) * r.range(0.095, 0.13),
      vibrato: r.range(0.08, 0.16),
      brightness: r.range(0.54, 0.7),
      traits: {
        notes,
        harmony: r.pick([-12, 12, 0]),
        vibratoRate: 6,
        hold: 0.6,
        decay: 1.8,
        duty: r.pick([0.25, 0.5]),
        gain: 0.8,
      },
    };
  },

  gameover: (r) => {
    const notes = r.pick<Notes>([
      [[0, 1], [-1, 1], [-2, 1], [-3, 4]],
      [[0, 1], [-5, 1], [-9, 1], [-12, 3.5]],
      [[0, 1], [-2, 1], [-4, 1], [-5, 3.5]],
      [[0, 1], [-2, 0.5], [-4, 1], [-7, 1], [-12, 3.5]],
    ]);
    return {
      wave: r.pick(['square', 'triangle']),
      pitch: r.int(62, 70),
      slide: -r.range(0, 2),
      duration: beats(notes) * r.range(0.18, 0.25),
      vibrato: r.range(0.14, 0.24),
      brightness: r.range(0.42, 0.58),
      traits: { notes, vibratoRate: r.range(5, 6.5), hold: 0.55, decay: 1.8, duty: r.pick([0.25, 0.5]), gain: 0.8 },
    };
  },
};

const round = (v: number, decimals: number): number => Number(v.toFixed(decimals));

/** Deja cada control dentro de su recorrido y sin decimales inútiles. */
function tidy(sfx: Sfx): Sfx {
  const fit = (key: keyof typeof RANGES, decimals: number): number =>
    round(clamp(sfx[key], RANGES[key].min, RANGES[key].max), decimals);
  return {
    ...sfx,
    pitch: fit('pitch', 1),
    slide: fit('slide', 1),
    duration: fit('duration', 3),
    jump: Math.round(fit('jump', 0)),
    vibrato: fit('vibrato', 2),
    brightness: fit('brightness', 2),
    // Más decimales no se oyen y alargan los enlaces
    traits: {
      ...sfx.traits,
      ...Object.fromEntries(Object.entries(sfx.traits).flatMap(([key, v]) => (typeof v === 'number' ? [[key, round(v, 3)]] : []))),
      notes: sfx.traits.notes.map(([semitones, length]) => [round(semitones, 2), round(length, 3)]),
    },
  };
}

/** Variante nueva de una categoría. */
export function generateSfx(category: CategoryId, seed = randomSeed()): Sfx {
  const r = new Rng(seed);
  const recipe = RECIPES[category](r);
  return tidy({
    category,
    slide: 0,
    jump: 0,
    vibrato: 0,
    ...recipe,
    traits: { ...DEFAULT_TRAITS, ...recipe.traits, seed: Math.floor(r.next() * 0xffffffff) },
  });
}

/** Hermano cercano de un efecto: mismo carácter, pequeñas diferencias. */
export function mutateSfx(sfx: Sfx, seed = randomSeed()): Sfx {
  const r = new Rng(seed);
  const vary = (v: number, amount: number): number => v * r.range(1 - amount, 1 + amount);
  return tidy({
    ...sfx,
    pitch: sfx.pitch + r.range(-2.5, 2.5),
    slide: sfx.slide === 0 ? 0 : vary(sfx.slide, 0.2),
    duration: vary(sfx.duration, 0.15),
    jump: sfx.jump !== 0 && r.chance(0.25) ? sfx.jump + r.pick([-2, -1, 1, 2]) : sfx.jump,
    vibrato: sfx.vibrato === 0 ? 0 : sfx.vibrato + r.range(-0.08, 0.08),
    brightness: sfx.brightness + r.range(-0.08, 0.08),
    traits: {
      ...sfx.traits,
      hold: clamp(vary(sfx.traits.hold, 0.25), 0, 0.95),
      decay: vary(sfx.traits.decay, 0.2),
      noise: clamp(vary(sfx.traits.noise, 0.25), 0, 1),
      thump: clamp(vary(sfx.traits.thump, 0.25), 0, 1),
      seed: Math.floor(r.next() * 0xffffffff),
    },
  });
}
