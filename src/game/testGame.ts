import * as Phaser from 'phaser';
import { ART, paint, type Sprite } from './art.ts';
import type { GameEvent } from './events.ts';

/**
 * Juego de prueba. Carga el audio con el cargador de Phaser y lo reproduce con playAudioSprite,
 * igual que lo haría cualquier juego con los archivos exportados.
 */

export const PHASER_VERSION = Phaser.VERSION;

const ZOOM = 2;
const HEIGHT = 96;
const GROUND = HEIGHT - 10;
const SPEED = 82;
const JUMP = 222;
const GRAVITY = 640;
const LIVES = 3;

export type Control = 'left' | 'right' | 'jump' | 'shoot';

type ArcadeSprite = Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;
type StaticImage = Phaser.Types.Physics.Arcade.ImageWithStaticBody;

class LevelScene extends Phaser.Scene {
  /** Qué efecto suena con cada cosa que pasa */
  sounds: Partial<Record<GameEvent, string>> = {};
  /** Clave del audio sprite una vez cargado */
  spriteKey: string | null = null;
  onReady: () => void = () => {};
  onSound: (name: string) => void = () => {};
  private shades: [string, string];
  private held = new Set<Control>();
  /** Botones recién apretados que el nivel aún no ha atendido */
  private pressed = new Set<Control>();

  private player!: ArcadeSprite;
  private bug!: ArcadeSprite;
  private spring!: StaticImage;
  private door!: Phaser.GameObjects.Image;
  private star!: StaticImage;
  private heart!: StaticImage;
  private coins: StaticImage[] = [];
  private shots!: Phaser.Physics.Arcade.Group;
  private hearts: Phaser.GameObjects.Image[] = [];

  private lives = LIVES;
  private round = 0;
  private facing = 1;
  private nextStep = 0;
  private pushedUntil = 0;
  private safeUntil = 0;
  private strongUntil = 0;
  /** Mientras se celebra o se cae, los controles no actúan */
  private busy = false;

  constructor(shades: [string, string]) {
    super({ key: 'level', active: true });
    this.shades = shades;
  }

  /** Aprieta o suelta un botón. Un toque muy corto puede caber entre dos fotogramas y también cuenta. */
  press(control: Control, on: boolean): void {
    if (on && !this.held.has(control)) this.pressed.add(control);
    if (on) this.held.add(control);
    else this.held.delete(control);
  }

  /** Monta el nivel a la medida de la pantalla. Se repite en cada ronda. */
  create(): void {
    for (const name of Object.keys(ART) as Sprite[]) {
      if (!this.textures.exists(name)) this.textures.addCanvas(name, paint(name, ...this.shades));
    }
    this.coins = [];
    this.hearts = [];
    this.facing = 1;
    this.busy = false;
    this.nextStep = this.pushedUntil = this.safeUntil = this.strongUntil = 0;

    const { width } = this.scale;
    const at = (share: number): number => Math.round(width * share);
    // Por arriba se puede salir de la pantalla: el muelle llega muy alto
    this.physics.world.setBounds(0, -60, width, HEIGHT + 60);

    this.add.tileSprite(0, GROUND, width, 10, 'ground').setOrigin(0);
    const floor = this.add.zone(width / 2, GROUND + 10, width, 20);
    this.physics.add.existing(floor, true);

    const ledges: [number, number][] = [
      [at(0.17), 60],
      [at(0.45), 40],
      [at(0.72), 60],
    ];
    const ledgeWidth = Math.max(24, Math.round(at(0.16) / 8) * 8);
    const solids = this.physics.add.staticGroup();
    for (const [x, y] of ledges) {
      const ledge = this.add.tileSprite(x, y, ledgeWidth, 4, 'ledge');
      solids.add(ledge);
      // Se atraviesan desde abajo
      const { checkCollision } = ledge.body as unknown as Phaser.Physics.Arcade.StaticBody;
      checkCollision.down = checkCollision.left = checkCollision.right = false;
      for (const side of [-1, 1]) this.addCoin(x + side * Math.round(ledgeWidth * 0.32), y - 9);
    }
    this.addCoin(at(0.58), GROUND - 7);

    this.door = this.add.image(width - 14, GROUND, 'doorShut').setOrigin(0.5, 1);
    this.spring = this.physics.add.staticImage(at(0.31), GROUND - 3, 'spring');
    this.star = this.physics.add.staticImage(at(0.72), 48, 'star');
    this.heart = this.physics.add.staticImage(at(0.45), 10, 'heart');

    this.bug = this.physics.add.sprite(at(0.62), GROUND - 5, 'bug1');
    this.bug.setVelocityX(-this.bugSpeed);
    this.shots = this.physics.add.group({ allowGravity: false });
    this.player = this.physics.add.sprite(12, GROUND - 7, 'idle').setGravityY(GRAVITY).setCollideWorldBounds(true);
    this.player.body.setSize(8, 13);

    this.physics.add.collider(this.player, solids);
    this.physics.add.collider(this.player, floor);
    this.physics.add.overlap(this.player, this.coins, (_, coin) => this.takeCoin(coin as StaticImage));
    this.physics.add.overlap(this.player, this.spring, () => this.bounce());
    this.physics.add.overlap(this.player, this.star, () => this.takeStar());
    this.physics.add.overlap(this.player, this.heart, () => this.takeHeart());
    this.physics.add.overlap(this.player, this.bug, () => this.meetBug());
    this.physics.add.overlap(this.shots, this.bug, (_, shot) => this.hitBug(shot as ArcadeSprite));
    this.drawLives();
    this.onReady();
  }

  private get bugSpeed(): number {
    return 24 + this.round * 6;
  }

  private addCoin(x: number, y: number): void {
    this.coins.push(this.physics.add.staticImage(x, y, 'coin1'));
  }

  private drawLives(): void {
    for (const heart of this.hearts) heart.destroy();
    this.hearts = Array.from({ length: this.lives }, (_, i) => this.add.image(8 + i * 9, 7, 'heart'));
  }

  /** Aquí suena todo. */
  private play(event: GameEvent): void {
    const name = this.sounds[event];
    if (!name || !this.spriteKey) return;
    this.sound.playAudioSprite(this.spriteKey, name);
    this.onSound(name);
  }

  // ---------------------------------------------------------------- qué pasa

  private takeCoin(coin: StaticImage): void {
    coin.disableBody(true, true);
    this.play('coin');
    if (this.coins.some((c) => c.active)) return;
    this.time.delayedCall(260, () => {
      this.door.setTexture('doorOpen');
      this.play('door');
    });
  }

  private takeStar(): void {
    this.star.disableBody(true, true);
    this.strongUntil = this.time.now + 5000;
    this.play('powerup');
  }

  private takeHeart(): void {
    this.heart.disableBody(true, true);
    this.lives++;
    this.drawLives();
    this.play('1up');
  }

  private bounce(): void {
    if (this.player.body.velocity.y < 0 || this.busy) return;
    this.player.setVelocityY(-JUMP * 1.5);
    this.spring.setTexture('springDown');
    this.time.delayedCall(140, () => this.spring.setTexture('spring'));
    this.play('bounce');
  }

  private meetBug(): void {
    const { now } = this.time;
    if (this.busy || now < this.safeUntil) return;
    if (now < this.strongUntil) {
      this.explodeBug();
      return;
    }
    this.lives--;
    this.drawLives();
    if (this.lives > 0) {
      this.play('hurt');
      this.pushedUntil = now + 250;
      this.safeUntil = now + 1300;
      this.player.setVelocity(this.player.x < this.bug.x ? -120 : 120, -130);
      return;
    }
    this.play('gameover');
    this.busy = true;
    this.player.setVelocity(0, -170).setFlipY(true).setCollideWorldBounds(false);
    this.player.body.checkCollision.none = true;
    this.time.delayedCall(1900, () => {
      this.lives = LIVES;
      this.round = 0;
      this.scene.restart();
    });
  }

  private shoot(): void {
    if (this.shots.countActive() >= 3) return;
    const shot = this.shots.create(this.player.x + this.facing * 8, this.player.y + 2, 'shot') as ArcadeSprite;
    shot.setFlipX(this.facing < 0).setVelocityX(this.facing * 230);
    this.play('shoot');
  }

  private hitBug(shot: ArcadeSprite): void {
    shot.destroy();
    this.explodeBug();
  }

  private explodeBug(): void {
    const { x, y } = this.bug;
    this.bug.disableBody(true, true);
    this.play('explosion');
    const boom = this.add.image(x, y, 'boom1');
    this.time.delayedCall(80, () => boom.setTexture('boom2'));
    this.time.delayedCall(170, () => boom.setTexture('boom3'));
    this.time.delayedCall(260, () => boom.destroy());
    // Vuelve por el lado contrario al del jugador
    this.time.delayedCall(2600, () => {
      const { width } = this.scale;
      this.bug.enableBody(true, width * (this.player.x < width / 2 ? 0.8 : 0.36), GROUND - 5, true, true);
      this.bug.setVelocityX(-this.bugSpeed);
    });
  }

  private leave(): void {
    this.busy = true;
    this.play('victory');
    this.player.setVelocity(0, 0).setVisible(false);
    this.round++;
    this.time.delayedCall(1700, () => this.scene.restart());
  }

  // ---------------------------------------------------------------- cada fotograma

  override update(time: number): void {
    const { player, bug, held } = this;
    const { width } = this.scale;
    const beat = Math.floor(time / 130);

    const spin = (['coin1', 'coin2', 'coin3', 'coin2'] as const)[beat % 4];
    for (const coin of this.coins) if (coin.active) coin.setTexture(spin);
    if (bug.active) {
      bug.setTexture(beat % 4 < 2 ? 'bug1' : 'bug2');
      const speed = Math.abs(bug.body.velocity.x);
      if (bug.x < width * 0.36) bug.setVelocityX(speed);
      if (bug.x > width * 0.86) bug.setVelocityX(-speed);
    }
    for (const shot of [...this.shots.getChildren()] as ArcadeSprite[]) {
      if (shot.x < -6 || shot.x > width + 6) shot.destroy();
    }

    // Saltar y disparar cuentan al apretar, no mientras se mantiene el botón
    const jump = this.pressed.has('jump');
    const shoot = this.pressed.has('shoot');
    this.pressed.clear();
    if (this.busy) return;

    const direction = Number(held.has('right')) - Number(held.has('left'));
    const grounded = player.body.blocked.down || player.body.touching.down;
    if (time > this.pushedUntil) player.setVelocityX(direction * SPEED);
    if (direction !== 0) {
      this.facing = direction;
      player.setFlipX(direction < 0);
    }
    if (jump && grounded) {
      player.setVelocityY(-JUMP);
      this.play('jump');
    }
    if (shoot) this.shoot();

    if (!grounded) player.setTexture('air');
    else if (direction === 0) player.setTexture('idle');
    else {
      player.setTexture(beat % 2 ? 'run1' : 'run2');
      if (time > this.nextStep) {
        this.nextStep = time + 230;
        this.play('step');
      }
    }
    const blinking = time < this.safeUntil || time < this.strongUntil;
    player.setAlpha(blinking && Math.floor(time / 70) % 2 ? 0.25 : 1);

    const open = this.door.texture.key === 'doorOpen';
    if (open && grounded && Math.abs(player.x - this.door.x) < 5) this.leave();
  }
}

export class TestGame {
  readonly ready: Promise<void>;
  private game: Phaser.Game;
  private level: LevelScene;
  /** Las cargas van en su propia escena: el nivel se reinicia a menudo y las cortaría a medias */
  private loader = new Phaser.Scene({ key: 'loader', active: true });
  private music: Phaser.Sound.BaseSound | null = null;
  private musicOn = true;

  /** `width` en píxeles de la página; `shades`, los dos tonos con los que se dibuja. */
  constructor(o: {
    parent: HTMLElement;
    width: number;
    shades: [string, string];
    context: AudioContext;
    onSound: (name: string) => void;
  }) {
    const level = new LevelScene(o.shades);
    level.onSound = o.onSound;
    this.level = level;
    this.ready = new Promise((resolve) => {
      level.onReady = () => {
        // El contexto de audio se comparte con el editor: Phaser no debe dormirlo al perder el foco
        this.game.sound.pauseOnBlur = false;
        resolve();
      };
    });
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: o.parent,
      width: Math.floor(o.width / ZOOM),
      height: HEIGHT,
      zoom: ZOOM,
      transparent: true,
      pixelArt: true,
      banner: false,
      autoFocus: false,
      // Las teclas las reparte la app: Phaser las capturaría también al escribir en un campo
      input: { keyboard: false, mouse: false, touch: false, gamepad: false },
      audio: { context: o.context },
      // Sin blob: para las imágenes, que la CSP de muchos servidores bloquea
      loader: { imageLoadType: 'HTMLImageElement' },
      physics: { default: 'arcade' },
      scene: [this.loader, level],
    });
  }

  press(control: Control, on: boolean): void {
    this.level.press(control, on);
  }

  setSounds(sounds: Partial<Record<GameEvent, string>>): void {
    this.level.sounds = sounds;
  }

  private load(queue: (load: Phaser.Loader.LoaderPlugin) => void): Promise<void> {
    const { load } = this.loader;
    const { COMPLETE, FILE_LOAD_ERROR } = Phaser.Loader.Events;
    return new Promise((resolve, reject) => {
      let failed: string | null = null;
      const onError = (file: Phaser.Loader.File): void => {
        failed = file.key;
      };
      load.on(FILE_LOAD_ERROR, onError);
      load.once(COMPLETE, () => {
        load.off(FILE_LOAD_ERROR, onError);
        if (failed === null) resolve();
        else reject(new Error(`Phaser no ha podido cargar «${failed}»`));
      });
      queue(load);
      load.start();
    });
  }

  /** Phaser no avisa cuando el navegador no entiende un audio: simplemente no lo guarda. */
  private checkAudio(key: string): void {
    if (!this.game.cache.audio.exists(key)) throw new Error(`Este navegador no puede leer «${key}» en este formato: prueba otro`);
  }

  /** Cambia el audio sprite por otro; null si no hay efectos. */
  async setEffects(key: string, files: { json: string; audio: string } | null): Promise<void> {
    this.level.spriteKey = null;
    this.game.sound.removeByKey(key);
    this.game.cache.audio.remove(key);
    this.game.cache.json.remove(key);
    if (!files) return;
    await this.load((load) => load.audioSprite(key, files.json, files.audio));
    this.checkAudio(key);
    this.level.spriteKey = key;
  }

  /** Cambia la música de fondo; null para quitarla. */
  async setMusic(song: { key: string; url: string } | null): Promise<void> {
    if (this.music) {
      const { key } = this.music;
      this.music.destroy();
      this.music = null;
      this.game.cache.audio.remove(key);
    }
    if (!song) return;
    await this.load((load) => load.audio(song.key, song.url));
    this.checkAudio(song.key);
    this.music = this.game.sound.add(song.key, { loop: true, volume: 0.5 });
    this.music.play();
    this.playMusic(this.musicOn);
  }

  /** Calla la música o la retoma donde estaba. */
  playMusic(on: boolean): void {
    this.musicOn = on;
    if (on) this.music?.resume();
    else this.music?.pause();
  }

  resize(width: number): void {
    this.game.scale.resize(Math.floor(width / ZOOM), HEIGHT);
    this.level.scene.restart();
  }

  pause(): void {
    if (this.level.spriteKey) this.game.sound.stopByKey(this.level.spriteKey);
    this.game.pause();
  }

  resume(): void {
    this.game.resume();
  }
}
