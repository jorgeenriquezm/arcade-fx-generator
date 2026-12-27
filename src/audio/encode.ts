import { SAMPLE_RATE } from './dsp.ts';
import type { Format } from './formats.ts';
import { finishMp3, margins } from './mp3.ts';
import { encodeWav } from './wav.ts';

/** Guarda lo que cuesta crear. Si falla (sin conexión, por ejemplo), la próxima vez lo vuelve a intentar. */
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let made: Promise<T> | undefined;
  return () =>
    (made ??= make().catch((error: unknown) => {
      made = undefined;
      throw error;
    }));
}

// Los codificadores pesan 800 kB: solo se descargan al exportar en OGG o MP3
const oggEncoder = once(async () => (await import('wasm-media-encoders')).createOggEncoder());
const mp3Encoder = once(async () => (await import('wasm-media-encoders')).createMp3Encoder());

/** `encode` y `finalize` devuelven memoria del codificador: hay que copiarla antes de volver a usarlo. */
function run(codec: { encode(samples: Float32Array[]): Uint8Array; finalize(): Uint8Array }, samples: Float32Array): Uint8Array<ArrayBuffer> {
  const body = codec.encode([samples]).slice();
  const end = codec.finalize();
  const out = new Uint8Array(body.length + end.length);
  out.set(body);
  out.set(end, body.length);
  return out;
}

/** Chrome se come las últimas 128 muestras de un OGG que cabe en una sola página: los efectos llevan ese silencio de más. */
const OGG_TAIL = 128;

/**
 * Audio mono listo para guardar. La calidad es variable: gasta más donde el sonido lo pide.
 * `loop` avisa de que al acabar vuelve a empezar, para que la unión quede tan limpia como el resto.
 */
export async function encodeAudio(samples: Float32Array, format: Format, loop = false): Promise<Uint8Array<ArrayBuffer>> {
  if (format === 'wav') return encodeWav(samples);
  const source = { sampleRate: SAMPLE_RATE, channels: 1 } as const;
  if (format === 'ogg') {
    const ogg = await oggEncoder();
    const input = new Float32Array(samples.length + (loop ? 0 : OGG_TAIL));
    input.set(samples);
    ogg.configure({ ...source, vbrQuality: 6 });
    return run(ogg, input);
  }
  const mp3 = await mp3Encoder();
  const { before, after } = margins(samples.length);
  const input = new Float32Array(before + samples.length + after);
  input.set(samples, before);
  if (loop) {
    // A cada lado, lo que se oye ahí cuando da la vuelta: su final delante y su principio detrás
    input.set(samples.subarray(-before));
    input.set(samples.subarray(0, after), before + samples.length);
  }
  mp3.configure({ ...source, vbrQuality: 2, outputSampleRate: SAMPLE_RATE });
  return finishMp3(run(mp3, input), samples.length, before);
}
