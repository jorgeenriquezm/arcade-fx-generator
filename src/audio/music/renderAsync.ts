import { remote } from '../../worker.ts';
import { renderSong } from './render.ts';
import type { Song } from './song.ts';

const inWorker = remote<Song, Float32Array>(() => new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' }));

/** El mismo cálculo que `renderSong`, pero sin bloquear la interfaz. Si el worker falla, se hace aquí. */
export const renderSongAsync = (song: Song): Promise<Float32Array> => inWorker(song).catch(() => renderSong(song));
