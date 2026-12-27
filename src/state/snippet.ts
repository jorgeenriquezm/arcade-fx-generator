import type { Format } from '../audio/formats.ts';
import { SPRITE_KEY, type BankItem } from './bank.ts';

/** Carpeta en la que el código de ejemplo espera los archivos */
const ASSETS = 'assets/audio';

/** Código listo para pegar, con los nombres reales del banco. */
export function phaserSnippet(items: readonly BankItem[], format: Format): string {
  const effects = items.filter((i) => i.kind === 'sfx');
  const songs = items.filter((i) => i.kind === 'song');
  const load: string[] = [];
  const play: string[] = [];
  if (effects.length) {
    load.push(`this.load.audioSprite('${SPRITE_KEY}', '${ASSETS}/${SPRITE_KEY}.json', '${ASSETS}/${SPRITE_KEY}.${format}');`);
    play.push(...effects.map((i) => `this.sound.playAudioSprite('${SPRITE_KEY}', '${i.name}');`));
  }
  for (const { name } of songs) {
    load.push(`this.load.audio('${name}', '${ASSETS}/${name}.${format}');`);
    play.push(`this.sound.play('${name}', { loop: true, volume: 0.5 });`);
  }
  return ['// En preload()', ...load, '', '// Cuando tenga que sonar', ...play].join('\n');
}
