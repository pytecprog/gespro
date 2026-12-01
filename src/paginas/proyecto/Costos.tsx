/**
 * Pestaña Costos: gasto real del proyecto.
 *
 * El formulario pide el TOTAL con IVA, que es lo que dice la boleta, y el
 * neto lo deriva el servidor: neto = round(total / 1,19), iva = total − neto
 * (seccion 9.11). Aqui no se calcula nada de eso.
 *
 * Tampoco se manda cuenta_id. Es deliberado: si el payload no lo trae, la
 * funcion conserva el que ya tenia la fila y solo cae al default por
 * categoria si estaba vacia (9.12). Mandarlo pisaria una reclasificacion
 * hecha a mano cada vez que se edita cualquier otro campo.
 */
import { useMemo, useState } from 'react';
import { enviar } from '../../api/cliente';
import type { Costo, ProyectoDetalle } from '../../api/tipos';
import { fecha, pesos, texto } from '../../lib/formato';
import { hoySantiago } from '../../lib/calculos';
import { Tabla, type Columna } from '../../componentes/Tabla';
import { Modal } from '../../componentes/Modal';
import { CampoSelect, CampoTexto } from '../../componentes/Campo';
import { Insignia } from '../../componentes/Insignia';
import { Kpi } from '../../componentes/Kpi';
import { useSesion } from '../../auth/contexto';

/** Las tres categorias con cuenta propia en 9.12; el resto cae en 5.1.04. */
const CATEGORIAS = ['Materiales', 'Mano de Obra', 'Subcontratos', 'Otros'];

export default function Costos({ proyecto, onCambio }: { proyecto: ProyectoDetalle; onCambio: () => void }) {
  const { esAdmin } = useSesion();
  const [editando, setEditando] = useState<Partial<Costo> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const totales = useMemo(() => {
    const total = proyecto.costos.reduce((s, c) => s + (c.monto_total ?? 0), 0);
    const pagado = proyecto.costos
      .filter((c) => c.pagado === 'Sí')
      .reduce((s, c) => s + (c.monto_total ?? 0), 0);
    return { total, pagado, porPagar: total - pagado };
  }, [proyecto.costos]);

  function nuevo(): Partial<Costo> {
    return {
      proyecto_id: proyecto.id, categoria: 'Materiales', fecha: hoySantiago(),
      pagado: 'No', factura: 'No', monto_total: 0,
    };
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('costos', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      onCambio();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(c: Costo) {
    if (!confirm('¿Archivar este costo? Queda recuperable desde la Papelera.')) return;
    try {
      await enviar('costos', 'archive', { id: c.id });
      onCambio();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo archivar');
    }
  }

  const columnas: readonly Columna<Costo>[] = [
    { titulo: 'Fecha', celda: (c) => fecha(c.fecha) },
    { titulo: 'Categoría', celda: (c) => texto(c.categoria) },
    { titulo: 'Descripción', celda: (c) => texto(c.descripcion) },
    { titulo: 'Proveedor', celda: (c) => texto(c.proveedor) },
    { titulo: 'Neto', numerica: true, celda: (c) => pesos(c.monto_neto) },
    { titulo: 'IVA', numerica: true, celda: (c) => pesos(c.iva) },
    { titulo: 'Total', numerica: true, celda: (c) => <strong>{pesos(c.monto_total)}</strong> },
    {
      titulo: 'Pagado',
      celda: (c) => (
        <Insignia tono={c.pagado === 'Sí' ? 'exito' : 'alerta'}>
          {/* Muchos costos migrados estan pagados pero sin fecha_pago;
              "Sí · —" no aporta nada y ensucia la ficha en telefono. */}
          {c.pagado === 'Sí' ? (c.fecha_pago ? `Sí · ${fecha(c.fecha_pago)}` : 'Sí') : 'No'}
        </Insignia>
      ),
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (c) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando(c)}>Editar</button>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(c)}>Archivar</button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="text-base">Costos</h2>
        <button type="button" className="btn btn-primario ml-auto" onClick={() => setEditando(nuevo())}>
          Nuevo costo
        </button>
      </div>

      <div className="rejilla-kpis mb-4">
        <Kpi etiqueta="Total" valor={pesos(totales.total)} nota={`${proyecto.costos.length} registros`} />
        <Kpi etiqueta="Pagado" valor={pesos(totales.pagado)} />
        <Kpi
          etiqueta="Por pagar"
          valor={pesos(totales.porPagar)}
          tono={totales.porPagar > 0 ? 'alerta' : 'exito'}
          estado={totales.porPagar > 0 ? 'Pendiente' : 'Al día'}
        />
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={proyecto.costos} clave={(c) => c.id}
          textoVacio="Este proyecto todavía no tiene costos registrados."
        />
      </div>

      <Modal
        titulo={editando?.id ? 'Editar costo' : 'Nuevo costo'}
        abierto={editando !== null}
        onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-costo" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-costo" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="Fecha" type="date" requerido value={editando.fecha ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha: e.target.value })} />
            <CampoSelect etiqueta="Categoría" value={editando.categoria ?? ''} requerido
              opciones={CATEGORIAS.map((c) => ({ valor: c, texto: c }))}
              onChange={(e) => setEditando({ ...editando, categoria: e.target.value })}
              ayuda="Decide la cuenta contable si no hay una asignada" />
            <CampoTexto etiqueta="Descripción" value={editando.descripcion ?? ''}
              onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
            <CampoTexto etiqueta="Proveedor" value={editando.proveedor ?? ''}
              onChange={(e) => setEditando({ ...editando, proveedor: e.target.value })} />
            <CampoTexto etiqueta="RUT proveedor" value={editando.rut_proveedor ?? ''}
              onChange={(e) => setEditando({ ...editando, rut_proveedor: e.target.value })} />
            <CampoTexto etiqueta="Monto total" type="number" min={0} step={1} requerido
              value={editando.monto_total ?? ''}
              onChange={(e) => setEditando({ ...editando, monto_total: Number(e.target.value) })}
              ayuda="Con IVA, como viene en la boleta. El neto lo calcula el servidor." />
            <CampoSelect etiqueta="¿Tiene factura?" value={editando.factura ?? 'No'}
              opciones={[{ valor: 'Sí', texto: 'Sí' }, { valor: 'No', texto: 'No' }]}
              onChange={(e) => setEditando({ ...editando, factura: e.target.value as Costo['factura'] })} />
            <CampoTexto etiqueta="N.º de factura" value={editando.num_factura ?? ''}
              onChange={(e) => setEditando({ ...editando, num_factura: e.target.value })} />
            <CampoSelect etiqueta="¿Pagado?" value={editando.pagado ?? 'No'}
              opciones={[{ valor: 'Sí', texto: 'Sí' }, { valor: 'No', texto: 'No' }]}
              onChange={(e) => setEditando({ ...editando, pagado: e.target.value as Costo['pagado'] })} />
            <CampoTexto etiqueta="Fecha de pago" type="date" value={editando.fecha_pago ?? ''}
              onChange={(e) => setEditando({ ...editando, fecha_pago: e.target.value })} />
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
