import { SAMPLE_RATE } from './dsp.ts';

let context: AudioContext | null = null;

/** El navegador solo deja sonar tras un gesto del usuario: se crea en la primera pulsación. */
export function audioContext(): AudioContext {
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  return context;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startedAt: number;
  duration: number;
}

const FADE = 0.012;

/** Reproduce muestras ya calculadas: un efecto suelto y, aparte, un loop de música. */
class Player {
  private shot: Voice | null = null;
  private loop: Voice | null = null;
  /** Qué está sonando en bucle: 'editor', el id de un sonido del banco o null */
  loopId: string | null = null;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): void {
    this.listeners.add(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private start(samples: Float32Array, loop: boolean, phase = 0): Voice {
    const ctx = audioContext();
    const buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = ctx.createGain();
    source.connect(gain).connect(ctx.destination);
    const offset = phase * buffer.duration;
    const now = ctx.currentTime;
    if (offset > 0) {
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + FADE);
    }
    source.start(now, offset);
    return { source, gain, startedAt: now - offset, duration: buffer.duration };
  }

  private fadeOut(voice: Voice): void {
    const now = audioContext().currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + FADE);
    voice.source.stop(now + FADE + 0.01);
  }

  /** Un efecto; si aún sonaba el anterior, lo corta. */
  play(samples: Float32Array): void {
    if (this.shot) this.fadeOut(this.shot);
    const voice = this.start(samples, false);
    this.shot = voice;
    voice.source.onended = () => {
      if (this.shot !== voice) return;
      this.shot = null;
      this.changed();
    };
    this.changed();
  }

  startLoop(id: string, samples: Float32Array): void {
    if (this.loop) this.fadeOut(this.loop);
    this.loop = this.start(samples, true);
    this.loopId = id;
    this.changed();
  }

  /** Cambia el loop por otra versión sin perder el sitio, para editar mientras suena. */
  swapLoop(samples: Float32Array): void {
    if (!this.loop) return;
    const phase = this.loopPhase();
    this.fadeOut(this.loop);
    this.loop = this.start(samples, true, phase);
  }

  stopLoop(): void {
    if (!this.loop) return;
    this.fadeOut(this.loop);
    this.loop = null;
    this.loopId = null;
    this.changed();
  }

  /** Por dónde va el loop (0–1). */
  loopPhase(): number {
    if (!this.loop) return 0;
    const { startedAt, duration } = this.loop;
    return (Math.max(0, audioContext().currentTime - startedAt) / duration) % 1;
  }

  /** Por dónde va el efecto (0–1), o null si no suena ninguno. */
  shotPhase(): number | null {
    if (!this.shot) return null;
    const { startedAt, duration } = this.shot;
    return Math.min(1, Math.max(0, audioContext().currentTime - startedAt) / duration);
  }

  get sounding(): boolean {
    return this.shot !== null || this.loop !== null;
  }
}

export const player = new Player();
