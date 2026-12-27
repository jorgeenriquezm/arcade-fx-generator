import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SAMPLE_RATE, loudness, midiToHz, peak } from '../src/audio/dsp.ts';
import { createSong, rerollSong, rerollTrack, setMood, setParams } from '../src/audio/music/compose.ts';
import { HITS, KIT_IDS, drumHit } from '../src/audio/music/drums.ts';
import { INSTRUMENTS, INSTRUMENT_IDS, playNote } from '../src/audio/music/instruments.ts';
import { MOODS, MOOD_IDS } from '../src/audio/music/moods.ts';
import { loopLength, renderSong, renderTrack } from '../src/audio/music/render.ts';
import {
  BAR_OPTIONS,
  DEFAULT_INSTRUMENTS,
  MELODIC_TRACKS,
  ROWS,
  chordsOf,
  isChordTone,
  putNote,
  totalSteps,
  type Instruments,
  type Note,
  type Song,
} from '../src/audio/music/song.ts';
import { parseSong } from '../src/state/validate.ts';

const base = { mood: 'happy', bpm: 132, energy: 0.6, variation: 0.4, bars: 4 } as const;

function assertPlayable(song: Song, where: string): void {
  const total = totalSteps(song);
  for (const track of MELODIC_TRACKS) {
    let free = 0;
    for (const n of song.notes[track]) {
      assert.ok(Number.isInteger(n.start) && Number.isInteger(n.length) && Number.isInteger(n.degree), `${where} ${track}`);
      assert.ok(n.start >= free, `${where} ${track}: dos notas a la vez en el paso ${n.start}`);
      assert.ok(n.length >= 1 && n.start + n.length <= total, `${where} ${track}: la nota se sale del loop`);
      assert.ok(n.degree >= 0 && n.degree < ROWS, `${where} ${track}: fuera de la rejilla (${n.degree})`);
      free = n.start + n.length;
    }
  }
  assert.equal(song.drums.length, total, `${where}: batería`);
}

test('cualquier combinación de parámetros da una canción que cabe en la rejilla', () => {
  for (const mood of MOOD_IDS)
    for (const bars of BAR_OPTIONS)
      for (const energy of [0, 0.2, 0.4, 0.6, 0.8, 1])
        for (const variation of [0, 0.3, 0.5, 0.7, 1])
          for (let seed = 1; seed <= 6; seed++) {
            const song = createSong({ mood, bpm: 120, energy, variation, bars }, seed * 131);
            assertPlayable(song, `${mood} ${bars}c e${energy} v${variation} s${seed}`);
            assert.equal(chordsOf(song).length, bars * 2);
          }
});

test('las notas en tiempo fuerte pertenecen al acorde', () => {
  let strong = 0;
  let inChord = 0;
  for (const mood of MOOD_IDS)
    for (let seed = 1; seed <= 60; seed++) {
      const song = createSong({ ...base, mood }, seed);
      const chords = chordsOf(song);
      for (const n of song.notes.lead) {
        if (n.start % 4) continue;
        strong++;
        if (isChordTone(n.degree, chords[Math.floor(n.start / 8)])) inChord++;
      }
    }
  assert.ok(inChord / strong > 0.95, `solo el ${((100 * inChord) / strong).toFixed(1)} %`);
});

test('la melodía se mueve, pero sin saltos imposibles de tararear', () => {
  for (const mood of MOOD_IDS)
    for (let seed = 1; seed <= 60; seed++) {
      const { lead } = createSong({ ...base, mood }, seed).notes;
      assert.ok(new Set(lead.map((n) => n.degree)).size >= 3, `${mood} ${seed}: casi siempre la misma nota`);
      for (let i = 1; i < lead.length; i++) {
        const leap = Math.abs(lead[i].degree - lead[i - 1].degree);
        assert.ok(leap <= 8, `${mood} ${seed}: salto de ${leap} notas`);
      }
    }
});

const hits = (song: Song): number =>
  song.notes.lead.length + song.notes.harmony.length + song.notes.bass.length + song.drums.filter(Boolean).length;

test('más energía, más notas', () => {
  for (const mood of MOOD_IDS) {
    const average = (energy: number): number => {
      let sum = 0;
      for (let seed = 1; seed <= 30; seed++) sum += hits(createSong({ ...base, mood, energy }, seed));
      return sum / 30;
    };
    const steps = [0, 0.25, 0.5, 0.75, 1].map(average);
    for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1], `${mood}: ${steps.map(Math.round).join(' → ')}`);
  }
});

const rhythm = (song: Song, bar: number): string =>
  song.notes.lead.filter((n) => Math.floor(n.start / 16) === bar).map((n) => n.start % 16).join(',');

test('sin variación los compases repiten el ritmo; con toda, cambian', () => {
  let distinct = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const still = createSong({ ...base, variation: 0 }, seed);
    assert.equal(new Set([0, 1, 2, 3].map((b) => rhythm(still, b))).size, 1);
    distinct += new Set([0, 1, 2, 3].map((b) => rhythm(createSong({ ...base, variation: 1 }, seed), b))).size;
  }
  assert.ok(distinct / 30 > 2.8, `media de compases distintos: ${distinct / 30}`);
});

test('bloquear una pista la protege de todo', () => {
  const song = createSong(base, 42);
  song.locked.lead = true;
  const { lead } = song.notes;
  const again = rerollSong(song, 7);
  assert.deepEqual(again.notes.lead, lead);
  assert.deepEqual(chordsOf(again), chordsOf(song), 'los acordes de la melodía bloqueada también se quedan');
  assert.equal(again.key, song.key);
  assert.notDeepEqual(again.notes.bass, song.notes.bass);
  assert.deepEqual(setParams(song, { energy: 1, variation: 1 }).notes.lead, lead);
  assert.deepEqual(setMood(song, 'sad').notes.lead, lead);
});

test('regenerar una pista deja las demás como estaban', () => {
  const song = createSong(base, 42);
  const next = rerollTrack(song, 'lead', 555);
  assert.notDeepEqual(next.notes.lead, song.notes.lead);
  assert.deepEqual(next.notes.bass, song.notes.bass);
  assert.deepEqual(next.notes.harmony, song.notes.harmony);
  assert.deepEqual(next.drums, song.drums);
  assert.deepEqual(next.locked, song.locked);
});

test('al alargar el loop, una pista bloqueada se repite; al acortarlo, se recorta', () => {
  const song = createSong(base, 42);
  song.locked.lead = true;
  song.locked.drums = true;
  const long = setParams(song, { bars: 8 });
  assertPlayable(long, 'alargado');
  assert.equal(long.notes.lead.length, song.notes.lead.length * 2);
  assert.deepEqual(long.drums, [...song.drums, ...song.drums]);
  assertPlayable(setParams(song, { bars: 2 }), 'acortado');
});

test('mover el tempo no cambia ni una nota', () => {
  const song = createSong(base, 42);
  const fast = setParams(song, { bpm: 180 });
  assert.deepEqual(fast.notes, song.notes);
  assert.deepEqual(fast.drums, song.drums);
});

test('poner una nota recorta o quita las que pisa', () => {
  const notes: Note[] = [
    { start: 0, length: 4, degree: 1 },
    { start: 4, length: 2, degree: 2 },
    { start: 8, length: 2, degree: 3 },
  ];
  assert.deepEqual(putNote(notes, { start: 2, length: 4, degree: 9 }), [
    { start: 0, length: 2, degree: 1 },
    { start: 2, length: 4, degree: 9 },
    { start: 8, length: 2, degree: 3 },
  ]);
});

test('el loop dura lo justo y no chasquea al volver a empezar', () => {
  for (const mood of MOOD_IDS) {
    const song = createSong({ mood, bpm: 137, energy: MOODS[mood].energy, variation: 0.5, bars: 2 }, 9);
    const mix = renderSong(song);
    assert.equal(mix.length, loopLength(song));
    assert.ok(Math.abs(mix.length / SAMPLE_RATE - (2 * 4 * 60) / 137) < 0.001);
    assert.ok(mix.every(Number.isFinite));
    assert.ok(peak(mix) < 0.96);
    // El salto del final al principio debe ser como los que ya hay dentro de la onda
    let biggest = 0;
    for (let i = 1; i < mix.length; i++) biggest = Math.max(biggest, Math.abs(mix[i] - mix[i - 1]));
    assert.ok(Math.abs(mix[0] - mix[mix.length - 1]) <= biggest, `${mood}: corte en el loop`);
  }
});

test('la cola de la última nota continúa por el principio del loop', () => {
  const song = createSong({ ...base, bars: 2 }, 3);
  song.notes = { lead: [{ start: 31, length: 1, degree: 7 }], harmony: [], bass: [] };
  const track = renderTrack(song, 'lead');
  const start = track.subarray(0, 1000);
  assert.ok(peak(start) > 0.001, 'el eco y la caída de la nota deberían oírse al volver a empezar');
});

test('silenciar una pista la quita de la mezcla', () => {
  const song = createSong(base, 42);
  const solo: Song = { ...song, muted: { lead: true, harmony: true, bass: true, drums: true } };
  assert.equal(peak(renderSong(solo)), 0);
});

// ---------------------------------------------------------------- instrumentos

const decibels = (ratio: number): number => 20 * Math.log10(ratio);

/** Cuánto se desvía una nota de su tono, en centésimas de semitono: busca el periodo con el que mejor se repite. */
function detuning(samples: Float32Array, hz: number): number {
  const from = Math.round(SAMPLE_RATE * 0.1);
  const span = Math.round(SAMPLE_RATE * 0.2);
  const cycles = Math.max(1, Math.min(10, Math.floor((span * hz) / SAMPLE_RATE / 2)));
  const expected = (cycles * SAMPLE_RATE) / hz;
  const match = (lag: number): number => {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let i = from; i < from + span; i++) {
      ab += samples[i] * samples[i + lag];
      aa += samples[i] ** 2;
      bb += samples[i + lag] ** 2;
    }
    return ab / Math.sqrt(aa * bb);
  };
  let best = 0;
  for (let lag = Math.floor(expected * 0.98); lag <= expected * 1.02; lag++) if (!best || match(lag) > match(best)) best = lag;
  const [before, at, after] = [match(best - 1), match(best), match(best + 1)];
  return 1200 * Math.log2(expected / (best + (before - after) / (2 * (before - 2 * at + after))));
}

test('todos los instrumentos afinan', () => {
  // Desde Do3: por debajo, la campana no tiene una nota clara, como las de verdad
  for (const id of INSTRUMENT_IDS)
    for (const midi of [48, 57, 69, 81]) {
      const cents = detuning(playNote(INSTRUMENTS[id], midiToHz(midi), SAMPLE_RATE / 2, SAMPLE_RATE), midiToHz(midi));
      assert.ok(Math.abs(cents) < 8, `${id} en ${midi}: ${cents.toFixed(1)} centésimas`);
    }
});

test('ninguna nota chasquea, ni la más grave ni la más aguda ni la más corta', () => {
  for (const id of INSTRUMENT_IDS)
    for (const midi of [36, 60, 91])
      for (const gate of [1, 300, 9000]) {
        const note = playNote(INSTRUMENTS[id], midiToHz(midi), gate, SAMPLE_RATE);
        const where = `${id} en ${midi}, ${gate} muestras`;
        assert.ok(note.every(Number.isFinite), `${where}: muestras no válidas`);
        assert.ok(Math.abs(note[0]) < 0.02, `${where}: empieza de golpe`);
        assert.ok(Math.abs(note[note.length - 1]) < 0.02, `${where}: acaba de golpe`);
      }
});

test('cambiar de instrumento no cambia el volumen de la pista', () => {
  for (const [i, mood] of (['happy', 'tense'] as const).entries()) {
    const song = createSong({ ...base, mood, bars: 2 }, 11);
    for (const track of MELODIC_TRACKS) {
      const level = (instrument: Instruments['lead']): number =>
        loudness(renderTrack({ ...song, instruments: { ...song.instruments, [track]: instrument } }, track), SAMPLE_RATE, 0.4);
      const own = level('mood');
      // La mitad con cada ánimo: se prueban todos sin que tarde
      for (const id of INSTRUMENT_IDS.filter((_, n) => n % 2 === i)) {
        const change = decibels(level(id) / own);
        assert.ok(Math.abs(change) < 4, `${mood}, ${id} en ${track}: ${change.toFixed(1)} dB`);
      }
    }
  }
});

test('las baterías son distintas, pero cada golpe suena igual de fuerte en todas', () => {
  for (const hit of HITS) {
    const own = drumHit('console', hit);
    for (const kit of KIT_IDS) {
      const samples = drumHit(kit, hit);
      assert.ok(samples.every(Number.isFinite) && peak(samples) < 1, `${kit} ${hit}`);
      assert.ok(Math.abs(samples[samples.length - 1]) < 0.001, `${kit} ${hit}: acaba de golpe`);
      assert.ok(Math.abs(decibels(loudness(samples) / loudness(own))) < 0.5, `${kit} ${hit}: volumen`);
      if (kit !== 'console') assert.notDeepEqual(samples, own);
    }
  }
});

test('las colas largas también dan la vuelta al loop', () => {
  const song = createSong({ ...base, bars: 2 }, 3);
  song.notes = { lead: [], harmony: [], bass: [{ start: 31, length: 1, degree: 7 }] };
  song.instruments = { ...song.instruments, bass: 'bell' };
  const track = renderTrack(song, 'bass');
  assert.equal(track.length, loopLength(song));
  assert.ok(peak(track.subarray(0, SAMPLE_RATE / 4)) > 0.01);
});

test('el instrumento elegido se queda al generar otra canción o cambiar de ánimo', () => {
  const instruments: Instruments = { lead: 'flute', harmony: 'organ', bass: 'mood', drums: 'acoustic' };
  const song: Song = { ...createSong(base, 42), instruments };
  for (const next of [rerollSong(song, 7), rerollTrack(song, 'lead', 7), setMood(song, 'sad'), setParams(song, { bars: 8, energy: 1 })]) {
    assert.deepEqual(next.instruments, instruments);
  }
});

test('una canción guardada antes de que hubiera instrumentos sigue sonando como entonces', () => {
  const song = createSong(base, 42);
  const { instruments, ...old } = song;
  assert.deepEqual(instruments, DEFAULT_INSTRUMENTS);
  assert.deepEqual(parseSong(JSON.parse(JSON.stringify(old))), song);
  // Y un instrumento que no existe no la estropea
  assert.deepEqual(parseSong({ ...song, instruments: { lead: 'arpa', drums: 7 } })?.instruments, DEFAULT_INSTRUMENTS);
});
