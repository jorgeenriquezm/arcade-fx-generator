import type { Song } from '../audio/music/song.ts';
import type { Sfx } from '../audio/sfx.ts';
import { parseLibrary, parseProject } from './validate.ts';

export interface SfxItem {
  id: string;
  name: string;
  kind: 'sfx';
  sfx: Sfx;
}

export interface SongItem {
  id: string;
  name: string;
  kind: 'song';
  song: Song;
}

export type BankItem = SfxItem | SongItem;

export interface Project {
  id: string;
  name: string;
  items: BankItem[];
}

export interface Library {
  projects: Project[];
  current: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export const STORAGE_KEY = 'fx-generator:v1';

/** Nombre del audio sprite: es también su clave en Phaser, así que ningún sonido puede llamarse igual. */
export const SPRITE_KEY = 'sfx';

/** Deja un nombre que sirva a la vez de clave en el juego y de nombre de archivo. */
export function cleanName(raw: string): string {
  const name = raw
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .slice(0, 40);
  return name || 'sonido';
}

/** Nombre limpio y sin repetir: coin, coin-2, coin-3… (Windows no distingue mayúsculas). */
export function uniqueName(raw: string, items: readonly BankItem[], exceptId?: string): string {
  const name = cleanName(raw);
  const taken = new Set(items.filter((i) => i.id !== exceptId).map((i) => i.name.toLowerCase()));
  taken.add(SPRITE_KEY);
  if (!taken.has(name.toLowerCase())) return name;
  const base = name.replace(/-\d+$/, '') || name;
  let n = 2;
  while (taken.has(`${base}-${n}`.toLowerCase())) n++;
  return `${base}-${n}`;
}

const newId = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

const emptyProject = (name: string): Project => ({ id: newId(), name, items: [] });

/** Revisa un proyecto que viene de fuera (una copia o un enlace). */
export const readProject = (raw: unknown): Project | null => parseProject(raw, newId, uniqueName);

/** Proyectos y sonidos guardados. Cada cambio se escribe en el navegador y avisa a la interfaz. */
export class Bank {
  private store: Store;
  private library: Library;
  private listeners = new Set<() => void>();
  /** Falso cuando el navegador no deja guardar (sin espacio o en modo privado) */
  saved = true;

  constructor(store: Store) {
    this.store = store;
    this.library = this.read() ?? this.firstLibrary();
  }

  private firstLibrary(): Library {
    const project = emptyProject('Mi juego');
    return { projects: [project], current: project.id };
  }

  private read(): Library | null {
    let raw: string | null = null;
    try {
      raw = this.store.getItem(STORAGE_KEY);
      if (!raw) return null;
      const library = parseLibrary(JSON.parse(raw), newId, uniqueName);
      if (library) return library;
    } catch {
      /* se trata abajo */
    }
    // Datos ilegibles: se apartan en vez de machacarlos con un banco vacío
    if (raw) {
      try {
        this.store.setItem(`${STORAGE_KEY}:ilegible`, raw);
      } catch {
        /* sin espacio: no se puede hacer más */
      }
    }
    return null;
  }

  private commit(library: Library): void {
    this.library = library;
    try {
      this.store.setItem(STORAGE_KEY, JSON.stringify(library));
      this.saved = true;
    } catch {
      this.saved = false;
    }
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private setItems(items: BankItem[], projectId = this.library.current): void {
    this.commit({
      ...this.library,
      projects: this.library.projects.map((p) => (p.id === projectId ? { ...p, items } : p)),
    });
  }

  subscribe(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Otra pestaña ha guardado: se recarga para no pisar sus cambios. */
  reload(): void {
    const library = this.read();
    if (!library) return;
    const current = library.projects.some((p) => p.id === this.library.current) ? this.library.current : library.current;
    this.library = { ...library, current };
    this.notify();
  }

  // ---------------------------------------------------------------- sonidos

  get project(): Project {
    return this.library.projects.find((p) => p.id === this.library.current) ?? this.library.projects[0];
  }

  get projects(): readonly Project[] {
    return this.library.projects;
  }

  get items(): readonly BankItem[] {
    return this.project.items;
  }

  get effects(): SfxItem[] {
    return this.items.filter((i): i is SfxItem => i.kind === 'sfx');
  }

  get songs(): SongItem[] {
    return this.items.filter((i): i is SongItem => i.kind === 'song');
  }

  find(id: string | null): BankItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  addSfx(name: string, sfx: Sfx): SfxItem {
    const item: SfxItem = { id: newId(), name: uniqueName(name, this.items), kind: 'sfx', sfx };
    this.setItems([...this.items, item]);
    return item;
  }

  addManySfx(entries: readonly { name: string; sfx: Sfx }[]): void {
    const items = [...this.items];
    for (const { name, sfx } of entries) items.push({ id: newId(), name: uniqueName(name, items), kind: 'sfx', sfx });
    this.setItems(items);
  }

  addSong(name: string, song: Song): SongItem {
    const item: SongItem = { id: newId(), name: uniqueName(name, this.items), kind: 'song', song };
    this.setItems([...this.items, item]);
    return item;
  }

  /** Sustituye el contenido de un sonido y, si se da, su nombre. */
  update(id: string, change: { name?: string; sfx?: Sfx; song?: Song }): BankItem | undefined {
    let updated: BankItem | undefined;
    const items = this.items.map((item) => {
      if (item.id !== id) return item;
      const name = change.name === undefined ? item.name : uniqueName(change.name, this.items, id);
      updated =
        item.kind === 'sfx' ? { ...item, name, sfx: change.sfx ?? item.sfx } : { ...item, name, song: change.song ?? item.song };
      return updated;
    });
    if (updated) this.setItems(items);
    return updated;
  }

  /** Quita un sonido y devuelve la función que lo repone en su sitio. */
  remove(id: string): () => void {
    const projectId = this.project.id;
    const index = this.items.findIndex((i) => i.id === id);
    const item = this.items[index];
    if (!item) return () => {};
    this.setItems(this.items.filter((i) => i.id !== id));
    return () => {
      const project = this.library.projects.find((p) => p.id === projectId);
      if (!project || project.items.some((i) => i.id === id)) return;
      const items = [...project.items];
      items.splice(index, 0, { ...item, name: uniqueName(item.name, items) });
      this.setItems(items, projectId);
    };
  }

  // ---------------------------------------------------------------- proyectos

  selectProject(id: string): void {
    if (this.library.projects.some((p) => p.id === id)) this.commit({ ...this.library, current: id });
  }

  createProject(name: string): void {
    const project = emptyProject(name.trim().slice(0, 60) || 'Proyecto');
    this.commit({ projects: [...this.library.projects, project], current: project.id });
  }

  renameProject(name: string): void {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    this.commit({
      ...this.library,
      projects: this.library.projects.map((p) => (p.id === this.project.id ? { ...p, name: clean } : p)),
    });
  }

  /** Quita el proyecto abierto y devuelve la función que lo repone. */
  removeProject(): () => void {
    const removed = this.project;
    const index = this.library.projects.indexOf(removed);
    const rest = this.library.projects.filter((p) => p !== removed);
    const projects = rest.length ? rest : [emptyProject('Mi juego')];
    this.commit({ projects, current: projects[Math.min(index, projects.length - 1)].id });
    return () => {
      const back = [...this.library.projects];
      back.splice(index, 0, removed);
      this.commit({ projects: back, current: removed.id });
    };
  }

  /** Copia de seguridad del proyecto abierto. */
  exportProject(): string {
    return JSON.stringify({ app: 'fx-generator', version: 1, project: this.project }, null, 2);
  }

  /** Añade el proyecto de una copia. Devuelve su nombre, o null si el archivo no vale. */
  importProject(json: string): string | null {
    let data: unknown;
    try {
      data = JSON.parse(json);
    } catch {
      return null;
    }
    const project = readProject(typeof data === 'object' && data !== null && 'project' in data ? data.project : null);
    return project && this.addProject(project);
  }

  /** Añade un proyecto ya revisado y lo abre. Siempre como nuevo: no debe machacar el original. Devuelve su nombre. */
  addProject(project: Project): string {
    const names = new Set(this.library.projects.map((p) => p.name));
    let name = project.name;
    for (let n = 2; names.has(name); n++) name = `${project.name} (${n})`;
    const added = { ...project, id: newId(), name };
    this.commit({ projects: [...this.library.projects, added], current: added.id });
    return name;
  }
}
