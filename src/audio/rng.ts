/**
 * Números aleatorios con semilla (mulberry32): la misma semilla da siempre el mismo sonido.
 * Así un efecto o una canción se guardan como unos pocos números y no como audio.
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }

  /** 0 ≤ x < 1 */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Entero entre min y max, ambos incluidos */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

export function randomSeed(): number {
  return (Math.random() * 0xffffffff) >>> 0;
}

/** Semilla derivada e independiente (por pista, por compás…): cambiar una no altera las demás. */
export function subSeed(seed: number, ...salts: number[]): number {
  let h = seed >>> 0;
  for (const salt of salts) {
    h = Math.imul(h ^ (salt + 0x9e3779b9 + (h << 6) + (h >>> 2)), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
  }
  return h;
}
