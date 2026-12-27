import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';

/**
 * Tras pulsar con el ratón se suelta el foco: así Espacio vuelve a ser "reproducir" en lugar de
 * repetir el último botón. Con teclado (detail 0) el foco se queda donde estaba.
 */
function releaseFocus(event: MouseEvent): void {
  if (event.detail > 0) (event.currentTarget as HTMLElement).blur();
}

export interface ButtonOptions {
  label: string;
  icon?: IconName;
  iconScale?: number;
  /** Solo se ve el icono; el texto queda para lectores de pantalla y como ayuda al pasar */
  iconOnly?: boolean;
  class?: string;
  hint?: string;
  onClick: () => void;
}

export function button(o: ButtonOptions): HTMLButtonElement {
  const el = h(
    'button',
    {
      type: 'button',
      class: o.class ?? 'key',
      onclick: (e) => {
        releaseFocus(e as MouseEvent);
        o.onClick();
      },
    },
    o.icon && icon(o.icon, o.iconScale ?? 1),
    !o.iconOnly && h('span', {}, o.label),
  );
  if (o.iconOnly) el.setAttribute('aria-label', o.label);
  if (o.iconOnly || o.hint) el.title = o.hint ? `${o.label} (${o.hint})` : o.label;
  return el;
}

/** Cambia icono y etiqueta de un botón de solo icono. */
export function setIconButton(el: HTMLButtonElement, name: IconName, label: string, scale = 1): void {
  el.replaceChildren(icon(name, scale));
  el.setAttribute('aria-label', label);
  el.title = label;
}

/**
 * Lista desplegable. Al elegir con el ratón suelta el foco, como los botones; con el teclado se
 * queda, para seguir probando opciones con las flechas.
 */
export function dropdown(onPick: (value: string) => void): HTMLSelectElement {
  const el = h('select');
  let mouse = false;
  el.addEventListener('pointerdown', () => {
    mouse = true;
  });
  el.addEventListener('keydown', () => {
    mouse = false;
  });
  el.addEventListener('change', () => {
    if (mouse) el.blur();
    onPick(el.value);
  });
  return el;
}

// ---------------------------------------------------------------- deslizador

export interface Slider {
  el: HTMLElement;
  set(value: number): void;
}

export interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Punto de reposo: se marca en la guía y se vuelve a él con doble clic */
  center?: number;
  /** Reparto logarítmico, para valores en los que importa la proporción (la duración) */
  log?: boolean;
  format: (value: number) => string;
  /** Mientras se arrastra */
  onInput: (value: number) => void;
  /** Al soltar */
  onCommit: (value: number) => void;
}

const LOG_STEPS = 200;

export function slider(o: SliderOptions): Slider {
  const toPosition = (v: number): number =>
    o.log ? Math.round((LOG_STEPS * Math.log(v / o.min)) / Math.log(o.max / o.min)) : v;
  const toValue = (p: number): number => (o.log ? o.min * (o.max / o.min) ** (p / LOG_STEPS) : p);

  const input = h('input', {
    type: 'range',
    min: String(o.log ? 0 : o.min),
    max: String(o.log ? LOG_STEPS : o.max),
    step: String(o.log ? 1 : o.step),
  });
  const output = h('output', { class: 'slider-value' });
  const paint = (value: number): void => {
    const text = o.format(value);
    output.textContent = text;
    input.setAttribute('aria-valuetext', text);
    const share = (p: number): number => (Number(input.max) === Number(input.min) ? 0 : (p - Number(input.min)) / (Number(input.max) - Number(input.min)));
    const at = share(toPosition(value)) * 100;
    const rest = o.center === undefined ? 0 : share(o.center) * 100;
    input.style.setProperty('--from', `${Math.min(at, rest)}%`);
    input.style.setProperty('--to', `${Math.max(at, rest)}%`);
  };
  const set = (value: number): void => {
    input.value = String(toPosition(value));
    paint(value);
  };

  input.addEventListener('input', () => {
    let value = toValue(Number(input.value));
    // Cerca del reposo, engancha: volver a cero exacto no debe costar puntería
    if (o.center !== undefined && Math.abs(value - o.center) < (o.max - o.min) * 0.018) {
      value = o.center;
      input.value = String(value);
    }
    paint(value);
    o.onInput(value);
  });
  input.addEventListener('change', () => o.onCommit(toValue(Number(input.value))));
  if (o.center !== undefined) {
    const { center } = o;
    input.classList.add('centered');
    input.addEventListener('dblclick', () => {
      set(center);
      o.onInput(center);
      o.onCommit(center);
    });
  }
  set(o.value);

  return { el: h('label', { class: 'slider' }, h('span', { class: 'slider-label' }, o.label), output, input), set };
}

// ---------------------------------------------------------------- elección entre varias opciones

export interface Choice<T> {
  el: HTMLElement;
  set(value: T): void;
}

export function choice<T extends string | number>(o: {
  label: string;
  /** Muestra el título encima; si no, solo lo leen los lectores de pantalla */
  showLabel?: boolean;
  options: readonly { value: T; label: string; icon?: IconName }[];
  value: T;
  class?: string;
  iconScale?: number;
  onPick: (value: T) => void;
}): Choice<T> {
  const name = `choice-${Math.random().toString(36).slice(2)}`;
  const inputs = o.options.map((option) => {
    const input = h('input', { type: 'radio', name, value: String(option.value) });
    input.addEventListener('change', () => o.onPick(option.value));
    return { option, input };
  });
  const set = (value: T): void => {
    for (const { option, input } of inputs) input.checked = option.value === value;
  };
  set(o.value);
  return {
    el: h(
      'fieldset',
      { class: `choice ${o.class ?? ''}` },
      h('legend', { class: o.showLabel ? 'slider-label' : 'sr-only' }, o.label),
      h(
        'div',
        { class: 'choice-options' },
        ...inputs.map(({ option, input }) =>
          h('label', {}, input, h('span', { class: 'choice-face' }, option.icon && icon(option.icon, o.iconScale ?? 2), h('span', {}, option.label))),
        ),
      ),
    ),
    set,
  };
}

// ---------------------------------------------------------------- botones A y B

export interface PadButton {
  label: string;
  icon: IconName;
  key: string;
  onPress: () => void;
  onRelease?: () => void;
}

export interface PadCluster {
  el: HTMLElement;
  setA(name: IconName, label: string): void;
}

/** Los dos botones grandes de la consola: A es la acción principal de cada pestaña y B la segunda. */
export function padCluster(a: PadButton, b: PadButton): PadCluster {
  const make = (o: PadButton, letter: string) => {
    const face = h('span', { class: 'round-face' }, icon(o.icon, 2));
    const label = h('span', { class: 'round-label' }, o.label);
    const el = h('button', { type: 'button', class: `round round-${letter}` }, face, label, h('kbd', {}, o.key));
    if (o.onRelease) {
      // En el juego hace falta saber cuándo se aprieta y cuándo se suelta
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        o.onPress();
      });
      for (const type of ['pointerup', 'pointercancel'] as const) el.addEventListener(type, () => o.onRelease?.());
      el.addEventListener('click', (e) => releaseFocus(e));
    } else {
      el.addEventListener('click', (e) => {
        releaseFocus(e);
        o.onPress();
      });
    }
    return { el, face, label };
  };
  const partA = make(a, 'a');
  const partB = make(b, 'b');
  return {
    el: h('div', { class: 'cluster' }, partB.el, partA.el),
    setA(name, label) {
      partA.face.replaceChildren(icon(name, 2));
      partA.label.textContent = label;
    },
  };
}

// ---------------------------------------------------------------- avisos

let toastBox: HTMLElement | null = null;
let toastTimer = 0;

/** Aviso breve al pie. Solo hay uno a la vez. */
export function toast(message: string, action?: { label: string; run: () => void }): void {
  if (!toastBox) {
    toastBox = h('div', { class: 'toast', attrs: { role: 'status' } });
    document.body.append(toastBox);
  }
  const box = toastBox;
  const hide = (): void => box.classList.remove('visible');
  box.replaceChildren(h('span', {}, message));
  if (action) {
    box.append(
      button({
        label: action.label,
        class: 'toast-action',
        onClick: () => {
          hide();
          action.run();
        },
      }),
    );
  }
  box.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hide, action ? 8000 : 3500);
}

// ---------------------------------------------------------------- diálogos

export interface DialogOptions {
  title: string;
  body: Node[];
  accept: string;
  cancel?: string;
  danger?: boolean;
  /** Se llama al aceptar, aún dentro del clic. Si devuelve false, el diálogo sigue abierto */
  onAccept?: () => Promise<boolean>;
}

/** Devuelve si se ha aceptado, una vez cerrado. */
export function openDialog(o: DialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog' });
    const form = h(
      'form',
      { method: 'dialog' },
      h('h2', {}, o.title),
      ...o.body,
      h(
        'div',
        { class: 'dialog-buttons' },
        h('button', { type: 'button', class: 'key', onclick: () => dialog.close() }, o.cancel ?? 'Cancelar'),
        h('button', { type: 'submit', class: `key ${o.danger ? 'danger' : 'primary'}`, value: 'ok' }, o.accept),
      ),
    );
    const { onAccept } = o;
    if (onAccept) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void onAccept().then((done) => done && dialog.close('ok'));
      });
    }
    dialog.append(form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function askText(title: string, label: string, value: string, accept: string): Promise<string | null> {
  const input = h('input', { type: 'text', value, maxLength: 60, required: true, class: 'text' });
  const answer = openDialog({ title, body: [h('label', { class: 'field' }, h('span', {}, label), input)], accept });
  input.select();
  return (await answer) ? input.value : null;
}

export const askConfirm = (title: string, message: string, accept: string, danger = true): Promise<boolean> =>
  openDialog({ title, body: [h('p', {}, message)], accept, danger });

// ---------------------------------------------------------------- portapapeles

/** Copia un texto que también está a la vista en `source`. Si no se puede, lo deja ahí seleccionado y devuelve false. */
export async function copyText(text: string, source: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sin permiso, o abierta desde otro aparato de la red sin https: queda el método antiguo
    if (source instanceof HTMLInputElement) source.select();
    else getSelection()?.selectAllChildren(source);
    return document.execCommand('copy');
  }
}
