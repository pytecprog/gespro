/**
 * Gantt semanal (seccion 8.5).
 *
 * Vista de lunes a domingo de las tareas con fecha. Color por prioridad,
 * opacidad por estado (Pendiente 0,5 · En curso 0,85 · Completada 1) y la
 * columna de hoy resaltada, igual que la version anterior.
 *
 * Lo que cambia: la version anterior solo mostraba la semana actual, y el
 * apendice 4 la marca como mejora evidente y de bajo costo. Aqui se navega
 * entre semanas, con la semana en el query (?semana=2026-12-07) para que el
 * boton Atras funcione y la vista se pueda compartir.
 *
 * Una sola llamada: task_manager.list sin proyecto_id devuelve las tareas
 * de TODOS los proyectos, que es justo lo que necesita esta pantalla.
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { consultar } from '../api/cliente';
import type { Tarea } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { hoySantiago } from '../lib/calculos';
import { texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Cargando, ErrorCarga, Vacio } from '../componentes/Estados';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Lunes de la semana que contiene la fecha ISO dada. */
function lunesDe(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  // getUTCDay: domingo 0. Para que la semana empiece en lunes, el domingo
  // retrocede 6 dias y no 0.
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return d.toISOString().slice(0, 10);
}

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diaMes(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

/** La tarea ocupa el dia si cae entre su inicio y su limite, ambos inclusive. */
function ocupa(t: Tarea, dia: string): boolean {
  const ini = t.fecha_inicio?.slice(0, 10) ?? null;
  const fin = t.fecha_limite?.slice(0, 10) ?? null;
  if (ini && fin) return dia >= ini && dia <= fin;
  // Con una sola fecha la tarea es un punto en el calendario, no una barra.
  if (ini) return dia === ini;
  if (fin) return dia === fin;
  return false;
}

export default function Gantt() {
  const [params, setParams] = useSearchParams();
  const hoy = hoySantiago();
  const lunes = lunesDe(params.get('semana') ?? hoy);
  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)), [lunes]);

  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Tarea[]>('task_manager', 'list'),
  );

  /** Solo las tareas que tocan esta semana; el resto no se dibuja. */
  const visibles = useMemo(
    () => (datos ?? []).filter((t) => dias.some((d) => ocupa(t, d))),
    [datos, dias],
  );

  function irA(nuevoLunes: string) {
    setParams(nuevoLunes === lunesDe(hoy) ? {} : { semana: nuevoLunes });
  }

  if (error) {
    return (
      <>
        <Encabezado titulo="Gantt" />
        <ErrorCarga mensaje={error} onReintentar={recargar} />
      </>
    );
  }

  return (
    <>
      <Encabezado titulo="Gantt">
        <button type="button" className="btn btn-plano" onClick={() => irA(sumarDias(lunes, -7))}>
          <span aria-hidden="true">←</span> Semana anterior
        </button>
        <button type="button" className="btn btn-plano" onClick={() => irA(lunesDe(hoy))}>
          Hoy
        </button>
        <button type="button" className="btn btn-plano" onClick={() => irA(sumarDias(lunes, 7))}>
          Semana siguiente <span aria-hidden="true">→</span>
        </button>
      </Encabezado>

      <p className="mb-3 text-sm text-[var(--color-texto-suave)]">
        Semana del {diaMes(lunes)} al {diaMes(sumarDias(lunes, 6))}
      </p>

      {cargando && !datos ? (
        <Cargando texto="Cargando tareas…" />
      ) : visibles.length === 0 ? (
        <Vacio texto="Ninguna tarea con fecha en esta semana." />
      ) : (
        <div className="gantt-marco">
          <table className="gantt">
            <caption className="solo-lector">
              Tareas de la semana del {lunes}, por día
            </caption>
            <thead>
              <tr>
                <th scope="col" className="gantt-tarea">Tarea</th>
                {dias.map((d, i) => (
                  <th key={d} scope="col" data-hoy={d === hoy ? 'si' : undefined}>
                    <span className="block text-xs">{DIAS[i]}</span>
                    <span className="block text-xs font-normal">{diaMes(d)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map((t) => (
                <tr key={t.id}>
                  <th scope="row" className="gantt-tarea">
                    <span className="block">{t.descripcion}</span>
                    <span className="block text-xs font-normal text-[var(--color-texto-suave)]">
                      {texto(t.responsable_nombre)}
                    </span>
                  </th>
                  {dias.map((d) => {
                    const dentro = ocupa(t, d);
                    return (
                      <td key={d} data-hoy={d === hoy ? 'si' : undefined}>
                        {dentro && (
                          <span
                            className="gantt-barra"
                            data-prioridad={t.prioridad ?? 'Normal'}
                            data-estado={t.estado}
                            /* El texto accesible va aqui porque la barra es
                               puro color: un lector de pantalla tiene que
                               poder decir de que tarea y estado se trata. */
                            title={`${t.descripcion} · ${t.prioridad ?? 'Normal'} · ${t.estado}`}
                          >
                            <span className="solo-lector">
                              {t.descripcion}, {t.prioridad ?? 'Normal'}, {t.estado}
                            </span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-4 text-xs text-[var(--color-texto-suave)]">
        <span className="flex items-center gap-2">
          <span className="gantt-barra gantt-muestra" data-prioridad="Normal" data-estado="En curso" /> Normal
        </span>
        <span className="flex items-center gap-2">
          <span className="gantt-barra gantt-muestra" data-prioridad="Alta" data-estado="En curso" /> Alta
        </span>
        <span className="flex items-center gap-2">
          <span className="gantt-barra gantt-muestra" data-prioridad="Urgente" data-estado="En curso" /> Urgente
        </span>
        <span>Más opaco = más avanzada (Pendiente · En curso · Completada)</span>
      </div>
    </>
  );
}
