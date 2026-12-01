/**
 * Pestaña Adicionales: trabajos extra sobre un proyecto en curso.
 *
 * Unica pestaña con llamada propia: proyectos.get no devuelve adicionales,
 * asi que se piden al abrirla. Es la carga por demanda de la seccion 8.3.
 *
 * Crear, editar o archivar un adicional dispara sincronizar_valor en el
 * servidor, que recalcula valor_proyecto Y proyectos.valor_total (9.10).
 * Por eso onCambio recarga el proyecto entero: el valor del encabezado
 * acaba de cambiar.
 */
import { useState } from 'react';
import { consultar, enviar } from '../../api/cliente';
import type { Adicional } from '../../api/tipos';
import { useRecurso } from '../../lib/useRecurso';
import { fecha, pesos } from '../../lib/formato';
import { hoySantiago } from '../../lib/calculos';
import { Tabla, type Columna } from '../../componentes/Tabla';
import { Modal } from '../../componentes/Modal';
import { CampoTexto } from '../../componentes/Campo';
import { Kpi } from '../../componentes/Kpi';
import { useSesion } from '../../auth/contexto';

export default function Adicionales({ proyectoId, onCambio }: { proyectoId: number; onCambio: () => void }) {
  const { esAdmin } = useSesion();
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Adicional[]>('adicionales', 'list', { proyecto_id: proyectoId }),
    [proyectoId],
  );
  const [editando, setEditando] = useState<Partial<Adicional> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const total = (datos ?? []).reduce((s, a) => s + (a.valor_total ?? 0), 0);

  /** Tras cualquier cambio: la lista y el valor del proyecto. */
  function refrescar() {
    recargar();
    onCambio();
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('adicionales', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      refrescar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(a: Adicional) {
    if (!confirm('¿Archivar este adicional? El valor del proyecto se recalcula.')) return;
    try {
      await enviar('adicionales', 'archive', { id: a.id });
      refrescar();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo archivar');
    }
  }

  const columnas: readonly Columna<Adicional>[] = [
    { titulo: 'Fecha', celda: (a) => fecha(a.fecha) },
    { titulo: 'Descripción', celda: (a) => a.descripcion },
    { titulo: 'Neto', numerica: true, celda: (a) => pesos(a.valor_neto) },
    { titulo: 'IVA', numerica: true, celda: (a) => pesos(a.iva) },
    { titulo: 'Total', numerica: true, celda: (a) => <strong>{pesos(a.valor_total)}</strong> },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (a) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando(a)}>Editar</button>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(a)}>Archivar</button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="text-base">Adicionales</h2>
        <button
          type="button"
          className="btn btn-primario ml-auto"
          onClick={() => setEditando({ proyecto_id: proyectoId, descripcion: '', valor_total: 0, fecha: hoySantiago() })}
        >
          Nuevo adicional
        </button>
      </div>

      <div className="rejilla-kpis mb-4">
        <Kpi
          etiqueta="Total adicionales"
          valor={pesos(total)}
          nota="Se suma al valor base del proyecto"
        />
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos} clave={(a) => a.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="Este proyecto no tiene trabajos adicionales."
        />
      </div>

      <Modal
        titulo={editando?.id ? 'Editar adicional' : 'Nuevo adicional'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-adicional" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-adicional" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="Descripción" requerido value={editando.descripcion ?? ''}
              onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
            <CampoTexto etiqueta="Fecha" type="date" value={editando.fecha ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha: e.target.value })} />
            <CampoTexto etiqueta="Valor total" type="number" min={0} step={1} requerido
              value={editando.valor_total ?? ''}
              onChange={(e) => setEditando({ ...editando, valor_total: Number(e.target.value) })}
              ayuda="Con IVA. Al guardar, el valor del proyecto se recalcula solo." />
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
