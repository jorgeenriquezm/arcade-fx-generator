# Arcade FX Generator

**English** · [Español](README.es.md)

Make game sound effects and music in your browser with just a few controls, and export them ready for [Phaser](https://phaser.io).

![Effects tab: one button per type of sound, the waveform and the sound bank](docs/effects.png)

- **21 types of effect:** coin, 1up, jump, hurt, explosion, power-up… Every press gives you a new variation.
- **Music from five parameters:** mood, tempo, energy, variation and bars. You get a four-track loop that you can edit.
- **Made for games:** export to MP3, OGG or WAV, with an audio sprite, its JSON and code to copy.
- **No accounts, no server:** the sound is computed in the page itself and your projects are saved in your browser.

> The interface is in Spanish. This guide gives the Spanish label of the main buttons.

## Getting started

You need [Node.js](https://nodejs.org) 22.18 or later.

```sh
npm install
npm run dev
```

The app runs at http://localhost:5180.

## How to use it

### Effects (*Efectos*)

Press a type of sound until you get one you like. *Mutar* (mutate) slightly changes the current one. To fine-tune it, there is the waveform and six controls: pitch, slide, duration, jump, vibrato and brightness.

### Music (*Música*)

![Music tab: note grid, the instrument of each track and the five parameters](docs/music.png)

- **Mood:** happy, epic, tense, mysterious or sad.
- **Instruments:** each track uses the 8-bit sound that suits the mood or one of twelve others, from flute to guitar. There are four drum kits.
- **Grid:** you can edit it, and it only offers notes from the scale, so nothing sounds out of key.
- **Locking a track:** it stays the same when you generate another version (*Generar otra*).

### Phaser

![Phaser tab: test mini-game, the sound for each action and the code to copy](docs/phaser.png)

A mini-game that loads the same audio sprite you export, so you can hear each sound in context.

### Saving and sharing

- **Bank:** sounds are saved per project with *Guardar en el banco*. Each sound's name is the key you use in your game's code.
- **Backups:** everything is stored in this browser. To move a project to another computer, or keep it safe, use ⋯ › *Guardar una copia* (save a copy) and *Abrir una copia…* (open a copy).
- **Links:** the share icon gives you a link that opens that sound or song in the app. For a whole project: ⋯ › *Compartir con un enlace…*. Everything travels inside the link itself; nothing is uploaded anywhere.

### Keyboard

| Key | Effects | Music | Phaser |
| --- | --- | --- | --- |
| Space | Play | Play / stop | Jump |
| X | Mutate | Generate another | Shoot |
| ← → | | | Move |
| Ctrl+Z / Ctrl+Y | Undo / redo | Undo / redo | |

In the grid: arrow keys to move, Enter to add or remove a note, and Shift+← → to shorten or lengthen it.

## In your game

*Exportar para Phaser* downloads a ZIP with an `audio` folder that goes inside `public/assets/`:

- `sfx.mp3` and `sfx.json`: all the effects in one audio sprite.
- One MP3 per song, which loops without a gap.

```ts
// In preload()
this.load.audioSprite('sfx', 'assets/audio/sfx.json', 'assets/audio/sfx.mp3');
this.load.audio('musica', 'assets/audio/musica.mp3');

// When it has to play
this.sound.playAudioSprite('sfx', 'coin');
this.sound.play('musica', { loop: true, volume: 0.5 });
```

It works with Phaser 3 and 4. Phaser 3 plays mono sounds 3 dB quieter than Phaser 4, so you may need to adjust `volume` when moving a game from one to the other.

Not using Phaser? *Sueltos* downloads each sound as a separate file.

### Formats

Choose one at the bottom of the bank. It applies to everything you download.

| Format | Size | Where it plays |
| --- | --- | --- |
| MP3 (default) | About 7 times smaller than WAV | Any browser |
| OGG | Similar to MP3 | May fail on iPhone and Safari |
| WAV | The largest, lossless | Any browser |

A regular MP3 adds silence at the start and the end, which shifts audio sprites and leaves a gap in loops. These files record which part is actual sound, so that Web Audio (which Phaser uses) trims the rest. This has been checked sample by sample in Chrome and with ffmpeg, but not in Safari: if something sounds shifted there, WAV does not have that problem.

## Publishing it

`npm run build` creates a static site in `dist/` that works on any host and in any folder. Shared links open the address they were created from, so create them in the published version.

If your server sends a Content Security Policy, the app needs `'wasm-unsafe-eval'` in `script-src` and `data: blob:` in `connect-src`; without them there is no MP3 or OGG and the Phaser tab is silent. On Apache and LiteSpeed the included `.htaccess` takes care of it, so upload that hidden file too.

## Code

Built with TypeScript, Vite and Phaser 4, with no UI framework. Code comments are in Spanish.

| Folder | Contents |
| --- | --- |
| `src/audio` | Effect and music synthesis, formats and audio sprite. Pure computation that never touches the page |
| `src/state` | Bank, draft, history, export and links |
| `src/ui` | The three tabs and the bank panel |
| `src/game` | The mini-game in the Phaser tab |

- **Another type of effect:** an entry in `CATEGORIES`, its recipe in `RECIPES` (`src/audio/categories.ts`) and its icon in `src/ui/icons.ts`. TypeScript tells you if anything is missing.
- **Another instrument:** its name in `INSTRUMENT_IDS` and its voice in `INSTRUMENTS` (`src/audio/music/instruments.ts`). Its volume is matched to the others automatically. Drum kits work the same way, in `drums.ts`.
- **Another mood:** `src/audio/music/moods.ts` and its icon.
- **Changes to a sound's data:** links already shared must keep opening. They carry a version number (`src/state/link.ts`), and two of the earliest ones are in the tests to make sure.

`npm test` checks, among other things, that no effect clips or clicks, that the instruments are in tune, that loops join up and that a link returns exactly what was shared. One of the tests opens the files with ffmpeg and is skipped if it is not installed.

## Licence

The code is released under the [MIT licence](LICENSE).

### Third-party components

Phaser, the MP3 and OGG encoders and the fonts keep their own licences, listed in [licencias.txt](public/licencias.txt) (in Spanish). The build copies that notice into `dist/`: it must be published with everything else.
