import { CATEGORIES, generateSfx, mutateSfx, type CategoryId } from '../audio/categories.ts';
import { midiToHz } from '../audio/dsp.ts';
import { player } from '../audio/player.ts';
import { RANGES, renderSfx, type Sfx, type SfxControl, type Wave } from '../audio/sfx.ts';
import { cleanName, type Bank, type SfxItem } from '../state/bank.ts';
import { draft, saveDraft } from '../state/draft.ts';
import { History } from '../state/history.ts';
import { choice, padCluster, slider, toast, type Slider } from './controls.ts';
import { h, seconds } from './dom.ts';
import { exportFile } from './exportFile.ts';
import { icon } from './icons.ts';
import { shareLink } from './shareDialog.ts';
import { bezel, saveBar, strip, type View } from './view.ts';
import { WaveScreen } from './waveScreen.ts';

const WAVE_OPTIONS: { value: Wave; label: string; icon: Wave }[] = [
  { value: 'square', label: 'Cuadrada', icon: 'square' },
  { value: 'triangle', label: 'Triangular', icon: 'triangle' },
  { value: 'sawtooth', label: 'Sierra', icon: 'sawtooth' },
  { value: 'noise', label: 'Ruido', icon: 'noise' },
];

const upDown = (none: string) => (v: number): string => {
  const n = Math.round(v);
  return n === 0 ? none : `${n > 0 ? 'sube' : 'baja'} ${Math.abs(n)}`;
};
const percent = (v: number): string => `${Math.round(v * 100)} %`;

const CONTROLS: { key: SfxControl; label: string; step: number; center?: number; log?: boolean; format: (v: number) => string }[] = [
  { key: 'pitch', label: 'Tono', step: 0.5, format: (v) => `${Math.round(midiToHz(v))} Hz` },
  { key: 'slide', label: 'Deslizamiento', step: 0.5, center: 0, format: upDown('fijo') },
  { key: 'duration', label: 'Duración', step: 0.001, log: true, format: seconds },
  { key: 'jump', label: 'Salto', step: 1, center: 0, format: upDown('no') },
  { key: 'vibrato', label: 'Vibrato', step: 0.01, format: (v) => (v < 0.005 ? 'no' : percent(v)) },
  { key: 'brightness', label: 'Brillo', step: 0.01, format: percent },
];

export interface EffectsView extends View {
  edit(item: SfxItem): void;
  /** Abre un efecto que no está en el banco */
  load(name: string, sfx: Sfx): void;
}

export function createEffectsView(bank: Bank): EffectsView {
  const history = new History<Sfx>(draft.sfx ?? generateSfx('coin'));
  let sfx = history.current;
  let samples = renderSfx(sfx);
  /** Sonido del banco que se está editando */
  let editing: string | null = null;

  const screen = new WaveScreen();
  const label = (id: CategoryId): string => CATEGORIES.find((c) => c.id === id)!.label;

  // ---------------------------------------------------------------- estado

  /** Actualiza lo que se ve y se oye. `commit` lo apunta además en el historial. */
  function apply(next: Sfx, commit: boolean): void {
    sfx = next;
    samples = renderSfx(sfx);
    if (commit) history.push(sfx);
    refresh();
  }

  function refresh(): void {
    screen.show(sfx, samples, label(sfx.category));
    for (const [key, control] of sliders) control.set(sfx[key]);
    waves.set(sfx.wave);
    for (const [id, pad] of pads) pad.classList.toggle('current', id === sfx.category);
    bar.setHistory(history.canUndo, history.canRedo);
    saveDraft({ sfx });
  }

  const play = (): void => player.play(samples);

  function generate(category: CategoryId): void {
    // Pedir otra variante del mismo tipo respeta el nombre que se haya escrito
    if (editing || category !== sfx.category) bar.setName(category);
    editing = null;
    bar.setEditing(null);
    apply(generateSfx(category), true);
    play();
  }

  function mutate(): void {
    apply(mutateSfx(sfx), true);
    play();
  }

  function travel(move: () => boolean): void {
    const { category } = sfx;
    if (!move()) return;
    sfx = history.current;
    samples = renderSfx(sfx);
    if (!editing && sfx.category !== category) bar.setName(sfx.category);
    refresh();
    play();
  }

  // ---------------------------------------------------------------- piezas

  const pads = new Map<CategoryId, HTMLButtonElement>();
  for (const { id, label: text } of CATEGORIES) {
    const pad = h('button', { type: 'button', class: 'pad' }, icon(id, 2), h('span', {}, text));
    pad.addEventListener('click', (e) => {
      if (e.detail > 0) pad.blur();
      generate(id);
    });
    pads.set(id, pad);
  }

  const waves = choice<Wave>({
    label: 'Onda',
    showLabel: true,
    class: 'waves',
    options: WAVE_OPTIONS,
    value: sfx.wave,
    onPick: (wave) => {
      apply({ ...sfx, wave }, true);
      play();
    },
  });

  const sliders = new Map<SfxControl, Slider>(
    CONTROLS.map(({ key, ...control }) => [
      key,
      slider({
        ...control,
        ...RANGES[key],
        value: sfx[key],
        onInput: (value) => {
          sfx = { ...sfx, [key]: value };
          samples = renderSfx(sfx);
          screen.show(sfx, samples, label(sfx.category));
        },
        onCommit: (value) => {
          apply({ ...sfx, [key]: value }, true);
          play();
        },
      }),
    ]),
  );

  const bar = saveBar({
    undoLabel: 'Sonido anterior',
    redoLabel: 'Sonido siguiente',
    onUndo: () => travel(() => history.undo()),
    onRedo: () => travel(() => history.redo()),
    onAdd: () => {
      const item = bank.addSfx(bar.name(), sfx);
      editing = null;
      bar.setEditing(null);
      toast(`Guardado como «${item.name}»`);
    },
    onUpdate: () => {
      const item = editing && bank.update(editing, { name: bar.name(), sfx });
      if (item) {
        bar.setEditing(item.name);
        toast(`«${item.name}» actualizado`);
      }
    },
    onDownload: (el) => void exportFile(el, 'item', [{ id: '', name: '', kind: 'sfx', sfx }], bar.name()),
    onShare: () => void shareLink({ kind: 'sfx', name: cleanName(bar.name()), sfx }),
  });
  bar.setName(sfx.category);

  const cluster = padCluster(
    { label: 'Reproducir', icon: 'play', key: 'Espacio', onPress: play },
    { label: 'Mutar', icon: 'mutate', key: 'X', onPress: mutate },
  );

  bank.subscribe(() => {
    // Si el sonido que se editaba ya no está (borrado o cambio de proyecto), pasa a ser uno nuevo
    if (editing && !bank.find(editing)) {
      editing = null;
      bar.setEditing(null);
    }
  });

  refresh();

  return {
    el: h(
      'section',
      { class: 'view effects' },
      bezel(strip(h('i', { class: 'key-area' }), 'Volumen', h('i', { class: 'key-line' }), 'Tono'), screen.el),
      bar.el,
      h('div', { class: 'deck' }, h('div', { class: 'pads' }, ...pads.values()), cluster.el),
      h('div', { class: 'tweaks' }, waves.el, h('div', { class: 'sliders' }, ...[...sliders.values()].map((s) => s.el))),
    ),
    edit(item) {
      editing = item.id;
      bar.setEditing(item.name);
      apply(item.sfx, true);
      play();
    },
    load(name, next) {
      editing = null;
      bar.setEditing(null);
      bar.setName(name);
      apply(next, true);
    },
    onKeyDown(e) {
      if (e.code === 'Space') play();
      else if (e.code === 'KeyX' && !e.ctrlKey && !e.metaKey) mutate();
      else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) travel(() => (e.shiftKey ? history.redo() : history.undo()));
      else if (e.code === 'KeyY' && (e.ctrlKey || e.metaKey)) travel(() => history.redo());
      else return false;
      return true;
    },
  };
}
