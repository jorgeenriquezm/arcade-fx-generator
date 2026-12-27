import { encodeAudio } from '../audio/encode.ts';
import type { Format } from '../audio/formats.ts';
import { renderSong } from '../audio/music/render.ts';
import { renderSfx } from '../audio/sfx.ts';
import { buildSprite, type SpriteJson } from '../audio/sprite.ts';
import { SPRITE_KEY, type BankItem } from './bank.ts';
import { phaserSnippet } from './snippet.ts';
import { createZip, type ZipEntry } from './zip.ts';

/** Todo lo que se exporta. Tarda lo suyo: la app no lo llama directamente, sino a través de `exporter.ts`. */

export interface SpriteFiles {
  audio: Uint8Array<ArrayBuffer>;
  json: SpriteJson;
}

/** El audio sprite con todos los efectos del banco. */
export async function spriteFiles(items: readonly BankItem[], format: Format): Promise<SpriteFiles> {
  const entries = items.flatMap((i) => (i.kind === 'sfx' ? [{ name: i.name, samples: renderSfx(i.sfx) }] : []));
  const { samples, json } = buildSprite(entries, `${SPRITE_KEY}.${format}`);
  return { audio: await encodeAudio(samples, format), json };
}

/** Un sonido en su propio archivo. */
export const itemAudio = (item: BankItem, format: Format): Promise<Uint8Array<ArrayBuffer>> =>
  item.kind === 'sfx' ? encodeAudio(renderSfx(item.sfx), format) : encodeAudio(renderSong(item.song), format, true);

/** ZIP para Phaser: el audio sprite, su JSON y las músicas como loops sueltos. */
export async function phaserZip(items: readonly BankItem[], format: Format): Promise<Uint8Array<ArrayBuffer>> {
  const files: ZipEntry[] = [];
  if (items.some((i) => i.kind === 'sfx')) {
    const { audio, json } = await spriteFiles(items, format);
    files.push({ path: `audio/${SPRITE_KEY}.${format}`, data: audio });
    files.push({ path: `audio/${SPRITE_KEY}.json`, data: JSON.stringify(json, null, 2) });
  }
  for (const item of items) {
    if (item.kind === 'song') files.push({ path: `audio/${item.name}.${format}`, data: await itemAudio(item, format) });
  }
  files.push({
    path: 'LEEME.txt',
    data: [
      `Copia la carpeta "audio" dentro de public/assets/ de tu juego.`,
      'Sirve para Phaser 3 y Phaser 4.',
      '',
      phaserSnippet(items, format),
      '',
    ].join('\r\n').replace(/(?<!\r)\n/g, '\r\n'),
  });
  return createZip(files);
}

/** ZIP con cada sonido en su propio archivo. */
export async function looseZip(items: readonly BankItem[], format: Format): Promise<Uint8Array<ArrayBuffer>> {
  const files: ZipEntry[] = [];
  for (const item of items) files.push({ path: `${item.name}.${format}`, data: await itemAudio(item, format) });
  return createZip(files);
}
