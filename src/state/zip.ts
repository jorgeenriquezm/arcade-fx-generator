/** Escritor de ZIP sin compresión: basta para juntar unos cuantos archivos en una descarga. */

export interface ZipEntry {
  path: string;
  data: Uint8Array | string;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Fecha y hora en el formato de MS-DOS que usa ZIP */
function dosDate(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function createZip(entries: readonly ZipEntry[], now = new Date()): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const { time, date } = dosDate(now);
  const files = entries.map(({ path, data }) => {
    const body = typeof data === 'string' ? encoder.encode(data) : data;
    return { name: encoder.encode(path), body, crc: crc32(body), offset: 0 };
  });

  const size = files.reduce((sum, f) => sum + 30 + 46 + 2 * f.name.length + f.body.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;

  /** Campos comunes a la cabecera de cada archivo y a su entrada en el índice */
  const common = (f: (typeof files)[number]): void => {
    view.setUint16(at, 20, true); // versión necesaria
    view.setUint16(at + 2, 0x0800, true); // nombres en UTF-8
    view.setUint16(at + 4, 0, true); // sin compresión
    view.setUint16(at + 6, time, true);
    view.setUint16(at + 8, date, true);
    view.setUint32(at + 10, f.crc, true);
    view.setUint32(at + 14, f.body.length, true);
    view.setUint32(at + 18, f.body.length, true);
    view.setUint16(at + 22, f.name.length, true);
    at += 26; // incluye el campo extra, vacío
  };

  for (const f of files) {
    f.offset = at;
    view.setUint32(at, 0x04034b50, true);
    at += 4;
    common(f);
    out.set(f.name, at);
    at += f.name.length;
    out.set(f.body, at);
    at += f.body.length;
  }

  const indexStart = at;
  for (const f of files) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    at += 6;
    common(f);
    at += 10; // comentario, disco y atributos, a cero
    view.setUint32(at, f.offset, true);
    at += 4;
    out.set(f.name, at);
    at += f.name.length;
  }

  const indexSize = at - indexStart;
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, files.length, true);
  view.setUint16(at + 10, files.length, true);
  view.setUint32(at + 12, indexSize, true);
  view.setUint32(at + 16, indexStart, true);
  return out;
}
