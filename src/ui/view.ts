import { exportFormat } from '../state/exporter.ts';
import { button } from './controls.ts';
import { h } from './dom.ts';

/** Lo que tiene en común cada pestaña con el resto de la app. */
export interface View {
  el: HTMLElement;
  show?(): void;
  hide?(): void;
  /** Teclas pulsadas cuando no se está escribiendo. Devuelve true si la ha usado. */
  onKeyDown(event: KeyboardEvent): boolean;
  onKeyUp?(event: KeyboardEvent): void;
}

/** Marco de la pantalla. `strip` va impreso sobre ella, como en las portátiles de la época. */
export function bezel(strip: HTMLElement, lcd: HTMLElement): HTMLElement {
  return h('div', { class: 'bezel' }, strip, lcd);
}

export const strip = (...content: (Node | string)[]): HTMLElement =>
  h('div', { class: 'strip' }, h('span', { class: 'led', title: 'Se enciende cuando suena algo' }), h('span', { class: 'strip-text' }, ...content));

// ---------------------------------------------------------------- barra de guardado

export interface SaveBar {
  el: HTMLElement;
  name(): string;
  setName(name: string): void;
  /** Nombre del sonido del banco que se está editando, o null si es uno nuevo */
  setEditing(name: string | null): void;
  setHistory(canUndo: boolean, canRedo: boolean): void;
}

export function saveBar(o: {
  undoLabel: string;
  redoLabel: string;
  onUndo: () => void;
  onRedo: () => void;
  onAdd: () => void;
  onUpdate: () => void;
  /** Recibe el botón, para dejarlo en espera mientras se prepara el archivo */
  onDownload: (el: HTMLButtonElement) => void;
  onShare: () => void;
}): SaveBar {
  const undo = button({ label: o.undoLabel, icon: 'back', iconScale: 2, iconOnly: true, hint: 'Ctrl+Z', class: 'key square', onClick: o.onUndo });
  const redo = button({ label: o.redoLabel, icon: 'forward', iconScale: 2, iconOnly: true, hint: 'Ctrl+Y', class: 'key square', onClick: o.onRedo });
  const input = h('input', { type: 'text', class: 'text', maxLength: 40, spellcheck: false, attrs: { 'aria-label': 'Nombre', autocomplete: 'off' } });
  const main = button({ label: 'Guardar en el banco', class: 'key primary', onClick: () => (editing ? o.onUpdate() : o.onAdd()) });
  const asNew = button({ label: 'Guardar como nuevo', class: 'key', onClick: o.onAdd });
  const file = button({ label: '', icon: 'download', class: 'key', onClick: () => o.onDownload(file) });
  const showFormat = (): void => {
    const format = exportFormat.get().toUpperCase();
    file.lastElementChild!.textContent = format;
    file.title = `Descargar solo este sonido, en ${format}`;
  };
  exportFormat.subscribe(showFormat);
  showFormat();
  const share = button({ label: 'Compartir con un enlace', icon: 'share', iconOnly: true, class: 'key square', onClick: o.onShare });
  let editing = false;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') main.click();
  });
  asNew.hidden = true;
  return {
    el: h('div', { class: 'savebar' }, undo, redo, input, main, asNew, file, share),
    name: () => input.value,
    setName: (name) => {
      input.value = name;
    },
    setEditing: (name) => {
      editing = name !== null;
      main.lastElementChild!.textContent = editing ? 'Guardar cambios' : 'Guardar en el banco';
      asNew.hidden = !editing;
      if (name !== null) input.value = name;
    },
    setHistory: (canUndo, canRedo) => {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
  };
}
