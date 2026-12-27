import { CATEGORIES, generateSfx } from '../audio/categories.ts';
import { FORMATS, type Format } from '../audio/formats.ts';
import { renderSongAsync } from '../audio/music/renderAsync.ts';
import { songSeconds } from '../audio/music/render.ts';
import { player } from '../audio/player.ts';
import { renderSfx } from '../audio/sfx.ts';
import { cleanName, type Bank, type BankItem, type SfxItem, type SongItem } from '../state/bank.ts';
import { exportFormat } from '../state/exporter.ts';
import { askConfirm, askText, button, choice, dropdown, setIconButton, toast } from './controls.ts';
import { download, h, seconds } from './dom.ts';
import { exportFile } from './exportFile.ts';
import { shareLink } from './shareDialog.ts';

export interface BankPanelHost {
  editSfx: (item: SfxItem) => void;
  editSong: (item: SongItem) => void;
}

const FORMAT_HINTS: Record<Format, string> = {
  mp3: 'Pesa poco y suena en cualquier navegador',
  ogg: 'Pesa poco, pero puede fallar en iPhone y Safari',
  wav: 'Sin pérdida, pero pesa unas 7 veces más',
};

/** Columna con los sonidos guardados del proyecto. Está a la vista en todas las pestañas. */
export function createBankPanel(bank: Bank, host: BankPanelHost): HTMLElement {
  const list = h('div', { class: 'bank-list' });
  const select = dropdown((id) => bank.selectProject(id));
  select.setAttribute('aria-label', 'Proyecto');
  const playButtons = new Map<string, HTMLButtonElement>();

  // ---------------------------------------------------------------- sonidos

  async function togglePlay(item: BankItem): Promise<void> {
    if (item.kind === 'sfx') player.play(renderSfx(item.sfx));
    else if (player.loopId === item.id) player.stopLoop();
    else player.startLoop(item.id, await renderSongAsync(item.song));
  }

  function row(item: BankItem): HTMLElement {
    const play = button({
      label: `Reproducir ${item.name}`,
      icon: 'play',
      iconOnly: true,
      class: 'mini play',
      onClick: () => void togglePlay(item),
    });
    playButtons.set(item.id, play);

    const name = h('input', {
      type: 'text',
      class: 'bank-name',
      value: item.name,
      maxLength: 40,
      spellcheck: false,
      attrs: { 'aria-label': `Nombre de ${item.name}`, autocomplete: 'off' },
    });
    name.addEventListener('change', () => bank.update(item.id, { name: name.value }));
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') name.value = item.name;
      if (e.key === 'Enter' || e.key === 'Escape') name.blur();
    });

    const file = button({
      label: `Descargar ${item.name}`,
      icon: 'download',
      iconOnly: true,
      class: 'mini',
      onClick: () => void exportFile(file, 'item', [item], item.name),
    });

    return h(
      'li',
      { id: `item-${item.id}` },
      play,
      name,
      h('span', { class: 'bank-time' }, seconds(item.kind === 'sfx' ? item.sfx.duration : songSeconds(item.song))),
      button({
        label: `Editar ${item.name}`,
        icon: 'edit',
        iconOnly: true,
        class: 'mini',
        onClick: () => (item.kind === 'sfx' ? host.editSfx(item) : host.editSong(item)),
      }),
      file,
      button({
        label: `Borrar ${item.name}`,
        icon: 'trash',
        iconOnly: true,
        class: 'mini',
        onClick: () => {
          if (player.loopId === item.id) player.stopLoop();
          const undo = bank.remove(item.id);
          toast(`«${item.name}» borrado`, { label: 'Deshacer', run: undo });
        },
      }),
    );
  }

  const group = (title: string, items: readonly BankItem[]): Node[] =>
    items.length ? [h('h3', {}, title, h('span', {}, String(items.length))), h('ul', {}, ...items.map(row))] : [];

  const empty = (): HTMLElement =>
    h(
      'div',
      { class: 'bank-empty' },
      h('p', {}, 'Aún no hay sonidos. Guarda aquí los que te gusten o empieza con uno de cada tipo.'),
      button({
        label: `Crear los ${CATEGORIES.length} efectos`,
        class: 'key',
        onClick: () => bank.addManySfx(CATEGORIES.map(({ id }) => ({ name: id, sfx: generateSfx(id) }))),
      }),
    );

  // ---------------------------------------------------------------- proyectos

  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', () => {
    const [picked] = file.files ?? [];
    file.value = '';
    void picked?.text().then((text) => {
      const name = bank.importProject(text);
      toast(name ? `Proyecto «${name}» abierto` : 'Ese archivo no es una copia de Arcade FX Generator');
    });
  });

  const menu = h('div', { class: 'menu', attrs: { popover: 'auto' } });
  const entry = (label: string, run: () => void): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          menu.hidePopover();
          run();
        },
      },
      label,
    );
  menu.append(
    entry('Proyecto nuevo…', () => {
      void askText('Proyecto nuevo', 'Nombre', '', 'Crear').then((name) => name !== null && bank.createProject(name));
    }),
    entry('Cambiar nombre…', () => {
      void askText('Cambiar nombre', 'Nombre', bank.project.name, 'Cambiar').then((name) => name !== null && bank.renameProject(name));
    }),
    entry('Guardar una copia', () => {
      download(bank.exportProject(), `${cleanName(bank.project.name)}.fx.json`, 'application/json');
    }),
    entry('Abrir una copia…', () => file.click()),
    entry('Compartir con un enlace…', () => void shareLink({ kind: 'project', project: bank.project })),
    entry('Borrar proyecto…', () => {
      const { name, items } = bank.project;
      const detail =
        items.length === 0
          ? 'Está vacío.'
          : items.length === 1
            ? 'Se borrará también el sonido que contiene.'
            : `Se borrarán también los ${items.length} sonidos que contiene.`;
      void askConfirm(`¿Borrar «${name}»?`, detail, 'Borrar').then((yes) => {
        if (!yes) return;
        player.stopLoop();
        const undo = bank.removeProject();
        toast(`Proyecto «${name}» borrado`, { label: 'Deshacer', run: undo });
      });
    }),
  );
  const more = button({
    label: 'Opciones del proyecto',
    icon: 'more',
    iconScale: 2,
    iconOnly: true,
    class: 'key square',
    onClick: () => {
      menu.togglePopover();
      const box = more.getBoundingClientRect();
      menu.style.top = `${box.bottom + 6 + window.scrollY}px`;
      menu.style.left = `${Math.max(8, box.right - menu.offsetWidth)}px`;
    },
  });

  // ---------------------------------------------------------------- exportar

  const toPhaser = button({
    label: 'Exportar para Phaser',
    icon: 'download',
    class: 'key primary',
    hint: 'Audio sprite, JSON y músicas en un ZIP',
    onClick: () => void exportFile(toPhaser, 'phaser', bank.items, bank.project.name),
  });
  const loose = button({
    label: 'Sueltos',
    class: 'key',
    hint: 'Un archivo por sonido, en un ZIP',
    onClick: () => void exportFile(loose, 'loose', bank.items, bank.project.name),
  });

  const formatHint = h('p', {}, FORMAT_HINTS[exportFormat.get()]);
  const formats = choice<Format>({
    label: 'Formato',
    class: 'segmented',
    options: FORMATS.map((f) => ({ value: f, label: f.toUpperCase() })),
    value: exportFormat.get(),
    onPick: (format) => {
      exportFormat.set(format);
      formatHint.textContent = FORMAT_HINTS[format];
    },
  });

  // ---------------------------------------------------------------- dibujo

  /** Lo que se veía antes de redibujar, para señalar lo que se acaba de guardar */
  let shown = { project: '', ids: new Set<string>() };

  /** Lleva la lista (no la página) hasta el sonido recién guardado y lo resalta. */
  function revealNew(): void {
    const { id: project, items } = bank.project;
    const added = items.filter((i) => !shown.ids.has(i.id));
    if (shown.project === project && added.length === 1) {
      const el = document.getElementById(`item-${added[0].id}`);
      if (el) {
        el.classList.add('new');
        const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
        list.scrollTop = top - (list.clientHeight - el.offsetHeight) / 2;
      }
    }
    shown = { project, ids: new Set(items.map((i) => i.id)) };
  }

  /** Redibuja la lista. Si el foco del teclado estaba en ella, lo deja en el mismo sitio. */
  function drawList(): void {
    const rows = (): HTMLElement[] => [...list.querySelectorAll('li')];
    const row = rows().findIndex((el) => el.contains(document.activeElement));
    const control = row < 0 ? -1 : [...rows()[row].children].indexOf(document.activeElement!);
    playButtons.clear();
    list.replaceChildren(...(bank.items.length ? [...group('Efectos', bank.effects), ...group('Música', bank.songs)] : [empty()]));
    if (row >= 0) (rows()[Math.min(row, rows().length - 1)]?.children[control] as HTMLElement | undefined)?.focus();
  }

  let warned = false;
  function refresh(): void {
    select.replaceChildren(...bank.projects.map((p) => h('option', { value: p.id }, p.name)));
    select.value = bank.project.id;
    drawList();
    revealNew();
    toPhaser.disabled = loose.disabled = bank.items.length === 0;
    showPlaying();
    if (!bank.saved && !warned) toast('El navegador no deja guardar. Usa «Guardar una copia» para no perder el proyecto.');
    warned = !bank.saved;
  }

  function showPlaying(): void {
    for (const [id, el] of playButtons) {
      const on = player.loopId === id;
      const { name } = bank.find(id) ?? { name: '' };
      setIconButton(el, on ? 'stop' : 'play', `${on ? 'Parar' : 'Reproducir'} ${name}`);
    }
  }

  bank.subscribe(refresh);
  player.subscribe(showPlaying);
  refresh();

  return h(
    'aside',
    { class: 'bank', attrs: { 'aria-label': 'Banco de sonidos' } },
    h('div', { class: 'bank-head' }, select, more, menu, file),
    list,
    h(
      'div',
      { class: 'bank-foot' },
      h('div', { class: 'format' }, h('span', { attrs: { 'aria-hidden': 'true' } }, 'Formato'), formats.el, formatHint),
      h('div', { class: 'bank-export' }, toPhaser, loose),
    ),
  );
}
