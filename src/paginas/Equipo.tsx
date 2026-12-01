/**
 * Equipo de trabajo (trabajadores). Mantenedor sin borrado: la tabla no
 * tiene deleted_at y la baja se hace con estado = Inactivo, porque un
 * trabajador con proyectos a cargo no se puede borrar (FK RESTRICT, 7.B).
 */
import { useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Trabajador } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, pesos, rut as formatoRut, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';

const NUEVO: Partial<Trabajador> = { nombre: '', rut: '', estado: 'Activo', seguro_cesantia: 'No' };

export default function Equipo() {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Trabajador[]>('trabajadores', 'list'),
  );
  const [editando, setEditando] = useState<Partial<Trabajador> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('trabajadores', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  const columnas: readonly Columna<Trabajador>[] = [
    { titulo: 'Nombre', celda: (t) => <span className="font-medium">{t.nombre}</span> },
    { titulo: 'RUT', celda: (t) => <span className="cifra">{formatoRut(t.rut)}</span> },
    { titulo: 'Cargo', celda: (t) => texto(t.cargo) },
    { titulo: 'Teléfono', celda: (t) => texto(t.telefono) },
    { titulo: 'Desde', celda: (t) => fecha(t.fecha_inicio) },
    { titulo: 'Sueldo base', numerica: true, celda: (t) => pesos(t.sueldo_base) },
    {
      titulo: 'Estado',
      celda: (t) => (
        <Insignia tono={t.estado === 'Activo' ? 'exito' : 'neutro'}>{texto(t.estado)}</Insignia>
      ),
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (t) => (
        <button type="button" className="btn btn-plano" onClick={() => setEditando(t)}>Editar</button>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Equipo de trabajo">
        <button type="button" className="btn btn-primario" onClick={() => setEditando({ ...NUEVO })}>
          Nuevo trabajador
        </button>
      </Encabezado>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos} clave={(t) => t.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="Todavía no hay trabajadores."
        />
      </div>

      <Modal
        titulo={editando?.id ? `Editar ${editando.nombre}` : 'Nuevo trabajador'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-trabajador" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-trabajador" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="Nombre" requerido value={editando.nombre ?? ''}
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            <CampoTexto etiqueta="RUT" requerido value={editando.rut ?? ''}
              onChange={(e) => setEditando({ ...editando, rut: e.target.value })} />
            <CampoTexto etiqueta="Cargo" value={editando.cargo ?? ''}
              onChange={(e) => setEditando({ ...editando, cargo: e.target.value })} />
            <CampoTexto etiqueta="Teléfono" type="tel" value={editando.telefono ?? ''}
              onChange={(e) => setEditando({ ...editando, telefono: e.target.value })} />
            <CampoTexto etiqueta="Email" type="email" value={editando.email ?? ''}
              onChange={(e) => setEditando({ ...editando, email: e.target.value })} />
            <CampoTexto etiqueta="Fecha de inicio" type="date" value={editando.fecha_inicio ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha_inicio: e.target.value })} />
            <CampoSelect etiqueta="Estado" value={editando.estado ?? ''} vacio="—"
              opciones={[{ valor: 'Activo', texto: 'Activo' }, { valor: 'Inactivo', texto: 'Inactivo' }]}
              onChange={(e) => setEditando({ ...editando, estado: e.target.value as Trabajador['estado'] })} />
            <CampoTexto etiqueta="AFP" value={editando.afp ?? ''}
              onChange={(e) => setEditando({ ...editando, afp: e.target.value })} />
            <CampoTexto etiqueta="Salud" value={editando.salud ?? ''}
              onChange={(e) => setEditando({ ...editando, salud: e.target.value })} />
            <CampoSelect etiqueta="Seguro de cesantía" value={editando.seguro_cesantia ?? 'No'}
              opciones={[{ valor: 'Sí', texto: 'Sí' }, { valor: 'No', texto: 'No' }]}
              onChange={(e) => setEditando({ ...editando, seguro_cesantia: e.target.value as Trabajador['seguro_cesantia'] })} />
            <CampoTexto etiqueta="Sueldo base" type="number" min={0} step={1} value={editando.sueldo_base ?? ''}
              onChange={(e) => setEditando({ ...editando, sueldo_base: Number(e.target.value) })}
              ayuda="Pesos, sin decimales" />
            <CampoTexto etiqueta="Comisiones (%)" type="number" min={0} step="0.01" value={editando.comisiones ?? ''}
              onChange={(e) => setEditando({ ...editando, comisiones: Number(e.target.value) })} />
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
