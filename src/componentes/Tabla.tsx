/**
 * Tabla compartida que se vuelve tarjetas en telefono.
 *
 * Existe por dos razones de la seccion 17: cada mantenedor reimplementaba su
 * tabla, y las tablas anchas se resolvian con scroll horizontal. Aqui cada
 * celda emite data-etiqueta con el nombre de su columna, y la regla de
 * base.css la muestra como etiqueta cuando la fila pasa a ficha bajo 48rem.
 *
 * No recibe ninguna medida: el ancho lo decide la hoja de estilo.
 */
import { Cargando, ErrorCarga, Vacio } from './Estados';

export type Columna<T> = {
  /** Encabezado en escritorio y etiqueta de la celda en telefono. */
  titulo: string;
  /** Contenido de la celda. */
  celda: (fila: T) => React.ReactNode;
  /** Alinea a la derecha y usa cifras tabulares: para montos y cantidades. */
  numerica?: boolean;
  /**
   * Celda de acciones: sin etiqueta en la vista de ficha, porque "ACCIONES:"
   * al lado de dos botones no aporta nada.
   */
  sinEtiqueta?: boolean;
};

type Props<T> = {
  columnas: readonly Columna<T>[];
  filas: readonly T[] | null;
  clave: (fila: T) => React.Key;
  cargando?: boolean;
  error?: string | null;
  onReintentar?: () => void;
  textoVacio?: string;
  accionVacio?: React.ReactNode;
  /** Resalta la fila; se usa para marcar vencidos o cerrados. */
  claseFila?: (fila: T) => string | undefined;
};

export function Tabla<T>({
  columnas, filas, clave, cargando, error, onReintentar,
  textoVacio = 'No hay registros.', accionVacio, claseFila,
}: Props<T>) {
  if (error) return <ErrorCarga mensaje={error} onReintentar={onReintentar} />;
  if (cargando && !filas) return <Cargando />;
  if (!filas || filas.length === 0) return <Vacio texto={textoVacio} accion={accionVacio} />;

  return (
    <table className="tabla-fichas">
      <thead>
        <tr>
          {columnas.map((c) => (
            <th key={c.titulo} scope="col" className={c.numerica ? 'num' : undefined}>
              {c.titulo}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((fila) => (
          <tr key={clave(fila)} className={claseFila?.(fila)}>
            {columnas.map((c) => (
              <td
                key={c.titulo}
                /* La cadena vacia es intencional: base.css la usa para no
                   dibujar etiqueta en la celda de acciones. */
                data-etiqueta={c.sinEtiqueta ? '' : c.titulo}
                className={c.numerica ? 'num cifra' : undefined}
              >
                {c.celda(fila)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
