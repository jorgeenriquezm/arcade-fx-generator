import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, generateSfx, mutateSfx } from '../src/audio/categories.ts';
import { createSong } from '../src/audio/music/compose.ts';
import { MOOD_IDS } from '../src/audio/music/moods.ts';
import { BAR_OPTIONS, putNote, type Song } from '../src/audio/music/song.ts';
import type { BankItem } from '../src/state/bank.ts';
import { decodeLink, encodeLink, isLink, type Shared } from '../src/state/link.ts';

test('un efecto llega idéntico, y en un enlace corto', async () => {
  for (const { id } of CATEGORIES)
    for (let seed = 1; seed <= 6; seed++) {
      const sfx = seed % 2 ? generateSfx(id, seed) : mutateSfx(generateSfx(id, seed), seed);
      const link = await encodeLink({ kind: 'sfx', name: id, sfx });
      assert.ok(isLink(link) && /^#abrir=[\w-]+$/.test(link), link);
      assert.ok(link.length < 200, `${id}: ${link.length} caracteres`);
      assert.deepEqual(await decodeLink(link), { kind: 'sfx', name: id, sfx });
    }
});

test('una canción llega idéntica, también si se ha editado a mano', async () => {
  for (const mood of MOOD_IDS)
    for (const bars of BAR_OPTIONS) {
      const song: Song = {
        ...createSong({ mood, bpm: 133, energy: 0.8, variation: 0.6, bars }, 77),
        instruments: { lead: 'guitar', harmony: 'mood', bass: 'synthbass', drums: 'electronic' },
        locked: { lead: true, harmony: false, bass: false, drums: true },
        muted: { lead: false, harmony: true, bass: false, drums: false },
      };
      song.notes = { ...song.notes, lead: putNote(song.notes.lead, { start: 5, length: 9, degree: 14 }), harmony: [] };
      const link = await encodeLink({ kind: 'song', name: 'tema', song });
      assert.ok(link.length < 700, `${mood}, ${bars} compases: ${link.length} caracteres`);
      assert.deepEqual(await decodeLink(link), { kind: 'song', name: 'tema', song });
    }
});

test('un proyecto llega con todos sus sonidos, en orden y con su nombre', async () => {
  const items: BankItem[] = [
    ...CATEGORIES.map(({ id }, i): BankItem => ({ id: `s${i}`, name: id, kind: 'sfx', sfx: generateSfx(id, i + 1) })),
    { id: 'm', name: 'tema', kind: 'song', song: createSong({ mood: 'sad', bpm: 80, energy: 0.3, variation: 0.4, bars: 8 }, 1) },
  ];
  const shared = await decodeLink(await encodeLink({ kind: 'project', project: { id: 'x', name: 'Ñandú <b>&', items } }));
  assert.ok(shared?.kind === 'project');
  assert.equal(shared.project.name, 'Ñandú <b>&');
  const content = (list: readonly BankItem[]): unknown[] => list.map(({ id: _, ...rest }) => rest);
  assert.deepEqual(content(shared.project.items), content(items));
});

// Dos enlaces de la versión 1, tal como salieron el primer día: tienen que seguir abriéndose siempre
const OLD_SFX = '#abrir=1eJwtiEEKgDAMBP-S8xJSa6J9S-lBQUEoVCuiz5eK7GF2JtK5PgSa65ZzIUTay73UayfQeVxTXQgCEzZ0AmHTAY3qm7QD9wWD-13-OeXe9xAeFGFUP4bgu9ZTegEwSBvd';
const OLD_SONG =
  '#abrir=1eJyNTssKwkAQ-5c5B5nHvvotyx58FBW0FVeF_r20Fa2ePEyGZEIymWrf7Qm0vbePNSHTeai39joQFE0Arzx45eCRFRoLsqkkMfMM0xg5mTQeyiEE78RHKDfsUgzsCjJt2tOJQOe-3xGoDt3tsFnXSqBLe93eaz32HRUIEkjYsbJjYSev_eGqStMPaMBQxAkTGAZRyLwMCuEfQ0AqyCNzi8syxv-hf8XOQeFdoQivinFG_Lj8pOhCsYkbeOEcFZG5qZTyBEPlWLA';

test('los enlaces antiguos se siguen abriendo', async () => {
  assert.deepEqual(await decodeLink(OLD_SFX), {
    kind: 'sfx',
    name: 'brillo',
    sfx: {
      category: 'powerup',
      wave: 'square',
      pitch: 60.6,
      slide: 20,
      duration: 0.657,
      jump: 0,
      vibrato: 0.53,
      brightness: 0.6,
      traits: {
        notes: [[0, 1]],
        jumpAt: 0.5,
        slideCurve: 1,
        attack: 0,
        hold: 0.6,
        decay: 1.6,
        duty: 0.5,
        noise: 0,
        thump: 0,
        crush: 0,
        airy: false,
        harmony: 0,
        vibratoRate: 15.434,
        gain: 0.75,
        seed: 985389932,
      },
    },
  } satisfies Shared);

  const cave = await decodeLink(OLD_SONG);
  assert.ok(cave?.kind === 'song');
  const { song } = cave;
  assert.deepEqual([cave.name, song.mood, song.bpm, song.bars, song.key], ['cueva', 'mystery', 96, 2, 5]);
  assert.deepEqual(song.instruments, { lead: 'bell', harmony: 'mood', bass: 'synthbass', drums: 'percussion' });
  assert.deepEqual([song.locked.lead, song.locked.bass, song.muted.lead, song.muted.drums], [true, false, false, true]);
  assert.deepEqual(song.notes.lead.slice(-2), [
    { start: 22, length: 2, degree: 8 },
    { start: 24, length: 6, degree: 8 },
  ]);
  assert.deepEqual(song.drums.slice(8, 16), [1, 0, 4, 1, 2, 0, 4, 0]);
});

test('un chat puede añadir puntuación o partir el enlace en líneas', async () => {
  for (const link of [`${OLD_SFX}).`, `${OLD_SFX.slice(0, 50)}\n  ${OLD_SFX.slice(50)}`]) assert.equal((await decodeLink(link))?.kind, 'sfx');
});

test('un enlace cortado o cambiado se rechaza', async () => {
  for (let cut = 0; cut < OLD_SFX.length; cut += 5) assert.equal(await decodeLink(OLD_SFX.slice(0, cut)), null, `cortado en ${cut}`);
  for (let i = 8; i < OLD_SFX.length; i += 5) {
    const changed = OLD_SFX.slice(0, i) + (OLD_SFX[i] === 'A' ? 'B' : 'A') + OLD_SFX.slice(i + 1);
    assert.equal(await decodeLink(changed), null, `cambiado en ${i}`);
  }
});

async function linkTo(content: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const packed = new Response(new Blob([content]).stream().pipeThrough(new CompressionStream('deflate')));
  return `#abrir=1${Buffer.from(await packed.arrayBuffer()).toString('base64url')}`;
}

test('un enlace manipulado no cuela nada raro ni atasca la página', async () => {
  for (const junk of ['null', '5', '{}', '[]', '["sfx"]', '["sfx","x",{"a":1}]', '["song","x",[]]', '["project","x",5]', '["otra","x",[]]', '["project","x",[null]]']) {
    assert.equal(await decodeLink(await linkTo(junk)), null, junk);
  }
  // Los valores imposibles se corrigen, igual que al abrir una copia
  const odd = await decodeLink(await linkTo(JSON.stringify(['sfx', "a');alert(1)//", ['laser?', 'square', 0, 1e9, null, -5]])));
  assert.ok(odd?.kind === 'sfx');
  assert.equal(odd.name, 'aalert1');
  assert.ok(odd.sfx.pitch < 200 && odd.sfx.duration > 0);
  // Unos pocos kB que se inflan hasta 50 MB
  assert.equal(await decodeLink(await linkTo(new Uint8Array(50_000_000))), null);
});
