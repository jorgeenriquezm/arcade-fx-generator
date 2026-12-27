import { SAMPLE_RATE, clamp, loudness, midiToHz } from '../dsp.ts';
import { HITS, drumHit, type Hit } from './drums.ts';
import { INSTRUMENTS, chip, playNote, type Instrument } from './instruments.ts';
import { MOODS } from './moods.ts';
import { TRACKS, degreeToMidi, totalSteps, type MelodicTrack, type Song, type TrackId } from './song.ts';

/** Muestras que dura el loop. Las notas se colocan sobre esta medida, así que nunca sobra un hueco. */
export function loopLength(song: Pick<Song, 'bars' | 'bpm'>, sampleRate = SAMPLE_RATE): number {
  return Math.round((totalSteps(song) * 60 * sampleRate) / (song.bpm * 4));
}

export const songSeconds = (song: Pick<Song, 'bars' | 'bpm'>): number => loopLength(song) / SAMPLE_RATE;

/**
 * Suma un sonido al búfer. Lo que se pasa del final continúa por el principio: por eso el loop no
 * tiene corte, ni siquiera cuando la última nota sigue sonando.
 */
function mixIn(out: Float32Array, start: number, samples: Float32Array, gain = 1): void {
  let at = start % out.length;
  for (let i = 0; i < samples.length; i++) {
    out[at] += samples[i] * gain;
    if (++at === out.length) at = 0;
  }
}

/** Nota central de cada pista: ahí se iguala el volumen de los instrumentos */
const CENTER: Record<MelodicTrack, number> = { lead: 74, harmony: 62, bass: 43 };

/** Lo fuerte que suena un instrumento en una frase de tres notas, con la cola de cada una bajo la siguiente. */
function phraseLevel(instrument: Instrument, center: number): number {
  const step = SAMPLE_RATE / 4;
  const phrase = new Float32Array(step * 4);
  [-4, 0, 3].forEach((up, i) => mixIn(phrase, i * step, playNote(instrument, midiToHz(center + up), step * 0.94, SAMPLE_RATE)));
  return loudness(phrase, SAMPLE_RATE, 0.4);
}

const gains = new Map<string, number>();

/** Instrumento de una pista y su volumen: el mismo que tendría la voz del ánimo a la que sustituye. */
function instrumentOf(song: Song, track: MelodicTrack): { instrument: Instrument; gain: number } {
  const voice = MOODS[song.mood].voices[track];
  const id = song.instruments[track];
  if (id === 'mood') return { instrument: chip(voice), gain: voice.gain };
  const instrument = INSTRUMENTS[id];
  const key = `${song.mood} ${track} ${id}`;
  let gain = gains.get(key);
  if (gain === undefined) {
    gain = (voice.gain * phraseLevel(chip(voice), CENTER[track])) / phraseLevel(instrument, CENTER[track]);
    gains.set(key, gain);
  }
  return { instrument, gain };
}

// ---------------------------------------------------------------- pistas y mezcla

const stepToSample = (step: number, song: Song, length: number): number =>
  Math.round((step * length) / totalSteps(song));

/** Una pista entera, sin tener en cuenta si está silenciada. */
export function renderTrack(song: Song, track: TrackId, sampleRate = SAMPLE_RATE): Float32Array {
  const length = loopLength(song, sampleRate);
  const out = new Float32Array(length);
  if (track === 'drums') {
    song.drums.forEach((hits, step) => {
      const start = stepToSample(step, song, length);
      for (const hit of HITS) if (hits & hit) mixIn(out, start, drumHit(song.instruments.drums, hit, sampleRate));
    });
    return out;
  }

  const { instrument, gain } = instrumentOf(song, track);
  // Una melodía repite mucho las mismas notas: cada una se calcula una sola vez
  const known = new Map<string, Float32Array>();
  for (const note of song.notes[track]) {
    const start = stepToSample(note.start, song, length);
    const end = stepToSample(note.start + note.length, song, length);
    const gate = Math.max(1, Math.round((end - start) * 0.94));
    const midi = degreeToMidi(song, track, note.degree);
    const key = `${midi} ${gate}`;
    let samples = known.get(key);
    if (!samples) known.set(key, (samples = playNote(instrument, midiToHz(midi), gate, sampleRate)));
    mixIn(out, start, samples, gain);
  }
  const { echo } = MOODS[song.mood];
  return track === 'bass' ? out : addEcho(out, stepToSample(echo.steps, song, length), echo.gain);
}

/** Tres repeticiones cada vez más bajas, que también dan la vuelta por el principio del loop. */
function addEcho(dry: Float32Array, delay: number, gain: number): Float32Array {
  const out = dry.slice();
  let level = gain;
  for (let tap = 1; tap <= 3; tap++, level *= gain) {
    if (level < 0.01) break;
    let from = (((-delay * tap) % dry.length) + dry.length) % dry.length;
    for (let i = 0; i < out.length; i++) {
      out[i] += dry[from] * level;
      if (++from === dry.length) from = 0;
    }
  }
  return out;
}

/** Deja la música algo por debajo de los efectos y con margen para los picos */
const MASTER = 0.84;

/** Redondea los picos que se pasan en vez de cortarlos. */
function softClip(v: number): number {
  const a = Math.abs(v);
  if (a <= 0.7) return v;
  return Math.sign(v) * (0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
}

export function mixTracks(parts: readonly Float32Array[], length: number): Float32Array {
  const out = new Float32Array(length);
  for (const part of parts) for (let i = 0; i < length; i++) out[i] += part[i];
  for (let i = 0; i < length; i++) out[i] = softClip(out[i] * MASTER);
  return out;
}

export function renderSong(song: Song, sampleRate = SAMPLE_RATE): Float32Array {
  const parts = TRACKS.filter(({ id }) => !song.muted[id]).map(({ id }) => renderTrack(song, id, sampleRate));
  return mixTracks(parts, loopLength(song, sampleRate));
}

/** Una nota suelta, para oír lo que se dibuja en la rejilla. */
export function renderPreviewNote(song: Song, track: MelodicTrack, degree: number, sampleRate = SAMPLE_RATE): Float32Array {
  const { instrument, gain } = instrumentOf(song, track);
  const gate = Math.round(sampleRate * clamp(30 / song.bpm, 0.1, 0.22));
  return playNote(instrument, midiToHz(degreeToMidi(song, track, degree)), gate, sampleRate).map((v) => v * gain);
}

export const renderPreviewDrum = (song: Song, hit: Hit, sampleRate = SAMPLE_RATE): Float32Array =>
  drumHit(song.instruments.drums, hit, sampleRate).slice();

/** Muestra breve del instrumento de una pista: un acorde nota a nota o un compás corto de batería. */
export function renderTaste(song: Song, track: TrackId, sampleRate = SAMPLE_RATE): Float32Array {
  const parts =
    track === 'drums'
      ? ([1, 4, 2, 4] as const).map((hit) => renderPreviewDrum(song, hit, sampleRate))
      : [7, 9, 11].map((degree) => renderPreviewNote(song, track, degree, sampleRate));
  const step = Math.round(sampleRate * 0.16);
  const out = new Float32Array(Math.max(...parts.map((p, i) => i * step + p.length)));
  parts.forEach((p, i) => mixIn(out, i * step, p));
  return out;
}
