/**
 * Dashboard (seccion 8.1).
 *
 * DOS llamadas: dashboard.resumen e indicadores. La version anterior traia
 * todos los proyectos, costos, abonos y tareas completos y calculaba los
 * saldos en el navegador; eso esta en la lista de la seccion 17 y crece sin
 * techo con la antiguedad del taller.
 *
 * Aqui no se calcula ningun saldo: la migracion 0015 los devuelve ya
 * resueltos con la formula de la seccion 9.2, incluido el doble max(0,...)
 * que impide que un descuento mayor que el valor o un cliente que pago de
 * mas resten del saldo por cobrar del resto.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { consultar } from '../api/cliente';
import type { Indicador, Indicadores } from '../api/tipos';
import { CLAVES_INDICADOR, sinValor } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, pesos, pesosExactos, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Kpi, Barra } from '../componentes/Kpi';
import { Cargando, ErrorCarga } from '../componentes/Estados';
import { Insignia, tonoProyecto } from '../componentes/Insignia';

type ItemSaldo = { id: number; nombre: string; cliente_nombre?: string | null; saldo: number };
type Cubeta = { total: number; items: ItemSaldo[] };
type Abierto = {
  id: number; nombre: string; estado: string; avance: number | null; tipo: string | null;
  cliente_nombre: string | null; encargado_nombre: string | null;
  fecha_termino: string | null; saldo: number;
};
type Compromiso = {
  deuda_id: number; acreedor: string; naturaleza: string;
  monto: number; fecha_venc: string; dias: number;
};
type Resumen = {
  cobrar_terminados: Cubeta;
  cobrar_en_curso: Cubeta;
  proyectable: { total: number; presupuestos: { id: number; titulo: string; estado: string; total: number }[] };
  abiertos: Abierto[];
  mas_largo: { id: number; nombre: string; dias: number } | null;
  carga: { encargado: string; proyectos: number }[];
  compromisos: Compromiso[];
  ultimo_presupuesto: { id: number; titulo: string; estado: string; fecha: string | null; total: number; cliente_nombre: string | null } | null;
};

const ETIQUETA: Record<string, string> = {
  uf: 'UF', utm: 'UTM', uta: 'UTA', sueldo_minimo: 'Sueldo mínimo',
};

function valorDe(i: Indicador | Record<string, never> | undefined): string {
  return sinValor(i) ? 'Sin dato' : pesosExactos((i as Indicador).valor);
}

function variacionDe(i: Indicador | Record<string, never> | undefined): string | undefined {
  if (sinValor(i)) return undefined;
  const { valor, valor_ant } = i as Indicador;
  if (valor_ant === null || valor_ant === 0) return undefined;
  const pct = ((valor - valor_ant) / valor_ant) * 100;
  return `${pct > 0 ? '+' : ''}${pct.toFixed(2).replace('.', ',')}% vs. anterior`;
}

/** Cubeta de saldo con su desglose desplegable. */
function CubetaSaldo({ titulo, nota, cubeta, tono }: {
  titulo: string; nota: string; cubeta: Cubeta; tono?: 'alerta' | 'info';
}) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div className="ficha flex flex-col gap-1 p-3">
      <span className="text-xs font-semibold tracking-wide text-[var(--color-texto-suave)] uppercase">
        {titulo}
      </span>
      <span className="cifra text-xl leading-tight font-semibold">{pesos(cubeta.total)}</span>
      <span className="text-xs text-[var(--color-texto-tenue)]">{nota}</span>
      {cubeta.items.length > 0 && (
        <>
          <button
            type="button" className="btn btn-plano mt-1" aria-expanded={abierta}
            onClick={() => setAbierta((v) => !v)}
          >
            <span aria-hidden="true">{abierta ? '▾' : '▸'}</span>
            {cubeta.items.length} proyecto(s)
          </button>
          {abierta && (
            <ul className="m-0 mt-1 list-none p-0 text-sm">
              {cubeta.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--color-borde-suave)] py-1">
                  <Link to={`/proyectos/${i.id}`} className="text-[var(--color-primario)]">{i.nombre}</Link>
                  <span className="cifra ms-auto">{pesos(i.saldo)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {tono && cubeta.total > 0 && (
        <span className="mt-1"><Insignia tono={tono}>Por cobrar</Insignia></span>
      )}
    </div>
  );
}

export default function Dashboard() {
  const resumen = useRecurso(() => consultar<Resumen>('dashboard', 'resumen'));
  const indicadores = useRecurso(() => consultar<Indicadores>('indicadores', 'list'));

  if (resumen.error) {
    return (
      <>
        <Encabezado titulo="Dashboard" />
        <ErrorCarga mensaje={resumen.error} onReintentar={resumen.recargar} />
      </>
    );
  }
  if (!resumen.datos) {
    return (<><Encabezado titulo="Dashboard" /><Cargando texto="Cargando resumen…" /></>);
  }

  const r = resumen.datos;
  const vencidos = r.compromisos.filter((c) => c.dias < 0);
  const proximos = r.compromisos.filter((c) => c.dias >= 0);

  return (
    <>
      <Encabezado titulo="Dashboard" />

      <section className="mb-6">
        <h2 className="mb-2 text-base">Saldos por cobrar</h2>
        <div className="rejilla-kpis">
          <CubetaSaldo
            titulo="Terminados con saldo" nota="Lo que hay que ir a cobrar"
            cubeta={r.cobrar_terminados} tono="alerta"
          />
          <CubetaSaldo
            titulo="En curso con saldo" nota="En ejecución o pausados"
            cubeta={r.cobrar_en_curso} tono="info"
          />
          <div className="ficha flex flex-col gap-1 p-3">
            <span className="text-xs font-semibold tracking-wide text-[var(--color-texto-suave)] uppercase">
              Proyectable
            </span>
            <span className="cifra text-xl leading-tight font-semibold">{pesos(r.proyectable.total)}</span>
            <span className="text-xs text-[var(--color-texto-tenue)]">
              Presupuestos sin aprobar más proyectos en planificación
            </span>
            {r.proyectable.presupuestos.length > 0 && (
              <Link to="/presupuestos" className="btn btn-plano mt-1">
                {r.proyectable.presupuestos.length} presupuesto(s)
              </Link>
            )}
          </div>
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-base">Proyectos abiertos por término más cercano</h2>
        <div className="rejilla-fichas">
          {r.abiertos.slice(0, 6).map((p) => (
            <Link key={p.id} to={`/proyectos/${p.id}`}
                  className="ficha flex flex-col gap-2 p-3 text-inherit no-underline hover:border-[var(--color-primario)]">
              <span className="font-medium">{p.nombre}</span>
              <span className="text-sm text-[var(--color-texto-suave)]">{texto(p.cliente_nombre)}</span>
              <Insignia tono={tonoProyecto(p.estado)}>{p.estado}</Insignia>
              <Barra valor={p.avance ?? 0} />
              <span className="flex flex-wrap justify-between gap-2 text-sm">
                <span className="text-[var(--color-texto-suave)]">Término {fecha(p.fecha_termino)}</span>
                <span className="cifra">{pesos(p.saldo)}</span>
              </span>
            </Link>
          ))}
          {r.abiertos.length === 0 && (
            <p className="m-0 text-[var(--color-texto-suave)]">No hay proyectos abiertos.</p>
          )}
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-base">Carga de trabajo</h2>
        <div className="rejilla-kpis">
          {r.carga.map((c) => (
            <Kpi key={c.encargado} etiqueta={c.encargado} valor={c.proyectos}
              nota={c.proyectos === 1 ? 'proyecto abierto' : 'proyectos abiertos'} />
          ))}
          {r.mas_largo && (
            <Kpi etiqueta="Más tiempo en marcha" valor={`${r.mas_largo.dias} d`}
              nota={`${r.mas_largo.nombre} · días hábiles`} />
          )}
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-base">Compromisos de pago</h2>
        {r.compromisos.length === 0 ? (
          <p className="ficha m-0 p-4 text-sm text-[var(--color-texto-suave)]">
            Ninguna cuota vence en los próximos 16 días.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {vencidos.length > 0 && (
              <p className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>
                {vencidos.length} cuota(s) vencida(s)
              </p>
            )}
            {[...vencidos, ...proximos].map((c) => (
              <article key={`${c.deuda_id}-${c.fecha_venc}`}
                       className="ficha flex flex-wrap items-center gap-2 p-3">
                <span className="font-medium">{c.acreedor}</span>
                <span className="text-xs text-[var(--color-texto-suave)]">{c.naturaleza}</span>
                <Insignia tono={c.dias < 0 ? 'peligro' : c.dias <= 7 ? 'alerta' : 'neutro'}>
                  {c.dias < 0 ? `${-c.dias} d de atraso` : `en ${c.dias} d`}
                </Insignia>
                <span className="cifra ms-auto">{pesos(c.monto)}</span>
                <span className="text-xs text-[var(--color-texto-suave)]">{fecha(c.fecha_venc)}</span>
              </article>
            ))}
            <Link to="/deudas" className="btn btn-plano self-start">Ver pagos pendientes</Link>
          </div>
        )}
      </section>

      {r.ultimo_presupuesto && (
        <section className="mb-6">
          <h2 className="mb-2 text-base">Último presupuesto emitido</h2>
          <Link to={`/presupuestos/${r.ultimo_presupuesto.id}`}
                className="ficha flex flex-wrap items-center gap-2 p-3 text-inherit no-underline">
            <span className="font-medium">{r.ultimo_presupuesto.titulo}</span>
            <span className="text-sm text-[var(--color-texto-suave)]">
              {texto(r.ultimo_presupuesto.cliente_nombre)}
            </span>
            <Insignia tono="neutro">{r.ultimo_presupuesto.estado}</Insignia>
            <span className="cifra ms-auto">{pesos(r.ultimo_presupuesto.total)}</span>
            <span className="text-xs text-[var(--color-texto-suave)]">
              {fecha(r.ultimo_presupuesto.fecha)}
            </span>
          </Link>
        </section>
      )}

      <section>
        <h2 className="mb-2 text-base">Indicadores del día</h2>
        {indicadores.cargando && !indicadores.datos ? (
          <p className="ficha m-0 p-4 text-sm text-[var(--color-texto-suave)]">
            Consultando mindicador.cl…
          </p>
        ) : indicadores.error
            || (indicadores.datos && CLAVES_INDICADOR.every((c) => sinValor(indicadores.datos?.[c]))) ? (
          <p className="ficha m-0 p-4 text-sm text-[var(--color-texto-suave)]">
            <span aria-hidden="true">⚠ </span>
            mindicador.cl no responde. Los indicadores se actualizan solos cuando vuelva.
          </p>
        ) : (
          <div className="rejilla-kpis">
            {CLAVES_INDICADOR.map((clave) => (
              <Kpi key={clave} etiqueta={ETIQUETA[clave]}
                valor={valorDe(indicadores.datos?.[clave])}
                nota={variacionDe(indicadores.datos?.[clave])} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
