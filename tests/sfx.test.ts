import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, generateSfx, mutateSfx } from '../src/audio/categories.ts';
import { SAMPLE_RATE, loudness, peak } from '../src/audio/dsp.ts';
import { RANGES, WAVES, renderSfx, type Sfx, type SfxControl } from '../src/audio/sfx.ts';

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);

for (const { id } of CATEGORIES) {
  test(`${id}: suena limpio con cualquier semilla`, () => {
    for (const seed of SEEDS) {
      const sfx = generateSfx(id, seed);
      const samples = renderSfx(sfx);
      const where = `${id} semilla ${seed}`;
      assert.ok(samples.every(Number.isFinite), `${where}: muestras no válidas`);
      assert.ok(Math.abs(samples.length / SAMPLE_RATE - sfx.duration) < 0.001, `${where}: duración`);
      assert.ok(peak(samples) <= 0.9, `${where}: satura`);
      assert.ok(loudness(samples) > 0.08, `${where}: casi no se oye (${loudness(samples).toFixed(3)})`);
      // Empieza y acaba en silencio: si no, chasquea
      assert.ok(Math.abs(samples[0]) < 0.01, `${where}: chasquido al empezar`);
      assert.ok(Math.abs(samples[samples.length - 1]) < 0.01, `${where}: chasquido al acabar`);
      const mean = samples.reduce((sum, v) => sum + v, 0) / samples.length;
      assert.ok(Math.abs(mean) < 0.03, `${where}: componente continua ${mean.toFixed(3)}`);
    }
  });
}

test('los mismos datos dan siempre las mismas muestras, también tras guardarlos', () => {
  for (const { id } of CATEGORIES) {
    const sfx = generateSfx(id, 1234);
    assert.deepEqual(sfx, generateSfx(id, 1234));
    assert.deepEqual(renderSfx(sfx), renderSfx(JSON.parse(JSON.stringify(sfx)) as Sfx));
  }
});

test('pulsar dos veces la misma categoría da sonidos distintos', () => {
  for (const { id } of CATEGORIES) assert.notDeepEqual(generateSfx(id, 1), generateSfx(id, 2));
});

test('mutar conserva el carácter y cambia poco', () => {
  for (const { id } of CATEGORIES) {
    const sfx = generateSfx(id, 99);
    const other = mutateSfx(sfx, 5);
    assert.equal(other.category, sfx.category);
    assert.equal(other.wave, sfx.wave);
    assert.deepEqual(other.traits.notes, sfx.traits.notes);
    assert.ok(Math.abs(other.pitch - sfx.pitch) <= 2.6);
    assert.ok(Math.abs(other.duration / sfx.duration - 1) <= 0.16);
    assert.notDeepEqual(renderSfx(other), renderSfx(sfx));
  }
});

/** Diferencia entre dos sonidos, relativa a su nivel (0 = idénticos). */
function difference(a: Float32Array, b: Float32Array): number {
  const n = Math.max(a.length, b.length);
  let diff = 0;
  let level = 0;
  for (let i = 0; i < n; i++) {
    diff += ((a[i] ?? 0) - (b[i] ?? 0)) ** 2;
    level += (a[i] ?? 0) ** 2 + (b[i] ?? 0) ** 2;
  }
  return Math.sqrt(diff / (level || 1));
}

test('ningún control es decorativo: todos cambian el sonido, sea cual sea la onda', () => {
  const nudges: Record<SfxControl, number> = {
    pitch: 5,
    slide: 12,
    duration: 0.2,
    jump: 7,
    vibrato: 0.5,
    brightness: -0.3,
  };
  for (const airy of [false, true]) {
    for (const wave of airy ? (['noise'] as const) : WAVES) {
      const base = generateSfx('beep', 8);
      const sfx: Sfx = { ...base, wave, pitch: 70, duration: 0.4, brightness: 0.6, traits: { ...base.traits, airy } };
      const before = renderSfx(sfx);
      for (const [key, by] of Object.entries(nudges) as [SfxControl, number][]) {
        const change = difference(before, renderSfx({ ...sfx, [key]: sfx[key] + by }));
        assert.ok(change > 0.1, `${wave}${airy ? ' (aire)' : ''}: "${key}" apenas cambia nada (${change.toFixed(3)})`);
      }
    }
  }
});

test('aguanta los extremos de todos los controles', () => {
  for (const wave of WAVES) {
    for (let corner = 0; corner < 64; corner++) {
      const base = generateSfx('hurt', corner);
      const pick = (key: SfxControl, bit: number): number => (corner & bit ? RANGES[key].max : RANGES[key].min);
      const samples = renderSfx({
        ...base,
        wave,
        pitch: pick('pitch', 1),
        slide: pick('slide', 2),
        duration: corner & 4 ? 0.5 : RANGES.duration.min,
        jump: pick('jump', 8),
        vibrato: pick('vibrato', 16),
        brightness: pick('brightness', 32),
      });
      assert.ok(samples.every(Number.isFinite), `${wave} esquina ${corner}: muestras no válidas`);
      assert.ok(peak(samples) <= 0.9 && peak(samples) > 0.02, `${wave} esquina ${corner}: pico ${peak(samples)}`);
    }
  }
});
