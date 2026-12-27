import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateSfx } from '../src/audio/categories.ts';
import { createSong } from '../src/audio/music/compose.ts';
import { renderSong } from '../src/audio/music/render.ts';
import { renderSfx } from '../src/audio/sfx.ts';
import { Bank, STORAGE_KEY, cleanName } from '../src/state/bank.ts';
import { parseSfx, parseSong } from '../src/state/validate.ts';

class MemoryStore {
  data = new Map<string, string>();
  full = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
}

const coin = generateSfx('coin', 1);
const song = createSong({ mood: 'sad', bpm: 80, energy: 0.3, variation: 0.4, bars: 4 }, 1);

test('los nombres sirven de clave y de archivo', () => {
  assert.equal(cleanName('  Salto largo!  '), 'Salto-largo');
  assert.equal(cleanName("a'b\\c/../d"), 'abcd');
  assert.equal(cleanName('explosión_ñu-1'), 'explosión_ñu-1');
  assert.equal(cleanName('¿?'), 'sonido');
});

test('no hay dos sonidos con el mismo nombre, ni uno que pise al sprite', () => {
  const bank = new Bank(new MemoryStore());
  assert.equal(bank.addSfx('coin', coin).name, 'coin');
  assert.equal(bank.addSfx('coin', coin).name, 'coin-2');
  assert.equal(bank.addSfx('Coin', coin).name, 'Coin-3');
  assert.equal(bank.addSfx('coin-2', coin).name, 'coin-4');
  assert.equal(bank.addSong('sfx', song).name, 'sfx-2');
  const first = bank.items[0];
  assert.equal(bank.update(first.id, { name: 'coin' })?.name, 'coin', 'renombrar igual no añade número');
});

test('lo guardado vuelve idéntico al abrir otra vez', () => {
  const store = new MemoryStore();
  const bank = new Bank(store);
  bank.addSfx('coin', coin);
  bank.addSong('tema', song);
  const again = new Bank(store);
  assert.deepEqual(again.items, bank.items);
  assert.deepEqual(renderSfx(again.effects[0].sfx), renderSfx(coin));
  assert.deepEqual(renderSong(again.songs[0].song), renderSong(song));
});

test('borrar se puede deshacer, y el sonido vuelve a su sitio', () => {
  const bank = new Bank(new MemoryStore());
  const [a, b, c] = ['a', 'b', 'c'].map((n) => bank.addSfx(n, coin));
  const undo = bank.remove(b.id);
  assert.deepEqual(bank.items.map((i) => i.name), ['a', 'c']);
  undo();
  undo();
  assert.deepEqual(bank.items.map((i) => i.id), [a.id, b.id, c.id]);
});

test('cada proyecto tiene su banco', () => {
  const store = new MemoryStore();
  const bank = new Bank(store);
  bank.addSfx('coin', coin);
  const first = bank.project.id;
  bank.createProject('Otro');
  assert.equal(bank.items.length, 0);
  bank.addSfx('jump', coin);
  bank.selectProject(first);
  assert.deepEqual(bank.items.map((i) => i.name), ['coin']);
  const undo = bank.removeProject();
  assert.equal(bank.project.name, 'Otro');
  undo();
  assert.equal(bank.project.id, first);
  assert.equal(new Bank(store).projects.length, 2);
});

test('borrar el último proyecto deja uno vacío', () => {
  const bank = new Bank(new MemoryStore());
  bank.addSfx('coin', coin);
  bank.removeProject();
  assert.equal(bank.projects.length, 1);
  assert.equal(bank.items.length, 0);
});

test('una copia exportada se abre como proyecto nuevo', () => {
  const bank = new Bank(new MemoryStore());
  bank.addSfx('coin', coin);
  bank.addSong('tema', song);
  const copy = bank.exportProject();
  assert.equal(bank.importProject(copy), 'Mi juego (2)');
  assert.equal(bank.projects.length, 2);
  assert.deepEqual(bank.effects[0].sfx, coin);
  assert.deepEqual(bank.songs[0].song, song);
});

test('un archivo que no es una copia se rechaza sin tocar nada', () => {
  const bank = new Bank(new MemoryStore());
  bank.addSfx('coin', coin);
  for (const junk of ['', 'hola', '{}', '[]', 'null', '{"project":null}', '{"project":{"items":5}}']) {
    assert.equal(bank.importProject(junk), null);
  }
  assert.equal(bank.projects.length, 1);
});

test('una copia manipulada se corrige o se descarta', () => {
  const bad = {
    project: {
      name: 'x',
      items: [
        { kind: 'sfx', name: "a');alert(1)//", sfx: { ...coin, pitch: 1e9, duration: -5, jump: 'x' } },
        { kind: 'sfx', name: 'rota', sfx: { wave: 'laser' } },
        { kind: 'song', name: 'tema', song: { ...song, bpm: 99999, drums: ['x', 3, 400], notes: { lead: [{ start: 1e6 }, { start: 3, length: 999, degree: 77 }] } } },
        'basura',
      ],
    },
  };
  const bank = new Bank(new MemoryStore());
  assert.equal(bank.importProject(JSON.stringify(bad)), 'x');
  assert.deepEqual(bank.items.map((i) => i.name), ['aalert1', 'tema']);
  const samples = renderSfx(bank.effects[0].sfx);
  assert.ok(samples.length < 44100 * 3 && samples.every(Number.isFinite));
  const fixed = bank.songs[0].song;
  assert.equal(fixed.bpm, 200);
  assert.deepEqual(fixed.notes.lead, [{ start: 3, length: 61, degree: 14 }]);
  assert.ok(renderSong(fixed).every(Number.isFinite));
});

test('validar algo correcto no lo cambia', () => {
  assert.deepEqual(parseSfx(JSON.parse(JSON.stringify(coin))), coin);
  assert.deepEqual(parseSong(JSON.parse(JSON.stringify(song))), song);
});

test('si el navegador no deja guardar, se sigue trabajando y se avisa', () => {
  const store = new MemoryStore();
  const bank = new Bank(store);
  store.full = true;
  bank.addSfx('coin', coin);
  assert.equal(bank.saved, false);
  assert.equal(bank.items.length, 1);
  store.full = false;
  bank.addSfx('jump', coin);
  assert.equal(bank.saved, true);
});

test('unos datos ilegibles se apartan, no se machacan', () => {
  const store = new MemoryStore();
  store.setItem(STORAGE_KEY, '{"projects": [roto');
  const bank = new Bank(store);
  bank.addSfx('coin', coin);
  assert.equal(store.getItem(`${STORAGE_KEY}:ilegible`), '{"projects": [roto');
  assert.equal(new Bank(store).items.length, 1);
});
