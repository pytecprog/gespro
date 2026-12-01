/**
 * Productos estandar (seccion 8.10, solo admin): el catalogo que alimenta
 * los bloques del editor de presupuestos.
 *
 * Cada producto lleva su BOM —la lista de insumos con cantidad unitaria y
 * valor— y se guarda junto con el producto en una sola llamada:
 * guardar_plantilla_items reemplaza los items cuando llega el array.
 *
 * Editar una plantilla NO altera los presupuestos ya emitidos: al insertar
 * un bloque se guarda nombre_producto como snapshot y las lineas copian su
 * cantidad_unitaria (seccion 7). Por eso aqui se puede corregir un precio
 * sin miedo a mover cifras ya entregadas a un cliente.
 */
import { useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Plantilla, PlantillaDetalle, PlantillaItem } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { pesos, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';
import { Cargando } from '../componentes/Estados';

type ItemEd = { clave: string; descripcion: string; cantidad_unitaria: number; unidad: string; valor_unitario: number };
type Edicion = {
  id?: number; nombre: string; marca: string; modelo: string;
  generacion: string; categoria: string; activo: number; items: ItemEd[];
};

let contador = 0;
const itemVacio = (): ItemEd => ({
  clave: `i${++contador}`, descripcion: '', cantidad_unitaria: 1, unidad: '', valor_unitario: 0,
});

export default function Plantillas() {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Plantilla[]>('plantillas', 'listAll'),
  );
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  function nueva(): Edicion {
    return { nombre: '', marca: '', modelo: '', generacion: '', categoria: '', activo: 1, items: [itemVacio()] };
  }

  async function abrir(p: Plantilla) {
    setCargandoDetalle(true);
    setEditando({ ...nueva(), id: p.id, nombre: p.nombre });
    try {
      const d = await consultar<PlantillaDetalle>('plantillas', 'get', { id: p.id });
      setEditando({
        id: d.id, nombre: d.nombre, marca: d.marca ?? '', modelo: d.modelo ?? '',
        generacion: d.generacion ?? '', categoria: d.categoria ?? '', activo: d.activo ?? 1,
        items: (d.items ?? []).map((i: PlantillaItem) => ({
          clave: `i${++contador}`,
          descripcion: i.descripcion,
          cantidad_unitaria: Number(i.cantidad_unitaria ?? 1),
          unidad: i.unidad ?? '',
          valor_unitario: Number(i.valor_unitario ?? 0),
        })),
      });
    } catch (e) {
      setErrorForm(e instanceof Error ? e.message : 'No se pudo cargar');
    } finally {
      setCargandoDetalle(false);
    }
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null); setGuardando(true);
    try {
      await enviar('plantillas', editando.id ? 'update' : 'create', {
        id: editando.id,
        nombre: editando.nombre, marca: editando.marca, modelo: editando.modelo,
        generacion: editando.generacion, categoria: editando.categoria,
        activo: editando.activo,
        items: editando.items
          .filter((i) => i.descripcion.trim() !== '')
          .map((i, orden) => ({
            descripcion: i.descripcion, cantidad_unitaria: i.cantidad_unitaria,
            unidad: i.unidad, valor_unitario: i.valor_unitario, orden,
          })),
      });
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally { setGuardando(false); }
  }

  async function borrar(p: Plantilla) {
    if (!confirm(`¿Dar de baja «${p.nombre}»? Los presupuestos ya emitidos no cambian.`)) return;
    try { await enviar('plantillas', 'delete', { id: p.id }); recargar(); }
    catch (e) { alert(e instanceof Error ? e.message : 'No se pudo dar de baja'); }
  }

  const costo = (editando?.items ?? [])
    .reduce((s, i) => s + i.cantidad_unitaria * i.valor_unitario, 0);

  const columnas: readonly Columna<Plantilla>[] = [
    { titulo: 'Producto', celda: (p) => <span className="font-medium">{p.nombre}</span> },
    { titulo: 'Marca', celda: (p) => texto(p.marca) },
    { titulo: 'Modelo', celda: (p) => texto(p.modelo) },
    { titulo: 'Categoría', celda: (p) => texto(p.categoria) },
    { titulo: 'Insumos', numerica: true, celda: (p) => p.num_items ?? '—' },
    {
      titulo: 'Estado',
      celda: (p) => (
        <Insignia tono={p.activo === 1 ? 'exito' : 'neutro'}>
          {p.activo === 1 ? 'Activo' : 'De baja'}
        </Insignia>
      ),
    },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (p) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => void abrir(p)}>Editar</button>
          {p.activo === 1 && (
            <button type="button" className="btn btn-peligro" onClick={() => void borrar(p)}>
              Dar de baja
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Productos estándar">
        <button type="button" className="btn btn-primario" onClick={() => setEditando(nueva())}>
          Nuevo producto
        </button>
      </Encabezado>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos} clave={(p) => p.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="El catálogo está vacío."
        />
      </div>

      <p className="mt-3 text-xs text-[var(--color-texto-tenue)]">
        Editar un producto no altera los presupuestos ya emitidos: cada bloque
        guarda el nombre y las cantidades como copia en el momento de crearlo.
      </p>

      <Modal
        titulo={editando?.id ? `Editar ${editando.nombre}` : 'Nuevo producto estándar'}
        abierto={editando !== null} onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-plantilla" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {cargandoDetalle ? <Cargando texto="Cargando insumos…" /> : editando && (
          <form id="form-plantilla" onSubmit={guardar} className="flex flex-col gap-4">
            <div className="rejilla-campos">
              <CampoTexto etiqueta="Nombre" requerido value={editando.nombre}
                onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
              <CampoTexto etiqueta="Categoría" value={editando.categoria}
                onChange={(e) => setEditando({ ...editando, categoria: e.target.value })} />
              <CampoTexto etiqueta="Marca" value={editando.marca}
                onChange={(e) => setEditando({ ...editando, marca: e.target.value })} />
              <CampoTexto etiqueta="Modelo" value={editando.modelo}
                onChange={(e) => setEditando({ ...editando, modelo: e.target.value })} />
              <CampoTexto etiqueta="Generación" value={editando.generacion}
                onChange={(e) => setEditando({ ...editando, generacion: e.target.value })} />
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">Insumos</h3>
                <span className="cifra text-sm text-[var(--color-texto-suave)]">
                  Costo unitario: {pesos(Math.round(costo))}
                </span>
                <button
                  type="button" className="btn btn-plano ml-auto"
                  onClick={() => setEditando({ ...editando, items: [...editando.items, itemVacio()] })}
                >
                  + Insumo
                </button>
              </div>

              {editando.items.map((i) => (
                <div key={i.clave} className="linea-ppto">
                  <CampoTexto etiqueta="Descripción" value={i.descripcion}
                    onChange={(e) => setEditando({ ...editando, items: editando.items.map((x) =>
                      x.clave === i.clave ? { ...x, descripcion: e.target.value } : x) })} />
                  <CampoTexto etiqueta="Cantidad" type="number" min={0} step="0.01" value={i.cantidad_unitaria}
                    onChange={(e) => setEditando({ ...editando, items: editando.items.map((x) =>
                      x.clave === i.clave ? { ...x, cantidad_unitaria: Number(e.target.value) } : x) })}
                    ayuda="Por unidad de producto" />
                  <CampoTexto etiqueta="Unidad" value={i.unidad}
                    onChange={(e) => setEditando({ ...editando, items: editando.items.map((x) =>
                      x.clave === i.clave ? { ...x, unidad: e.target.value } : x) })} />
                  <CampoTexto etiqueta="Valor unitario" type="number" min={0} step={1} value={i.valor_unitario}
                    onChange={(e) => setEditando({ ...editando, items: editando.items.map((x) =>
                      x.clave === i.clave ? { ...x, valor_unitario: Number(e.target.value) } : x) })} />
                  <button
                    type="button" className="btn btn-peligro self-end"
                    onClick={() => setEditando({ ...editando, items: editando.items.filter((x) => x.clave !== i.clave) })}
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </div>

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
