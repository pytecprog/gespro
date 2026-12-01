/**
 * Insignia de estado y semaforo.
 *
 * La seccion 5 es explicita: el semaforo no puede comunicar solo por color,
 * lleva icono o texto. Aqui el texto es siempre el estado y el color va
 * acompanado de un glifo, asi que se entiende en escala de grises y con
 * daltonismo.
 *
 * El tono viaja como data-tono y el color lo pone base.css: ningun atributo
 * style, que es la regla de la seccion 5.
 */

export type Tono = 'neutro' | 'exito' | 'info' | 'alerta' | 'peligro';

const GLIFOS: Record<Tono, string> = {
  neutro: '•', exito: '✓', info: '→', alerta: '!', peligro: '×',
};

export function Insignia({ tono = 'neutro', children }: { tono?: Tono; children: React.ReactNode }) {
  return (
    <span className="insignia" data-tono={tono}>
      <span aria-hidden="true">{GLIFOS[tono]}</span>
      {children}
    </span>
  );
}

/** Tono de cada estado de proyecto, para que no se decida en cada pantalla. */
export function tonoProyecto(estado: string): Tono {
  switch (estado) {
    case 'En ejecución': return 'info';
    case 'Finalizado':   return 'exito';
    case 'Pausado':      return 'alerta';
    case 'Cancelado':    return 'peligro';
    default:             return 'neutro';
  }
}

export function tonoTarea(estado: string): Tono {
  switch (estado) {
    case 'Completada': return 'exito';
    case 'En curso':   return 'info';
    default:           return 'neutro';
  }
}

/** Semaforo de los KPIs de la seccion 11: verde, amarillo, rojo o neutro. */
export function tonoSemaforo(s: string | null | undefined): Tono {
  switch (s) {
    case 'verde':    return 'exito';
    case 'amarillo': return 'alerta';
    case 'rojo':     return 'peligro';
    default:         return 'neutro';
  }
}
