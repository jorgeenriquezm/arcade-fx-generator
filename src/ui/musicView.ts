import { createSong, rerollSong, rerollTrack, setMood, setParams, type SongParams } from '../audio/music/compose.ts';
import { KITS, KIT_IDS } from '../audio/music/drums.ts';
import { INSTRUMENTS, INSTRUMENT_IDS } from '../audio/music/instruments.ts';
import { MOODS, MOOD_IDS, type MoodId } from '../audio/music/moods.ts';
import { renderPreviewDrum, renderPreviewNote, renderTaste } from '../audio/music/render.ts';
import { renderSongAsync } from '../audio/music/renderAsync.ts';
import { BAR_OPTIONS, BPM, DRUMS, ROWS, TRACKS, type Bars, type Song, type TrackId } from '../audio/music/song.ts';
import { player } from '../audio/player.ts';
import { cleanName, type Bank, type SongItem } from '../state/bank.ts';
import { draft, saveDraft } from '../state/draft.ts';
import { History } from '../state/history.ts';
import { button, choice, dropdown, padCluster, setIconButton, slider, toast } from './controls.ts';
import { h } from './dom.ts';
import { exportFile } from './exportFile.ts';
import { NoteGrid } from './noteGrid.ts';
import { shareLink } from './shareDialog.ts';
import { bezel, saveBar, type View } from './view.ts';

const EDITOR = 'editor';
const DEFAULT_NAME = 'musica';
const percent = (v: number): string => `${Math.round(v * 100)} %`;

const VOICES = [{ id: 'mood', label: '8 bits, según el ánimo' }, ...INSTRUMENT_IDS.map((id) => ({ id, label: INSTRUMENTS[id].label }))];
const DRUM_KITS = KIT_IDS.map((id) => ({ id, label: KITS[id].label }));

export interface MusicView extends View {
  edit(item: SongItem): void;
  /** Abre una canción que no está en el banco */
  load(name: string, song: Song): void;
}

export function createMusicView(bank: Bank): MusicView {
  const { bpm, energy } = MOODS.happy;
  const history = new History<Song>(draft.song ?? createSong({ mood: 'happy', bpm, energy, variation: 0.4, bars: 4 }));
  let song = history.current;
  let track: TrackId = 'lead';
  let editing: string | null = null;
  let warnedAboutLock = false;

  // ---------------------------------------------------------------- sonido

  /** Última versión calculada, y para qué canción */
  let ready: { song: Song; samples: Float32Array } | null = null;
  let rendering = false;

  const playing = (): boolean => player.loopId === EDITOR;

  /** Calcula la canción en segundo plano. Si cambia mientras tanto, al acabar va a por la última. */
  async function render(): Promise<void> {
    if (rendering) return;
    rendering = true;
    while (ready?.song !== song) {
      const target = song;
      const samples = await renderSongAsync(target);
      ready = { song: target, samples };
      if (playing()) player.swapLoop(samples);
    }
    rendering = false;
  }

  async function start(): Promise<void> {
    if (ready?.song !== song) {
      const target = song;
      ready = { song: target, samples: await renderSongAsync(target) };
    }
    player.startLoop(EDITOR, ready!.samples);
    void render();
    requestAnimationFrame(follow);
  }

  function toggle(): void {
    if (playing()) player.stopLoop();
    else void start();
  }

  function follow(): void {
    if (!playing()) {
      grid.setPhase(null);
      return;
    }
    grid.setPhase(player.loopPhase());
    requestAnimationFrame(follow);
  }

  // ---------------------------------------------------------------- estado

  function apply(next: Song, commit = true): void {
    song = next;
    if (commit) history.push(song);
    refresh();
    void render();
  }

  function travel(move: () => boolean): void {
    if (move()) apply(history.current, false);
  }

  function refresh(): void {
    moods.set(song.mood);
    tempo.set(song.bpm);
    power.set(song.energy);
    variety.set(song.variation);
    length.set(song.bars);
    for (const { id, label } of TRACKS) {
      const tab = tabs.get(id)!;
      tab.el.classList.toggle('current', id === track);
      tab.el.classList.toggle('is-muted', song.muted[id]);
      tab.select.setAttribute('aria-pressed', String(id === track));
      setIconButton(tab.lock, song.locked[id] ? 'lock' : 'unlock', `${song.locked[id] ? 'Desbloquear' : 'Bloquear'} ${label.toLowerCase()}`);
      tab.lock.classList.toggle('on', song.locked[id]);
      tab.lock.setAttribute('aria-pressed', String(song.locked[id]));
      setIconButton(tab.mute, song.muted[id] ? 'muted' : 'sound', `${song.muted[id] ? 'Activar' : 'Silenciar'} ${label.toLowerCase()}`);
      tab.mute.classList.toggle('on', song.muted[id]);
      tab.mute.setAttribute('aria-pressed', String(song.muted[id]));
      tab.reroll.disabled = song.locked[id];
    }
    const offered = track === 'drums' ? DRUM_KITS : VOICES;
    if (offered !== listed) {
      listed = offered;
      instrument.replaceChildren(...offered.map(({ id, label }) => h('option', { value: id }, label)));
    }
    instrument.value = song.instruments[track];
    grid.refresh();
    bar.setHistory(history.canUndo, history.canRedo);
    saveDraft({ song });
  }

  // ---------------------------------------------------------------- pistas y rejilla

  const tabs = new Map(
    TRACKS.map(({ id, label }) => {
      const flip = (key: 'locked' | 'muted') => () => apply({ ...song, [key]: { ...song[key], [id]: !song[key][id] } });
      const select = button({
        label,
        class: 'track-name',
        onClick: () => {
          track = id;
          refresh();
        },
      });
      const lock = button({ label: 'Bloquear', icon: 'unlock', iconOnly: true, class: 'track-tool', onClick: flip('locked') });
      const mute = button({ label: 'Silenciar', icon: 'sound', iconOnly: true, class: 'track-tool', onClick: flip('muted') });
      const reroll = button({
        label: `Otra versión: ${label.toLowerCase()}`,
        icon: 'reroll',
        iconOnly: true,
        class: 'track-tool',
        onClick: () => {
          track = id;
          apply(rerollTrack(song, id));
        },
      });
      return [id, { el: h('div', { class: 'track' }, select, lock, mute, reroll), select, lock, mute, reroll }] as const;
    }),
  );

  const grid = new NoteGrid({
    song: () => song,
    track: () => track,
    onEdit: (next) => {
      const lock = !next.locked[track];
      apply(lock ? { ...next, locked: { ...next.locked, [track]: true } } : next);
      if (lock && !warnedAboutLock) {
        warnedAboutLock = true;
        toast('Pista bloqueada para no perder tus cambios al generar');
      }
    },
    onHear: (row) => {
      if (playing()) return;
      player.play(track === 'drums' ? renderPreviewDrum(song, DRUMS[row].bit) : renderPreviewNote(song, track, ROWS - 1 - row));
    },
  });

  /** Con qué suena la pista abierta. Al elegir se oye: en la música si está sonando o con unas notas sueltas. */
  const instrument = dropdown((id) => {
    apply({ ...song, instruments: { ...song.instruments, [track]: id } });
    if (!playing()) player.play(renderTaste(song, track));
  });
  let listed: typeof VOICES | null = null;

  // ---------------------------------------------------------------- los cinco parámetros

  const set = (patch: Partial<SongParams>, commit: boolean): void => apply(setParams(song, patch), commit);

  const moods = choice<MoodId>({
    label: 'Ánimo',
    class: 'moods',
    options: MOOD_IDS.map((id) => ({ value: id, label: MOODS[id].label, icon: id })),
    value: song.mood,
    onPick: (mood) => apply(setMood(song, mood)),
  });
  const tempo = slider({
    label: 'Tempo',
    ...BPM,
    step: 1,
    value: song.bpm,
    format: (v) => `${v} bpm`,
    onInput: (v) => set({ bpm: v }, false),
    onCommit: (v) => set({ bpm: v }, true),
  });
  const power = slider({
    label: 'Energía',
    min: 0,
    max: 1,
    step: 0.05,
    value: song.energy,
    format: percent,
    onInput: (v) => set({ energy: v }, false),
    onCommit: (v) => set({ energy: v }, true),
  });
  const variety = slider({
    label: 'Variación',
    min: 0,
    max: 1,
    step: 0.05,
    value: song.variation,
    format: percent,
    onInput: (v) => set({ variation: v }, false),
    onCommit: (v) => set({ variation: v }, true),
  });
  const length = choice<Bars>({
    label: 'Compases',
    showLabel: true,
    class: 'segmented',
    options: BAR_OPTIONS.map((n) => ({ value: n, label: String(n) })),
    value: song.bars,
    onPick: (bars) => set({ bars }, true),
  });

  const again = (): void => {
    if (TRACKS.every(({ id }) => song.locked[id])) {
      toast('Todas las pistas están bloqueadas: desbloquea alguna para generar');
      return;
    }
    if (!editing) bar.setName(bar.name() || DEFAULT_NAME);
    apply(rerollSong(song));
    if (!playing()) void start();
  };

  const cluster = padCluster(
    { label: 'Reproducir', icon: 'play', key: 'Espacio', onPress: toggle },
    { label: 'Generar otra', icon: 'dice', key: 'X', onPress: again },
  );
  player.subscribe(() => cluster.setA(playing() ? 'stop' : 'play', playing() ? 'Parar' : 'Reproducir'));

  // ---------------------------------------------------------------- guardar

  const bar = saveBar({
    undoLabel: 'Deshacer',
    redoLabel: 'Rehacer',
    onUndo: () => travel(() => history.undo()),
    onRedo: () => travel(() => history.redo()),
    onAdd: () => {
      const item = bank.addSong(bar.name() || DEFAULT_NAME, song);
      editing = null;
      bar.setEditing(null);
      toast(`Guardada como «${item.name}»`);
    },
    onUpdate: () => {
      const item = editing && bank.update(editing, { name: bar.name(), song });
      if (item) {
        bar.setEditing(item.name);
        toast(`«${item.name}» actualizada`);
      }
    },
    onDownload: (el) => void exportFile(el, 'item', [{ id: '', name: '', kind: 'song', song }], bar.name()),
    onShare: () => void shareLink({ kind: 'song', name: cleanName(bar.name()), song }),
  });
  bar.setName(DEFAULT_NAME);

  bank.subscribe(() => {
    if (editing && !bank.find(editing)) {
      editing = null;
      bar.setEditing(null);
    }
  });

  refresh();

  return {
    el: h(
      'section',
      { class: 'view music' },
      bezel(h('div', { class: 'tracks' }, ...[...tabs.values()].map((t) => t.el)), h('div', { class: 'grid-wrap' }, grid.el, h('div', { class: 'grid-foot' }, h('label', {}, 'Instrumento', instrument), grid.pager))),
      bar.el,
      h(
        'div',
        { class: 'deck' },
        h('div', { class: 'params' }, moods.el, h('div', { class: 'sliders' }, tempo.el, power.el, variety.el, length.el)),
        cluster.el,
      ),
    ),
    show: () => {
      grid.refresh();
      void render();
    },
    hide: () => {
      // Lo que suena desde el banco sigue: allí hay botón para pararlo
      if (playing()) player.stopLoop();
    },
    edit(item) {
      editing = item.id;
      bar.setEditing(item.name);
      apply(item.song);
      if (!playing()) void start();
    },
    load(name, next) {
      editing = null;
      bar.setEditing(null);
      bar.setName(name);
      apply(next);
    },
    onKeyDown(e) {
      if (e.code === 'Space') toggle();
      else if (e.code === 'KeyX' && !e.ctrlKey && !e.metaKey) again();
      else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) travel(() => (e.shiftKey ? history.redo() : history.undo()));
      else if (e.code === 'KeyY' && (e.ctrlKey || e.metaKey)) travel(() => history.redo());
      else return false;
      return true;
    },
  };
}
