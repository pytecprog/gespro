/**
 * Pestaña Compras: presupuestado contra real (seccion 9.5).
 *
 * Dos listas separadas a proposito:
 *  - las compras del proyecto (es_referencia = 0)
 *  - los items traidos de un presupuesto SOLO como comparacion
 *    (es_referencia = 1), que no cuentan como compras propias
 *
 * Esa distincion atraviesa todos los KPIs, asi que mezclarlas en una tabla
 * seria enseñar una suma que no significa nada.
 *
 * EL DESVIO SE MIDE CONTRA LO PRESUPUESTADO DE LO YA COMPRADO, no contra
 * el total. Comparar con el total castigaria a un proyecto a medio comprar:
 * apareceria con un ahorro enorme solo porque aun no ha comprado.
 *
 * Los KPIs los calcula el servidor (compras.kpis) y aqui no se recalcula
 * nada: es la unica forma de que la pantalla no se desvie de la formula.
 */
import { useState } from 'react';
import { consultar, enviar } from '../../api/cliente';
import type { Compra, KpisCompras, ProyectoDetalle } from '../../api/tipos';
import { useRecurso } from '../../lib/useRecurso';
import { fecha, pesos, porcentaje, texto } from '../../lib/formato';
import { hoySantiago } from '../../lib/calculos';
import { Tabla, type Columna } from '../../componentes/Tabla';
import { Modal } from '../../componentes/Modal';
import { CampoSelect, CampoTexto } from '../../componentes/Campo';
import { Insignia, type Tono } from '../../componentes/Insignia';
import { Kpi } from '../../componentes/Kpi';
import { Cargando, ErrorCarga } from '../../componentes/Estados';
import { useSesion } from '../../auth/contexto';

const ESTADOS = ['Pendiente', 'Comprado parcial', 'Comprado'] as const;

function tonoEstado(e: string | null): Tono {
  if (e === 'Comprado') return 'exito';
  if (e === 'Comprado parcial') return 'info';
  return 'alerta';
}

/** Un desvio positivo es gasto de mas: aqui menos ES mejor. */
function tonoDesvio(pct: number | null): Tono {
  if (pct === null) return 'neutro';
  if (pct <= 0) return 'exito';
  if (pct <= 10) return 'alerta';
  return 'peligro';
}

export default function Compras({ proyecto }: { proyecto: ProyectoDetalle }) {
  const { esAdmin } = useSesion();
  const lista = useRecurso(
    () => consultar<Compra[]>('compras', 'list', { proyecto_id: proyecto.id }),
    [proyecto.id],
  );
  const kpis = useRecurso(
    () => consultar<KpisCompras>('compras', 'kpis', { proyecto_id: proyecto.id }),
    [proyecto.id],
  );

  const [agregando, setAgregando] = useState<{ descripcion: string; cantidad: number; precio: number } | null>(null);
  const [registrando, setRegistrando] = useState<Compra | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  function refrescar() { lista.recargar(); kpis.recargar(); }

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    if (!agregando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('compras', 'agregar', {
        proyecto_id: proyecto.id,
        descripcion: agregando.descripcion,
        cantidad_ppto: agregando.cantidad,
        precio_unit_ppto: agregando.precio,
        es_referencia: 0,
      });
      setAgregando(null);
      refrescar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo agregar');
    } finally {
      setGuardando(false);
    }
  }

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    if (!registrando) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar('compras', 'registrar', {
        id: registrando.id,
        cantidad_real: registrando.cantidad_real ?? 0,
        precio_unit_real: registrando.precio_unit_real ?? 0,
        estado: registrando.estado ?? 'Pendiente',
        proveedor: registrando.proveedor ?? '',
        fecha_compra: registrando.fecha_compra ?? '',
        notas: registrando.notas ?? '',
      });
      setRegistrando(null);
      refrescar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo registrar');
    } finally {
      setGuardando(false);
    }
  }

  async function archivar(c: Compra) {
    if (!confirm(`¿Archivar «${c.descripcion}» de la lista de compras?`)) return;
    try {
      await enviar('compras', 'archivar', { id: c.id });
      refrescar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo archivar');
    }
  }

  const propias = (lista.datos ?? []).filter((c) => c.es_referencia !== 1);
  const referencias = (lista.datos ?? []).filter((c) => c.es_referencia === 1);
  const k = kpis.datos;

  const columnasPropias: readonly Columna<Compra>[] = [
    { titulo: 'Descripción', celda: (c) => <span className="font-medium">{c.descripcion}</span> },
    { titulo: 'Cant. ppto', numerica: true, celda: (c) => c.cantidad_ppto ?? '—' },
    { titulo: 'Ppto', numerica: true, celda: (c) => pesos(c.subtotal_ppto) },
    { titulo: 'Cant. real', numerica: true, celda: (c) => c.cantidad_real ?? '—' },
    { titulo: 'Real', numerica: true, celda: (c) => <strong>{pesos(c.subtotal_real)}</strong> },
    {
      titulo: 'Desvío',
      numerica: true,
      celda: (c) => {
        // Una compra pendiente todavia no tiene desvio que medir.
        if (c.estado === 'Pendiente') return '—';
        const ppto = Number(c.subtotal_ppto ?? 0);
        if (ppto <= 0) return '—';
        const pct = ((Number(c.subtotal_real ?? 0) - ppto) / ppto) * 100;
        return <span className={pct > 0 ? 'text-[var(--color-peligro)]' : 'text-[var(--color-exito)]'}>
          {pct > 0 ? '+' : ''}{porcentaje(pct, 1)}
        </span>;
      },
    },
    { titulo: 'Proveedor', celda: (c) => texto(c.proveedor) },
    { titulo: 'Compra', celda: (c) => fecha(c.fecha_compra) },
    { titulo: 'Estado', celda: (c) => <Insignia tono={tonoEstado(c.estado)}>{texto(c.estado)}</Insignia> },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (c) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setRegistrando(c)}>
            Registrar compra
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

  const columnasRef: readonly Columna<Compra>[] = [
    { titulo: 'Descripción', celda: (c) => c.descripcion },
    { titulo: 'Cantidad', numerica: true, celda: (c) => c.cantidad_ppto ?? '—' },
    { titulo: 'Presupuestado', numerica: true, celda: (c) => pesos(c.subtotal_ppto) },
  ];

  if (lista.error) return <ErrorCarga mensaje={lista.error} onReintentar={refrescar} />;
  if (lista.cargando && !lista.datos) return <Cargando texto="Cargando compras…" />;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-base">Compras</h2>
        <button
          type="button" className="btn btn-primario ml-auto"
          onClick={() => setAgregando({ descripcion: '', cantidad: 1, precio: 0 })}
        >
          Nuevo ítem
        </button>
      </div>

      {k && (
        <>
          <div className="rejilla-kpis mb-2">
            <Kpi etiqueta="Ítems" valor={k.total_items} nota="Sin contar referencias" />
            <Kpi etiqueta="Presupuestado" valor={pesos(k.total_presupuestado)} />
            <Kpi etiqueta="Gastado" valor={pesos(k.total_gastado)} nota="De lo ya comprado" />
            <Kpi etiqueta="Por gastar" valor={pesos(k.total_por_gastar)} nota="Ítems pendientes" />
            <Kpi
              etiqueta="Desvío"
              valor={`${k.variacion_pct > 0 ? '+' : ''}${porcentaje(k.variacion_pct, 1)}`}
              tono={tonoDesvio(k.variacion_pct)}
              estado={k.variacion_pct > 0 ? 'Sobre lo previsto' : k.variacion_pct < 0 ? 'Bajo lo previsto' : 'En línea'}
              nota="Contra lo presupuestado de lo ya comprado"
            />
          </div>

          {/* NULL y no 0: hay que poder distinguir "no hay presupuesto de
              referencia" de "el desvio es cero" (9.5). */}
          <div className="rejilla-kpis mb-4">
            <Kpi
              etiqueta="Desvío contra referencia"
              valor={k.variacion_vs_referencia_pct === null
                ? 'Sin datos'
                : `${k.variacion_vs_referencia_pct > 0 ? '+' : ''}${porcentaje(k.variacion_vs_referencia_pct, 1)}`}
              tono={k.variacion_vs_referencia_pct === null ? 'neutro' : tonoDesvio(k.variacion_vs_referencia_pct)}
              estado={k.variacion_vs_referencia_pct === null ? 'Sin referencia' : undefined}
              /* Dos motivos distintos para el mismo NULL, y conviene no
                 confundirlos: que no se haya incorporado presupuesto
                 alguno, o que se incorporara con los montos en cero. */
              nota={k.variacion_vs_referencia_pct !== null
                ? `Referencia: ${pesos(k.total_referencia)}`
                : k.presupuestos_incorporados > 0
                  ? `Hay ${k.presupuestos_incorporados} presupuesto(s) incorporado(s), pero sin montos`
                  : 'No se ha incorporado ningún presupuesto'}
            />
          </div>
        </>
      )}

      {/* Lista con items pero sin ningun monto presupuestado. Casi siempre
          viene del traspaso al aprobar un presupuesto: ese INSERT copia
          precio_unit, que esta en 0 en todas las filas reales, en vez de
          precio_compra, que es donde vive el costo (secciones 7 y 9.14).
          Sin decirlo, la pantalla mostraria un desvio del 0% que no
          significa nada. */}
      {k && k.total_items > 0 && k.total_presupuestado === 0 && (
        <p className="ficha mb-4 p-3 text-sm text-[var(--color-alerta)]">
          <span aria-hidden="true">⚠ </span>
          Los ítems no tienen monto presupuestado, así que el desvío no se
          puede calcular. Si la lista vino de aprobar un presupuesto, es
          porque el traspaso copia <code>precio_unit</code> (que está en 0
          en todas las filas) en vez de <code>precio_compra</code>.
        </p>
      )}

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnasPropias} filas={propias} clave={(c) => c.id}
          textoVacio="Este proyecto no tiene lista de compras."
        />
      </div>

      {referencias.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-1 text-base">Referencia de presupuesto</h2>
          <p className="mb-2 text-xs text-[var(--color-texto-tenue)]">
            Ítems traídos de un presupuesto solo como comparación. No cuentan
            como compras del proyecto ni entran en los KPIs de arriba.
          </p>
          <div className="ficha overflow-hidden p-0 md:p-1">
            <Tabla columnas={columnasRef} filas={referencias} clave={(c) => c.id} />
          </div>
        </section>
      )}

      {/* --- Nuevo item --- */}
      <Modal
        titulo="Nuevo ítem de compra" abierto={agregando !== null}
        onCerrar={() => setAgregando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setAgregando(null)}>Cancelar</button>
            <button type="submit" form="form-compra" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Agregar'}
            </button>
          </>
        }
      >
        {agregando && (
          <form id="form-compra" onSubmit={agregar} className="rejilla-campos">
            <CampoTexto etiqueta="Descripción" requerido value={agregando.descripcion}
              onChange={(e) => setAgregando({ ...agregando, descripcion: e.target.value })} />
            <CampoTexto etiqueta="Cantidad presupuestada" type="number" min={0} step="0.01"
              value={agregando.cantidad}
              onChange={(e) => setAgregando({ ...agregando, cantidad: Number(e.target.value) })} />
            <CampoTexto etiqueta="Precio unitario presupuestado" type="number" min={0} step={1}
              value={agregando.precio}
              onChange={(e) => setAgregando({ ...agregando, precio: Number(e.target.value) })}
              ayuda="El subtotal lo calcula el servidor" />
            {errorForm && (
              <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>{errorForm}
              </p>
            )}
          </form>
        )}
      </Modal>

      {/* --- Registrar compra real --- */}
      <Modal
        titulo={registrando ? `Registrar: ${registrando.descripcion}` : ''}
        abierto={registrando !== null}
        onCerrar={() => setRegistrando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setRegistrando(null)}>Cancelar</button>
            <button type="submit" form="form-registrar" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {registrando && (
          <form id="form-registrar" onSubmit={registrar} className="rejilla-campos">
            <div className="dato-cabecera">
              <dt>Presupuestado</dt>
              <dd className="cifra">
                {registrando.cantidad_ppto} × {pesos(registrando.precio_unit_ppto)} = {pesos(registrando.subtotal_ppto)}
              </dd>
            </div>
            <CampoTexto etiqueta="Cantidad real" type="number" min={0} step="0.01"
              value={registrando.cantidad_real ?? 0}
              onChange={(e) => setRegistrando({ ...registrando, cantidad_real: Number(e.target.value) })} />
            <CampoTexto etiqueta="Precio unitario real" type="number" min={0} step={1}
              value={registrando.precio_unit_real ?? 0}
              onChange={(e) => setRegistrando({ ...registrando, precio_unit_real: Number(e.target.value) })} />
            <CampoSelect etiqueta="Estado" value={registrando.estado ?? 'Pendiente'}
              opciones={ESTADOS.map((s) => ({ valor: s, texto: s }))}
              onChange={(e) => setRegistrando({ ...registrando, estado: e.target.value as Compra['estado'] })}
              ayuda="Mientras siga Pendiente no entra en el gasto" />
            <CampoTexto etiqueta="Proveedor" value={registrando.proveedor ?? ''}
              onChange={(e) => setRegistrando({ ...registrando, proveedor: e.target.value })} />
            <CampoTexto etiqueta="Fecha de compra" type="date"
              value={registrando.fecha_compra ?? hoySantiago()}
              onChange={(e) => setRegistrando({ ...registrando, fecha_compra: e.target.value })} />
            <CampoTexto etiqueta="Notas" value={registrando.notas ?? ''}
              onChange={(e) => setRegistrando({ ...registrando, notas: e.target.value })} />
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
