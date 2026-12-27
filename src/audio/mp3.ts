/**
 * Un MP3 no puede empezar ni acabar donde uno quiera: el códec añade relleno por delante y por
 * detrás. Si el navegador no sabe cuánto sobra, los efectos del sprite suenan tarde y los loops
 * tienen un hueco. Aquí se le dice de las dos formas que entienden: la cabecera «Info» de LAME
 * (Chrome y Firefox) y la nota «iTunSMPB» de iTunes (Safari).
 *
 * Todo es para MP3 mono a 44,1 kHz, que es lo único que exporta la app.
 */

const FRAME = 1152;
/** Muestras de relleno que LAME pone siempre por delante */
const ENCODER_DELAY = 576;
/** Kilobits por segundo de cada índice de la cabecera (MPEG-1, capa III) */
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

/**
 * Muestras de más que se codifican a cada lado del sonido y que después se recortan. Están medidas
 * para que lo que sobra al final sean siempre 1088: el decodificador necesita 529 y, si sobra una
 * trama entera, Safari recorta de la cuenta.
 */
export function margins(samples: number): { before: number; after: number } {
  const after = 512;
  const before = (FRAME - ((samples + after) % FRAME)) % FRAME;
  return { before: before < FRAME / 2 ? before + FRAME : before, after };
}

/** Dónde empieza cada trama. */
function frameStarts(audio: Uint8Array): number[] {
  const starts: number[] = [];
  let at = 0;
  while (at + 4 <= audio.length) {
    const kbps = BITRATES[audio[at + 2] >> 4];
    if (audio[at] !== 0xff || (audio[at + 1] & 0xfe) !== 0xfa || !kbps) throw new Error('El codificador ha devuelto un MP3 inesperado');
    starts.push(at);
    at += Math.floor((144 * kbps * 1000) / 44100) + ((audio[at + 2] >> 1) & 1);
  }
  return starts;
}

const CRC_TABLE = new Uint16Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xa001 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc16(data: Uint8Array): number {
  let c = 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return c;
}

function writeAscii(out: Uint8Array, at: number, text: string): void {
  for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
}

/** Trama muda con el número de tramas, un índice para buscar y el recorte. */
function infoFrame(audio: Uint8Array, starts: readonly number[], delay: number, padding: number): Uint8Array {
  const out = new Uint8Array(208); // una trama de 64 kbps, la más pequeña en la que cabe
  const view = new DataView(out.buffer);
  const total = out.length + audio.length;
  out.set(audio.subarray(0, 4)); // la misma cabecera que las demás…
  out[2] = 0x50; // …a 64 kbps
  const tag = 4 + 17; // tras la información lateral, vacía
  writeAscii(out, tag, 'Xing');
  view.setUint32(tag + 4, 0b1111); // trae tramas, bytes, índice y calidad
  view.setUint32(tag + 8, starts.length);
  view.setUint32(tag + 12, total);
  for (let i = 0; i < 100; i++) {
    const start = out.length + starts[Math.floor((i * starts.length) / 100)];
    out[tag + 16 + i] = Math.floor((start * 256) / total);
  }
  view.setUint32(tag + 116, 80);
  writeAscii(out, tag + 120, 'LAME3.100');
  out[tag + 129] = 0x04; // tasa variable
  out[tag + 141] = delay >> 4;
  out[tag + 142] = ((delay & 15) << 4) | (padding >> 8);
  out[tag + 143] = padding & 0xff;
  view.setUint32(tag + 148, total);
  view.setUint16(tag + 152, crc16(audio));
  view.setUint16(tag + 154, crc16(out.subarray(0, tag + 154)));
  return out;
}

/** Etiqueta ID3v2.3 con un solo comentario: el recorte, escrito como lo hace iTunes. */
function itunesNote(delay: number, padding: number, samples: number): Uint8Array {
  const hex = (value: number, digits: number): string => value.toString(16).toUpperCase().padStart(digits, '0');
  const text = ` 00000000 ${hex(delay, 8)} ${hex(padding, 8)} ${hex(samples, 16)}${' 00000000'.repeat(8)}`;
  const comment = `\0engiTunSMPB\0${text}`; // alfabeto latino, idioma, título y contenido
  const out = new Uint8Array(20 + comment.length);
  writeAscii(out, 0, 'ID3\x03');
  const size = 10 + comment.length;
  out[8] = size >> 7;
  out[9] = size & 0x7f;
  writeAscii(out, 10, 'COMM');
  out[17] = comment.length;
  writeAscii(out, 20, comment);
  return out;
}

/** Completa un MP3 recién codificado, que lleva `before` muestras de más delante de las `samples` buenas. */
export function finishMp3(audio: Uint8Array, samples: number, before: number): Uint8Array<ArrayBuffer> {
  const starts = frameStarts(audio);
  const delay = ENCODER_DELAY + before;
  const padding = starts.length * FRAME - delay - samples;
  const parts = [itunesNote(delay, padding, samples), infoFrame(audio, starts, delay, padding), audio];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
