/**
 * Catalogo de tableros del optimizador. Solo medidas en milimetros, sin
 * precio: la tabla materiales no lo tiene, y el unico sitio con precios
 * reales de insumos es el historico de presupuesto_items (9.9).
 *
 * El borrado es logico via activo = 0/1 y no deleted_at, porque las
 * optimizaciones ya guardadas apuntan al material y no deben verse
 * afectadas (seccion 7).
 */
import { useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Material } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { miles, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';
import { useSesion } from '../auth/contexto';

const NUEVO: Partial<Material> = { nombre: '', largo: 2440, ancho: 1220, activo: 1 };

export default function Materiales() {
  const { esAdmin } = useSesion();
  // listAll y no list: el mantenedor tiene que ver tambien los inactivos.
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Material[]>('materiales', 'listAll'),
  );
  const [editando, setEditando] = useState<Partial<Material> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('materiales', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function borrar(m: Material) {
    if (!confirm(`¿Dar de baja el tablero ${m.nombre}?`)) return;
    try {
      await enviar('materiales', 'delete', { id: m.id });
      recargar();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo dar de baja');
    }
  }

  const columnas: readonly Columna<Material>[] = [
    { titulo: 'Tablero', celda: (m) => <span className="font-medium">{m.nombre}</span> },
    { titulo: 'Largo (mm)', numerica: true, celda: (m) => miles(m.largo) },
    { titulo: 'Ancho (mm)', numerica: true, celda: (m) => miles(m.ancho) },
    {
      titulo: 'Superficie (m²)',
      numerica: true,
      celda: (m) => ((m.largo * m.ancho) / 1_000_000).toFixed(2).replace('.', ','),
    },
    { titulo: 'Descripción', celda: (m) => texto(m.descripcion) },
    {
      titulo: 'Estado',
      celda: (m) => (
        <Insignia tono={m.activo === 1 ? 'exito' : 'neutro'}>
          {m.activo === 1 ? 'Activo' : 'De baja'}
        </Insignia>
      ),
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (m) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando(m)}>Editar</button>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void borrar(m)}>Dar de baja</button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Materiales">
        <button type="button" className="btn btn-primario" onClick={() => setEditando({ ...NUEVO })}>
          Nuevo tablero
        </button>
      </Encabezado>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos} clave={(m) => m.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="Todavía no hay tableros en el catálogo."
        />
      </div>

      <Modal
        titulo={editando?.id ? `Editar ${editando.nombre}` : 'Nuevo tablero'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-material" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-material" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="Nombre" requerido value={editando.nombre ?? ''}
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            <CampoTexto etiqueta="Largo" type="number" min={1} step={1} requerido value={editando.largo ?? ''}
              onChange={(e) => setEditando({ ...editando, largo: Number(e.target.value) })}
              ayuda="Milímetros" />
            <CampoTexto etiqueta="Ancho" type="number" min={1} step={1} requerido value={editando.ancho ?? ''}
              onChange={(e) => setEditando({ ...editando, ancho: Number(e.target.value) })}
              ayuda="Milímetros" />
            <CampoTexto etiqueta="Descripción" value={editando.descripcion ?? ''}
              onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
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
