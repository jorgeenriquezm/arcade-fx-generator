import { encodeLink, type Shared } from '../state/link.ts';
import { copyText, openDialog, toast } from './controls.ts';
import { h } from './dom.ts';

/** Con más de esto, algunos chats parten el enlace */
const LONG = 2000;

const ABOUT: Record<Shared['kind'], string> = {
  sfx: 'El sonido entero va dentro del enlace: no se sube nada a ningún sitio. Quien lo abra podrá oírlo, cambiarlo y guardarlo.',
  song: 'La música entera va dentro del enlace: no se sube nada a ningún sitio. Quien lo abra podrá oírla, cambiarla y guardarla.',
  project: 'El proyecto entero va dentro del enlace: no se sube nada a ningún sitio. Quien lo abra podrá añadirlo a los suyos.',
};

/** Mientras la app no esté publicada, el enlace no sale de casa: mejor avisar antes de enviarlo. */
function reachWarning(): string | null {
  const { hostname } = location;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
    return 'Ahora la app solo está en este ordenador. Para que otra persona pueda abrirlo, publícala antes en una web.';
  }
  if (/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.|\.local$/.test(hostname)) {
    return 'Solo se abre desde tu red. Para que funcione en cualquier sitio, publica antes la app en una web.';
  }
  return null;
}

/** Enseña el enlace que abre un sonido, una canción o un proyecto, listo para copiar. */
export async function shareLink(shared: Shared): Promise<void> {
  const url = location.origin + location.pathname + (await encodeLink(shared));
  const field = h('input', { type: 'text', class: 'text', value: url, readOnly: true, attrs: { 'aria-label': 'Enlace' } });
  field.addEventListener('focus', () => field.select());
  const warnings = [
    reachWarning(),
    url.length > LONG && `Mide ${url.length} caracteres y algunos chats los cortan. Si te pasa, envía el archivo de «Guardar una copia».`,
  ].filter((w) => typeof w === 'string');

  await openDialog({
    title: `Compartir «${shared.kind === 'project' ? shared.project.name : shared.name}»`,
    body: [
      field,
      h('p', {}, ABOUT[shared.kind]),
      ...warnings.map((w) => h('p', { class: 'warning' }, w)),
    ],
    accept: 'Copiar enlace',
    cancel: 'Cerrar',
    onAccept: async () => {
      const copied = await copyText(url, field);
      toast(copied ? 'Enlace copiado' : 'Enlace seleccionado: cópialo con Ctrl+C');
      return copied;
    },
  });
}
