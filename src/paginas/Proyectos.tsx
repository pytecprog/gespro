/**
 * Lista de proyectos (seccion 8.2).
 *
 * Partida en dos: "En ejecución" siempre visible y "Restantes" colapsado con
 * chips de estado. El orden lo da el servidor —fecha_termino ASC NULLS
 * LAST— y no se reordena aqui.
 *
 * Falta la columna de saldo que pide la seccion 8.2: api_proyectos_list
 * devuelve p.* con cliente_nombre, encargado_nombre y el valor con
 * COALESCE, pero no el cobrado. Calcularlo en el cliente exigiria traer
 * todos los abonos, que es justo el antipatron de la seccion 17. Sale con
 * una migracion aditiva que agregue cobrado/saldo a esa funcion.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { consultar } from '../api/cliente';
import type { EstadoProyecto, Proyecto } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, pesos, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Barra } from '../componentes/Kpi';
import { Insignia, tonoProyecto } from '../componentes/Insignia';

const RESTANTES: readonly EstadoProyecto[] = ['Planificación', 'Pausado', 'Finalizado', 'Cancelado'];

export default function Proyectos() {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Proyecto[]>('proyectos', 'list'),
  );

  const [abierto, setAbierto] = useState(false);
  const [estados, setEstados] = useState<readonly EstadoProyecto[]>(RESTANTES);

  const enEjecucion = useMemo(
    () => (datos ?? []).filter((p) => p.estado === 'En ejecución'),
    [datos],
  );

  const restantes = useMemo(
    () => (datos ?? []).filter((p) => p.estado !== 'En ejecución' && estados.includes(p.estado)),
    [datos, estados],
  );

  function alternar(e: EstadoProyecto) {
    setEstados((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));
  }

  const columnas: readonly Columna<Proyecto>[] = [
    {
      titulo: 'Proyecto',
      celda: (p) => (
        <Link to={`/proyectos/${p.id}`} className="font-medium text-[var(--color-primario)]">
          {p.nombre}
        </Link>
      ),
    },
    { titulo: 'Cliente', celda: (p) => texto(p.cliente_nombre) },
    { titulo: 'Tipo', celda: (p) => texto(p.tipo) },
    {
      titulo: 'Estado',
      celda: (p) => <Insignia tono={tonoProyecto(p.estado)}>{p.estado}</Insignia>,
    },
    { titulo: 'Avance', celda: (p) => <Barra valor={p.avance ?? 0} /> },
    { titulo: 'Encargado', celda: (p) => p.encargado_nombre ?? 'Sin asignar' },
    { titulo: 'Término', celda: (p) => fecha(p.fecha_termino) },
    { titulo: 'Valor', numerica: true, celda: (p) => pesos(p.valor_total) },
  ];

  return (
    <>
      <Encabezado titulo="Proyectos" />

      <section className="mb-6">
        <h2 className="mb-2 text-base">
          En ejecución{' '}
          <span className="cifra text-sm font-normal text-[var(--color-texto-suave)]">
            ({enEjecucion.length})
          </span>
        </h2>
        <div className="ficha overflow-hidden p-0 md:p-1">
          <Tabla
            columnas={columnas}
            filas={datos ? enEjecucion : null}
            clave={(p) => p.id}
            cargando={cargando}
            error={error}
            onReintentar={recargar}
            textoVacio="No hay proyectos en ejecución."
          />
        </div>
      </section>

      <section>
        {/* Colapsado por defecto: son la mayoria y no es lo que se viene a ver. */}
        <button
          type="button"
          className="btn btn-plano mb-2"
          onClick={() => setAbierto((v) => !v)}
          aria-expanded={abierto}
        >
          <span aria-hidden="true">{abierto ? '▾' : '▸'}</span>
          Restantes ({(datos ?? []).length - enEjecucion.length})
        </button>

        {abierto && (
          <>
            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
              {RESTANTES.map((e) => {
                const activo = estados.includes(e);
                return (
                  <button
                    key={e}
                    type="button"
                    className={activo ? 'btn btn-primario' : 'btn btn-plano'}
                    onClick={() => alternar(e)}
                    aria-pressed={activo}
                  >
                    {/* El check hace que el filtro activo no dependa del color. */}
                    <span aria-hidden="true">{activo ? '✓' : '+'}</span>
                    {e}
                  </button>
                );
              })}
            </div>

            <div className="ficha overflow-hidden p-0 md:p-1">
              <Tabla
                columnas={columnas}
                filas={datos ? restantes : null}
                clave={(p) => p.id}
                cargando={cargando}
                error={error}
                onReintentar={recargar}
                textoVacio="Ningún proyecto con los estados seleccionados."
              />
            </div>
          </>
        )}
      </section>
    </>
  );
}
