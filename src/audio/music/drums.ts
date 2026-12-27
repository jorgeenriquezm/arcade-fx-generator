import { Filter, Noise, SAMPLE_RATE, decayCurve, loudness, square } from '../dsp.ts';

/** Baterías. Cada una tiene los cuatro golpes de la rejilla, con su bit: 1 bombo, 2 caja, 4 charles, 8 plato. */
export const KIT_IDS = ['console', 'acoustic', 'electronic', 'percussion'] as const;
export type KitId = (typeof KIT_IDS)[number];

export const HITS = [1, 2, 4, 8] as const;
export type Hit = (typeof HITS)[number];

interface HitRecipe {
  seconds: number;
  /** Prepara el golpe y devuelve la función que da cada muestra, llamada en orden */
  make: (sampleRate: number) => (t: number) => number;
}

const TAU = 2 * Math.PI;

/** Tono que empieza en `from` hercios de más y cae hasta `to`: la base de cualquier parche. */
function skin(to: number, from: number, fall: number, sampleRate: number): (t: number) => number {
  let phase = 0;
  return (t) => {
    phase += (to + from * Math.exp(-t / fall)) / sampleRate;
    return Math.sin(TAU * phase);
  };
}

/** Ruido por el que solo pasa una banda. */
function hiss(seed: number, hz: number, q: number, sampleRate: number): () => Filter {
  const noise = new Noise(seed);
  const filter = new Filter().set(hz, q, sampleRate);
  return () => {
    filter.tick(noise.next(1));
    return filter;
  };
}

/**
 * Seis ondas cuadradas que no casan entre sí: el truco de las cajas de ritmos para imitar el metal.
 * La mitad empieza hacia arriba y la otra mitad hacia abajo, para que el golpe no dé un chasquido.
 */
function metal(pitch: number, sampleRate: number): () => number {
  const partials = [205.3, 304.4, 369.6, 522.7, 540, 800].map((hz, i) => ({
    dt: (hz * pitch) / sampleRate,
    phase: (i % 2) * 0.5 + i * 0.07,
  }));
  return () => {
    let sum = 0;
    for (const p of partials) {
      sum += square(p.phase, p.dt, 0.5);
      p.phase += p.dt;
      if (p.phase >= 1) p.phase -= 1;
    }
    return sum / partials.length;
  };
}

export const KITS: Record<KitId, { label: string; hits: Record<Hit, HitRecipe> }> = {
  console: {
    label: 'Consola',
    hits: {
      1: {
        seconds: 0.24,
        make: (sr) => {
          const body = skin(46, 150, 0.028, sr);
          return (t) => body(t) * decayCurve(t / 0.24, 3.2) * 0.54;
        },
      },
      2: {
        seconds: 0.19,
        make: (sr) => {
          const noise = new Noise(77);
          const wires = new Filter().set(1900, 0.7, sr);
          const body = skin(165, 90, 0.02, sr);
          return (t) => {
            wires.tick(noise.next(0.6));
            return (
              (wires.band * 0.8 + wires.high * 0.28) * decayCurve(t / 0.19, 3.6) * 0.37 + body(t) * decayCurve(t / 0.1, 3) * 0.21
            );
          };
        },
      },
      4: {
        seconds: 0.05,
        make: (sr) => {
          const noise = new Noise(91);
          const cut = new Filter().set(7200, 0.8, sr);
          return (t) => {
            cut.tick(noise.next(1));
            return cut.high * decayCurve(t / 0.05, 3.5) * 0.15;
          };
        },
      },
      8: {
        seconds: 1.1,
        make: (sr) => {
          const noise = new Noise(13);
          const cut = new Filter().set(4200, 0.7, sr);
          return (t) => {
            cut.tick(noise.next(0.9));
            return cut.high * decayCurve(t / 1.1, 4.5) * 0.17;
          };
        },
      },
    },
  },

  acoustic: {
    label: 'Acústica',
    hits: {
      1: {
        seconds: 0.34,
        make: (sr) => {
          const body = skin(54, 80, 0.024, sr);
          const beater = hiss(3, 2600, 0.8, sr);
          return (t) => body(t) * Math.exp(-t / 0.085) + beater().band * Math.exp(-t / 0.005) * 0.7;
        },
      },
      2: {
        seconds: 0.26,
        make: (sr) => {
          const low = skin(186, 30, 0.01, sr);
          const high = skin(332, 40, 0.008, sr);
          const wires = hiss(29, 3400, 0.7, sr);
          return (t) => {
            const w = wires();
            const rattle = Math.exp(-t / 0.055) + 0.9 * Math.exp(-t / 0.007);
            return low(t) * Math.exp(-t / 0.05) * 0.6 + high(t) * Math.exp(-t / 0.03) * 0.35 + (w.band * 0.7 + w.high * 0.5) * rattle * 0.5;
          };
        },
      },
      4: {
        seconds: 0.08,
        make: (sr) => {
          const plates = metal(1.7, sr);
          const cut = new Filter().set(7800, 0.8, sr);
          const air = hiss(41, 9000, 0.7, sr);
          return (t) => {
            cut.tick(plates());
            return (cut.high * 1.6 + air().high * 0.5) * Math.exp(-t / 0.017);
          };
        },
      },
      8: {
        seconds: 1.5,
        make: (sr) => {
          const plates = metal(1.31, sr);
          const cut = new Filter().set(5200, 0.7, sr);
          const air = hiss(17, 5600, 0.7, sr);
          return (t) => {
            cut.tick(plates());
            return (cut.high * 0.8 + air().high * 0.7) * (0.6 * Math.exp(-t / 0.36) + 0.4 * Math.exp(-t / 0.05));
          };
        },
      },
    },
  },

  electronic: {
    label: 'Electrónica',
    hits: {
      1: {
        seconds: 0.5,
        make: (sr) => {
          const body = skin(47, 170, 0.016, sr);
          return (t) => Math.tanh(1.8 * body(t)) * decayCurve(t / 0.5, 3.4);
        },
      },
      // Una palmada: varias manos que no llegan a la vez, y la sala
      2: {
        seconds: 0.28,
        make: (sr) => {
          const hands = hiss(53, 1250, 1.3, sr);
          return (t) => {
            const h = hands();
            let level = 0;
            for (const at of [0, 0.011, 0.022]) if (t >= at) level = Math.exp(-(t - at) / 0.005);
            if (t >= 0.033) level = 0.8 * Math.exp(-(t - 0.033) / 0.055);
            return (h.band + h.high * 0.35) * level;
          };
        },
      },
      4: {
        seconds: 0.06,
        make: (sr) => {
          const plates = metal(1, sr);
          const cut = new Filter().set(8200, 0.9, sr);
          return (t) => {
            cut.tick(plates());
            return cut.high * Math.exp(-t / 0.012);
          };
        },
      },
      8: {
        seconds: 1.2,
        make: (sr) => {
          const plates = metal(1, sr);
          const bright = new Filter().set(7400, 0.8, sr);
          return (t) => {
            const v = plates();
            bright.tick(v);
            return (bright.high + bright.band * 0.35) * (0.7 * Math.exp(-t / 0.3) + 0.3 * Math.exp(-t / 0.04));
          };
        },
      },
    },
  },

  // Conga, bongó, maraca y triángulo
  percussion: {
    label: 'Percusión',
    hits: {
      1: {
        seconds: 0.36,
        make: (sr) => {
          const body = skin(98, 42, 0.03, sr);
          const over = skin(158, 40, 0.02, sr);
          const slap = hiss(7, 800, 1, sr);
          return (t) => body(t) * Math.exp(-t / 0.085) + over(t) * Math.exp(-t / 0.03) * 0.25 + slap().band * Math.exp(-t / 0.006) * 0.5;
        },
      },
      2: {
        seconds: 0.2,
        make: (sr) => {
          const body = skin(318, 60, 0.012, sr);
          const over = skin(655, 60, 0.01, sr);
          const slap = hiss(23, 2300, 1, sr);
          return (t) => body(t) * Math.exp(-t / 0.045) + over(t) * Math.exp(-t / 0.022) * 0.4 + slap().band * Math.exp(-t / 0.004) * 0.8;
        },
      },
      4: {
        seconds: 0.1,
        make: (sr) => {
          const seeds = hiss(61, 6800, 1.1, sr);
          return (t) => seeds().band * Math.min(1, t / 0.014) * Math.exp(-t / 0.019);
        },
      },
      8: {
        seconds: 1.3,
        make: () => (t) =>
          Math.sin(TAU * 2960 * t) * Math.exp(-t / 0.42) +
          0.7 * Math.sin(TAU * 4830 * t) * Math.exp(-t / 0.3) +
          0.4 * Math.sin(TAU * 7390 * t) * Math.exp(-t / 0.2),
      },
    },
  },
};

function record({ seconds, make }: HitRecipe, sampleRate: number): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const fade = Math.round(sampleRate * 0.004);
  const sound = make(sampleRate);
  return new Float32Array(n).map((_, i) => sound(i / sampleRate) * Math.min(1, (n - i) / fade));
}

const cache = new Map<string, Float32Array>();

/** Muestras de un golpe. Los de cualquier batería suenan tan fuertes como los de la consola. */
export function drumHit(kit: KitId, hit: Hit, sampleRate = SAMPLE_RATE): Float32Array {
  const key = `${kit}${hit}@${sampleRate}`;
  let samples = cache.get(key);
  if (!samples) {
    samples = record(KITS[kit].hits[hit], sampleRate);
    if (kit !== 'console') {
      const level = loudness(drumHit('console', hit, sampleRate), sampleRate) / loudness(samples, sampleRate);
      samples = samples.map((v) => v * level);
    }
    cache.set(key, samples);
  }
  return samples;
}
