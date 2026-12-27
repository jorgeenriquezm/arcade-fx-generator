import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700-italic.css';
import '@fontsource/silkscreen/latin-400.css';
import './style.css';
import { player } from './audio/player.ts';
import { Bank, STORAGE_KEY } from './state/bank.ts';
import { decodeLink, isLink } from './state/link.ts';
import { createBankPanel } from './ui/bankPanel.ts';
import { askConfirm, toast } from './ui/controls.ts';
import { h } from './ui/dom.ts';
import { createEffectsView } from './ui/effectsView.ts';
import { createMusicView } from './ui/musicView.ts';
import { createPhaserView } from './ui/phaserView.ts';
import type { View } from './ui/view.ts';

const bank = new Bank(localStorage);
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) bank.reload();
});

const effects = createEffectsView(bank);
const music = createMusicView(bank);
const phaser = createPhaserView(bank);

const TABS = [
  { id: 'efectos', label: 'Efectos', view: effects },
  { id: 'musica', label: 'Música', view: music },
  { id: 'phaser', label: 'Phaser', view: phaser },
] as const;
type TabId = (typeof TABS)[number]['id'];

let current: View | null = null;
let currentId: TabId = 'efectos';

function open(id: TabId, focus = false): void {
  const next = TABS.find((t) => t.id === id)!;
  if (current === next.view) return;
  current?.hide?.();
  for (const { id: other, view } of TABS) {
    const selected = other === id;
    view.el.hidden = !selected;
    const tab = tabs.get(other)!;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  }
  current = next.view;
  currentId = id;
  history.replaceState(null, '', `#${id}`);
  current.show?.();
}

/** Abre una pestaña para enseñar algo en ella. En pantallas estrechas el banco queda debajo: hay que volver arriba. */
function reveal(id: TabId): void {
  open(id);
  window.scrollTo(0, 0);
}

const tabs = new Map(
  TABS.map(({ id, label, view }, i) => {
    view.el.id = `panel-${id}`;
    view.el.setAttribute('role', 'tabpanel');
    view.el.setAttribute('aria-labelledby', `tab-${id}`);
    const tab = h('button', { type: 'button', id: `tab-${id}`, attrs: { role: 'tab', 'aria-controls': `panel-${id}` } }, label);
    tab.addEventListener('click', (e) => {
      if (e.detail > 0) tab.blur();
      open(id);
    });
    tab.addEventListener('keydown', (e) => {
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!by) return;
      e.preventDefault();
      open(TABS[(i + by + TABS.length) % TABS.length].id, true);
    });
    return [id, tab] as const;
  }),
);

document.querySelector('#app')!.append(
  h(
    'header',
    { class: 'top' },
    h('h1', { class: 'brand' }, 'Arcade FX Generator'),
    h('nav', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': 'Secciones' } }, ...tabs.values()),
  ),
  h('main', {}, ...TABS.map((t) => t.view.el)),
  createBankPanel(bank, {
    editSfx: (item) => {
      reveal('efectos');
      effects.edit(item);
    },
    editSong: (item) => {
      reveal('musica');
      music.edit(item);
    },
  }),
);

// ---------------------------------------------------------------- direcciones y enlaces

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Abre lo que trae un enlace compartido. No suena solo: el navegador no lo permite hasta que se pulsa algo. */
async function openShared(hash: string): Promise<void> {
  const shared = await decodeLink(hash);
  if (shared?.kind === 'sfx') {
    reveal('efectos');
    effects.load(shared.name, shared.sfx);
    toast(`Aquí tienes «${shared.name}». Guárdalo en el banco si te gusta`);
  } else if (shared?.kind === 'song') {
    reveal('musica');
    music.load(shared.name, shared.song);
    toast(`Aquí tienes «${shared.name}». Guárdala en el banco si te gusta`);
  } else if (shared) {
    const { project } = shared;
    const songs = project.items.filter((i) => i.kind === 'song').length;
    const content = [count(project.items.length - songs, 'efecto', 'efectos'), ...(songs ? [count(songs, 'música', 'músicas')] : [])].join(' y ');
    const yes = await askConfirm(`¿Abrir «${project.name}»?`, `Trae ${content}. Se añade como proyecto nuevo, sin tocar los tuyos.`, 'Abrir', false);
    if (yes) toast(`Proyecto «${bank.addProject(project)}» abierto`);
  } else toast('Ese enlace está incompleto. Pide que te lo envíen otra vez');
}

function openFromAddress(): void {
  const { hash } = location;
  open(TABS.find((t) => `#${t.id}` === hash)?.id ?? currentId);
  // El enlace ya no hace falta en la dirección: lo que trae queda en pantalla, y ahí se puede cambiar
  history.replaceState(null, '', `#${currentId}`);
  if (isLink(hash)) void openShared(hash);
}

window.addEventListener('hashchange', openFromAddress);
openFromAddress();

// ---------------------------------------------------------------- teclado

/** Donde se escribe o se elige con teclas, los atajos no actúan. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return target.type === 'text';
  return target.matches('select, textarea, pre') || target.closest('dialog') !== null;
}

/** Con un botón enfocado por teclado, Espacio lo pulsa, como en cualquier página. */
const isButtonFocus = (e: KeyboardEvent): boolean =>
  e.code === 'Space' && e.target instanceof HTMLElement && e.target.matches('button:focus-visible');

window.addEventListener('keydown', (e) => {
  if (isTyping(e.target) || isButtonFocus(e)) return;
  if (current?.onKeyDown(e)) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (!isTyping(e.target)) current?.onKeyUp?.(e);
});

// El piloto de la pantalla se enciende mientras suena algo
player.subscribe(() => document.body.classList.toggle('sounding', player.sounding));
