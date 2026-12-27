import { player } from '../audio/player.ts';
import { pitchContour, type Sfx } from '../audio/sfx.ts';
import { h, lcdShades, seconds } from './dom.ts';

/** Píxeles de pantalla por cada punto del LCD */
const DOT = 3;
const HEIGHT = 56;
const TOP = 13;
const BOTTOM = 51;

/** Tono más grave y más agudo que caben en la gráfica (notas MIDI) */
const LOW = 22;
const HIGH = 116;

/** Pantalla de Efectos: el volumen como mancha y el recorrido del tono como línea. */
export class WaveScreen {
  readonly el: HTMLElement;
  private canvas = h('canvas', { attrs: { 'aria-hidden': 'true' } });
  private title = h('span', { class: 'lcd-title' });
  private time = h('span', { class: 'lcd-time' });
  private base = document.createElement('canvas');
  private sfx: Sfx | null = null;
  private samples = new Float32Array(1);
  private running = false;

  constructor() {
    this.el = h('div', { class: 'lcd wave-lcd' }, this.canvas, this.title, this.time);
    this.el.style.height = `${HEIGHT * DOT}px`;
    new ResizeObserver(() => this.redraw()).observe(this.el);
    player.subscribe(() => this.follow());
  }

  show(sfx: Sfx, samples: Float32Array, title: string): void {
    this.sfx = sfx;
    this.samples = samples as Float32Array<ArrayBuffer>;
    this.title.textContent = title;
    this.time.textContent = seconds(sfx.duration);
    this.redraw();
  }

  private redraw(): void {
    const width = Math.floor(this.el.clientWidth / DOT);
    if (!this.sfx || width < 10) return;
    for (const canvas of [this.canvas, this.base]) {
      canvas.width = width;
      canvas.height = HEIGHT;
    }
    this.canvas.style.width = `${width * DOT}px`;
    this.canvas.style.height = `${HEIGHT * DOT}px`;
    this.paint(this.base.getContext('2d')!, width);
    this.compose();
  }

  private paint(ctx: CanvasRenderingContext2D, width: number): void {
    const [, faint, mid, ink] = lcdShades();
    const { sfx, samples } = this;
    if (!sfx) return;
    const middle = (TOP + BOTTOM) / 2;

    // Volumen
    let top = 0.0001;
    for (let i = 0; i < samples.length; i++) top = Math.max(top, Math.abs(samples[i]));
    ctx.fillStyle = mid;
    const heights = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      const from = Math.floor((x * samples.length) / width);
      const to = Math.max(from + 1, Math.floor(((x + 1) * samples.length) / width));
      let max = 0;
      for (let i = from; i < to; i++) max = Math.max(max, Math.abs(samples[i]));
      heights[x] = max / top;
      const half = Math.round(heights[x] * ((BOTTOM - TOP) / 2 - 1));
      ctx.fillRect(x, Math.round(middle) - half, 1, half * 2 + 1);
    }

    // Marcas de tiempo
    const every = [0.01, 0.05, 0.1, 0.5].find((s) => (s / sfx.duration) * width >= 9) ?? 0.5;
    ctx.fillStyle = faint;
    for (let t = every; t < sfx.duration; t += every) ctx.fillRect(Math.round((t / sfx.duration) * width), HEIGHT - 3, 1, 3);

    // Tono
    ctx.fillStyle = ink;
    const contour = pitchContour(sfx, width);
    // La línea sube y baja con el tono general, pero sus cambios se dibujan ampliados: el salto de
    // una moneda son solo 5 semitonos y tiene que verse
    const mean = contour.reduce((sum, v) => sum + v, 0) / width;
    const reach = contour.reduce((max, v) => Math.max(max, Math.abs(v - mean)), 0);
    const room = Math.min(HIGH - mean, mean - LOW);
    const zoom = Math.min(3, Math.max(1, room / (reach || 1)));
    const row = (midi: number): number => {
      const shown = Math.min(HIGH, Math.max(LOW, mean + (midi - mean) * zoom));
      return Math.round(BOTTOM - ((shown - LOW) / (HIGH - LOW)) * (BOTTOM - TOP));
    };
    let previous = row(contour[0]);
    for (let x = 0; x < width; x++) {
      const y = row(contour[x]);
      ctx.fillRect(x, Math.min(y, previous), 1, Math.abs(y - previous) + 1);
      previous = y;
    }
  }

  private compose(phase: number | null = null): void {
    const ctx = this.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, this.canvas.width, HEIGHT);
    ctx.drawImage(this.base, 0, 0);
    if (phase !== null) {
      ctx.fillStyle = lcdShades()[3];
      ctx.fillRect(Math.floor(phase * this.canvas.width), TOP - 1, 1, BOTTOM - TOP + 3);
    }
  }

  private follow(): void {
    if (this.running || !this.el.isConnected) return;
    this.running = true;
    const frame = (): void => {
      const phase = player.shotPhase();
      if (this.base.width > 10) this.compose(phase);
      if (phase === null) this.running = false;
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}
