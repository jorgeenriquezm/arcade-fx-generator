import { MOODS } from '../audio/music/moods.ts';
import {
  DRUMS,
  ROWS,
  STEPS_PER_BAR,
  chordsOf,
  degreeToMidi,
  isChordTone,
  noteAt,
  noteName,
  putNote,
  removeNote,
  totalSteps,
  type MelodicTrack,
  type Note,
  type Song,
  type TrackId,
} from '../audio/music/song.ts';
import { h, lcdShades } from './dom.ts';

const ROW_HEIGHT = 16;
const HEIGHT = ROWS * ROW_HEIGHT;

export interface GridHost {
  song: () => Song;
  track: () => TrackId;
  /** El usuario ha cambiado la pista abierta */
  onEdit: (song: Song) => void;
  /** Para oír lo que se dibuja */
  onHear: (row: number) => void;
}

interface Cell {
  step: number;
  /** Fila desde arriba */
  row: number;
}

type Drag =
  /** Nota nueva o existente que se estira y se mueve de tono */
  | { kind: 'note'; base: Note[]; note: Note; erase: Note | null; moved: boolean }
  /** Golpes de batería que se pintan o se borran al pasar */
  | { kind: 'drums'; bit: number; on: boolean; drums: number[]; last: number };

const degreeOf = (row: number): number => ROWS - 1 - row;

/** Nombre corto del acorde construido sobre un grado: Do, Lam, Si°… */
export function chordName(song: Song, chord: number): string {
  const { scale } = MOODS[song.mood];
  const at = (d: number): number => scale[d % 7] + 12 * Math.floor(d / 7);
  const third = at(chord + 2) - at(chord);
  const fifth = at(chord + 4) - at(chord);
  const quality = third === 3 ? (fifth === 6 ? '°' : 'm') : fifth === 8 ? '+' : '';
  return noteName(60 + song.key + scale[chord]) + quality;
}

/** Pantalla de Música: la pista abierta, con las notas del acorde de cada momento sombreadas. */
export class NoteGrid {
  readonly el: HTMLElement;
  readonly pager = h('div', { class: 'pager' });
  private host: GridHost;
  private canvas = h('canvas', { tabIndex: 0 });
  private labels = h('div', { class: 'grid-labels', attrs: { 'aria-hidden': 'true' } });
  private chords = h('div', { class: 'grid-chords', attrs: { 'aria-hidden': 'true' } });
  private playhead = h('div', { class: 'playhead', hidden: true });
  private live = h('div', { class: 'sr-only', attrs: { 'aria-live': 'polite' } });
  private page = 0;
  private barsPerPage = 4;
  /** Se apaga si el usuario cambia de página mientras suena */
  private following = true;
  private cursor: Cell = { step: 0, row: 7 };
  private hover: Cell | null = null;
  private drag: Drag | null = null;

  constructor(host: GridHost) {
    this.host = host;
    this.canvas.style.height = `${HEIGHT}px`;
    this.canvas.setAttribute('role', 'application');
    this.el = h(
      'div',
      { class: 'lcd grid-lcd' },
      this.chords,
      this.labels,
      h('div', { class: 'grid-cells' }, this.canvas, this.playhead),
      this.live,
    );
    this.listen();
    new ResizeObserver(() => {
      const width = this.canvas.clientWidth;
      if (!width) return;
      this.barsPerPage = width >= 620 ? 4 : width >= 420 ? 2 : 1;
      this.refresh();
    }).observe(this.canvas);
  }

  // ---------------------------------------------------------------- medidas

  private get bars(): number {
    return Math.min(this.barsPerPage, this.host.song().bars);
  }

  private get pages(): number {
    return Math.ceil(this.host.song().bars / this.bars);
  }

  private get columns(): number {
    return this.bars * STEPS_PER_BAR;
  }

  private get firstStep(): number {
    return this.page * this.columns;
  }

  private get rows(): number {
    return this.host.track() === 'drums' ? DRUMS.length : ROWS;
  }

  private cellAt(e: PointerEvent): Cell {
    const box = this.canvas.getBoundingClientRect();
    const column = Math.floor(((e.clientX - box.left) / box.width) * this.columns);
    const row = Math.floor(((e.clientY - box.top) / box.height) * this.rows);
    return {
      step: this.firstStep + Math.min(this.columns - 1, Math.max(0, column)),
      row: Math.min(this.rows - 1, Math.max(0, row)),
    };
  }

  // ---------------------------------------------------------------- dibujo

  /** Vuelve a dibujarlo todo: canción, pista o tamaño nuevos. */
  refresh(): void {
    this.page = Math.min(this.page, this.pages - 1);
    this.cursor.row = Math.min(this.cursor.row, this.rows - 1);
    this.cursor.step = Math.min(this.cursor.step, totalSteps(this.host.song()) - 1);
    this.drawFrame();
    this.drawPager();
    this.draw();
  }

  private drawFrame(): void {
    const song = this.host.song();
    const track = this.host.track();
    this.labels.replaceChildren(
      ...(track === 'drums'
        ? DRUMS.map((d) => h('span', {}, d.label))
        : Array.from({ length: ROWS }, (_, row) =>
            h('span', { class: degreeOf(row) % 7 === 0 ? 'tonic' : '' }, noteName(degreeToMidi(song, track, degreeOf(row)))),
          )),
    );
    const all = chordsOf(song);
    const half = STEPS_PER_BAR / 2;
    const cells: HTMLElement[] = [];
    for (let i = this.firstStep / half; i < (this.firstStep + this.columns) / half; i++) {
      const bar = i % 2 === 0;
      // El nombre solo se repite cuando el acorde cambia o empieza un compás
      const name = bar || all[i] !== all[i - 1] ? chordName(song, all[i]) : '';
      cells.push(h('span', { class: bar ? 'bar' : '' }, bar && h('b', {}, String(i / 2 + 1)), name));
    }
    this.chords.replaceChildren(...cells);
    this.canvas.setAttribute(
      'aria-label',
      'Rejilla de notas. Flechas para moverte, Intro para poner o quitar, Mayúsculas con flechas para alargar o acortar.',
    );
  }

  private drawPager(): void {
    this.pager.hidden = this.pages < 2;
    this.pager.replaceChildren(
      ...Array.from({ length: this.pages }, (_, i) => {
        const from = i * this.bars + 1;
        const to = from + this.bars - 1;
        const text = from === to ? String(from) : `${from}–${to}`;
        return h(
          'button',
          {
            type: 'button',
            class: i === this.page ? 'current' : '',
            attrs: { 'aria-label': `Compases ${text}` },
            onclick: () => {
              this.following = false;
              this.page = i;
              this.refresh();
            },
          },
          text,
        );
      }),
    );
  }

  private draw(): void {
    const song = this.host.song();
    const track = this.host.track();
    const width = this.canvas.clientWidth;
    if (!width) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(HEIGHT * dpr);
    const ctx = this.canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const [, faint, mid, ink] = lcdShades();
    const { columns, rows, firstStep } = this;
    const x = (column: number): number => Math.round((column * width) / columns);
    const rowHeight = HEIGHT / rows;

    if (track !== 'drums') {
      const chords = chordsOf(song);
      ctx.fillStyle = faint;
      ctx.globalAlpha = 0.42;
      for (let column = 0; column < columns; column += 8) {
        const chord = chords[(firstStep + column) / 8];
        for (let row = 0; row < rows; row++) {
          if (isChordTone(degreeOf(row), chord)) ctx.fillRect(x(column), row * rowHeight, x(column + 8) - x(column), rowHeight);
        }
      }
      ctx.globalAlpha = 1;
    }

    for (let column = 0; column < columns; column++) {
      const step = column % 4;
      ctx.fillStyle = column % STEPS_PER_BAR === 0 ? mid : faint;
      ctx.globalAlpha = step === 0 ? 1 : 0.35;
      if (column > 0) ctx.fillRect(x(column), 0, 1, HEIGHT);
    }
    ctx.globalAlpha = track === 'drums' ? 1 : 0.35;
    ctx.fillStyle = faint;
    for (let row = 1; row < rows; row++) ctx.fillRect(0, row * rowHeight, width, 1);
    ctx.globalAlpha = 1;

    ctx.fillStyle = ink;
    if (track === 'drums') {
      const drums = this.drag?.kind === 'drums' ? this.drag.drums : song.drums;
      for (let column = 0; column < columns; column++) {
        const hits = drums[firstStep + column];
        DRUMS.forEach(({ bit }, row) => {
          if (!(hits & bit)) return;
          const size = Math.min(x(column + 1) - x(column) - 2, rowHeight - 14);
          ctx.fillRect(x(column) + 2, Math.round((row + 0.5) * rowHeight - 14), Math.max(size, 6), 28);
        });
      }
    } else {
      const notes = this.drag?.kind === 'note' ? putNote(this.drag.base, this.drag.note) : song.notes[track];
      for (const note of notes) {
        const from = Math.max(note.start - firstStep, 0);
        const to = Math.min(note.start + note.length - firstStep, columns);
        if (to <= 0 || from >= columns) continue;
        const row = ROWS - 1 - note.degree;
        ctx.fillRect(x(from) + 1, row * rowHeight + 2, x(to) - x(from) - 2, rowHeight - 3);
      }
    }

    const outline = (cell: Cell, color: string, thickness: number): void => {
      const column = cell.step - firstStep;
      if (column < 0 || column >= columns) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = thickness;
      const inset = thickness / 2;
      ctx.strokeRect(x(column) + inset, cell.row * rowHeight + inset, x(column + 1) - x(column) - thickness + 1, rowHeight - thickness + 1);
    };
    if (this.hover && !this.drag) outline(this.hover, mid, 1);
    if (this.canvas.matches(':focus-visible')) outline(this.cursor, ink, 2);
  }

  /** Coloca el cabezal; null lo esconde. */
  setPhase(phase: number | null): void {
    if (phase === null) {
      this.playhead.hidden = true;
      this.following = true;
      return;
    }
    const step = Math.floor(phase * totalSteps(this.host.song()));
    const page = Math.floor(step / this.columns);
    if (page !== this.page && this.following && !this.drag) {
      this.page = page;
      this.refresh();
    }
    this.playhead.hidden = page !== this.page;
    this.playhead.style.width = `${100 / this.columns}%`;
    this.playhead.style.left = `${((step - this.firstStep) * 100) / this.columns}%`;
  }

  // ---------------------------------------------------------------- ratón y dedo

  private listen(): void {
    const { canvas } = this;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      this.begin(this.cellAt(e));
      this.draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      const cell = this.cellAt(e);
      if (this.drag) this.extend(cell);
      else if (this.hover?.step === cell.step && this.hover.row === cell.row) return;
      this.hover = e.pointerType === 'mouse' ? cell : null;
      this.draw();
    });
    canvas.addEventListener('pointerup', () => this.finish());
    canvas.addEventListener('pointercancel', () => {
      this.drag = null;
      this.draw();
    });
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.draw();
    });
    canvas.addEventListener('focus', () => this.draw());
    canvas.addEventListener('blur', () => this.draw());
    canvas.addEventListener('keydown', (e) => this.onKey(e));
  }

  private begin(cell: Cell): void {
    const song = this.host.song();
    const track = this.host.track();
    this.cursor = cell;
    if (track === 'drums') {
      const { bit } = DRUMS[cell.row];
      const drums = [...song.drums];
      const on = !(drums[cell.step] & bit);
      drums[cell.step] = on ? drums[cell.step] | bit : drums[cell.step] & ~bit;
      this.drag = { kind: 'drums', bit, on, drums, last: cell.step };
      if (on) this.host.onHear(cell.row);
      return;
    }
    const notes = song.notes[track];
    const degree = degreeOf(cell.row);
    const under = noteAt(notes, cell.step);
    const hit = under?.degree === degree ? under : null;
    this.drag = {
      kind: 'note',
      base: hit ? removeNote(notes, hit) : notes,
      note: hit ?? { start: cell.step, length: 1, degree },
      erase: hit,
      moved: false,
    };
    if (!hit) this.host.onHear(cell.row);
  }

  private extend(cell: Cell): void {
    const { drag } = this;
    if (drag?.kind === 'drums') {
      // Un arrastre rápido se salta casillas: se rellenan todas las que hay entre medias
      const from = Math.min(drag.last, cell.step);
      const to = Math.max(drag.last, cell.step);
      for (let i = from; i <= to; i++) drag.drums[i] = drag.on ? drag.drums[i] | drag.bit : drag.drums[i] & ~drag.bit;
      drag.last = cell.step;
    } else if (drag?.kind === 'note') {
      const { start } = drag.note;
      // Al agarrar una nota ya puesta no cambia nada hasta que el puntero sale de su casilla
      if (!drag.moved && cell.step === this.cursor.step && cell.row === this.cursor.row) return;
      drag.moved = true;
      const degree = degreeOf(cell.row);
      if (degree !== drag.note.degree) this.host.onHear(cell.row);
      drag.note = { start, degree, length: Math.max(1, cell.step - start + 1) };
    }
  }

  private finish(): void {
    const { drag } = this;
    this.drag = null;
    if (!drag) return;
    if (drag.kind === 'drums') this.commit({ drums: drag.drums });
    else if (drag.erase && !drag.moved) this.commit({ notes: drag.base });
    else this.commit({ notes: putNote(drag.base, drag.note) });
  }

  private commit(change: { drums: number[] } | { notes: Note[] }): void {
    const song = this.host.song();
    if ('drums' in change) this.host.onEdit({ ...song, drums: change.drums });
    else this.host.onEdit({ ...song, notes: { ...song.notes, [this.host.track() as MelodicTrack]: change.notes } });
  }

  // ---------------------------------------------------------------- teclado

  private onKey(e: KeyboardEvent): void {
    const total = totalSteps(this.host.song());
    const { cursor } = this;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = moves[e.key];
    if (move && e.shiftKey && move[0] !== 0) this.stretch(move[0]);
    else if (move) {
      cursor.step = Math.min(total - 1, Math.max(0, cursor.step + move[0]));
      cursor.row = Math.min(this.rows - 1, Math.max(0, cursor.row + move[1]));
      const page = Math.floor(cursor.step / this.columns);
      if (page !== this.page) {
        this.following = false;
        this.page = page;
        this.refresh();
      } else this.draw();
      this.announce();
    } else if (e.key === 'Enter') {
      this.begin({ ...cursor });
      this.finish();
      this.announce();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  private stretch(by: number): void {
    const song = this.host.song();
    const track = this.host.track();
    if (track === 'drums') return;
    const note = noteAt(song.notes[track], this.cursor.step);
    if (!note) return;
    const length = Math.min(totalSteps(song) - note.start, Math.max(1, note.length + by));
    this.commit({ notes: putNote(removeNote(song.notes[track], note), { ...note, length }) });
    this.live.textContent = `Dura ${length}`;
  }

  private announce(): void {
    const song = this.host.song();
    const track = this.host.track();
    const { step, row } = this.cursor;
    const where = `Compás ${Math.floor(step / STEPS_PER_BAR) + 1}, paso ${(step % STEPS_PER_BAR) + 1}`;
    if (track === 'drums') {
      const { bit, label } = DRUMS[row];
      this.live.textContent = `${where}, ${label}, ${song.drums[step] & bit ? 'suena' : 'vacío'}`;
    } else {
      const on = noteAt(song.notes[track], step)?.degree === degreeOf(row);
      this.live.textContent = `${where}, ${noteName(degreeToMidi(song, track, degreeOf(row)))}, ${on ? 'suena' : 'vacío'}`;
    }
  }
}
