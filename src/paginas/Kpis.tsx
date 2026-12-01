/**
 * KPIs financieros (seccion 11, solo admin).
 *
 * Dieciocho indicadores. SEIS devuelven "sin datos" a proposito, con el
 * motivo explicito, porque el sistema no lleva patrimonio contable, activo
 * fijo valorizado ni inventario. Se muestran igual: el usuario tiene que
 * ver el hueco, no creer que el numero vale cero.
 *
 * El semaforo lo decide el SERVIDOR y aqui solo se pinta. Importa porque
 * en DSO, Deuda/EBITDA y Desviacion menos es mejor y el semaforo va
 * invertido; replicar esa logica en el cliente seria otra copia que se
 * desincroniza.
 *
 * Hay casos en que el estado llega sin valor y es correcto: runway verde
 * cuando la empresa genera caja (seria infinito) y deuda/EBITDA rojo
 * cuando el EBITDA de 12 meses es negativo (el ratio no significa nada).
 * Por eso se pinta el estado aunque valor sea null.
 */
import { useMemo, useState } from 'react';
import { consultar } from '../api/cliente';
import { useRecurso } from '../lib/useRecurso';
import { miles, pesos } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Cargando, ErrorCarga, Vacio } from '../componentes/Estados';
import { CampoSelect } from '../componentes/Campo';
import { Insignia, tonoSemaforo } from '../componentes/Insignia';

type Formato = 'pct' | 'clp' | 'dias' | 'ratio' | 'veces' | 'meses';
type Kpi = {
  valor: number | null;
  estado: string;
  motivo?: string;
  nota?: string;
  formato: Formato;
  componentes?: Record<string, number>;
};
type Resumen = { periodo: { anio: number; mes: number }; kpis: Record<string, Kpi> };
type Serie = { kpi: string; serie: { anio: number; mes: number; valor: number | null; estado: string }[] };
type NodoClase = { clase: number; nombre: string; ingresos: number; egresos: number };
type NodoProyecto = { id: number; nombre: string; ingresos: number; egresos: number; clases: NodoClase[] };
type NodoTipo = { tipo: string | null; ingresos: number; egresos: number; proyectos: NodoProyecto[] };
type Eje = { periodo: { anio: number; mes: number }; datos: NodoTipo[] };

/** Los 18, en el orden de la tabla de la seccion 11. */
const ORDEN: { clave: string; nombre: string; serie: boolean }[] = [
  { clave: 'margen_ebitda',     nombre: 'Margen EBITDA',              serie: true },
  { clave: 'margen_bruto',      nombre: 'Margen bruto',               serie: true },
  { clave: 'margen_operativo',  nombre: 'Margen operativo',           serie: true },
  { clave: 'margen_neto',       nombre: 'Margen neto',                serie: true },
  { clave: 'capex',             nombre: 'CAPEX',                      serie: false },
  { clave: 'ing_empleado',      nombre: 'Ingreso por empleado',       serie: true },
  { clave: 'dso',               nombre: 'DSO (días de cobro)',        serie: true },
  { clave: 'rotacion',          nombre: 'Rotación de inventario',     serie: false },
  { clave: 'dpo',               nombre: 'DPO (días de pago)',         serie: true },
  { clave: 'cce',               nombre: 'Ciclo de conversión de caja', serie: false },
  { clave: 'deuda_patrimonio',  nombre: 'Deuda / Patrimonio',         serie: false },
  { clave: 'endeudamiento',     nombre: 'Endeudamiento',              serie: false },
  { clave: 'cobertura',         nombre: 'Cobertura de intereses',     serie: false },
  { clave: 'deuda_neta_ebitda', nombre: 'Deuda neta / EBITDA',        serie: true },
  { clave: 'liquidez',          nombre: 'Liquidez corriente',         serie: true },
  { clave: 'fcl',               nombre: 'Flujo de caja libre',        serie: true },
  { clave: 'desviacion',        nombre: 'Desviación de presupuesto',  serie: true },
  { clave: 'runway',            nombre: 'Runway (meses de caja)',     serie: true },
];

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
               'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** Un valor con formato 'pct' viene como RATIO: 1,00 son 100%. */
function formatear(k: Kpi): string {
  if (k.valor === null || k.valor === undefined) return 'Sin dato';
  switch (k.formato) {
    case 'pct':   return `${(k.valor * 100).toFixed(1).replace('.', ',')}%`;
    case 'clp':   return pesos(Math.round(k.valor));
    case 'dias':  return `${k.valor.toFixed(0)} d`;
    case 'meses': return `${k.valor.toFixed(1).replace('.', ',')} m`;
    default:      return `${k.valor.toFixed(2).replace('.', ',')}×`;
  }
}

const ETIQUETA_ESTADO: Record<string, string> = {
  verde: 'Bien', amarillo: 'Atención', rojo: 'Mal',
  neutro: 'Informativo', sin_datos: 'Sin datos',
};

function FichaKpi({ nombre, k }: { nombre: string; k: Kpi | undefined }) {
  if (!k) return null;
  return (
    <article className="ficha flex flex-col gap-1 p-3">
      <span className="text-xs font-semibold tracking-wide text-[var(--color-texto-suave)] uppercase">
        {nombre}
      </span>
      <span className="cifra text-xl leading-tight font-semibold">{formatear(k)}</span>
      <Insignia tono={tonoSemaforo(k.estado)}>
        {ETIQUETA_ESTADO[k.estado] ?? k.estado}
      </Insignia>
      {k.motivo && (
        <span className="text-xs text-[var(--color-texto-tenue)]">{k.motivo}</span>
      )}
      {k.nota && (
        <span className="text-xs text-[var(--color-texto-tenue)]">{k.nota}</span>
      )}
      {k.componentes && Object.keys(k.componentes).length > 0 && (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs text-[var(--color-texto-tenue)]">
          {Object.entries(k.componentes).map(([n, v]) => (
            <div key={n} className="contents">
              <dt>{n.replace(/_/g, ' ')}</dt>
              <dd className="cifra m-0 text-right">{miles(Math.round(v))}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

export default function Kpis() {
  const hoy = new Date();
  const [anio, setAnio] = useState(String(hoy.getFullYear()));
  const [mes, setMes] = useState(String(hoy.getMonth() + 1));
  const [kpiSerie, setKpiSerie] = useState('margen_bruto');

  const resumen = useRecurso(
    () => consultar<Resumen>('kpi', 'resumen', { anio, mes }), [anio, mes],
  );
  const serie = useRecurso(
    () => consultar<Serie>('kpi', 'serie', { kpi: kpiSerie, anio, mes, meses: 12 }),
    [kpiSerie, anio, mes],
  );
  const eje = useRecurso(
    () => consultar<Eje>('kpi', 'eje_analisis', { anio, mes }), [anio, mes],
  );

  const anios = useMemo(() => {
    const a = hoy.getFullYear();
    return [a + 1, a, a - 1, a - 2].map(String);
  }, [hoy]);

  const conSerie = ORDEN.filter((o) => o.serie);
  const valores = (serie.datos?.serie ?? []).map((p) => p.valor).filter((v): v is number => v !== null);
  const maxAbs = Math.max(1, ...valores.map(Math.abs));

  return (
    <>
      <Encabezado titulo="KPIs financieros" />

      <div className="rejilla-campos mb-4">
        <CampoSelect etiqueta="Año" value={anio}
          opciones={anios.map((a) => ({ valor: a, texto: a }))}
          onChange={(e) => setAnio(e.target.value)} />
        <CampoSelect etiqueta="Mes" value={mes}
          opciones={MESES.map((m, i) => ({ valor: String(i + 1), texto: m }))}
          onChange={(e) => setMes(e.target.value)} />
      </div>

      {resumen.error ? <ErrorCarga mensaje={resumen.error} onReintentar={resumen.recargar} />
        : resumen.cargando && !resumen.datos ? <Cargando texto="Calculando KPIs…" />
        : (
          <>
            <section className="mb-6">
              <div className="rejilla-fichas">
                {ORDEN.map((o) => (
                  <FichaKpi key={o.clave} nombre={o.nombre} k={resumen.datos?.kpis[o.clave]} />
                ))}
              </div>
              <p className="mt-3 text-xs text-[var(--color-texto-tenue)]">
                Seis indicadores dicen «sin dato» a propósito: el sistema no
                lleva patrimonio contable, activo fijo valorizado ni inventario.
                Se muestran con su motivo para que el hueco se vea, en vez de
                omitir la fila.
              </p>
            </section>

            <section className="mb-6">
              <div className="mb-2 flex flex-wrap items-end gap-3">
                <h2 className="text-base">Serie de 12 meses</h2>
                <div className="ml-auto min-w-52">
                  <CampoSelect etiqueta="Indicador" value={kpiSerie}
                    opciones={conSerie.map((o) => ({ valor: o.clave, texto: o.nombre }))}
                    onChange={(e) => setKpiSerie(e.target.value)} />
                </div>
              </div>
              {serie.cargando && !serie.datos ? <Cargando />
                : (serie.datos?.serie ?? []).length === 0 ? <Vacio texto="Sin serie." />
                : (
                  <div className="ficha p-3">
                    <ul className="serie">
                      {(serie.datos?.serie ?? []).map((p) => (
                        <li key={`${p.anio}-${p.mes}`} className="serie-punto">
                          <span
                            className="serie-barra" data-tono={tonoSemaforo(p.estado)}
                            style={{ '--alto': `${p.valor === null ? 2 : Math.max(2, (Math.abs(p.valor) / maxAbs) * 100)}%` } as React.CSSProperties}
                            title={`${MESES[p.mes - 1]} ${p.anio}: ${p.valor === null ? 'sin dato' : p.valor}`}
                          />
                          <span className="serie-etiqueta">{MESES[p.mes - 1].slice(0, 3)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="m-0 mt-2 text-xs text-[var(--color-texto-tenue)]">
                      Solo los 12 indicadores calculables tienen serie. Las barras
                      mínimas son meses sin dato.
                    </p>
                  </div>
                )}
            </section>

            <section>
              <h2 className="mb-1 text-base">Eje de análisis</h2>
              <p className="mb-2 text-xs text-[var(--color-texto-tenue)]">
                Tipo de proyecto → proyecto → clase contable. Los egresos van en
                base caja, por fecha de pago, para calzar con los ingresos, que
                son abonos y ya son caja.
              </p>
              {eje.cargando && !eje.datos ? <Cargando />
                : (eje.datos?.datos ?? []).length === 0
                  ? <Vacio texto="Sin movimientos en este período." />
                  : (
                    <div className="flex flex-col gap-2">
                      {(eje.datos?.datos ?? []).map((t) => (
                        <details key={t.tipo ?? 'sin'} className="ficha p-3">
                          <summary className="flex flex-wrap items-center gap-2">
                            <strong>{t.tipo ?? 'Sin tipo'}</strong>
                            <span className="cifra ms-auto text-sm text-[var(--color-exito)]">
                              +{pesos(t.ingresos)}
                            </span>
                            <span className="cifra text-sm text-[var(--color-peligro)]">
                              −{pesos(t.egresos)}
                            </span>
                          </summary>
                          <div className="mt-2 flex flex-col gap-2">
                            {t.proyectos.map((p) => (
                              <div key={p.id} className="tarea-hija">
                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                  <span className="font-medium">{p.nombre}</span>
                                  <span className="cifra ms-auto text-[var(--color-exito)]">+{pesos(p.ingresos)}</span>
                                  <span className="cifra text-[var(--color-peligro)]">−{pesos(p.egresos)}</span>
                                </div>
                                <ul className="m-0 mt-1 list-none p-0 text-xs text-[var(--color-texto-suave)]">
                                  {p.clases.map((c) => (
                                    <li key={c.clase} className="flex flex-wrap items-center gap-2">
                                      <span>{c.clase} · {c.nombre}</span>
                                      <span className="cifra ms-auto">+{miles(c.ingresos)}</span>
                                      <span className="cifra">−{miles(c.egresos)}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                          </div>
                        </details>
                      ))}
                    </div>
                  )}
            </section>
          </>
        )}
    </>
  );
}
