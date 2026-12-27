import { Rng } from './rng.ts';

/**
 * Piezas básicas de síntesis. Todo es cálculo puro sobre números, sin WebAudio: lo que suena en
 * la app y lo que se exporta sale de la misma función, y se puede probar en Node.
 */

export const SAMPLE_RATE = 44100;

export const midiToHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

/** Redondea los saltos bruscos de la onda; sin esto los agudos suenan metálicos (aliasing). */
function polyBlep(phase: number, dt: number): number {
  if (phase < dt) {
    const t = phase / dt;
    return t + t - t * t - 1;
  }
  if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

export function square(phase: number, dt: number, duty: number): number {
  let v = phase < duty ? 1 : -1;
  v += polyBlep(phase, dt);
  let fall = phase - duty;
  if (fall < 0) fall += 1;
  v -= polyBlep(fall, dt);
  // Una onda de pulso estrecho queda descentrada: se le resta la media
  return v - (2 * duty - 1);
}

export function sawtooth(phase: number, dt: number): number {
  return 2 * phase - 1 - polyBlep(phase, dt);
}

/** Empieza en 0 y sube, para que la nota no arranque con un chasquido. */
export function triangle(phase: number): number {
  const p = phase + 0.25;
  return 1 - 4 * Math.abs((p >= 1 ? p - 1 : p) - 0.5);
}

/** Ruido retro: un valor al azar que se mantiene hasta el siguiente "tic" de su reloj. */
export class Noise {
  private rng: Rng;
  private acc = 1;
  private value = 0;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  /** `step` = tics por muestra. 1 o más es ruido blanco; cuanto menor, más grave y rugoso. */
  next(step: number): number {
    this.acc += step;
    if (this.acc >= 1) {
      this.acc -= Math.floor(this.acc);
      this.value = this.rng.next() * 2 - 1;
    }
    return this.value;
  }
}

/** Filtro de estado variable (TPT): estable aunque la frecuencia de corte se mueva en cada muestra. */
export class Filter {
  low = 0;
  band = 0;
  high = 0;
  private s1 = 0;
  private s2 = 0;
  private k = 1;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;

  set(cutoff: number, q: number, sampleRate: number): this {
    const g = Math.tan((Math.PI * clamp(cutoff, 10, sampleRate * 0.47)) / sampleRate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  }

  tick(x: number): void {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.low = v2;
    this.band = v1;
    this.high = x - this.k * v1 - v2;
  }
}

/** Caída de 1 a 0 exacto. `k` = 0 es una recta; cuanto mayor, más percusiva. */
export function decayCurve(x: number, k: number): number {
  if (x <= 0) return 1;
  if (x >= 1) return 0;
  if (k < 0.01) return 1 - x;
  const end = Math.exp(-k);
  return (Math.exp(-k * x) - end) / (1 - end);
}

/**
 * Volumen percibido (0–1): el tramo más fuerte, tras un realce de agudos y un recorte de graves que
 * imitan al oído. Un pitido y un golpe con el mismo pico no suenan igual de fuertes. El tramo es de
 * 50 ms, que va bien para efectos; la música se mide con tramos más largos.
 */
export function loudness(samples: Float32Array, sampleRate = SAMPLE_RATE, seconds = 0.05): number {
  const win = Math.max(1, Math.min(samples.length, Math.round(sampleRate * seconds)));
  const hop = Math.max(1, win >> 2);
  const shelf = new Filter().set(1700, 0.7, sampleRate);
  const lows = new Filter().set(90, 0.6, sampleRate);
  const energy = new Float64Array(Math.ceil(samples.length / hop));
  for (let i = 0; i < samples.length; i++) {
    shelf.tick(samples[i]);
    lows.tick(samples[i] + shelf.high * 0.6);
    energy[Math.floor(i / hop)] += lows.high * lows.high;
  }
  const span = Math.max(1, Math.round(win / hop));
  let best = 0;
  for (let i = 0; i < energy.length; i++) {
    let sum = 0;
    for (let j = 0; j < span && i + j < energy.length; j++) sum += energy[i + j];
    if (sum > best) best = sum;
  }
  return Math.sqrt(best / win);
}

export function peak(samples: Float32Array): number {
  let max = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > max) max = v;
  }
  return max;
}
