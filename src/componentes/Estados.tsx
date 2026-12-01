/**
 * Los tres estados que la seccion 5 exige en todo listado: cargando, vacio
 * y error. Como componentes y no como ifs sueltos, para que ninguna pantalla
 * se los salte.
 */

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 p-8 text-[var(--color-texto-suave)]">
      <span
        aria-hidden="true"
        className="size-4 animate-spin rounded-full border-2 border-[var(--color-borde)] border-t-[var(--color-primario)]"
      />
      <span role="status">{texto}</span>
    </div>
  );
}

export function Vacio({ texto, accion }: { texto: string; accion?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 p-8 text-center">
      <p className="m-0 text-[var(--color-texto-suave)]">{texto}</p>
      {accion}
    </div>
  );
}

/**
 * Error de carga. Siempre con boton de reintentar: la causa mas frecuente es
 * la red del taller, y obligar a recargar la pagina entera pierde el estado.
 */
export function ErrorCarga({ mensaje, onReintentar }: { mensaje: string; onReintentar?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-[var(--radius-ficha)] border border-[var(--color-peligro)] bg-[var(--color-peligro-tenue)] p-4"
    >
      <p className="m-0 flex items-center gap-2 font-medium text-[var(--color-peligro)]">
        {/* Icono ademas del color: el mensaje no puede depender solo del rojo. */}
        <span aria-hidden="true">⚠</span>
        {mensaje}
      </p>
      {onReintentar && (
        <button type="button" className="btn btn-plano" onClick={onReintentar}>
          Reintentar
        </button>
      )}
    </div>
  );
}
