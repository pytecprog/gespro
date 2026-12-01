/**
 * Editor de presupuestos (seccion 8.4). La pantalla mas compleja.
 *
 * GUARDADO ATOMICO (9.7). El servidor recibe un solo payload y hace, en
 * una transaccion: inserta los bloques devolviendo el mapa
 * {ref -> id_real}, inserta las lineas resolviendo su bloque_ref contra ese
 * mapa, y recalcula el subtotal de cada bloque desde las lineas
 * efectivamente guardadas, no desde lo que mando el cliente.
 *
 * Aqui se manda SIEMPRE un ref explicito por bloque ("b0", "b1"...). El
 * servidor acepta tambien la posicion como ref implicito, pero esa via es
 * fragil: un bloque con nombre vacio se descarta y aun asi consume indice.
 * Con ref explicito el emparejamiento no depende del orden.
 *
 * DOS TRAMPAS de api_presupuestos_update, comprobadas leyendo la funcion:
 *
 *  1. Es una sobrescritura completa de la cabecera. Un campo ausente deja
 *     la columna en su valor por defecto. El payload lleva todo siempre.
 *  2. Solo reemplaza lineas y bloques SI llega al menos uno. Vaciar el
 *     presupuesto y guardar no borra lo anterior: se queda como estaba. Por
 *     eso guardar sin lineas avisa en vez de aparentar que funciono.
 *
 * El costo real vive en precio_compra, no en precio_unit, que esta en 0 en
 * todas las filas reales de la base (seccion 7 y 9.14).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { consultar, enviar } from '../api/cliente';
import type {
  Cliente, Plantilla, PlantillaDetalle, PresupuestoDetalle,
} from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { pesos, porcentaje } from '../lib/formato';
import { hoySantiago, totalesPresupuesto } from '../lib/calculos';
import { Encabezado } from '../componentes/Armazon';
import { Cargando, ErrorCarga } from '../componentes/Estados';
import { Modal } from '../componentes/Modal';
import { CampoArea, CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';
import { Kpi } from '../componentes/Kpi';
import { useSesion } from '../auth/contexto';

type Linea = {
  clave: string;
  descripcion: string;
  cantidad: number;
  precio_compra: number;
  /** Snapshot de la plantilla; NULL en una linea escrita a mano. */
  cantidad_unitaria: number | null;
  /** 1 = el usuario la edito respecto de la plantilla de origen. */
  modificado: 0 | 1;
  cuenta_id: number | null;
};

type Bloque = {
  ref: string;
  plantilla_id: number | null;
  nombre_producto: string;
  cantidad: number;
  lineas: Linea[];
};

let contador = 0;
const nuevaClave = () => `k${++contador}`;

function lineaVacia(): Linea {
  return {
    clave: nuevaClave(), descripcion: '', cantidad: 1, precio_compra: 0,
    cantidad_unitaria: null, modificado: 0, cuenta_id: null,
  };
}

const ESTADOS = ['Borrador', 'Enviado', 'Aprobado', 'Rechazado'] as const;
const AJUSTES = [{ valor: 'porcentaje', texto: '%' }, { valor: 'monto', texto: '$' }];

export default function PresupuestoEditor() {
  const { id } = useParams<{ id: string }>();
  const esNuevo = id === 'nuevo';
  const navegar = useNavigate();
  const { esAdmin } = useSesion();

  const clientes = useRecurso(() => consultar<Cliente[]>('clientes', 'list'));
  const plantillas = useRecurso(() => consultar<Plantilla[]>('plantillas', 'list'));

  const cargarPpto = useCallback(
    () => (esNuevo
      ? Promise.resolve(null)
      : consultar<PresupuestoDetalle>('presupuestos', 'get', { id: id ?? '' })),
    [id, esNuevo],
  );
  const ppto = useRecurso(cargarPpto, [id]);

  // --- Estado del editor ---
  const [titulo, setTitulo] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [fecha, setFecha] = useState(hoySantiago());
  const [validez, setValidez] = useState('');
  const [estado, setEstado] = useState<string>('Borrador');
  const [detalle, setDetalle] = useState('');
  const [notas, setNotas] = useState('');
  const [utilidadTipo, setUtilidadTipo] = useState('porcentaje');
  const [utilidadValor, setUtilidadValor] = useState(0);
  const [descuentoTipo, setDescuentoTipo] = useState('monto');
  const [descuentoValor, setDescuentoValor] = useState(0);
  const [bloques, setBloques] = useState<Bloque[]>([]);
  const [sueltas, setSueltas] = useState<Linea[]>([]);
  const [bloqueado, setBloqueado] = useState(false);

  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [eligiendo, setEligiendo] = useState(false);

  /**
   * Vuelca el presupuesto en el estado del editor, o lo deja en blanco al
   * entrar en "nuevo".
   *
   * El reset no es decorativo: la ruta /presupuestos/nuevo y
   * /presupuestos/:id son el MISMO componente, asi que al pasar de uno
   * existente a uno nuevo React reutiliza la instancia. Sin limpiar aqui,
   * el formulario aparecia relleno con el presupuesto anterior y guardarlo
   * habria creado un duplicado. Visto en pantalla, no deducido.
   */
  useEffect(() => {
    if (esNuevo) {
      setTitulo(''); setClienteId(''); setFecha(hoySantiago()); setValidez('');
      setEstado('Borrador'); setDetalle(''); setNotas('');
      setUtilidadTipo('porcentaje'); setUtilidadValor(0);
      setDescuentoTipo('monto'); setDescuentoValor(0);
      setBloques([]); setSueltas([]); setBloqueado(false); setAviso(null);
      return;
    }
    const p = ppto.datos;
    if (!p) return;
    setTitulo(p.titulo ?? '');
    setClienteId(p.cliente_id ? String(p.cliente_id) : '');
    setFecha(p.fecha?.slice(0, 10) ?? hoySantiago());
    setValidez(p.fecha_validez?.slice(0, 10) ?? '');
    setEstado(p.estado ?? 'Borrador');
    setDetalle(p.detalle_cliente ?? '');
    setNotas(p.notas ?? '');
    setUtilidadTipo(p.utilidad_tipo ?? 'porcentaje');
    setUtilidadValor(Number(p.utilidad_valor ?? 0));
    setDescuentoTipo(p.descuento_tipo ?? 'monto');
    setDescuentoValor(Number(p.descuento_valor ?? 0));
    setBloqueado(p.bloqueado === 1);

    const aLinea = (i: PresupuestoDetalle['items'][number]): Linea => ({
      clave: nuevaClave(),
      descripcion: i.descripcion ?? '',
      cantidad: Number(i.cantidad ?? 1),
      precio_compra: Number(i.precio_compra ?? 0),
      cantidad_unitaria: i.cantidad_unitaria === null ? null : Number(i.cantidad_unitaria),
      modificado: i.modificado === 1 ? 1 : 0,
      cuenta_id: i.cuenta_id,
    });

    setBloques(p.productos.map((pr, i) => ({
      ref: `b${i}`,
      plantilla_id: pr.plantilla_id,
      nombre_producto: pr.nombre_producto,
      cantidad: Number(pr.cantidad ?? 1),
      lineas: p.items.filter((it) => it.presupuesto_producto_id === pr.id).map(aLinea),
    })));
    // Sin bloque = linea suelta del presupuesto (9.14).
    setSueltas(p.items.filter((it) => it.presupuesto_producto_id === null).map(aLinea));
  }, [ppto.datos, esNuevo, id]);

  // --- Totales ---
  const todasLasLineas = useMemo(
    () => [...bloques.flatMap((b) => b.lineas), ...sueltas],
    [bloques, sueltas],
  );
  const costo = useMemo(
    () => todasLasLineas.reduce((s, l) => s + l.cantidad * l.precio_compra, 0),
    [todasLasLineas],
  );
  const totales = useMemo(
    () => totalesPresupuesto(
      costo,
      utilidadTipo as 'porcentaje' | 'monto', utilidadValor,
      descuentoTipo as 'porcentaje' | 'monto', descuentoValor,
    ),
    [costo, utilidadTipo, utilidadValor, descuentoTipo, descuentoValor],
  );

  // --- Manipulacion de bloques y lineas ---
  function actualizarLinea(bloqueRef: string | null, clave: string, cambio: Partial<Linea>) {
    const aplicar = (ls: Linea[]) => ls.map((l) =>
      l.clave === clave ? { ...l, ...cambio, modificado: 1 as const } : l);
    if (bloqueRef === null) setSueltas(aplicar);
    else setBloques((bs) => bs.map((b) => (b.ref === bloqueRef ? { ...b, lineas: aplicar(b.lineas) } : b)));
  }

  function quitarLinea(bloqueRef: string | null, clave: string) {
    if (bloqueRef === null) setSueltas((ls) => ls.filter((l) => l.clave !== clave));
    else setBloques((bs) => bs.map((b) =>
      b.ref === bloqueRef ? { ...b, lineas: b.lineas.filter((l) => l.clave !== clave) } : b));
  }

  /**
   * Cambiar la cantidad del bloque multiplica las cantidades unitarias de
   * su BOM (seccion 8.4). Las lineas marcadas como modificadas se respetan:
   * para eso existe el flag.
   */
  function cambiarCantidadBloque(ref: string, cantidad: number) {
    setBloques((bs) => bs.map((b) => {
      if (b.ref !== ref) return b;
      return {
        ...b,
        cantidad,
        lineas: b.lineas.map((l) => (l.modificado === 1 || l.cantidad_unitaria === null
          ? l
          : { ...l, cantidad: l.cantidad_unitaria * cantidad })),
      };
    }));
  }

  async function agregarPlantilla(p: Plantilla) {
    setEligiendo(false);
    try {
      const det = await consultar<PlantillaDetalle>('plantillas', 'get', { id: p.id });
      const ref = `b${Date.now().toString(36)}`;
      setBloques((bs) => [...bs, {
        ref,
        plantilla_id: p.id,
        // Snapshot: editar la plantilla despues no altera este presupuesto.
        nombre_producto: p.nombre,
        cantidad: 1,
        lineas: (det.items ?? []).map((it) => ({
          clave: nuevaClave(),
          descripcion: it.descripcion,
          cantidad: Number(it.cantidad_unitaria ?? 1),
          precio_compra: Number(it.valor_unitario ?? 0),
          cantidad_unitaria: Number(it.cantidad_unitaria ?? 1),
          modificado: 0 as const,
          cuenta_id: it.cuenta_id,
        })),
      }]);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo cargar el producto');
    }
  }

  async function guardar() {
    setAviso(null);
    if (titulo.trim() === '') { setAviso('El título es obligatorio.'); return; }
    if (todasLasLineas.length === 0 && !esNuevo) {
      // Trampa 2 del encabezado: el servidor no borraria nada.
      setAviso('No se puede guardar un presupuesto sin líneas: las anteriores se mantendrían.');
      return;
    }

    const productos = bloques
      .filter((b) => b.nombre_producto.trim() !== '')
      .map((b, i) => ({
        ref: b.ref, plantilla_id: b.plantilla_id ?? 0,
        nombre_producto: b.nombre_producto, cantidad: b.cantidad, orden: i,
      }));

    let orden = 0;
    const items = [
      ...bloques.flatMap((b) => b.lineas.map((l) => ({ ...l, bloque_ref: b.ref }))),
      ...sueltas.map((l) => ({ ...l, bloque_ref: '' })),
    ].map((l) => ({
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      // precio_unit se manda en 0 a proposito: es lo que hay en todas las
      // filas reales, y el valor que se usa es precio_compra (9.14).
      precio_unit: 0,
      precio_compra: l.precio_compra,
      cantidad_unitaria: l.cantidad_unitaria ?? '',
      cuenta_id: l.cuenta_id ?? 0,
      modificado: l.modificado,
      bloque_ref: l.bloque_ref,
      orden: orden++,
    }));

    const cuerpo = {
      id: esNuevo ? undefined : Number(id),
      titulo: titulo.trim(),
      cliente_id: clienteId ? Number(clienteId) : 0,
      fecha, fecha_validez: validez, estado,
      detalle_cliente: detalle, notas,
      utilidad_tipo: utilidadTipo, utilidad_valor: utilidadValor,
      descuento_tipo: descuentoTipo, descuento_valor: descuentoValor,
      total_costo: totales.costo,
      total_venta: totales.venta,
      total: totales.venta,
      productos, items,
    };

    setGuardando(true);
    try {
      if (esNuevo) {
        const r = await enviar<{ id: number }>('presupuestos', 'create', cuerpo);
        navegar(`/presupuestos/${r.id}`, { replace: true });
      } else {
        await enviar('presupuestos', 'update', cuerpo);
        ppto.recargar();
        setAviso('Guardado.');
      }
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function aprobar() {
    if (!ppto.datos) return;

    // proyectos.cliente_id es NOT NULL (7.B), y aprobar crea el proyecto con
    // el cliente del presupuesto. Sin cliente, el INSERT viola la
    // restriccion y la API responde "Error interno del servidor", que no
    // dice nada. Comprobado contra la base: el error real es
    // 23502 null value in column "cliente_id". Se corta aqui con un mensaje
    // util; la transaccion revierte limpia igualmente, pero el usuario no
    // tendria forma de saber que le falta.
    if (!clienteId) {
      setAviso('Asigna un cliente antes de aprobar: el proyecto que se crea no puede quedarse sin él.');
      return;
    }

    const texto = [
      `¿Aprobar «${ppto.datos.titulo}»?`,
      '',
      'En una sola transacción se va a:',
      '• crear el proyecto y su valor,',
      '• crear su primer hito,',
      '• traspasar las líneas como lista de compras del proyecto,',
      '• traspasar las optimizaciones de corte asociadas,',
      '• y bloquear el presupuesto, que a partir de ahí solo edita un admin.',
      '',
      'No se deshace sola.',
    ].join('\n');
    if (!confirm(texto)) return;
    try {
      const r = await enviar<{ proyecto_id: number }>(
        'presupuestos', 'aprobar', { presupuesto_id: ppto.datos.id, id: ppto.datos.id },
      );
      navegar(`/proyectos/${r.proyecto_id}`);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo aprobar');
    }
  }

  if (ppto.error) return <ErrorCarga mensaje={ppto.error} onReintentar={ppto.recargar} />;
  if (!esNuevo && !ppto.datos) return <Cargando texto="Cargando presupuesto…" />;

  const soloLectura = bloqueado && !esAdmin;

  function editorLinea(l: Linea, bloqueRef: string | null) {
    return (
      <div key={l.clave} className="linea-ppto">
        <CampoTexto
          etiqueta="Descripción" value={l.descripcion} disabled={soloLectura}
          onChange={(e) => actualizarLinea(bloqueRef, l.clave, { descripcion: e.target.value })}
        />
        <CampoTexto
          etiqueta="Cantidad" type="number" min={0} step="0.01" value={l.cantidad} disabled={soloLectura}
          onChange={(e) => actualizarLinea(bloqueRef, l.clave, { cantidad: Number(e.target.value) })}
        />
        <CampoTexto
          etiqueta="Precio de compra" type="number" min={0} step={1} value={l.precio_compra} disabled={soloLectura}
          onChange={(e) => actualizarLinea(bloqueRef, l.clave, { precio_compra: Number(e.target.value) })}
          ayuda="Costo real del insumo"
        />
        <div className="flex flex-col justify-end gap-1">
          <span className="campo-etiqueta">Costo de la línea</span>
          <span className="cifra font-semibold">{pesos(Math.round(l.cantidad * l.precio_compra))}</span>
        </div>
        {!soloLectura && (
          <button
            type="button" className="btn btn-peligro self-end"
            onClick={() => quitarLinea(bloqueRef, l.clave)}
          >
            Quitar
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <Encabezado titulo={esNuevo ? 'Nuevo presupuesto' : titulo || 'Presupuesto'}>
        {bloqueado && <Insignia tono="alerta">Bloqueado</Insignia>}
        <button type="button" className="btn btn-plano" onClick={() => navegar('/presupuestos')}>
          Volver
        </button>
        {!esNuevo && esAdmin && ppto.datos?.estado !== 'Aprobado' && (
          <button type="button" className="btn btn-plano" onClick={() => void aprobar()}>
            Aprobar
          </button>
        )}
        <button type="button" className="btn btn-primario" onClick={() => void guardar()} disabled={guardando || soloLectura}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </Encabezado>

      {soloLectura && (
        <p className="ficha mb-4 p-3 text-sm text-[var(--color-alerta)]">
          <span aria-hidden="true">⚠ </span>
          Este presupuesto está aprobado y bloqueado. Solo un administrador puede editarlo.
        </p>
      )}

      {aviso && (
        <p role="alert" className="ficha mb-4 p-3 text-sm">
          {aviso}
        </p>
      )}

      {/* --- Cabecera --- */}
      <section className="ficha mb-4 p-4">
        <h2 className="mb-3 text-base">Datos</h2>
        <div className="rejilla-campos">
          <CampoTexto etiqueta="Título" requerido value={titulo} disabled={soloLectura}
            onChange={(e) => setTitulo(e.target.value)} />
          <CampoSelect etiqueta="Cliente" value={clienteId} vacio="— Sin cliente —" disabled={soloLectura}
            opciones={(clientes.datos ?? []).map((c) => ({ valor: String(c.id), texto: c.nombre }))}
            onChange={(e) => setClienteId(e.target.value)} />
          <CampoTexto etiqueta="Fecha" type="date" value={fecha} disabled={soloLectura}
            onChange={(e) => setFecha(e.target.value)} />
          <CampoTexto etiqueta="Válido hasta" type="date" value={validez} disabled={soloLectura}
            onChange={(e) => setValidez(e.target.value)} />
          <CampoSelect etiqueta="Estado" value={estado} disabled={soloLectura}
            opciones={ESTADOS.map((s) => ({ valor: s, texto: s }))}
            onChange={(e) => setEstado(e.target.value)} />
          <CampoArea etiqueta="Detalle para el cliente" value={detalle} disabled={soloLectura}
            onChange={(e) => setDetalle(e.target.value)} />
          <CampoArea etiqueta="Notas internas" value={notas} disabled={soloLectura}
            onChange={(e) => setNotas(e.target.value)} />
        </div>
      </section>

      {/* --- Bloques de Producto Estandar --- */}
      <section className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-base">Productos estándar</h2>
          {!soloLectura && (
            <button type="button" className="btn btn-plano ml-auto" onClick={() => setEligiendo(true)}>
              Añadir producto
            </button>
          )}
        </div>

        {bloques.length === 0 ? (
          <p className="ficha m-0 p-4 text-sm text-[var(--color-texto-suave)]">
            Sin bloques. Un presupuesto puede llevar solo líneas sueltas.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {bloques.map((b) => {
              const subtotal = b.lineas.reduce((s, l) => s + l.cantidad * l.precio_compra, 0);
              return (
                <div key={b.ref} className="ficha p-3">
                  <div className="mb-3 rejilla-campos">
                    <CampoTexto etiqueta="Producto" value={b.nombre_producto} disabled={soloLectura}
                      onChange={(e) => setBloques((bs) => bs.map((x) =>
                        x.ref === b.ref ? { ...x, nombre_producto: e.target.value } : x))} />
                    <CampoTexto etiqueta="Cantidad" type="number" min={0} step="0.01" value={b.cantidad}
                      disabled={soloLectura}
                      onChange={(e) => cambiarCantidadBloque(b.ref, Number(e.target.value))}
                      ayuda="Multiplica las cantidades del producto" />
                    <div className="flex flex-col justify-end gap-1">
                      <span className="campo-etiqueta">Subtotal del bloque</span>
                      <span className="cifra font-semibold">{pesos(Math.round(subtotal))}</span>
                    </div>
                    {!soloLectura && (
                      <button type="button" className="btn btn-peligro self-end"
                        onClick={() => setBloques((bs) => bs.filter((x) => x.ref !== b.ref))}>
                        Quitar bloque
                      </button>
                    )}
                  </div>

                  {b.lineas.map((l) => editorLinea(l, b.ref))}

                  {!soloLectura && (
                    <button type="button" className="btn btn-plano mt-2"
                      onClick={() => setBloques((bs) => bs.map((x) =>
                        x.ref === b.ref ? { ...x, lineas: [...x.lineas, lineaVacia()] } : x))}>
                      + Línea en este bloque
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* --- Lineas sueltas --- */}
      <section className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-base">Líneas sueltas</h2>
          {!soloLectura && (
            <button type="button" className="btn btn-plano ml-auto"
              onClick={() => setSueltas((ls) => [...ls, lineaVacia()])}>
              + Línea
            </button>
          )}
        </div>
        <div className="ficha p-3">
          {sueltas.length === 0
            ? <p className="m-0 text-sm text-[var(--color-texto-suave)]">Sin líneas sueltas.</p>
            : sueltas.map((l) => editorLinea(l, null))}
        </div>
      </section>

      {/* --- Utilidad, descuento y totales --- */}
      <section className="ficha mb-4 p-4">
        <h2 className="mb-3 text-base">Utilidad y descuento</h2>
        <div className="rejilla-campos mb-4">
          <CampoSelect etiqueta="Utilidad en" value={utilidadTipo} opciones={AJUSTES} disabled={soloLectura}
            onChange={(e) => setUtilidadTipo(e.target.value)} />
          <CampoTexto etiqueta="Valor de la utilidad" type="number" min={0} step="0.01" value={utilidadValor}
            disabled={soloLectura} onChange={(e) => setUtilidadValor(Number(e.target.value))} />
          <CampoSelect etiqueta="Descuento en" value={descuentoTipo} opciones={AJUSTES} disabled={soloLectura}
            onChange={(e) => setDescuentoTipo(e.target.value)} />
          <CampoTexto etiqueta="Valor del descuento" type="number" min={0} step="0.01" value={descuentoValor}
            disabled={soloLectura} onChange={(e) => setDescuentoValor(Number(e.target.value))} />
        </div>

        <div className="rejilla-kpis">
          <Kpi etiqueta="Costo" valor={pesos(Math.round(totales.costo))} nota={`${todasLasLineas.length} líneas`} />
          <Kpi
            etiqueta="Utilidad" valor={pesos(totales.utilidad)}
            nota={utilidadTipo === 'porcentaje' ? porcentaje(utilidadValor, 2) : undefined}
          />
          <Kpi
            etiqueta="Descuento" valor={totales.descuento > 0 ? `− ${pesos(totales.descuento)}` : pesos(0)}
            nota={descuentoTipo === 'porcentaje' ? porcentaje(descuentoValor, 2) : undefined}
          />
          <Kpi etiqueta="Total al cliente" valor={pesos(totales.venta)} tono="exito" estado="Precio final" />
        </div>
      </section>

      {/* --- Catalogo de Productos Estandar --- */}
      <Modal titulo="Añadir producto estándar" abierto={eligiendo} onCerrar={() => setEligiendo(false)}>
        {plantillas.cargando && !plantillas.datos ? (
          <Cargando />
        ) : (plantillas.datos ?? []).length === 0 ? (
          <p className="m-0 text-sm text-[var(--color-texto-suave)]">
            No hay productos estándar en el catálogo.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {(plantillas.datos ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="btn btn-plano w-full justify-start"
                  onClick={() => void agregarPlantilla(p)}
                >
                  {p.nombre}
                  {p.categoria && (
                    <span className="ms-2 text-xs text-[var(--color-texto-suave)]">{p.categoria}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
