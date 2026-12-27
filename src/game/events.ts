import type { CategoryId } from '../audio/categories.ts';

/**
 * Lo que puede sonar en el juego de prueba. Cada cosa usa, si no se elige otro, el primer efecto
 * del banco de su categoría.
 */
export const GAME_EVENTS = [
  { id: 'jump', label: 'Saltar' },
  { id: 'step', label: 'Andar' },
  { id: 'shoot', label: 'Disparar' },
  { id: 'coin', label: 'Coger moneda' },
  { id: 'explosion', label: 'Acertar al bicho' },
  { id: 'hurt', label: 'Chocar con él' },
  { id: 'bounce', label: 'Pisar el muelle' },
  { id: 'powerup', label: 'Coger estrella' },
  { id: '1up', label: 'Coger corazón' },
  { id: 'door', label: 'Abrirse la puerta' },
  { id: 'victory', label: 'Salir por ella' },
  { id: 'gameover', label: 'Quedarse sin vidas' },
] as const satisfies readonly { id: CategoryId; label: string }[];

export type GameEvent = (typeof GAME_EVENTS)[number]['id'];
