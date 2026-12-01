/**
 * Dashboard (seccion 8.1).
 *
 * Dos llamadas, no once: proyectos.list e indicadores. La version anterior
 * traia todos los proyectos, costos, abonos y tareas completos y calculaba
 * los saldos en el navegador; eso esta en la lista de lo que no se repite
 * (seccion 17).
 *
 * Las tres cubetas de saldo por cobrar y los compromisos de pago quedan
 * declarados pero sin cifra: necesitan el endpoint de resumen que pide la
 * seccion 8.1 y que todavia no existe en la base. Se muestran con el motivo
 * a la vista, igual que los seis KPIs sin datos de la seccion 11: el usuario
 * tiene que saber que ese numero no esta, no creer que vale cero.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { consultar } from '../api/cliente';
import type { Indicadores, Proyecto } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, miles, pesos } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Kpi, Barra } from '../componentes/Kpi';
import { Cargando, ErrorCarga } from '../componentes/Estados';
import { Insignia, tonoProyecto } from '../componentes/Insignia';

const ABIERTOS = ['Planificación', 'En ejecución', 'Pausado'];

export default function Dashboard() {
  const proyectos = useRecurso(() => consultar<Proyecto[]>('proyectos', 'list'));
  const indicadores = useRecurso(() => consultar<Indicadores>('indicadores', 'list'));

  const abiertos = useMemo(
    () => (proyectos.datos ?? []).filter((p) => ABIERTOS.includes(p.estado)),
    [proyectos.datos],
  );

  // Carga de trabajo: los tres encargados con mas proyectos abiertos. Sale
  // de la misma respuesta, sin una llamada extra.
  const carga = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const p of abiertos) {
      const quien = p.encargado_nombre ?? 'Sin asignar';
      cuenta.set(quien, (cuenta.get(quien) ?? 0) + 1);
    }
    return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [abiertos]);

  const valorAbierto = useMemo(
    () => abiertos.reduce((s, p) => s + (p.valor_total ?? 0), 0),
    [abiertos],
  );

  if (proyectos.error) {
    return (
      <>
        <Encabezado titulo="Dashboard" />
        <ErrorCarga mensaje={proyectos.error} onReintentar={proyectos.recargar} />
      </>
    );
  }

  return (
    <>
      <Encabezado titulo="Dashboard" />

      {proyectos.cargando && !proyectos.datos ? (
        <Cargando />
      ) : (
        <>
          <div className="rejilla-kpis mb-6">
            <Kpi etiqueta="Proyectos abiertos" valor={abiertos.length} />
            <Kpi
              etiqueta="En ejecución"
              valor={abiertos.filter((p) => p.estado === 'En ejecución').length}
            />
            <Kpi
              etiqueta="Valor en curso"
              valor={pesos(valorAbierto)}
              nota="Bruto, antes de descuento"
            />
            <Kpi
              etiqueta="Por cobrar"
              valor="Sin datos"
              tono="alerta"
              estado="Pendiente"
              nota="Requiere el endpoint de resumen de la sección 8.1"
            />
          </div>

          <section className="mb-6">
            <h2 className="mb-2 text-base">Proyectos abiertos por término más cercano</h2>
            <div className="rejilla-fichas">
              {abiertos.slice(0, 6).map((p) => (
                <Link
                  key={p.id}
                  to={`/proyectos/${p.id}`}
                  className="ficha flex flex-col gap-2 p-3 no-underline text-inherit hover:border-[var(--color-primario)]"
                >
                  <span className="font-medium">{p.nombre}</span>
                  <span className="text-sm text-[var(--color-texto-suave)]">
                    {p.cliente_nombre ?? 'Sin cliente'}
                  </span>
                  <Insignia tono={tonoProyecto(p.estado)}>{p.estado}</Insignia>
                  <Barra valor={p.avance ?? 0} />
                  <span className="flex flex-wrap justify-between gap-2 text-sm">
                    <span className="text-[var(--color-texto-suave)]">
                      Término {fecha(p.fecha_termino)}
                    </span>
                    <span className="cifra">{pesos(p.valor_total)}</span>
                  </span>
                </Link>
              ))}
              {abiertos.length === 0 && (
                <p className="m-0 text-[var(--color-texto-suave)]">No hay proyectos abiertos.</p>
              )}
            </div>
          </section>

          <section className="mb-6">
            <h2 className="mb-2 text-base">Carga de trabajo</h2>
            <div className="rejilla-kpis">
              {carga.map(([quien, n]) => (
                <Kpi key={quien} etiqueta={quien} valor={n} nota={n === 1 ? 'proyecto abierto' : 'proyectos abiertos'} />
              ))}
              {carga.length === 0 && (
                <p className="m-0 text-[var(--color-texto-suave)]">Sin proyectos asignados.</p>
              )}
            </div>
          </section>
        </>
      )}

      <section>
        <h2 className="mb-2 text-base">Indicadores del día</h2>
        {indicadores.error ? (
          // Un fallo de mindicador.cl no debe bloquear el dashboard
          // (seccion 16): se avisa y el resto de la pantalla sigue en pie.
          <p className="m-0 text-sm text-[var(--color-texto-suave)]">
            <span aria-hidden="true">⚠ </span>
            No se pudieron obtener los indicadores económicos.
          </p>
        ) : (
          <div className="rejilla-kpis">
            <Kpi etiqueta="UF" valor={indicadores.datos?.uf ? miles(indicadores.datos.uf) : '—'} />
            <Kpi etiqueta="Dólar" valor={indicadores.datos?.dolar ? miles(indicadores.datos.dolar) : '—'} />
            <Kpi etiqueta="UTM" valor={indicadores.datos?.utm ? miles(indicadores.datos.utm) : '—'} />
          </div>
        )}
      </section>
    </>
  );
}
