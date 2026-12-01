/**
 * Plan de cuentas (seccion 8.10, solo admin).
 *
 * El codigo tiene la forma C.G.NN (clase.grupo.numero) y el campo grupo lo
 * deriva el servidor con split_part(codigo, '.', 2): no se manda.
 *
 * api_cuentas_update es PARCIAL de verdad —solo toca lo que llega— y solo
 * admite nombre y activo. El codigo y la clase no se pueden cambiar, que es
 * la forma practica de la regla E-23: los niveles 1 y 2 son inmutables.
 * Por eso el formulario de edicion los muestra desactivados en vez de
 * dejar intentarlo y fallar.
 */
import { useMemo, useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Cuenta } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';

const CLASES = [
  { valor: '1', texto: '1 · Activo' },
  { valor: '2', texto: '2 · Pasivo' },
  { valor: '3', texto: '3 · Patrimonio' },
  { valor: '4', texto: '4 · Ingresos' },
  { valor: '5', texto: '5 · Gastos' },
];

type Edicion = Partial<Cuenta> & { esNueva?: boolean };

export default function Cuentas() {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Cuenta[]>('cuentas', 'list'),
  );
  const [busqueda, setBusqueda] = useState('');
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return datos ?? [];
    return (datos ?? []).filter((c) =>
      [c.codigo, c.nombre, c.clase].some((v) => String(v ?? '').toLowerCase().includes(q)));
  }, [datos, busqueda]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null); setGuardando(true);
    try {
      if (editando.esNueva) {
        await enviar('cuentas', 'create', {
          codigo: editando.codigo, nombre: editando.nombre,
          clase: editando.clase, activo: editando.activo ?? 1,
        });
      } else {
        // Solo lo que el servidor admite: mandar mas daria igual, pero el
        // payload declara la intencion real.
        await enviar('cuentas', 'update', {
          id: editando.id, nombre: editando.nombre, activo: editando.activo ?? 1,
        });
      }
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally { setGuardando(false); }
  }

  async function archivar(c: Cuenta) {
    if (!confirm(`¿Desactivar la cuenta ${c.codigo} ${c.nombre}?`)) return;
    try { await enviar('cuentas', 'archive', { id: c.id }); recargar(); }
    catch (e) { alert(e instanceof Error ? e.message : 'No se pudo desactivar'); }
  }

  const columnas: readonly Columna<Cuenta>[] = [
    { titulo: 'Código', celda: (c) => <span className="cifra font-medium">{c.codigo}</span> },
    { titulo: 'Nombre', celda: (c) => c.nombre },
    { titulo: 'Clase', celda: (c) => texto(c.clase) },
    { titulo: 'Grupo', celda: (c) => texto(c.grupo) },
    { titulo: 'KPI', celda: (c) => texto(c.clasif_kpi) },
    { titulo: 'Liquidez', celda: (c) => texto(c.liquidez) },
    {
      titulo: 'Estado',
      celda: (c) => (
        <Insignia tono={c.activo === 1 ? 'exito' : 'neutro'}>
          {c.activo === 1 ? 'Activa' : 'Inactiva'}
        </Insignia>
      ),
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (c) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando({ ...c })}>
            Editar
          </button>
          {c.activo === 1 && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(c)}>
              Desactivar
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Cuentas contables">
        <button
          type="button" className="btn btn-primario"
          onClick={() => setEditando({ esNueva: true, codigo: '', nombre: '', clase: '5', activo: 1 })}
        >
          Nueva cuenta
        </button>
      </Encabezado>

      <div className="mb-3 max-w-sm">
        <CampoTexto etiqueta="Buscar" type="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)} placeholder="Código o nombre…" />
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos ? filtradas : null} clave={(c) => c.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="No hay cuentas que calcen."
        />
      </div>

      <Modal
        titulo={editando?.esNueva ? 'Nueva cuenta' : `Editar ${editando?.codigo ?? ''}`}
        abierto={editando !== null} onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-cuenta" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-cuenta" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto
              etiqueta="Código" requerido value={editando.codigo ?? ''}
              disabled={!editando.esNueva}
              onChange={(e) => setEditando({ ...editando, codigo: e.target.value })}
              ayuda={editando.esNueva ? 'Forma C.G.NN, por ejemplo 5.1.05' : 'El código no se puede cambiar'}
            />
            <CampoSelect
              etiqueta="Clase" value={String(editando.clase ?? '5')} opciones={CLASES}
              disabled={!editando.esNueva}
              onChange={(e) => setEditando({ ...editando, clase: e.target.value })}
              ayuda={editando.esNueva ? undefined : 'La clase no se puede cambiar'}
            />
            <CampoTexto etiqueta="Nombre" requerido value={editando.nombre ?? ''}
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            <CampoSelect
              etiqueta="Estado" value={String(editando.activo ?? 1)}
              opciones={[{ valor: '1', texto: 'Activa' }, { valor: '0', texto: 'Inactiva' }]}
              onChange={(e) => setEditando({ ...editando, activo: Number(e.target.value) as 0 | 1 })}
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
