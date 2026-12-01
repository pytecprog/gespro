/**
 * Pestaña Tareas: arbol de EXACTAMENTE dos niveles (9.4).
 *
 * Reglas que impone el servidor y que la interfaz refleja en vez de
 * duplicar:
 *  - Una subtarea no puede tener subtareas: el boton de añadir solo aparece
 *    en las de primer nivel, y si aun asi llegara una, create responde 400.
 *  - El avance de una tarea con hijas se deriva de ellas, se ignore lo que
 *    mande el cliente. Por eso en una tarea padre los campos de estado y
 *    avance salen desactivados: editarlos no haria nada.
 *  - El avance del proyecto solo cuenta las tareas de primer nivel. Una
 *    tarea muy subdividida no pesa mas que otra sin desglosar.
 *  - Completar una tarea con subtareas pendientes devuelve 400 con el
 *    numero que falta; ese mensaje se muestra tal cual.
 *
 * CUIDADO con update: es una sobrescritura completa, no parcial. Un campo
 * ausente en el payload deja la columna vacia (descripcion → '', las fechas
 * → NULL, prioridad → 'Normal'). El formulario manda siempre todo.
 */
import { useMemo, useState } from 'react';
import { consultar, enviar } from '../../api/cliente';
import type { ProyectoDetalle, Tarea, Trabajador } from '../../api/tipos';
import { useRecurso } from '../../lib/useRecurso';
import { fecha, texto } from '../../lib/formato';
import { avanceMostrado } from '../../lib/calculos';
import { Cargando, ErrorCarga, Vacio } from '../../componentes/Estados';
import { Modal } from '../../componentes/Modal';
import { CampoSelect, CampoTexto, CampoArea } from '../../componentes/Campo';
import { Insignia, tonoTarea, type Tono } from '../../componentes/Insignia';
import { Barra, Kpi } from '../../componentes/Kpi';
import { useSesion } from '../../auth/contexto';

const PRIORIDADES = ['Normal', 'Alta', 'Urgente'] as const;
const ESTADOS = ['Pendiente', 'En curso', 'Completada'] as const;

function tonoPrioridad(p: string | null): Tono {
  if (p === 'Urgente') return 'peligro';
  if (p === 'Alta') return 'alerta';
  return 'neutro';
}

type Nodo = { tarea: Tarea; hijas: Tarea[] };

export default function Tareas({ proyecto, onCambio }: { proyecto: ProyectoDetalle; onCambio: () => void }) {
  const { esAdmin } = useSesion();
  const tareas = useRecurso(
    () => consultar<Tarea[]>('task_manager', 'list', { proyecto_id: proyecto.id }),
    [proyecto.id],
  );
  // El selector de responsable necesita el equipo; es una llamada y solo
  // al abrir esta pestaña.
  const equipo = useRecurso(() => consultar<Trabajador[]>('trabajadores', 'list'));

  const [editando, setEditando] = useState<Partial<Tarea> | null>(null);
  const [masiva, setMasiva] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  /** Arbol de dos niveles, respetando el orden que ya dio el servidor. */
  const arbol = useMemo<Nodo[]>(() => {
    const lista = tareas.datos ?? [];
    const padres = lista.filter((t) => t.tarea_padre_id === null);
    return padres.map((tarea) => ({
      tarea,
      hijas: lista.filter((h) => h.tarea_padre_id === tarea.id),
    }));
  }, [tareas.datos]);

  const resumen = useMemo(() => {
    const total = arbol.length;
    const completadas = arbol.filter((n) => n.tarea.estado === 'Completada').length;
    const subtareas = (tareas.datos ?? []).filter((t) => t.tarea_padre_id !== null).length;
    return { total, completadas, subtareas };
  }, [arbol, tareas.datos]);

  /** Tras cualquier cambio: la lista y el proyecto, cuyo avance se recalcula. */
  function refrescar() {
    tareas.recargar();
    onCambio();
  }

  async function completar(t: Tarea) {
    try {
      await enviar('task_manager', 'completar', { id: t.id, proyecto_id: proyecto.id });
      refrescar();
    } catch (e) {
      // El servidor dice cuantas subtareas faltan; no se reescribe.
      alert(e instanceof Error ? e.message : 'No se pudo completar');
    }
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('task_manager', editando.id ? 'update' : 'create', {
        // Se manda todo siempre: update sobrescribe los campos ausentes.
        id: editando.id,
        proyecto_id: proyecto.id,
        tarea_padre_id: editando.tarea_padre_id ?? null,
        descripcion: editando.descripcion ?? '',
        responsable_id: editando.responsable_id ?? 0,
        fecha_inicio: editando.fecha_inicio ?? '',
        fecha_limite: editando.fecha_limite ?? '',
        duracion_dias: editando.duracion_dias ?? 0,
        prioridad: editando.prioridad ?? 'Normal',
        estado: editando.estado ?? 'Pendiente',
        avance: editando.avance ?? 0,
        orden: editando.orden ?? 0,
      });
      setEditando(null);
      refrescar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(t: Tarea) {
    const hijas = arbol.find((n) => n.tarea.id === t.id)?.hijas.length ?? 0;
    const aviso = hijas > 0
      ? `¿Archivar «${t.descripcion}»? Tiene ${hijas} subtarea(s).`
      : `¿Archivar «${t.descripcion}»?`;
    if (!confirm(aviso)) return;
    try {
      await enviar('task_manager', 'archive', { id: t.id, proyecto_id: proyecto.id });
      refrescar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo archivar');
    }
  }

  /**
   * Carga masiva. El texto se convierte al formato que espera
   * create_bulk: {tareas:[{descripcion, subtareas:[...]}]}.
   *
   * Una linea indentada (espacios, tabulador o guion) es subtarea de la
   * ultima linea sin indentar. Es la forma mas natural de pegar una lista
   * desde un cuaderno o un correo.
   */
  function interpretar(txt: string): { descripcion: string; subtareas: string[] }[] {
    const salida: { descripcion: string; subtareas: string[] }[] = [];
    for (const bruta of txt.split('\n')) {
      if (bruta.trim() === '') continue;
      // Indentada = subtarea de la ultima de primer nivel. La viñeta o el
      // guion del principio se quitan en los dos casos: asi se puede pegar
      // una lista tal como viene de un correo o un cuaderno.
      const esHija = /^\s/.test(bruta);
      const limpia = bruta.trim().replace(/^[-*•]\s*/, '');
      if (limpia === '') continue;
      if (esHija && salida.length > 0) salida[salida.length - 1].subtareas.push(limpia);
      else salida.push({ descripcion: limpia, subtareas: [] });
    }
    return salida;
  }

  const previa = masiva !== null ? interpretar(masiva) : [];

  async function cargarMasiva(e: React.FormEvent) {
    e.preventDefault();
    setErrorForm(null);
    setGuardando(true);
    try {
      const r = await enviar<{ creadas: number; subtareas: number }>(
        'task_manager', 'create_bulk', { proyecto_id: proyecto.id, tareas: previa },
      );
      setMasiva(null);
      refrescar();
      alert(`Se crearon ${r.creadas} tarea(s) y ${r.subtareas} subtarea(s).`);
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo cargar');
    } finally {
      setGuardando(false);
    }
  }

  function filaTarea(t: Tarea, esHija: boolean) {
    const padre = !esHija && (arbol.find((n) => n.tarea.id === t.id)?.hijas.length ?? 0) > 0;
    return (
      <div key={t.id} className={esHija ? 'tarea tarea-hija' : 'tarea'}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={esHija ? 'text-sm' : 'font-medium'}>{t.descripcion}</span>
          <Insignia tono={tonoTarea(t.estado)}>{t.estado}</Insignia>
          {t.prioridad && t.prioridad !== 'Normal' && (
            <Insignia tono={tonoPrioridad(t.prioridad)}>{t.prioridad}</Insignia>
          )}
          {padre && (
            <span className="text-xs text-[var(--color-texto-tenue)]">avance derivado</span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--color-texto-suave)]">
          <span>Responsable: {texto(t.responsable_nombre)}</span>
          <span>Límite: {fecha(t.fecha_limite)}</span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="min-w-28 flex-1"><Barra valor={avanceMostrado(t.estado, t.avance)} /></span>
          {t.estado !== 'Completada' && (
            <button type="button" className="btn btn-plano" onClick={() => void completar(t)}>
              Completar
            </button>
          )}
          <button type="button" className="btn btn-plano" onClick={() => setEditando(t)}>Editar</button>
          {!esHija && (
            <button
              type="button"
              className="btn btn-plano"
              onClick={() => setEditando({ tarea_padre_id: t.id, descripcion: '', estado: 'Pendiente', prioridad: 'Normal', avance: 0 })}
            >
              + Subtarea
            </button>
          )}
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(t)}>
              Archivar
            </button>
          )}
        </div>
      </div>
    );
  }

  if (tareas.error) return <ErrorCarga mensaje={tareas.error} onReintentar={tareas.recargar} />;
  if (tareas.cargando && !tareas.datos) return <Cargando texto="Cargando tareas…" />;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-base">Tareas</h2>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setMasiva('')}>
            Carga masiva
          </button>
          <button
            type="button"
            className="btn btn-primario"
            onClick={() => setEditando({ tarea_padre_id: null, descripcion: '', estado: 'Pendiente', prioridad: 'Normal', avance: 0 })}
          >
            Nueva tarea
          </button>
        </div>
      </div>

      <div className="rejilla-kpis mb-4">
        <Kpi
          etiqueta="Avance del proyecto"
          valor={`${proyecto.avance ?? 0}%`}
          nota="Solo tareas de primer nivel"
        />
        <Kpi etiqueta="Tareas" valor={`${resumen.completadas} / ${resumen.total}`} nota="completadas" />
        <Kpi etiqueta="Subtareas" valor={resumen.subtareas} />
      </div>

      {arbol.length === 0 ? (
        <Vacio texto="Este proyecto todavía no tiene tareas." />
      ) : (
        <div className="flex flex-col gap-2">
          {arbol.map((n) => (
            <div key={n.tarea.id} className="ficha p-3">
              {filaTarea(n.tarea, false)}
              {n.hijas.length > 0 && (
                <div className="mt-2 flex flex-col gap-2">
                  {n.hijas.map((h) => filaTarea(h, true))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* --- Alta y edicion --- */}
      <Modal
        titulo={editando?.id ? 'Editar tarea' : editando?.tarea_padre_id ? 'Nueva subtarea' : 'Nueva tarea'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-tarea" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (() => {
          const tieneHijas = editando.id
            ? (arbol.find((n) => n.tarea.id === editando.id)?.hijas.length ?? 0) > 0
            : false;
          return (
            <form id="form-tarea" onSubmit={guardar} className="rejilla-campos">
              <CampoTexto etiqueta="Descripción" requerido value={editando.descripcion ?? ''}
                onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
              <CampoSelect etiqueta="Responsable" value={String(editando.responsable_id ?? '')} vacio="Sin asignar"
                opciones={(equipo.datos ?? []).map((t) => ({ valor: String(t.id), texto: t.nombre }))}
                onChange={(e) => setEditando({ ...editando, responsable_id: Number(e.target.value) || null })} />
              <CampoTexto etiqueta="Fecha de inicio" type="date" value={editando.fecha_inicio ?? ''}
                onChange={(e) => setEditando({ ...editando, fecha_inicio: e.target.value })} />
              <CampoTexto etiqueta="Fecha límite" type="date" value={editando.fecha_limite ?? ''}
                onChange={(e) => setEditando({ ...editando, fecha_limite: e.target.value })} />
              <CampoTexto etiqueta="Duración (días)" type="number" min={0} step={1} value={editando.duracion_dias ?? ''}
                onChange={(e) => setEditando({ ...editando, duracion_dias: Number(e.target.value) })} />
              <CampoSelect etiqueta="Prioridad" value={editando.prioridad ?? 'Normal'}
                opciones={PRIORIDADES.map((p) => ({ valor: p, texto: p }))}
                onChange={(e) => setEditando({ ...editando, prioridad: e.target.value as Tarea['prioridad'] })} />
              <CampoSelect etiqueta="Estado" value={editando.estado ?? 'Pendiente'} disabled={tieneHijas}
                opciones={ESTADOS.map((s) => ({ valor: s, texto: s }))}
                onChange={(e) => setEditando({ ...editando, estado: e.target.value as Tarea['estado'] })}
                ayuda={tieneHijas ? 'Se deriva de las subtareas' : undefined} />
              <CampoTexto etiqueta="Avance (%)" type="number" min={0} max={100} step={1} disabled={tieneHijas}
                value={editando.avance ?? 0}
                onChange={(e) => setEditando({ ...editando, avance: Number(e.target.value) })}
                ayuda={tieneHijas ? 'Se deriva de las subtareas' : 'Al 100% la tarea se completa sola'} />
              {errorForm && (
                <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                  <span aria-hidden="true">⚠ </span>{errorForm}
                </p>
              )}
            </form>
          );
        })()}
      </Modal>

      {/* --- Carga masiva --- */}
      <Modal
        titulo="Carga masiva de tareas"
        abierto={masiva !== null}
        onCerrar={() => setMasiva(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setMasiva(null)}>Cancelar</button>
            <button type="submit" form="form-masiva" className="btn btn-primario"
              disabled={guardando || previa.length === 0}>
              {guardando ? 'Cargando…' : `Crear ${previa.length} tarea(s)`}
            </button>
          </>
        }
      >
        <form id="form-masiva" onSubmit={cargarMasiva} className="flex flex-col gap-3">
          <CampoArea
            etiqueta="Una tarea por línea"
            value={masiva ?? ''}
            onChange={(e) => setMasiva(e.target.value)}
            rows={10}
            ayuda="Las líneas indentadas son subtareas de la anterior. Máximo 200 tareas de primer nivel."
          />
          <div className="ficha p-3">
            <p className="m-0 mb-2 text-xs font-semibold tracking-wide text-[var(--color-texto-suave)] uppercase">
              Vista previa
            </p>
            {previa.length === 0 ? (
              <p className="m-0 text-sm text-[var(--color-texto-suave)]">
                Escribe o pega las tareas arriba.
              </p>
            ) : (
              <ul className="m-0 list-none p-0 text-sm">
                {previa.map((t, i) => (
                  <li key={i} className="mb-1">
                    {t.descripcion}
                    {t.subtareas.length > 0 && (
                      <ul className="mt-1 mb-0 list-none ps-4 text-[var(--color-texto-suave)]">
                        {t.subtareas.map((s, j) => <li key={j}>· {s}</li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {errorForm && (
            <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
              <span aria-hidden="true">⚠ </span>{errorForm}
            </p>
          )}
        </form>
      </Modal>
    </>
  );
}
