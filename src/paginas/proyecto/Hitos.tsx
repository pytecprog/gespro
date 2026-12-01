/**
 * Pestaña Hitos (fechas_hitos): plan contra realidad.
 *
 * El hito de tipo 'Inicio' con fecha_real tiene un efecto que conviene
 * conocer: es la fecha de inicio efectiva del proyecto (9.3), y por tanto
 * manda sobre proyectos.fecha_inicio en el contador de productividad.
 *
 * dias_diferencia existe en la tabla y NUNCA se calcula (9.16). Se muestra
 * la diferencia aqui, derivada de las dos fechas, en vez de la columna
 * vacia: es informacion util y no inventa nada en la base.
 */
import { useState } from 'react';
import { enviar } from '../../api/cliente';
import type { Hito, ProyectoDetalle } from '../../api/tipos';
import { fecha, texto } from '../../lib/formato';
import { diasHabiles } from '../../lib/calculos';
import { Tabla, type Columna } from '../../componentes/Tabla';
import { Modal } from '../../componentes/Modal';
import { CampoArea, CampoSelect, CampoTexto } from '../../componentes/Campo';
import { Insignia, type Tono } from '../../componentes/Insignia';
import { useSesion } from '../../auth/contexto';

const TIPOS = ['Inicio', 'Avance', 'Entrega', 'Revisión', 'Cierre', 'Otro'];
const ESTADOS = ['Pendiente', 'Completado', 'Atrasado'];
const IMPACTOS = ['Alto', 'Medio', 'Bajo'];

function tono(estado: string | null): Tono {
  if (estado === 'Completado') return 'exito';
  if (estado === 'Atrasado') return 'peligro';
  return 'neutro';
}

/** Desvio en dias habiles entre lo planificado y lo real. */
function desvio(h: Hito): string {
  if (!h.fecha_plan || !h.fecha_real) return '—';
  if (h.fecha_real === h.fecha_plan) return 'En fecha';
  const atrasado = h.fecha_real > h.fecha_plan;
  const d = atrasado
    ? diasHabiles(h.fecha_plan, h.fecha_real)
    : diasHabiles(h.fecha_real, h.fecha_plan);
  // Los extremos son inclusivos, asi que un dia de diferencia da 2.
  const n = Math.max(0, d - 1);
  return `${atrasado ? '+' : '−'}${n} d hábiles`;
}

export default function Hitos({ proyecto, onCambio }: { proyecto: ProyectoDetalle; onCambio: () => void }) {
  const { esAdmin } = useSesion();
  const [editando, setEditando] = useState<Partial<Hito> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('fechas', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      onCambio();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(h: Hito) {
    if (!confirm('¿Archivar este hito? Queda recuperable desde la Papelera.')) return;
    try {
      await enviar('fechas', 'archive', { id: h.id });
      onCambio();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo archivar');
    }
  }

  const columnas: readonly Columna<Hito>[] = [
    { titulo: 'Tipo', celda: (h) => texto(h.tipo_hito) },
    { titulo: 'Descripción', celda: (h) => texto(h.descripcion) },
    { titulo: 'Planificada', celda: (h) => fecha(h.fecha_plan) },
    { titulo: 'Real', celda: (h) => fecha(h.fecha_real) },
    { titulo: 'Desvío', celda: (h) => desvio(h) },
    { titulo: 'Responsable', celda: (h) => texto(h.responsable) },
    { titulo: 'Impacto', celda: (h) => texto(h.impacto) },
    { titulo: 'Estado', celda: (h) => <Insignia tono={tono(h.estado)}>{texto(h.estado)}</Insignia> },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (h) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando(h)}>Editar</button>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(h)}>Archivar</button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="text-base">Hitos</h2>
        <button
          type="button"
          className="btn btn-primario ml-auto"
          onClick={() => setEditando({ proyecto_id: proyecto.id, tipo_hito: 'Avance', estado: 'Pendiente', impacto: 'Medio' })}
        >
          Nuevo hito
        </button>
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={proyecto.hitos} clave={(h) => h.id}
          textoVacio="Este proyecto no tiene hitos registrados."
        />
      </div>

      <p className="mt-2 text-xs text-[var(--color-texto-tenue)]">
        El hito de tipo «Inicio» con fecha real manda sobre la fecha de inicio
        del proyecto en el cálculo de productividad.
      </p>

      <Modal
        titulo={editando?.id ? 'Editar hito' : 'Nuevo hito'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-hito" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-hito" onSubmit={guardar} className="rejilla-campos">
            <CampoSelect etiqueta="Tipo" value={editando.tipo_hito ?? ''} requerido
              opciones={TIPOS.map((t) => ({ valor: t, texto: t }))}
              onChange={(e) => setEditando({ ...editando, tipo_hito: e.target.value })} />
            <CampoTexto etiqueta="Descripción" value={editando.descripcion ?? ''}
              onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
            <CampoTexto etiqueta="Fecha planificada" type="date" value={editando.fecha_plan ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha_plan: e.target.value })} />
            <CampoTexto etiqueta="Fecha real" type="date" value={editando.fecha_real ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha_real: e.target.value })} />
            <CampoTexto etiqueta="Responsable" value={editando.responsable ?? ''}
              onChange={(e) => setEditando({ ...editando, responsable: e.target.value })} />
            <CampoSelect etiqueta="Impacto" value={editando.impacto ?? ''} vacio="—"
              opciones={IMPACTOS.map((i) => ({ valor: i, texto: i }))}
              onChange={(e) => setEditando({ ...editando, impacto: e.target.value as Hito['impacto'] })} />
            <CampoSelect etiqueta="Estado" value={editando.estado ?? ''} vacio="—"
              opciones={ESTADOS.map((s) => ({ valor: s, texto: s }))}
              onChange={(e) => setEditando({ ...editando, estado: e.target.value as Hito['estado'] })} />
            <CampoArea etiqueta="Observaciones" value={editando.observaciones ?? ''}
              onChange={(e) => setEditando({ ...editando, observaciones: e.target.value })} />
            {errorForm && (
              <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>{errorForm}
              </p>
            )}
          </form>
        )}
      </Modal>
    </>
  );
}
