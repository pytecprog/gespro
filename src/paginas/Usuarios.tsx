/**
 * Usuarios (seccion 8.10, solo admin).
 *
 * La clave NO viaja ni se guarda en el cliente: se manda una vez al crear
 * o al cambiarla, y el servidor la cifra con crypt + gen_salt('bf', 10),
 * que produce un hash $2a$ compatible con pgcrypto. El $2y$ de PHP habria
 * hecho fallar el login con la contraseña correcta (seccion 14).
 *
 * En la edicion la clave se deja en blanco para no tocarla: el servidor
 * solo la cambia si llegan 6 caracteres o mas.
 */
import { useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Usuario } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { rut as formatoRut } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';
import { useSesion } from '../auth/contexto';

type UsuarioFila = Usuario & { estado?: string };
type Edicion = { id?: number; rut: string; nombre: string; rol: string; estado: string; clave: string };

export default function Usuarios() {
  const { usuario: yo } = useSesion();
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<UsuarioFila[]>('usuarios', 'list'),
  );
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null); setGuardando(true);
    try {
      const cuerpo: Record<string, unknown> = {
        id: editando.id, rut: editando.rut, nombre: editando.nombre,
        rol: editando.rol, estado: editando.estado,
      };
      // Solo se manda si se escribio: en blanco significa "no la toques".
      if (editando.clave !== '') cuerpo.clave = editando.clave;
      await enviar('usuarios', editando.id ? 'update' : 'create', cuerpo);
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally { setGuardando(false); }
  }

  const columnas: readonly Columna<UsuarioFila>[] = [
    { titulo: 'Nombre', celda: (u) => <span className="font-medium">{u.nombre}</span> },
    { titulo: 'RUT', celda: (u) => <span className="cifra">{formatoRut(u.rut)}</span> },
    {
      titulo: 'Rol',
      celda: (u) => <Insignia tono={u.rol === 'admin' ? 'info' : 'neutro'}>{u.rol}</Insignia>,
    },
    {
      titulo: 'Estado',
      celda: (u) => (
        <Insignia tono={u.estado === 'activo' ? 'exito' : 'neutro'}>{u.estado ?? 'activo'}</Insignia>
      ),
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (u) => (
        <span className="flex flex-wrap items-center gap-2">
          <button
            type="button" className="btn btn-plano"
            onClick={() => setEditando({
              id: u.id, rut: u.rut, nombre: u.nombre,
              rol: u.rol, estado: u.estado ?? 'activo', clave: '',
            })}
          >
            Editar
          </button>
          {yo?.id === u.id && (
            <span className="text-xs text-[var(--color-texto-tenue)]">eres tú</span>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Usuarios">
        <button
          type="button" className="btn btn-primario"
          onClick={() => setEditando({ rut: '', nombre: '', rol: 'operador', estado: 'activo', clave: '' })}
        >
          Nuevo usuario
        </button>
      </Encabezado>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos} clave={(u) => u.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="No hay usuarios."
        />
      </div>

      <p className="mt-3 text-xs text-[var(--color-texto-tenue)]">
        Las claves se cifran en el servidor y nunca se muestran. El límite de
        intentos de acceso es por RUT y se guarda en la base, no en la sesión.
      </p>

      <Modal
        titulo={editando?.id ? `Editar ${editando.nombre}` : 'Nuevo usuario'}
        abierto={editando !== null} onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-usuario" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-usuario" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="Nombre" requerido value={editando.nombre}
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            <CampoTexto etiqueta="RUT" requerido value={editando.rut}
              onChange={(e) => setEditando({ ...editando, rut: e.target.value })}
              ayuda="Es el identificador con el que se entra" />
            <CampoSelect etiqueta="Rol" value={editando.rol}
              opciones={[{ valor: 'operador', texto: 'Operador' }, { valor: 'admin', texto: 'Administrador' }]}
              onChange={(e) => setEditando({ ...editando, rol: e.target.value })}
              ayuda="El rol se verifica en el servidor en cada ruta, no solo aquí" />
            <CampoSelect etiqueta="Estado" value={editando.estado}
              opciones={[{ valor: 'activo', texto: 'Activo' }, { valor: 'inactivo', texto: 'Inactivo' }]}
              onChange={(e) => setEditando({ ...editando, estado: e.target.value })} />
            <CampoTexto
              etiqueta={editando.id ? 'Clave nueva' : 'Clave'}
              type="password" autoComplete="new-password"
              requerido={!editando.id}
              value={editando.clave}
              onChange={(e) => setEditando({ ...editando, clave: e.target.value })}
              ayuda={editando.id
                ? 'Déjala en blanco para no cambiarla. Mínimo 6 caracteres.'
                : 'Mínimo 6 caracteres'}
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
