/**
 * Mantenedor de clientes.
 *
 * Es el patron que comparten los siete mantenedores de la seccion 8.10:
 * lista con busqueda, alta y edicion en modal, borrado logico. Todo con los
 * componentes compartidos, porque que cada mantenedor reimplementara su
 * tabla, su filtro y su modal esta en la lista de lo que no se repite
 * (seccion 17).
 */
import { useMemo, useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Cliente } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { rut as formatoRut, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoArea, CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia, type Tono } from '../componentes/Insignia';
import { useSesion } from '../auth/contexto';

const TIPOS = ['Empresa', 'PYME', 'Persona', 'Público'] as const;
const ESTADOS = ['Activo', 'Inactivo', 'Potencial'] as const;

function tonoEstado(estado: string | null): Tono {
  if (estado === 'Activo') return 'exito';
  if (estado === 'Potencial') return 'info';
  return 'neutro';
}

/** Formulario vacio. El tipo es Partial porque el alta no tiene id. */
const NUEVO: Partial<Cliente> = { nombre: '', tipo: 'Persona', estado: 'Activo' };

export default function Clientes() {
  const { esAdmin } = useSesion();
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Cliente[]>('clientes', 'list'),
  );

  const [busqueda, setBusqueda] = useState('');
  const [editando, setEditando] = useState<Partial<Cliente> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  // El filtrado de este listado si va en el cliente: son decenas de filas y
  // ya estan en memoria. La regla de filtrar en el servidor (seccion 17)
  // apunta a los listados que crecen sin techo, como costos o abonos.
  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q || !datos) return datos ?? [];
    return datos.filter((c) =>
      [c.nombre, c.rut, c.contacto, c.email, c.ciudad]
        .some((v) => v?.toLowerCase().includes(q)),
    );
  }, [datos, busqueda]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('clientes', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(c: Cliente) {
    // Borrado logico: pasa a la Papelera y es recuperable (seccion 7). Se
    // confirma porque desaparece de todas las listas.
    if (!confirm(`¿Archivar a ${c.nombre}? Queda recuperable desde la Papelera.`)) return;
    try {
      await enviar('clientes', 'archive', { id: c.id });
      recargar();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo archivar');
    }
  }

  const columnas: readonly Columna<Cliente>[] = [
    { titulo: 'Nombre', celda: (c) => <span className="font-medium">{c.nombre}</span> },
    { titulo: 'RUT', celda: (c) => <span className="cifra">{formatoRut(c.rut)}</span> },
    { titulo: 'Tipo', celda: (c) => texto(c.tipo) },
    { titulo: 'Contacto', celda: (c) => texto(c.contacto) },
    { titulo: 'Teléfono', celda: (c) => texto(c.telefono) },
    { titulo: 'Ciudad', celda: (c) => texto(c.ciudad) },
    {
      titulo: 'Estado',
      celda: (c) => <Insignia tono={tonoEstado(c.estado)}>{c.estado ?? 'Sin estado'}</Insignia>,
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (c) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando(c)}>
            Editar
          </button>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(c)}>
              Archivar
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Clientes">
        <button type="button" className="btn btn-primario" onClick={() => setEditando({ ...NUEVO })}>
          Nuevo cliente
        </button>
      </Encabezado>

      <div className="mb-3 max-w-sm">
        <CampoTexto
          etiqueta="Buscar"
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Nombre, RUT, contacto, ciudad…"
        />
      </div>

      {datos && (
        <p className="mb-2 text-sm text-[var(--color-texto-suave)]">
          {filtrados.length} de {datos.length} clientes
        </p>
      )}

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas}
          filas={datos ? filtrados : null}
          clave={(c) => c.id}
          cargando={cargando}
          error={error}
          onReintentar={recargar}
          textoVacio={busqueda ? 'Ningún cliente calza con la búsqueda.' : 'Todavía no hay clientes.'}
        />
      </div>

      <Modal
        titulo={editando?.id ? `Editar ${editando.nombre}` : 'Nuevo cliente'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>
              Cancelar
            </button>
            <button type="submit" form="form-cliente" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-cliente" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto
              etiqueta="Nombre" requerido value={editando.nombre ?? ''}
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
            />
            <CampoTexto
              etiqueta="RUT" value={editando.rut ?? ''}
              onChange={(e) => setEditando({ ...editando, rut: e.target.value })}
              ayuda="Identificador único del cliente"
            />
            <CampoSelect
              etiqueta="Tipo" value={editando.tipo ?? ''} vacio="—"
              opciones={TIPOS.map((t) => ({ valor: t, texto: t }))}
              onChange={(e) => setEditando({ ...editando, tipo: e.target.value as Cliente['tipo'] })}
            />
            <CampoSelect
              etiqueta="Estado" value={editando.estado ?? ''} vacio="—"
              opciones={ESTADOS.map((t) => ({ valor: t, texto: t }))}
              onChange={(e) => setEditando({ ...editando, estado: e.target.value as Cliente['estado'] })}
            />
            <CampoTexto
              etiqueta="Contacto" value={editando.contacto ?? ''}
              onChange={(e) => setEditando({ ...editando, contacto: e.target.value })}
            />
            <CampoTexto
              etiqueta="Teléfono" type="tel" value={editando.telefono ?? ''}
              onChange={(e) => setEditando({ ...editando, telefono: e.target.value })}
            />
            <CampoTexto
              etiqueta="Email" type="email" value={editando.email ?? ''}
              onChange={(e) => setEditando({ ...editando, email: e.target.value })}
            />
            <CampoTexto
              etiqueta="Dirección" value={editando.direccion ?? ''}
              onChange={(e) => setEditando({ ...editando, direccion: e.target.value })}
            />
            <CampoTexto
              etiqueta="Ciudad" value={editando.ciudad ?? ''}
              onChange={(e) => setEditando({ ...editando, ciudad: e.target.value })}
            />
            <CampoTexto
              etiqueta="Región" value={editando.region ?? ''}
              onChange={(e) => setEditando({ ...editando, region: e.target.value })}
            />
            <CampoArea
              etiqueta="Notas" value={editando.notas ?? ''}
              onChange={(e) => setEditando({ ...editando, notas: e.target.value })}
            />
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
