/**
 * Baldosa de KPI. Va dentro de .rejilla-kpis, que usa
 * repeat(auto-fit, minmax(...)): nunca un numero fijo de columnas, que es lo
 * que desbordaba la pantalla en telefono (seccion 17).
 */
import { Insignia, type Tono } from './Insignia';

type Props = {
  etiqueta: string;
  valor: React.ReactNode;
  /** Segunda linea: comparacion, unidad o el motivo de un "sin datos". */
  nota?: string;
  tono?: Tono;
  /** Texto del semaforo. Obligatorio si hay tono: el color no basta. */
  estado?: string;
};

export function Kpi({ etiqueta, valor, nota, tono, estado }: Props) {
  return (
    <div className="ficha flex flex-col gap-1 p-3">
      <span className="text-xs font-semibold tracking-wide text-[var(--color-texto-suave)] uppercase">
        {etiqueta}
      </span>
      <span className="cifra text-xl leading-tight font-semibold">{valor}</span>
      {estado && tono && <Insignia tono={tono}>{estado}</Insignia>}
      {nota && <span className="text-xs text-[var(--color-texto-tenue)]">{nota}</span>}
    </div>
  );
}

/** Barra de avance con su valor accesible. */
export function Barra({ valor }: { valor: number }) {
  const pct = Math.max(0, Math.min(100, valor));
  return (
    <span className="flex items-center gap-2">
      <span
        className="barra"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {/* El porcentaje viaja en una variable CSS y el ancho lo aplica
            base.css: un atributo style con una medida es justo lo que
            prohibe la seccion 5. */}
        <span style={{ '--avance': `${pct}%` } as React.CSSProperties} />
      </span>
      <span className="cifra text-xs text-[var(--color-texto-suave)]">{pct}%</span>
    </span>
  );
}
