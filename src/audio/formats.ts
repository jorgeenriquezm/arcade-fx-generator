/** Formatos en los que se puede guardar un sonido. El primero es el que viene elegido. */
export const FORMATS = ['mp3', 'ogg', 'wav'] as const;
export type Format = (typeof FORMATS)[number];

export const MIME: Record<Format, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav' };
