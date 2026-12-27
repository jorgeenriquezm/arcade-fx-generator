import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateSfx } from '../src/audio/categories.ts';
import { SAMPLE_RATE } from '../src/audio/dsp.ts';
import { encodeAudio } from '../src/audio/encode.ts';
import { createSong } from '../src/audio/music/compose.ts';
import { renderSong } from '../src/audio/music/render.ts';
import { renderSfx } from '../src/audio/sfx.ts';

const tone = (length: number, hz = 440): Float32Array =>
  new Float32Array(length).map((_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE));

const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

/** Lo que un reproductor lee para saber qué parte del MP3 es relleno. */
function readMp3(bytes: Uint8Array): { frames: number; delay: number; padding: number; note: number[] } {
  const all = text(bytes);
  const start = 10 + ((bytes[8] << 7) | bytes[9]);
  assert.equal(all.slice(0, 3), 'ID3');
  // Tras la etiqueta empieza una trama MPEG-1 capa III, y en ella va la cabecera de LAME
  assert.equal(((bytes[start] << 8) | bytes[start + 1]) & 0xfffe, 0xfffa);
  const tag = start + 21;
  assert.equal(all.slice(tag, tag + 4), 'Xing');
  assert.equal(all.slice(tag + 120, tag + 129), 'LAME3.100');
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  assert.equal(view.getUint32(tag + 12), bytes.length - start, 'el tamaño apuntado es el del audio');
  const trim = (bytes[tag + 141] << 16) | (bytes[tag + 142] << 8) | bytes[tag + 143];
  const note = /iTunSMPB\0 00000000 (\w{8}) (\w{8}) (\w{16})/.exec(all)!.slice(1).map((hex) => parseInt(hex, 16));
  return { frames: view.getUint32(tag + 8), delay: trim >> 12, padding: trim & 0xfff, note };
}

test('el MP3 dice exactamente qué parte es sonido, sea cual sea la duración', async () => {
  for (const length of [1, 100, 575, 576, 577, 1151, 1152, 1153, 5000, 44100, 61111]) {
    const { frames, delay, padding, note } = readMp3(await encodeAudio(tone(length), 'mp3'));
    assert.equal(frames * 1152 - delay - padding, length, `${length} muestras`);
    // Con menos, el decodificador no llega al final; con una trama entera o más, Safari recorta de la cuenta
    assert.ok(padding >= 529 && padding < 1152, `${length} muestras: relleno de ${padding}`);
    assert.deepEqual(note, [delay, padding, length], 'la nota para Safari dice lo mismo');
  }
});

/** Muestras que declara un OGG: van en la última página. */
function oggLength(bytes: Uint8Array): number {
  const last = text(bytes).lastIndexOf('OggS');
  return Number(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(last + 6, true));
}

test('el OGG de una música dura justo el loop, y el de un efecto lleva un poco de silencio al final', async () => {
  for (const length of [1, 100, 5000, 44100, 130000]) {
    assert.equal(oggLength(await encodeAudio(tone(length), 'ogg')), length + 128);
    assert.equal(oggLength(await encodeAudio(tone(length), 'ogg', true)), length);
  }
});

test('codificar dos sonidos a la vez no los mezcla', async () => {
  const jobs = [tone(20000, 300), tone(9000, 900)].flatMap((samples) => (['mp3', 'ogg'] as const).map((format) => ({ samples, format })));
  const apart: Uint8Array[] = [];
  for (const { samples, format } of jobs) apart.push(await encodeAudio(samples, format));
  const together = await Promise.all(jobs.map(({ samples, format }) => encodeAudio(samples, format)));
  // El número de serie de un OGG cambia cada vez, así que en ellos se compara la duración
  jobs.forEach(({ format }, i) => {
    if (format === 'mp3') assert.deepEqual(together[i], apart[i]);
    else assert.equal(oggLength(together[i]), oggLength(apart[i]));
  });
});

test('comprimido pesa mucho menos que en WAV', async () => {
  const song = renderSong(createSong({ mood: 'epic', bpm: 150, energy: 0.6, variation: 0.4, bars: 2 }, 4));
  const wav = await encodeAudio(song, 'wav');
  for (const format of ['mp3', 'ogg'] as const) {
    const { length } = await encodeAudio(song, format, true);
    assert.ok(length < wav.length / 5, `${format}: ${length} bytes frente a ${wav.length}`);
  }
});

const noFfmpeg = spawnSync('ffmpeg', ['-version']).error ? 'hace falta ffmpeg' : false;

test('al abrirlo con otro programa suena lo mismo y en el mismo sitio', { skip: noFfmpeg }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'fx-generator-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const decode = (bytes: Uint8Array): Float32Array => {
    const file = join(folder, 'audio');
    writeFileSync(file, bytes);
    const { stdout, stderr } = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(SAMPLE_RATE), '-'], { maxBuffer: 1 << 28 });
    assert.equal(stderr.toString(), '');
    return new Float32Array(new Uint8Array(stdout).buffer);
  };
  const sounds = [
    ...(['coin', 'jump', 'explosion', 'click'] as const).map((id) => ({ name: id as string, samples: renderSfx(generateSfx(id, 5)), loop: false })),
    { name: 'música', samples: renderSong(createSong({ mood: 'tense', bpm: 156, energy: 0.6, variation: 0.4, bars: 2 }, 5)), loop: true },
  ];
  for (const { name, samples, loop } of sounds)
    for (const format of ['mp3', 'ogg'] as const) {
      const back = decode(await encodeAudio(samples, format, loop));
      if (format === 'mp3' || loop) assert.equal(back.length, samples.length, `${name} ${format}: duración`);
      else assert.ok(back.length >= samples.length, `${name} ${format}: le falta el final`);
      let error = 0;
      let level = 0;
      samples.forEach((v, i) => {
        error += (v - back[i]) ** 2;
        level += v ** 2;
      });
      // Una sola muestra de desfase ya bajaría mucho de aquí en los sonidos agudos
      assert.ok(level / error > 40, `${name} ${format}: ${(10 * Math.log10(level / error)).toFixed(1)} dB`);
    }
});
