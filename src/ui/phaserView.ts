import { MIME, type Format } from '../audio/formats.ts';
import { audioContext, player } from '../audio/player.ts';
import { renderSfx } from '../audio/sfx.ts';
import { GAME_EVENTS, type GameEvent } from '../game/events.ts';
import type { Control, TestGame } from '../game/testGame.ts';
import { SPRITE_KEY, type Bank, type SfxItem, type SongItem } from '../state/bank.ts';
import { build, exportFormat } from '../state/exporter.ts';
import { phaserSnippet } from '../state/snippet.ts';
import { button, copyText, dropdown, padCluster, toast } from './controls.ts';
import { h, lcdShades } from './dom.ts';
import { bezel, strip, type View } from './view.ts';

const KEYS: Record<string, Control> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'jump',
  ArrowUp: 'jump',
  KeyW: 'jump',
  KeyX: 'shoot',
};

const NOTHING = '';

const objectUrl = (data: BlobPart, type: string): string => URL.createObjectURL(new Blob([data], { type }));

const sameEffects = (a: readonly SfxItem[], b: readonly SfxItem[]): boolean =>
  a.length === b.length && a.every((item, i) => item.name === b[i].name && item.sfx === b[i].sfx);

/** Un juego de Phaser de verdad que carga lo mismo que se exporta, para oír los sonidos en su sitio. */
export function createPhaserView(bank: Bank): View {
  let game: TestGame | null = null;
  let visible = false;
  /** Lo elegido a mano; el resto usa el primer efecto de su categoría */
  const chosen = new Map<GameEvent, string>();
  let chosenSong: string | null = null;

  function effectFor(event: GameEvent): SfxItem | undefined {
    const id = chosen.get(event);
    if (id === NOTHING) return undefined;
    return bank.effects.find((i) => i.id === id) ?? bank.effects.find((i) => i.sfx.category === event);
  }

  function songToPlay(): SongItem | undefined {
    if (chosenSong === NOTHING) return undefined;
    return bank.songs.find((i) => i.id === chosenSong) ?? bank.songs[0];
  }

  // ---------------------------------------------------------------- pantalla

  const status = h('span', {}, 'Cargando Phaser…');
  const bar = strip(status);
  const led = bar.querySelector('.led')!;
  const screen = h('div', { class: 'lcd game-lcd' });
  let ledTimer = 0;

  function onSound(name: string): void {
    status.textContent = `this.sound.playAudioSprite('${SPRITE_KEY}', '${name}')`;
    led.classList.add('on');
    clearTimeout(ledTimer);
    ledTimer = window.setTimeout(() => led.classList.remove('on'), 250);
  }

  async function boot(): Promise<void> {
    const { TestGame, PHASER_VERSION } = await import('../game/testGame.ts');
    const [, , mid, ink] = lcdShades();
    const created = new TestGame({ parent: screen, width: screen.clientWidth, shades: [mid, ink], context: audioContext(), onSound });
    await created.ready;
    game = created;
    status.textContent = `Phaser ${PHASER_VERSION}: coge las monedas y sal por la puerta`;
    refresh();
    if (!visible) game.pause();
    let width = screen.clientWidth;
    new ResizeObserver(() => {
      if (screen.clientWidth === 0 || screen.clientWidth === width) return;
      width = screen.clientWidth;
      created.resize(width);
    }).observe(screen);
  }

  // ---------------------------------------------------------------- audio

  // Lo que tiene cargado el juego, o null si aún no se le ha dado nada
  let loadedEffects: { items: readonly SfxItem[]; format: Format } | null = null;
  let loadedSong: { item: SongItem | undefined; format: Format } | null = null;
  let syncing = false;

  function effectsAreCurrent(): boolean {
    return loadedEffects?.format === exportFormat.get() && sameEffects(loadedEffects.items, bank.effects);
  }

  function songIsCurrent(): boolean {
    const song = songToPlay();
    return loadedSong?.format === exportFormat.get() && loadedSong.item?.name === song?.name && loadedSong.item?.song === song?.song;
  }

  async function loadEffects(target: TestGame): Promise<void> {
    const format = exportFormat.get();
    const items = bank.effects;
    loadedEffects = { items, format };
    if (!items.length) return target.setEffects(SPRITE_KEY, null);
    const { data, json } = await build({ kind: 'sprite', items, format });
    const files = { json: objectUrl(JSON.stringify(json), 'application/json'), audio: objectUrl(data, MIME[format]) };
    try {
      await target.setEffects(SPRITE_KEY, files);
    } finally {
      URL.revokeObjectURL(files.json);
      URL.revokeObjectURL(files.audio);
    }
  }

  async function loadSong(target: TestGame): Promise<void> {
    const format = exportFormat.get();
    const item = songToPlay();
    loadedSong = { item, format };
    if (!item) return target.setMusic(null);
    const { data } = await build({ kind: 'item', items: [item], format });
    const url = objectUrl(data, MIME[format]);
    try {
      await target.setMusic({ key: item.name, url });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Pone el juego al día con el banco, paso a paso y sin solaparse. */
  async function sync(): Promise<void> {
    if (syncing) return;
    syncing = true;
    try {
      while (visible) {
        if (!game) await boot();
        else if (!effectsAreCurrent()) await loadEffects(game);
        else if (!songIsCurrent()) await loadSong(game);
        else break;
      }
    } catch (error) {
      console.error(error);
      status.textContent = error instanceof Error ? error.message : 'Phaser no ha podido arrancar';
    } finally {
      syncing = false;
    }
  }

  /** La música del juego calla si se está oyendo otra del banco. */
  const refreshMusic = (): void => game?.playMusic(visible && player.loopId === null);
  player.subscribe(refreshMusic);

  // ---------------------------------------------------------------- qué suena con cada cosa

  const selects = GAME_EVENTS.map(({ id, label }) => {
    const select = dropdown((itemId) => {
      chosen.set(id, itemId);
      refresh();
      const item = effectFor(id);
      if (item) player.play(renderSfx(item.sfx));
    });
    return { id, select, el: h('label', {}, h('span', {}, label), select) };
  });

  const songSelect = dropdown((itemId) => {
    chosenSong = itemId;
    void sync();
  });
  const sounds = h('div', { class: 'sounds' }, ...selects.map((s) => s.el), h('label', { class: 'wide' }, h('span', {}, 'Música de fondo'), songSelect));
  const empty = h('p', { class: 'sounds-empty' }, 'El banco está vacío. Guarda efectos y aquí sonarán en el momento que les toca.');

  function fill(select: HTMLSelectElement, items: readonly (SfxItem | SongItem)[], current: string | undefined): void {
    select.replaceChildren(h('option', { value: NOTHING }, 'Nada'), ...items.map((i) => h('option', { value: i.id }, i.name)));
    select.value = current ?? NOTHING;
    select.disabled = items.length === 0;
  }

  function refresh(): void {
    const names: Partial<Record<GameEvent, string>> = {};
    for (const { id, select } of selects) {
      const item = effectFor(id);
      if (item) names[id] = item.name;
      fill(select, bank.effects, item?.id);
    }
    fill(songSelect, bank.songs, songToPlay()?.id);
    game?.setSounds(names);
    const nothing = bank.items.length === 0;
    empty.hidden = !nothing;
    sounds.hidden = snippet.hidden = nothing;
    code.textContent = phaserSnippet(bank.items, exportFormat.get());
  }

  // ---------------------------------------------------------------- código

  const code = h('code');
  const pre = h('pre', { tabIndex: 0, attrs: { 'aria-label': 'Código de ejemplo' } }, code);

  async function copy(): Promise<void> {
    const copied = await copyText(code.textContent, code);
    toast(copied ? 'Código copiado' : 'Código seleccionado: cópialo con Ctrl+C');
  }

  const snippet = h(
    'section',
    { class: 'snippet' },
    h('h2', {}, 'Código para tu juego'),
    h('p', {}, 'Pulsa «Exportar para Phaser», copia la carpeta ', h('b', {}, 'audio'), ' en ', h('b', {}, 'public/assets/'), ' y pega esto en tu escena.'),
    button({ label: 'Copiar', class: 'key', onClick: () => void copy() }),
    pre,
  );

  // ---------------------------------------------------------------- controles

  const press = (control: Control, on: boolean): void => game?.press(control, on);
  const releaseAll = (): void => {
    for (const control of ['left', 'right', 'jump', 'shoot'] as const) press(control, false);
  };
  window.addEventListener('blur', releaseAll);

  const cross = h('div', { class: 'cross' }, h('i'), h('i'));
  const steer = (direction: number): void => {
    press('left', direction < 0);
    press('right', direction > 0);
    cross.dataset.direction = String(direction);
  };
  // El dedo puede ir de un lado a otro sin levantarse
  const read = (e: PointerEvent): void => {
    const box = cross.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width - 0.5;
    steer(Math.abs(x) < 0.08 ? 0 : Math.sign(x));
  };
  cross.addEventListener('pointerdown', (e) => {
    cross.setPointerCapture(e.pointerId);
    read(e);
  });
  cross.addEventListener('pointermove', (e) => {
    if (cross.hasPointerCapture(e.pointerId)) read(e);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) cross.addEventListener(type, () => steer(0));

  const cluster = padCluster(
    { label: 'Saltar', icon: 'jump', key: 'Espacio', onPress: () => press('jump', true), onRelease: () => press('jump', false) },
    { label: 'Disparar', icon: 'shoot', key: 'X', onPress: () => press('shoot', true), onRelease: () => press('shoot', false) },
  );

  for (const source of [bank, exportFormat]) {
    source.subscribe(() => {
      refresh();
      void sync();
    });
  }
  refresh();

  return {
    el: h(
      'section',
      { class: 'view phaser' },
      bezel(bar, screen),
      h('div', { class: 'deck' }, h('div', { class: 'dpad' }, cross, h('span', {}, 'Mover'), h('kbd', {}, '← →')), h('div', {}, sounds, empty), cluster.el),
      snippet,
    ),
    show() {
      visible = true;
      game?.resume();
      refreshMusic();
      void sync();
    },
    hide() {
      visible = false;
      releaseAll();
      refreshMusic();
      game?.pause();
    },
    onKeyDown(e) {
      const control = KEYS[e.code];
      if (!control || e.ctrlKey || e.metaKey || e.altKey) return false;
      press(control, true);
      return true;
    },
    onKeyUp(e) {
      const control = KEYS[e.code];
      if (control) press(control, false);
    },
  };
}
