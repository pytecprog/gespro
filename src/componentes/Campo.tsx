/**
 * Campos de formulario. Encapsulan etiqueta, control y mensaje de error para
 * que los siete mantenedores no los repitan (seccion 8.10).
 *
 * El id se genera con useId: una etiqueta sin for no asocia nada, y es el
 * fallo de accesibilidad mas comun en formularios escritos a mano.
 */
import { useId } from 'react';

type Comun = {
  etiqueta: string;
  error?: string | null;
  ayuda?: string;
  requerido?: boolean;
};

type PropsTexto = Comun & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'>;

export function CampoTexto({ etiqueta, error, ayuda, requerido, ...resto }: PropsTexto) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  return (
    <div className="flex flex-col">
      <label className="campo-etiqueta" htmlFor={id}>
        {etiqueta}{requerido && <span aria-hidden="true"> *</span>}
      </label>
      <input
        id={id}
        className="campo"
        required={requerido}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error || ayuda ? idAyuda : undefined}
        {...resto}
      />
      {(error || ayuda) && (
        <span
          id={idAyuda}
          className={error ? 'mt-1 text-xs text-[var(--color-peligro)]' : 'mt-1 text-xs text-[var(--color-texto-tenue)]'}
        >
          {error ?? ayuda}
        </span>
      )}
    </div>
  );
}

type PropsSelect = Comun & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'className'> & {
  opciones: readonly { valor: string; texto: string }[];
  /** Primera opcion vacia, para los campos que admiten "sin valor". */
  vacio?: string;
};

export function CampoSelect({ etiqueta, error, ayuda, requerido, opciones, vacio, ...resto }: PropsSelect) {
  const id = useId();
  return (
    <div className="flex flex-col">
      <label className="campo-etiqueta" htmlFor={id}>
        {etiqueta}{requerido && <span aria-hidden="true"> *</span>}
      </label>
      <select id={id} className="campo" required={requerido} aria-invalid={error ? 'true' : undefined} {...resto}>
        {vacio !== undefined && <option value="">{vacio}</option>}
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>{o.texto}</option>
        ))}
      </select>
      {(error || ayuda) && (
        <span className={error ? 'mt-1 text-xs text-[var(--color-peligro)]' : 'mt-1 text-xs text-[var(--color-texto-tenue)]'}>
          {error ?? ayuda}
        </span>
      )}
    </div>
  );
}

type PropsArea = Comun & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'className'>;

export function CampoArea({ etiqueta, error, ayuda, requerido, ...resto }: PropsArea) {
  const id = useId();
  return (
    <div className="flex flex-col">
      <label className="campo-etiqueta" htmlFor={id}>
        {etiqueta}{requerido && <span aria-hidden="true"> *</span>}
      </label>
      <textarea id={id} className="campo min-h-20" required={requerido} {...resto} />
      {(error || ayuda) && (
        <span className={error ? 'mt-1 text-xs text-[var(--color-peligro)]' : 'mt-1 text-xs text-[var(--color-texto-tenue)]'}>
          {error ?? ayuda}
        </span>
      )}
    </div>
  );
}
