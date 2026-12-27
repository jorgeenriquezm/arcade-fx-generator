import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, generateSfx } from '../src/audio/categories.ts';
import { SAMPLE_RATE } from '../src/audio/dsp.ts';
import { FORMATS } from '../src/audio/formats.ts';
import { createSong } from '../src/audio/music/compose.ts';
import { loopLength } from '../src/audio/music/render.ts';
import { renderSfx } from '../src/audio/sfx.ts';
import { buildSprite, type SpriteJson } from '../src/audio/sprite.ts';
import { encodeWav } from '../src/audio/wav.ts';
import type { BankItem } from '../src/state/bank.ts';
import { looseZip, phaserZip, spriteFiles } from '../src/state/package.ts';
import { phaserSnippet } from '../src/state/snippet.ts';
import { crc32 } from '../src/state/zip.ts';

const decoder = new TextDecoder();

function readWav(bytes: Uint8Array): { sampleRate: number; samples: Int16Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number): string => decoder.decode(bytes.subarray(at, at + 4));
  assert.equal(tag(0), 'RIFF');
  assert.equal(view.getUint32(4, true), bytes.length - 8);
  assert.equal(tag(8), 'WAVE');
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(tag(36), 'data');
  const size = view.getUint32(40, true);
  assert.equal(size, bytes.length - 44);
  const samples = new Int16Array(size / 2).map((_, i) => view.getInt16(44 + i * 2, true));
  return { sampleRate: view.getUint32(24, true), samples };
}

/** Lee un ZIP por su índice, como haría cualquier descompresor. */
function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  const files = new Map<string, Uint8Array>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    assert.equal(view.getUint32(local, true), 0x04034b50);
    const from = local + 30 + view.getUint16(local + 26, true);
    const data = bytes.subarray(from, from + size);
    assert.equal(crc32(data), view.getUint32(at + 16, true), `${name}: CRC`);
    files.set(name, data);
    at += 46 + nameLength;
  }
  return files;
}

const song = createSong({ mood: 'epic', bpm: 150, energy: 0.6, variation: 0.4, bars: 2 }, 4);
const bank: BankItem[] = [
  ...CATEGORIES.map(({ id }, i): BankItem => ({ id: `s${i}`, name: id, kind: 'sfx', sfx: generateSfx(id, i + 1) })),
  { id: 'm1', name: 'tema-principal', kind: 'song', song },
];

test('el WAV guarda las muestras con su frecuencia', () => {
  const samples = renderSfx(generateSfx('coin', 1));
  const wav = readWav(encodeWav(samples));
  assert.equal(wav.sampleRate, SAMPLE_RATE);
  assert.equal(wav.samples.length, samples.length);
  for (let i = 0; i < samples.length; i += 97) assert.ok(Math.abs(wav.samples[i] / 32767 - samples[i]) < 1e-4);
});

test('lo que marca el JSON del sprite es exactamente cada sonido', async () => {
  const { audio, json } = await spriteFiles(bank, 'wav');
  const { samples } = readWav(audio);
  assert.deepEqual(json.resources, ['sfx.wav']);
  assert.deepEqual(Object.keys(json.spritemap).sort(), CATEGORIES.map((c) => c.id).sort());
  for (const item of bank) {
    if (item.kind !== 'sfx') continue;
    const { start, end, loop } = json.spritemap[item.name];
    const original = renderSfx(item.sfx);
    const from = Math.round(start * SAMPLE_RATE);
    assert.equal(loop, false);
    assert.equal(Math.round(end * SAMPLE_RATE) - from, original.length, item.name);
    for (let i = 0; i < original.length; i += 53) {
      assert.ok(Math.abs(samples[from + i] / 32767 - original[i]) < 1e-4, `${item.name}: no coincide en ${i}`);
    }
  }
});

test('en el sprite hay silencio entre un sonido y el siguiente', () => {
  const { samples, json } = buildSprite(
    ['a', 'b', 'c'].map((name, i) => ({ name, samples: new Float32Array(3000 + i * 777).fill(0.5) })),
    'x.wav',
  );
  const marks = Object.values(json.spritemap);
  for (let i = 1; i < marks.length; i++) {
    assert.ok(marks[i].start - marks[i - 1].end >= 0.05);
    assert.equal(samples[Math.round(marks[i].start * SAMPLE_RATE) - 1], 0);
  }
});

test('el ZIP de Phaser lleva sprite, JSON, músicas e instrucciones, todo en el formato elegido', async () => {
  // Con unos pocos efectos basta: aquí importa qué va dentro
  const few = bank.filter((i) => ['coin', 'hurt', 'tema-principal'].includes(i.name));
  const signatures = { mp3: 'ID3', ogg: 'Ogg', wav: 'RIF' };
  for (const format of FORMATS) {
    const files = readZip(await phaserZip(few, format));
    assert.deepEqual([...files.keys()], [`audio/sfx.${format}`, 'audio/sfx.json', `audio/tema-principal.${format}`, 'LEEME.txt']);
    for (const name of [`audio/sfx.${format}`, `audio/tema-principal.${format}`]) {
      assert.equal(decoder.decode(files.get(name)!.subarray(0, 3)), signatures[format], name);
    }
    const json = JSON.parse(decoder.decode(files.get('audio/sfx.json'))) as SpriteJson;
    assert.deepEqual(json.resources, [`sfx.${format}`]);
    assert.deepEqual(Object.keys(json.spritemap), ['coin', 'hurt']);
    const readme = decoder.decode(files.get('LEEME.txt'));
    assert.match(readme, /playAudioSprite\('sfx', 'coin'\)/);
    assert.ok(readme.includes(`assets/audio/sfx.${format}'`) && readme.includes(`assets/audio/tema-principal.${format}'`));
  }
});

test('la música sin comprimir dura exactamente un loop', async () => {
  const files = readZip(await phaserZip(bank.filter((i) => i.kind === 'song'), 'wav'));
  assert.equal(readWav(files.get('audio/tema-principal.wav')!).samples.length, loopLength(song));
});

test('un banco solo con música no genera un sprite vacío', async () => {
  const songs = bank.filter((i) => i.kind === 'song');
  const files = readZip(await phaserZip(songs, 'wav'));
  assert.deepEqual([...files.keys()], ['audio/tema-principal.wav', 'LEEME.txt']);
  assert.doesNotMatch(phaserSnippet(songs, 'wav'), /audioSprite/);
});

test('el ZIP de sueltos lleva un archivo por sonido', async () => {
  const files = readZip(await looseZip(bank, 'wav'));
  assert.equal(files.size, bank.length);
  assert.ok(files.has('coin.wav') && files.has('tema-principal.wav'));
});
