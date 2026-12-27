import type { Song } from '../audio/music/song.ts';
import type { Sfx } from '../audio/sfx.ts';
import { parseSfx, parseSong } from './validate.ts';

/** Lo que hay en pantalla sin guardar en el banco: así recargar la página no se lleva nada. */

const KEY = 'fx-generator:borrador';

interface Draft {
  sfx: Sfx | null;
  song: Song | null;
}

function read(): Draft {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { sfx?: unknown; song?: unknown };
    return { sfx: parseSfx(raw.sfx), song: parseSong(raw.song) };
  } catch {
    return { sfx: null, song: null };
  }
}

export const draft = read();

let timer = 0;

export function saveDraft(change: Partial<Draft>): void {
  Object.assign(draft, change);
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(draft));
    } catch {
      /* el borrador es una comodidad: si no cabe, no pasa nada */
    }
  }, 300);
}
