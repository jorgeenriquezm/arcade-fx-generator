import { SAMPLE_RATE } from './dsp.ts';

/** Formato de audio sprite que leen Phaser 3 y Phaser 4 (el mismo de la herramienta `audiosprite`). */
export interface SpriteJson {
  resources: string[];
  spritemap: Record<string, { start: number; end: number; loop: boolean }>;
}

export interface SpriteEntry {
  name: string;
  samples: Float32Array;
}

/** Cada sonido empieza en un múltiplo de 0,05 s: tiempos limpios en el JSON y exactos en el audio. */
const GRID = 0.05;
/** Silencio mínimo entre sonidos, para que ninguno se cuele en el siguiente */
const GAP = 0.05;

/** Une todos los efectos en un solo audio y apunta dónde empieza y acaba cada uno. */
export function buildSprite(entries: readonly SpriteEntry[], audioFile: string): { samples: Float32Array; json: SpriteJson } {
  const grid = Math.round(GRID * SAMPLE_RATE);
  const gap = Math.round(GAP * SAMPLE_RATE);
  let cursor = 0;
  const placed = entries.map(({ name, samples }) => {
    const start = Math.ceil(cursor / grid) * grid;
    cursor = start + samples.length + gap;
    return { name, samples, start };
  });

  const out = new Float32Array(Math.max(cursor, 1));
  for (const { samples, start } of placed) out.set(samples, start);

  const seconds = (sample: number): number => Number((sample / SAMPLE_RATE).toFixed(6));
  return {
    samples: out,
    json: {
      resources: [audioFile],
      spritemap: Object.fromEntries(
        placed.map(({ name, samples, start }) => [
          name,
          { start: seconds(start), end: seconds(start + samples.length), loop: false },
        ]),
      ),
    },
  };
}
