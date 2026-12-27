import { serve } from '../worker.ts';
import type { ExportJob, Exported } from './exporter.ts';
import { itemAudio, looseZip, phaserZip, spriteFiles } from './package.ts';

/** Prepara las exportaciones fuera del hilo de la interfaz: comprimir unas cuantas músicas lleva segundos. */

async function build({ kind, items, format }: ExportJob): Promise<Exported> {
  switch (kind) {
    case 'item':
      return { data: await itemAudio(items[0], format) };
    case 'loose':
      return { data: await looseZip(items, format) };
    case 'phaser':
      return { data: await phaserZip(items, format) };
    case 'sprite': {
      const { audio, json } = await spriteFiles(items, format);
      return { data: audio, json };
    }
  }
}

serve(build, ({ data }) => [data.buffer]);
