/**
 * Pestaña Abonos: cobros al cliente.
 *
 * UN monto y UNA fecha a proposito. El esquema tiene columnas para cobro
 * programado contra recibido (monto_esperado / monto_recibido / diferencia,
 * fecha_venc / fecha_recep) pero el sistema las colapsa: escribe el mismo
 * valor en las dos y deja diferencia en 0 (seccion 9.13).
 *
 * Es decir, un abono es un cobro YA EFECTUADO, no una cuota por cobrar. La
 * interfaz no debe prometer un calendario de cobros que no existe, asi que
 * no se muestran las columnas de planificacion. Implementarlas de verdad es
 * funcionalidad nueva y una decision del usuario.
 */
import { useMemo, useState } from 'react';
import { enviar } from '../../api/cliente';
import type { Abono, ProyectoDetalle } from '../../api/tipos';
import { fecha, pesos, texto } from '../../lib/formato';
import { hoySantiago } from '../../lib/calculos';
import { Tabla, type Columna } from '../../componentes/Tabla';
import { Modal } from '../../componentes/Modal';
import { CampoArea, CampoSelect, CampoTexto } from '../../componentes/Campo';
import { Insignia } from '../../componentes/Insignia';
import { Kpi } from '../../componentes/Kpi';
import { useSesion } from '../../auth/contexto';

const FORMAS = ['Transferencia', 'Efectivo', 'Cheque', 'Tarjeta', 'Otro'];

export default function Abonos({ proyecto, onCambio }: { proyecto: ProyectoDetalle; onCambio: () => void }) {
  const { esAdmin } = useSesion();
  const [editando, setEditando] = useState<Partial<Abono> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const cobrado = useMemo(
    () => proyecto.abonos.reduce((s, a) => s + (a.monto_recibido ?? 0), 0),
    [proyecto.abonos],
  );

  function nuevo(): Partial<Abono> {
    const siguiente = Math.max(0, ...proyecto.abonos.map((a) => a.num_cuota ?? 0)) + 1;
    return {
      proyecto_id: proyecto.id, num_cuota: siguiente, tipo: 'Abono',
      // Un solo nombre para cada cosa: el endpoint acepta el monto con tres
      // nombres distintos y la fecha con otros tres, herencia de que cada
      // pantalla del sistema viejo los mandaba a su manera (9.13).
      monto_recibido: 0, fecha_recep: hoySantiago(),
      estado: 'Pagado', forma_pago: 'Transferencia',
    };
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('abonos', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      onCambio();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(a: Abono) {
    if (!confirm('¿Archivar este abono? Queda recuperable desde la Papelera.')) return;
    try {
      await enviar('abonos', 'archive', { id: a.id });
      onCambio();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo archivar');
    }
  }

  const columnas: readonly Columna<Abono>[] = [
    { titulo: 'N.º', numerica: true, celda: (a) => texto(a.num_cuota) },
    { titulo: 'Fecha', celda: (a) => fecha(a.fecha_recep) },
    { titulo: 'Concepto', celda: (a) => a.concepto ?? texto(a.tipo) },
    { titulo: 'Forma de pago', celda: (a) => texto(a.forma_pago) },
    { titulo: 'Documento', celda: (a) => texto(a.num_documento) },
    { titulo: 'Monto', numerica: true, celda: (a) => <strong>{pesos(a.monto_recibido)}</strong> },
    {
      titulo: 'Estado',
      celda: (a) => (
        <Insignia tono={a.estado === 'Pagado' ? 'exito' : a.estado === 'Anulado' ? 'peligro' : 'alerta'}>
          {texto(a.estado)}
        </Insignia>
      ),
    },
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
        <h2 className="text-base">Abonos</h2>
        <button type="button" className="btn btn-primario ml-auto" onClick={() => setEditando(nuevo())}>
          Nuevo abono
        </button>
      </div>

      <div className="rejilla-kpis mb-4">
        <Kpi etiqueta="Cobrado" valor={pesos(cobrado)} nota={`${proyecto.abonos.length} abonos`} />
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={proyecto.abonos} clave={(a) => a.id}
          textoVacio="Este proyecto todavía no tiene cobros registrados."
        />
      </div>

      <p className="mt-2 text-xs text-[var(--color-texto-tenue)]">
        Un abono es un cobro ya efectuado. El sistema no lleva calendario de
        cuotas por cobrar.
      </p>

      <Modal
        titulo={editando?.id ? 'Editar abono' : 'Nuevo abono'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-abono" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-abono" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="N.º de cuota" type="number" min={1} step={1} value={editando.num_cuota ?? ''}
              onChange={(e) => setEditando({ ...editando, num_cuota: Number(e.target.value) })} />
            <CampoTexto etiqueta="Fecha" type="date" requerido value={editando.fecha_recep ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha_recep: e.target.value })} />
            <CampoTexto etiqueta="Monto" type="number" min={0} step={1} requerido value={editando.monto_recibido ?? ''}
              onChange={(e) => setEditando({ ...editando, monto_recibido: Number(e.target.value) })}
              ayuda="Pesos, sin decimales" />
            <CampoTexto etiqueta="Concepto" value={editando.concepto ?? ''}
              onChange={(e) => setEditando({ ...editando, concepto: e.target.value })} />
            <CampoSelect etiqueta="Forma de pago" value={editando.forma_pago ?? ''} vacio="—"
              opciones={FORMAS.map((f) => ({ valor: f, texto: f }))}
              onChange={(e) => setEditando({ ...editando, forma_pago: e.target.value })} />
            <CampoTexto etiqueta="N.º de documento" value={editando.num_documento ?? ''}
              onChange={(e) => setEditando({ ...editando, num_documento: e.target.value })} />
            <CampoSelect etiqueta="Estado" value={editando.estado ?? 'Pagado'}
              opciones={['Pagado', 'Pendiente', 'Anulado'].map((v) => ({ valor: v, texto: v }))}
              onChange={(e) => setEditando({ ...editando, estado: e.target.value as Abono['estado'] })} />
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
