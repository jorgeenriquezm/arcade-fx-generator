import { MIME } from '../audio/formats.ts';
import { cleanName, type BankItem } from '../state/bank.ts';
import { build, exportFormat, type ExportJob } from '../state/exporter.ts';
import { toast } from './controls.ts';
import { download } from './dom.ts';

/** Prepara un archivo en segundo plano y lo descarga. Mientras tanto, el botón queda en espera. */
export async function exportFile(el: HTMLButtonElement, kind: Exclude<ExportJob['kind'], 'sprite'>, items: readonly BankItem[], name: string): Promise<void> {
  if (el.ariaBusy === 'true') return;
  el.ariaBusy = 'true';
  try {
    const format = exportFormat.get();
    const { data } = await build({ kind, items, format });
    const base = cleanName(name);
    if (kind === 'item') download(data, `${base}.${format}`, MIME[format]);
    else download(data, `${base}-${kind === 'phaser' ? 'phaser' : format}.zip`, 'application/zip');
  } catch (error) {
    console.error(error);
    toast('No se ha podido preparar la descarga. Prueba otra vez.');
  } finally {
    el.ariaBusy = null;
  }
}
