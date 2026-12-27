type Child = Node | string | null | undefined | false;

type Props<E extends HTMLElement> = {
  class?: string;
  /** Atributos tal cual: aria-*, type, for… */
  attrs?: Record<string, string>;
} & Partial<Omit<E, 'style' | 'children' | 'dataset'>>;

/** Crea un elemento. Los textos entran siempre como texto, nunca como HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { class: className, attrs, ...rest } = props;
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const [name, value] of Object.entries(attrs ?? {})) el.setAttribute(name, value);
  Object.assign(el, rest);
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

const formatters = new Map<number, Intl.NumberFormat>();

/** Número con coma decimal. */
export function decimal(value: number, digits: number): string {
  let f = formatters.get(digits);
  if (!f) {
    f = new Intl.NumberFormat('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    formatters.set(digits, f);
  }
  return f.format(value);
}

export const seconds = (value: number): string => `${decimal(value, value < 10 ? 2 : 1)} s`;

/** Los cuatro tonos de la pantalla, de fondo a tinta. Se definen una sola vez, en el CSS. */
export function lcdShades(): [string, string, string, string] {
  const style = getComputedStyle(document.documentElement);
  return [0, 1, 2, 3].map((n) => style.getPropertyValue(`--lcd-${n}`).trim()) as [string, string, string, string];
}

export function download(data: BlobPart, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = h('a', { href: url, download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
