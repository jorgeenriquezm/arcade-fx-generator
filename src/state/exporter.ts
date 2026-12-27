import { FORMATS, type Format } from '../audio/formats.ts';
import type { SpriteJson } from '../audio/sprite.ts';
import { remote } from '../worker.ts';
import type { BankItem } from './bank.ts';

export interface ExportJob {
  /** Un sonido, todos sueltos en un ZIP, el ZIP para Phaser o solo su audio sprite */
  kind: 'item' | 'loose' | 'phaser' | 'sprite';
  items: readonly BankItem[];
  format: Format;
}

export interface Exported {
  data: Uint8Array<ArrayBuffer>;
  /** Las marcas del audio sprite */
  json?: SpriteJson;
}

/** Prepara una exportación en segundo plano. */
export const build = remote<ExportJob, Exported>(
  () => new Worker(new URL('./package.worker.ts', import.meta.url), { type: 'module' }),
);

// ---------------------------------------------------------------- formato elegido

const KEY = 'fx-generator:formato';

function remembered(): Format {
  try {
    const saved = localStorage.getItem(KEY);
    return FORMATS.find((f) => f === saved) ?? FORMATS[0];
  } catch {
    return FORMATS[0];
  }
}

let format = remembered();
const listeners = new Set<() => void>();

/** Formato en el que sale todo: descargas, ZIP, código de ejemplo y lo que carga el juego de prueba. */
export const exportFormat = {
  get: (): Format => format,
  set(next: Format): void {
    format = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* solo es una comodidad: valdrá hasta que se cierre la página */
    }
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): void {
    listeners.add(listener);
  },
};
