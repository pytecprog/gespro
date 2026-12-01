/**
 * Informes (secciones 8.7 y 12): ocho pestañas sobre un filtro comun.
 *
 * Los diez informes de la seccion 12 caben en ocho pestañas: Duraciones
 * entra en Resumen, porque devuelve estadisticos del conjunto y no una
 * tabla, y Carga actual entra en Encargados, que es de quien habla.
 *
 * Los cinco filtros son opcionales y van al SERVIDOR; cada funcion aplica
 * el patron "usa el filtro O el filtro viene vacio". Cuatro de los diez
 * informes no admiten filtros —deudas, carga actual, ranking y
 * morosidad— y la pantalla lo advierte en vez de dejar creer que el
 * rango de fechas les afecta.
 *
 * Nada se recalcula aqui: la seccion 12 fija las formulas y el servidor
 * las aplica. Por ejemplo, productividad promedia los ratios POR PROYECTO
 * y no divide la suma de valores por la suma de dias, para que un
 * proyecto largo no domine el promedio.
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { consultar } from '../api/cliente';
import type { Proyecto, Trabajador } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { pesos, porcentaje, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Cargando, ErrorCarga, Vacio } from '../componentes/Estados';
import { CampoSelect, CampoTexto } from '../componentes/Campo';
import { Kpi } from '../componentes/Kpi';
import { Insignia } from '../componentes/Insignia';

type Filtros = {
  tipo: string; encargado_id: string; estado: string;
  fecha_desde: string; fecha_hasta: string;
};
const VACIOS: Filtros = { tipo: '', encargado_id: '', estado: '', fecha_desde: '', fecha_hasta: '' };

type ResumenKpis = {
  proyectos_total: number; proyectos_abiertos: number; proyectos_cerrados: number;
  total_cobrado: number; cobrado_abiertos: number; cobrado_cerrados: number;
  total_costos: number; por_cobrar: number; por_cobrar_mes: number;
  presupuestos_total: number; presupuestos_aprobados: number; tasa_conversion: number;
  deudas_proximas_7d: number;
};
type Duraciones = {
  total_proyectos: number; promedio_dias: number;
  mas_corto: { nombre: string; dias: number; tipo: string | null } | null;
  mas_largo: { nombre: string; dias: number; tipo: string | null } | null;
};
type PorTipo = { tipo: string | null; cantidad: number; ingresos: number; costos: number; cobrado: number; por_cobrar: number; margen: number };
type ProdTipo = { tipo: string | null; proyectos: number; dias_promedio: number; fact_dia_promedio: number; margen_dia_promedio: number };
type PorEncargado = { encargado: string | null; encargado_id: number; cantidad: number; ingresos: number; costos: number; margen: number; margen_promedio: number };
type CargaActual = { encargado: string | null; encargado_id: number; proyectos_activos: number };
type Cliente = { id: number; nombre: string; tipo: string | null; proyectos: number; volumen: number; cobrado: number; deuda_pendiente: number };
type DeudaTipo = { naturaleza: string; estado: string; cantidad: number; total_deuda: number; total_pagado: number; saldo_pendiente: number };
type Morosidad = { cantidad: number; total_monto: number; registros: { proyecto_nombre?: string; monto?: number }[] };
type Conversion = { total: number; convertidos: number; tasa: number; por_estado: { estado: string; c: number }[] };

const PESTANAS = [
  { id: 'resumen', texto: 'Resumen' },
  { id: 'tipo', texto: 'Por tipo' },
  { id: 'productividad', texto: 'Productividad' },
  { id: 'encargados', texto: 'Encargados' },
  { id: 'clientes', texto: 'Clientes' },
  { id: 'deudas', texto: 'Deudas' },
  { id: 'morosidad', texto: 'Morosidad' },
  { id: 'presupuestos', texto: 'Presupuestos' },
] as const;

/** Las pestañas cuyo informe NO acepta los filtros comunes. */
const SIN_FILTRO = new Set(['deudas', 'clientes', 'morosidad']);

const ESTADOS = ['Planificación', 'En ejecución', 'Pausado', 'Finalizado', 'Cancelado'];

export default function Informes() {
  const [params, setParams] = useSearchParams();
  const activa = params.get('informe') ?? 'resumen';

  const [borrador, setBorrador] = useState<Filtros>(VACIOS);
  const [filtros, setFiltros] = useState<Filtros>(VACIOS);

  const proyectos = useRecurso(() => consultar<Proyecto[]>('proyectos', 'list'));
  const equipo = useRecurso(() => consultar<Trabajador[]>('trabajadores', 'list'));

  const tipos = useMemo(
    () => [...new Set((proyectos.datos ?? []).map((p) => p.tipo).filter(Boolean))] as string[],
    [proyectos.datos],
  );

  // Un unico recurso por pestaña: se pide solo el informe que se mira.
  const datos = useRecurso<unknown>(() => {
    switch (activa) {
      case 'resumen':       return Promise.all([
        consultar<ResumenKpis>('informes', 'kpis', filtros),
        consultar<Duraciones>('informes', 'duraciones', filtros),
      ]);
      case 'tipo':          return consultar<PorTipo[]>('informes', 'por_tipo', filtros);
      case 'productividad': return consultar<ProdTipo[]>('informes', 'productividad_tipo', filtros);
      case 'encargados':    return Promise.all([
        consultar<PorEncargado[]>('informes', 'por_encargado', filtros),
        consultar<CargaActual[]>('informes', 'carga_actual'),
      ]);
      case 'clientes':      return consultar<Cliente[]>('informes', 'ranking_clientes');
      case 'deudas':        return consultar<DeudaTipo[]>('informes', 'deudas_por_tipo');
      case 'morosidad':     return consultar<Morosidad>('informes', 'morosidad');
      case 'presupuestos':  return consultar<Conversion>('informes', 'conversion_presupuestos');
      default:              return Promise.resolve(null);
    }
  }, [activa, filtros]);

  function aplicar(e: React.FormEvent) {
    e.preventDefault();
    setFiltros(borrador);
  }

  function limpiar() {
    setBorrador(VACIOS);
    setFiltros(VACIOS);
  }

  const hayFiltro = Object.values(filtros).some((v) => v !== '');

  return (
    <>
      <Encabezado titulo="Informes" />

      <form onSubmit={aplicar} className="ficha mb-4 p-4">
        <div className="rejilla-campos">
          <CampoSelect etiqueta="Tipo de proyecto" value={borrador.tipo} vacio="Todos"
            opciones={tipos.map((t) => ({ valor: t, texto: t }))}
            onChange={(e) => setBorrador({ ...borrador, tipo: e.target.value })} />
          <CampoSelect etiqueta="Encargado" value={borrador.encargado_id} vacio="Todos"
            opciones={(equipo.datos ?? []).map((t) => ({ valor: String(t.id), texto: t.nombre }))}
            onChange={(e) => setBorrador({ ...borrador, encargado_id: e.target.value })} />
          <CampoSelect etiqueta="Estado" value={borrador.estado} vacio="Todos"
            opciones={ESTADOS.map((s) => ({ valor: s, texto: s }))}
            onChange={(e) => setBorrador({ ...borrador, estado: e.target.value })} />
          <CampoTexto etiqueta="Desde" type="date" value={borrador.fecha_desde}
            onChange={(e) => setBorrador({ ...borrador, fecha_desde: e.target.value })} />
          <CampoTexto etiqueta="Hasta" type="date" value={borrador.fecha_hasta}
            onChange={(e) => setBorrador({ ...borrador, fecha_hasta: e.target.value })} />
          <div className="flex items-end gap-2">
            <button type="submit" className="btn btn-primario">Aplicar</button>
            <button type="button" className="btn btn-plano" onClick={limpiar}>Limpiar</button>
          </div>
        </div>
      </form>

      <nav className="pestanas mb-4" aria-label="Informes">
        {PESTANAS.map((p) => (
          <button
            key={p.id} type="button" className="pestana"
            aria-current={activa === p.id ? 'page' : undefined}
            onClick={() => setParams(p.id === 'resumen' ? {} : { informe: p.id })}
          >
            {p.texto}
          </button>
        ))}
      </nav>

      {hayFiltro && SIN_FILTRO.has(activa) && (
        <p className="ficha mb-4 p-3 text-sm text-[var(--color-alerta)]">
          <span aria-hidden="true">⚠ </span>
          Este informe no admite los filtros: mira siempre el total.
        </p>
      )}

      {datos.error ? <ErrorCarga mensaje={datos.error} onReintentar={datos.recargar} />
        : datos.cargando && !datos.datos ? <Cargando />
        : <Contenido activa={activa} datos={datos.datos} />}
    </>
  );
}

function Contenido({ activa, datos }: { activa: string; datos: unknown }) {
  if (datos === null || datos === undefined) return <Vacio texto="Sin datos." />;

  if (activa === 'resumen') {
    const [k, d] = datos as [ResumenKpis, Duraciones];
    return (
      <div className="flex flex-col gap-6">
        <section>
          <h2 className="mb-2 text-base">Proyectos</h2>
          <div className="rejilla-kpis">
            <Kpi etiqueta="Total" valor={k.proyectos_total} />
            <Kpi etiqueta="Abiertos" valor={k.proyectos_abiertos} />
            <Kpi etiqueta="Cerrados" valor={k.proyectos_cerrados} />
            <Kpi etiqueta="Por cobrar" valor={pesos(k.por_cobrar)}
              tono={k.por_cobrar > 0 ? 'alerta' : 'exito'}
              estado={k.por_cobrar > 0 ? 'Pendiente' : 'Al día'} />
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-base">Dinero</h2>
          <div className="rejilla-kpis">
            <Kpi etiqueta="Cobrado" valor={pesos(k.total_cobrado)} />
            <Kpi etiqueta="De cerrados" valor={pesos(k.cobrado_cerrados)} />
            <Kpi etiqueta="De abiertos" valor={pesos(k.cobrado_abiertos)} />
            <Kpi etiqueta="Costos" valor={pesos(k.total_costos)} />
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-base">Duraciones en días hábiles</h2>
          <div className="rejilla-kpis">
            <Kpi etiqueta="Proyectos medidos" valor={d.total_proyectos} />
            <Kpi etiqueta="Promedio" valor={`${d.promedio_dias} d`} />
            <Kpi etiqueta="Más corto"
              valor={d.mas_corto ? `${d.mas_corto.dias} d` : '—'}
              nota={d.mas_corto?.nombre} />
            <Kpi etiqueta="Más largo"
              valor={d.mas_largo ? `${d.mas_largo.dias} d` : '—'}
              nota={d.mas_largo?.nombre} />
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-base">Presupuestos y deudas</h2>
          <div className="rejilla-kpis">
            <Kpi etiqueta="Presupuestos" valor={k.presupuestos_total} />
            <Kpi etiqueta="Aprobados" valor={k.presupuestos_aprobados} />
            <Kpi etiqueta="Conversión" valor={porcentaje(k.tasa_conversion, 1)}
              nota="Por tener proyecto asociado" />
            <Kpi etiqueta="Cuotas en 7 días" valor={k.deudas_proximas_7d}
              tono={k.deudas_proximas_7d > 0 ? 'alerta' : 'neutro'}
              estado={k.deudas_proximas_7d > 0 ? 'Por pagar' : undefined} />
          </div>
        </section>
      </div>
    );
  }

  if (activa === 'tipo') {
    const filas = datos as PorTipo[];
    const cols: readonly Columna<PorTipo>[] = [
      { titulo: 'Tipo', celda: (f) => texto(f.tipo) },
      { titulo: 'Proyectos', numerica: true, celda: (f) => f.cantidad },
      { titulo: 'Ingresos', numerica: true, celda: (f) => pesos(f.ingresos) },
      { titulo: 'Costos', numerica: true, celda: (f) => pesos(f.costos) },
      { titulo: 'Margen', numerica: true, celda: (f) => <strong>{pesos(f.margen)}</strong> },
      { titulo: 'Cobrado', numerica: true, celda: (f) => pesos(f.cobrado) },
      { titulo: 'Por cobrar', numerica: true, celda: (f) => pesos(f.por_cobrar) },
    ];
    return <div className="ficha overflow-hidden p-0 md:p-1">
      <Tabla columnas={cols} filas={filas} clave={(f) => f.tipo ?? 'sin'} textoVacio="Sin datos para ese filtro." />
    </div>;
  }

  if (activa === 'productividad') {
    const filas = datos as ProdTipo[];
    const cols: readonly Columna<ProdTipo>[] = [
      { titulo: 'Tipo', celda: (f) => texto(f.tipo) },
      { titulo: 'Proyectos', numerica: true, celda: (f) => f.proyectos },
      { titulo: 'Días promedio', numerica: true, celda: (f) => f.dias_promedio },
      { titulo: 'Facturación/día', numerica: true, celda: (f) => pesos(f.fact_dia_promedio) },
      { titulo: 'Margen/día', numerica: true, celda: (f) => <strong>{pesos(f.margen_dia_promedio)}</strong> },
    ];
    return <>
      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla columnas={cols} filas={filas} clave={(f) => f.tipo ?? 'sin'} textoVacio="Sin datos para ese filtro." />
      </div>
      <p className="mt-2 text-xs text-[var(--color-texto-tenue)]">
        Se promedian los ratios de cada proyecto, no se divide la suma de
        valores por la suma de días: así un proyecto largo no domina el promedio.
      </p>
    </>;
  }

  if (activa === 'encargados') {
    const [porEnc, carga] = datos as [PorEncargado[], CargaActual[]];
    const cols: readonly Columna<PorEncargado>[] = [
      { titulo: 'Encargado', celda: (f) => texto(f.encargado) },
      { titulo: 'Proyectos', numerica: true, celda: (f) => f.cantidad },
      { titulo: 'Ingresos', numerica: true, celda: (f) => pesos(f.ingresos) },
      { titulo: 'Costos', numerica: true, celda: (f) => pesos(f.costos) },
      { titulo: 'Margen', numerica: true, celda: (f) => <strong>{pesos(f.margen)}</strong> },
      { titulo: 'Margen medio', numerica: true, celda: (f) => pesos(f.margen_promedio) },
    ];
    return <>
      <div className="ficha mb-4 overflow-hidden p-0 md:p-1">
        <Tabla columnas={cols} filas={porEnc} clave={(f) => f.encargado_id} textoVacio="Sin datos." />
      </div>
      <h2 className="mb-2 text-base">Carga actual</h2>
      <p className="mb-2 text-xs text-[var(--color-texto-tenue)]">
        Foto de ahora: proyectos abiertos por encargado, sin filtro de fechas.
      </p>
      <div className="rejilla-kpis">
        {carga.map((c) => (
          <Kpi key={c.encargado_id} etiqueta={texto(c.encargado)} valor={c.proyectos_activos}
            nota="proyectos abiertos" />
        ))}
        {carga.length === 0 && <p className="m-0 text-sm text-[var(--color-texto-suave)]">Sin proyectos abiertos.</p>}
      </div>
    </>;
  }

  if (activa === 'clientes') {
    const filas = datos as Cliente[];
    const cols: readonly Columna<Cliente>[] = [
      { titulo: 'Cliente', celda: (f) => <span className="font-medium">{f.nombre}</span> },
      { titulo: 'Tipo', celda: (f) => texto(f.tipo) },
      { titulo: 'Proyectos', numerica: true, celda: (f) => f.proyectos },
      { titulo: 'Volumen', numerica: true, celda: (f) => <strong>{pesos(f.volumen)}</strong> },
      { titulo: 'Cobrado', numerica: true, celda: (f) => pesos(f.cobrado) },
      { titulo: 'Pendiente', numerica: true, celda: (f) => pesos(f.deuda_pendiente) },
    ];
    return <div className="ficha overflow-hidden p-0 md:p-1">
      <Tabla columnas={cols} filas={filas} clave={(f) => f.id} textoVacio="Sin clientes con proyectos." />
    </div>;
  }

  if (activa === 'deudas') {
    const filas = datos as DeudaTipo[];
    const cols: readonly Columna<DeudaTipo>[] = [
      { titulo: 'Naturaleza', celda: (f) => f.naturaleza },
      { titulo: 'Estado', celda: (f) => <Insignia tono={f.estado === 'Liquidado' ? 'exito' : 'info'}>{f.estado}</Insignia> },
      { titulo: 'Deudas', numerica: true, celda: (f) => f.cantidad },
      { titulo: 'Total', numerica: true, celda: (f) => pesos(f.total_deuda) },
      { titulo: 'Pagado', numerica: true, celda: (f) => pesos(f.total_pagado) },
      { titulo: 'Saldo', numerica: true, celda: (f) => <strong>{pesos(f.saldo_pendiente)}</strong> },
    ];
    return <div className="ficha overflow-hidden p-0 md:p-1">
      <Tabla columnas={cols} filas={filas} clave={(f) => `${f.naturaleza}-${f.estado}`} textoVacio="Sin deudas." />
    </div>;
  }

  if (activa === 'morosidad') {
    const m = datos as Morosidad;
    return (
      <>
        <div className="rejilla-kpis mb-4">
          <Kpi etiqueta="Registros morosos" valor={m.cantidad} />
          <Kpi etiqueta="Monto moroso" valor={pesos(m.total_monto)} />
        </div>
        {m.cantidad === 0 && (
          // No esta roto: con el modelo de abonos colapsado (9.13),
          // monto_esperado y monto_recibido son siempre iguales, asi que la
          // diferencia es cero por construccion. Decirlo es mejor que
          // mostrar un 0 sin explicacion.
          <p className="ficha m-0 p-4 text-sm text-[var(--color-texto-suave)]">
            Este informe da cero y no es un fallo: mide la diferencia entre lo
            esperado y lo recibido en cada abono, pero el sistema registra los
            abonos como cobros ya efectuados, con los dos montos iguales. Tendrá
            sentido el día que se usen cuotas por cobrar de verdad.
          </p>
        )}
      </>
    );
  }

  if (activa === 'presupuestos') {
    const c = datos as Conversion;
    return (
      <>
        <div className="rejilla-kpis mb-4">
          <Kpi etiqueta="Emitidos" valor={c.total} />
          <Kpi etiqueta="Convertidos" valor={c.convertidos} nota="Con proyecto asociado" />
          <Kpi etiqueta="Tasa de conversión" valor={porcentaje(c.tasa, 1)}
            tono={c.tasa >= 50 ? 'exito' : c.tasa >= 25 ? 'alerta' : 'peligro'}
            estado={c.tasa >= 50 ? 'Buena' : c.tasa >= 25 ? 'Media' : 'Baja'} />
        </div>
        <h2 className="mb-2 text-base">Por estado</h2>
        <div className="rejilla-kpis">
          {c.por_estado.map((e) => <Kpi key={e.estado} etiqueta={e.estado} valor={e.c} />)}
        </div>
        <p className="mt-3 text-xs text-[var(--color-texto-tenue)]">
          La conversión se mide por tener proyecto asociado, no por estado
          «Aprobado»: refleja que el trabajo se hizo de verdad.
        </p>
      </>
    );
  }

  return <Vacio texto="Informe no reconocido." />;
}
