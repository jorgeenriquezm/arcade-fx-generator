import { serve } from '../../worker.ts';
import { loopLength, mixTracks, renderTrack } from './render.ts';
import { TRACKS, type Song, type TrackId } from './song.ts';

/**
 * Calcula la música fuera del hilo de la interfaz, para que los controles no se atasquen.
 * Guarda la última versión de cada pista: al tocar una nota solo se recalcula la suya.
 */

const cache = new Map<TrackId, { key: string; samples: Float32Array }>();

function track(song: Song, id: TrackId): Float32Array {
  const content = id === 'drums' ? song.drums : song.notes[id];
  const key = JSON.stringify([song.mood, song.instruments[id], song.key, song.bpm, song.bars, content]);
  const known = cache.get(id);
  if (known?.key === key) return known.samples;
  const samples = renderTrack(song, id);
  cache.set(id, { key, samples });
  return samples;
}

serve(
  (song: Song) => mixTracks(TRACKS.filter((t) => !song.muted[t.id]).map((t) => track(song, t.id)), loopLength(song)),
  (samples) => [samples.buffer],
);
