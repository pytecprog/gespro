/**
 * Pagos pendientes (seccion 8.6), agrupados por naturaleza.
 *
 * LAS TRES ARITMETICAS (9.6) LAS CALCULA EL SERVIDOR. deudas.list devuelve
 * ya resueltos total_deuda, total_pagado, saldo_pendiente y proxima_cuota
 * para cada deuda, porque cada naturaleza modela una realidad distinta:
 *
 *   Amortizable  credito con calendario conocido
 *                total = valor_cuota x cuotas_total
 *   Proveedor    cuenta corriente sin cuotas
 *                total = saldo_proveedor + abonos ; saldo vive en la deuda
 *   Fijo         gasto recurrente sin fin (arriendo)
 *                total = suma de las cuotas que existan
 *   Variable     monto desconocido hasta que llega (luz, agua)
 *                igual que Fijo, pero la cuota se crea YA PAGADA
 *
 * Aqui no se recalcula ninguna. La especificacion llama a esta "la regla
 * mas facil de romper al reescribir", y la forma de no romperla es no
 * duplicarla.
 *
 * Las cuotas y los abonos se piden solo al desplegar una deuda: son una
 * llamada por deuda y no tiene sentido traerlas todas de entrada.
 */
import { useMemo, useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { CuotaDeuda, Deuda, NaturalezaDeuda } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, pesos, texto } from '../lib/formato';
import { hoySantiago } from '../lib/calculos';
import { Encabezado } from '../componentes/Armazon';
import { Cargando, ErrorCarga, Vacio } from '../componentes/Estados';
import { Modal } from '../componentes/Modal';
import { CampoTexto } from '../componentes/Campo';
import { Insignia, type Tono } from '../componentes/Insignia';
import { Kpi } from '../componentes/Kpi';

const ORDEN: readonly NaturalezaDeuda[] = ['Amortizable', 'Fijo', 'Variable', 'Proveedor'];

const EXPLICACION: Record<NaturalezaDeuda, string> = {
  Amortizable: 'Crédito con calendario conocido',
  Fijo: 'Gasto recurrente sin fin; la siguiente cuota nace al pagar la anterior',
  Variable: 'Monto desconocido hasta que llega la cuenta',
  Proveedor: 'Cuenta corriente, sin cuotas',
};

function tonoEstado(e: string | null): Tono {
  if (e === 'Liquidado') return 'exito';
  if (e === 'Pausado') return 'alerta';
  return 'info';
}

/** Dias hasta el vencimiento; negativo = ya vencida. */
function diasHasta(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const hoy = new Date(`${hoySantiago()}T00:00:00Z`).getTime();
  const venc = new Date(`${iso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(venc)) return null;
  return Math.round((venc - hoy) / 86_400_000);
}

type Pago = { deuda: Deuda; cuota: CuotaDeuda; notas: string };
type Variable = { deuda: Deuda; monto: number; fecha_venc: string; notas: string };
type Abono = { deuda: Deuda; monto: number; fecha: string; descripcion: string };

export default function Deudas() {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Deuda[]>('deudas', 'list'),
  );

  const [abierta, setAbierta] = useState<number | null>(null);
  const [cuotas, setCuotas] = useState<Record<number, CuotaDeuda[]>>({});
  const [cargandoDetalle, setCargandoDetalle] = useState(false);

  const [pago, setPago] = useState<Pago | null>(null);
  const [variable, setVariable] = useState<Variable | null>(null);
  const [abono, setAbono] = useState<Abono | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const grupos = useMemo(() => {
    const m = new Map<NaturalezaDeuda, Deuda[]>();
    for (const n of ORDEN) m.set(n, []);
    // El servidor ya ordena por dia_vencimiento; aqui solo se agrupa.
    for (const d of datos ?? []) m.get(d.naturaleza)?.push(d);
    return ORDEN.map((n) => ({ naturaleza: n, deudas: m.get(n) ?? [] }))
      .filter((g) => g.deudas.length > 0);
  }, [datos]);

  const totales = useMemo(() => {
    const vivas = (datos ?? []).filter((d) => d.estado !== 'Liquidado');
    return {
      saldo: vivas.reduce((s, d) => s + (d.saldo_pendiente ?? 0), 0),
      vencidas: vivas.filter((d) => {
        const n = diasHasta(d.proxima_cuota?.fecha_venc);
        return n !== null && n < 0;
      }).length,
      proximas: vivas.filter((d) => {
        const n = diasHasta(d.proxima_cuota?.fecha_venc);
        return n !== null && n >= 0 && n <= 16;
      }).length,
    };
  }, [datos]);

  async function desplegar(d: Deuda) {
    if (abierta === d.id) { setAbierta(null); return; }
    setAbierta(d.id);
    if (cuotas[d.id]) return;
    setCargandoDetalle(true);
    try {
      const r = await consultar<CuotaDeuda[]>('deudas', 'cuotas', { id: d.id });
      setCuotas((c) => ({ ...c, [d.id]: r }));
    } catch {
      setCuotas((c) => ({ ...c, [d.id]: [] }));
    } finally {
      setCargandoDetalle(false);
    }
  }

  function refrescar(idDeuda: number) {
    // Las cuotas cacheadas de esa deuda quedan obsoletas tras un pago.
    setCuotas((c) => { const n = { ...c }; delete n[idDeuda]; return n; });
    setAbierta(null);
    recargar();
  }

  async function confirmarPago(e: React.FormEvent) {
    e.preventDefault();
    if (!pago) return;
    setErrorForm(null); setGuardando(true);
    try {
      await enviar('deudas', 'pagar_cuota', {
        cuota_id: pago.cuota.id, deuda_id: pago.deuda.id, notas: pago.notas,
      });
      const id = pago.deuda.id;
      setPago(null);
      refrescar(id);
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo pagar');
    } finally { setGuardando(false); }
  }

  async function confirmarVariable(e: React.FormEvent) {
    e.preventDefault();
    if (!variable) return;
    setErrorForm(null); setGuardando(true);
    try {
      await enviar('deudas', 'pagar_variable', {
        deuda_id: variable.deuda.id, monto: variable.monto,
        fecha_venc: variable.fecha_venc, notas: variable.notas,
      });
      const id = variable.deuda.id;
      setVariable(null);
      refrescar(id);
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo registrar');
    } finally { setGuardando(false); }
  }

  async function confirmarAbono(e: React.FormEvent) {
    e.preventDefault();
    if (!abono) return;
    setErrorForm(null); setGuardando(true);
    try {
      await enviar('deudas', 'abonar', {
        deuda_id: abono.deuda.id, monto: abono.monto,
        fecha: abono.fecha, descripcion: abono.descripcion,
      });
      const id = abono.deuda.id;
      setAbono(null);
      refrescar(id);
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo abonar');
    } finally { setGuardando(false); }
  }

  /** Exportacion a CSV (seccion 8.6). Se arma en el cliente: son decenas de filas. */
  function exportar() {
    const cab = ['Naturaleza', 'Acreedor', 'Estado', 'Día venc.', 'Periodicidad',
                 'Total', 'Pagado', 'Saldo', 'Próxima cuota', 'Monto próxima'];
    const filas = (datos ?? []).map((d) => [
      d.naturaleza, d.acreedor, d.estado ?? '', d.dia_vencimiento ?? '',
      d.periodicidad ?? '', d.total_deuda ?? 0, d.total_pagado ?? 0,
      d.saldo_pendiente ?? 0, d.proxima_cuota?.fecha_venc ?? '',
      d.proxima_cuota?.monto ?? '',
    ]);
    // Punto y coma: es el separador que espera Excel en configuracion
    // chilena, donde la coma es el separador decimal.
    const csv = [cab, ...filas]
      .map((f) => f.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `deudas-${hoySantiago()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (error) {
    return (
      <>
        <Encabezado titulo="Pagos pendientes" />
        <ErrorCarga mensaje={error} onReintentar={recargar} />
      </>
    );
  }

  return (
    <>
      <Encabezado titulo="Pagos pendientes">
        <button type="button" className="btn btn-plano" onClick={exportar} disabled={!datos?.length}>
          Exportar CSV
        </button>
      </Encabezado>

      {cargando && !datos ? (
        <Cargando texto="Cargando deudas…" />
      ) : grupos.length === 0 ? (
        <Vacio texto="No hay compromisos de pago registrados." />
      ) : (
        <>
          <div className="rejilla-kpis mb-6">
            <Kpi etiqueta="Saldo pendiente" valor={pesos(totales.saldo)} nota="Deudas no liquidadas" />
            <Kpi
              etiqueta="Cuotas vencidas" valor={totales.vencidas}
              tono={totales.vencidas > 0 ? 'peligro' : 'exito'}
              estado={totales.vencidas > 0 ? 'Atención' : 'Al día'}
            />
            <Kpi
              etiqueta="Vencen en 16 días" valor={totales.proximas}
              tono={totales.proximas > 0 ? 'alerta' : 'neutro'}
              estado={totales.proximas > 0 ? 'Por pagar' : undefined}
            />
          </div>

          {grupos.map((g) => (
            <section key={g.naturaleza} className="mb-6">
              <h2 className="mb-1 text-base">{g.naturaleza}</h2>
              <p className="mb-2 text-xs text-[var(--color-texto-tenue)]">
                {EXPLICACION[g.naturaleza]}
              </p>

              <div className="flex flex-col gap-2">
                {g.deudas.map((d) => {
                  const dias = diasHasta(d.proxima_cuota?.fecha_venc);
                  const vencida = dias !== null && dias < 0;
                  return (
                    <article key={d.id} className="ficha p-3">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="font-medium">{d.acreedor}</span>
                        <Insignia tono={tonoEstado(d.estado)}>{texto(d.estado)}</Insignia>
                        {vencida && <Insignia tono="peligro">Vencida</Insignia>}
                        <span className="text-xs text-[var(--color-texto-suave)]">
                          Día {d.dia_vencimiento ?? '—'} · {texto(d.periodicidad)}
                        </span>
                      </div>

                      {d.descripcion && (
                        <p className="m-0 mb-2 text-sm text-[var(--color-texto-suave)]">{d.descripcion}</p>
                      )}

                      <dl className="rejilla-kpis mb-2">
                        <div className="dato-cabecera"><dt>Total</dt><dd className="cifra">{pesos(d.total_deuda)}</dd></div>
                        <div className="dato-cabecera"><dt>Pagado</dt><dd className="cifra">{pesos(d.total_pagado)}</dd></div>
                        <div className="dato-cabecera">
                          <dt>Saldo</dt>
                          <dd className="cifra font-semibold">{pesos(d.saldo_pendiente)}</dd>
                        </div>
                        <div className="dato-cabecera">
                          <dt>Próxima cuota</dt>
                          <dd>
                            {d.proxima_cuota
                              ? <>
                                  <span className="cifra">{pesos(d.proxima_cuota.monto)}</span>
                                  <span className="ms-2 text-xs text-[var(--color-texto-suave)]">
                                    {fecha(d.proxima_cuota.fecha_venc)}
                                    {dias !== null && (dias < 0 ? ` · ${-dias} d de atraso` : ` · en ${dias} d`)}
                                  </span>
                                </>
                              : '—'}
                          </dd>
                        </div>
                      </dl>

                      <div className="flex flex-wrap gap-2">
                        {/* Cada naturaleza tiene su accion propia: no se
                            ofrece "pagar cuota" en una de proveedor, que no
                            tiene cuotas, ni "abonar" en una amortizable. */}
                        {(d.naturaleza === 'Amortizable' || d.naturaleza === 'Fijo') && (
                          <button type="button" className="btn btn-plano" onClick={() => void desplegar(d)}>
                            <span aria-hidden="true">{abierta === d.id ? '▾' : '▸'}</span>
                            Ver cuotas
                          </button>
                        )}
                        {d.naturaleza === 'Variable' && (
                          <button
                            type="button" className="btn btn-primario"
                            onClick={() => setVariable({ deuda: d, monto: 0, fecha_venc: hoySantiago(), notas: '' })}
                          >
                            Registrar cuenta del mes
                          </button>
                        )}
                        {d.naturaleza === 'Proveedor' && (
                          <button
                            type="button" className="btn btn-primario"
                            onClick={() => setAbono({ deuda: d, monto: 0, fecha: hoySantiago(), descripcion: '' })}
                          >
                            Abonar a cuenta
                          </button>
                        )}
                      </div>

                      {abierta === d.id && (
                        <div className="mt-3 border-t border-[var(--color-borde-suave)] pt-3">
                          {cargandoDetalle && !cuotas[d.id] ? (
                            <Cargando texto="Cargando cuotas…" />
                          ) : (cuotas[d.id] ?? []).length === 0 ? (
                            <p className="m-0 text-sm text-[var(--color-texto-suave)]">
                              Esta deuda no tiene calendario de cuotas.
                            </p>
                          ) : (
                            <ul className="m-0 flex list-none flex-col gap-1 p-0">
                              {(cuotas[d.id] ?? []).map((c) => (
                                <li key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
                                  <span className="cifra text-[var(--color-texto-suave)]">#{c.numero}</span>
                                  <span className="cifra">{pesos(c.monto)}</span>
                                  <span className="text-[var(--color-texto-suave)]">{fecha(c.fecha_venc)}</span>
                                  <Insignia tono={c.estado === 'Pagado' ? 'exito' : 'alerta'}>{c.estado}</Insignia>
                                  {c.estado === 'Pendiente' && (
                                    <button
                                      type="button" className="btn btn-plano"
                                      onClick={() => setPago({ deuda: d, cuota: c, notas: '' })}
                                    >
                                      Pagar
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}

      {/* --- Pagar cuota --- */}
      <Modal
        titulo={pago ? `Pagar cuota #${pago.cuota.numero}` : ''}
        abierto={pago !== null} onCerrar={() => setPago(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setPago(null)}>Cancelar</button>
            <button type="submit" form="form-pago" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Pagando…' : 'Confirmar pago'}
            </button>
          </>
        }
      >
        {pago && (
          <form id="form-pago" onSubmit={confirmarPago} className="flex flex-col gap-3">
            <p className="m-0 text-sm">
              {pago.deuda.acreedor} · {pesos(pago.cuota.monto)} · vence {fecha(pago.cuota.fecha_venc)}
            </p>
            {pago.deuda.naturaleza === 'Fijo' && (
              <p className="m-0 text-sm text-[var(--color-texto-suave)]">
                Al pagarla se creará automáticamente la cuota siguiente, porque
                es un gasto recurrente sin fin.
              </p>
            )}
            <CampoTexto etiqueta="Notas del pago" value={pago.notas}
              onChange={(e) => setPago({ ...pago, notas: e.target.value })} />
            {errorForm && (
              <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>{errorForm}
              </p>
            )}
          </form>
        )}
      </Modal>

      {/* --- Registrar cuenta variable --- */}
      <Modal
        titulo={variable ? `Cuenta de ${variable.deuda.acreedor}` : ''}
        abierto={variable !== null} onCerrar={() => setVariable(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setVariable(null)}>Cancelar</button>
            <button type="submit" form="form-variable" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Registrando…' : 'Registrar'}
            </button>
          </>
        }
      >
        {variable && (
          <form id="form-variable" onSubmit={confirmarVariable} className="rejilla-campos">
            <CampoTexto etiqueta="Monto" type="number" min={1} step={1} requerido value={variable.monto}
              onChange={(e) => setVariable({ ...variable, monto: Number(e.target.value) })}
              ayuda="La cuenta ya llegó, así que la cuota se registra pagada" />
            <CampoTexto etiqueta="Fecha de la cuenta" type="date" value={variable.fecha_venc}
              onChange={(e) => setVariable({ ...variable, fecha_venc: e.target.value })} />
            <CampoTexto etiqueta="Notas" value={variable.notas}
              onChange={(e) => setVariable({ ...variable, notas: e.target.value })} />
            {errorForm && (
              <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>{errorForm}
              </p>
            )}
          </form>
        )}
      </Modal>

      {/* --- Abonar a proveedor --- */}
      <Modal
        titulo={abono ? `Abonar a ${abono.deuda.acreedor}` : ''}
        abierto={abono !== null} onCerrar={() => setAbono(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setAbono(null)}>Cancelar</button>
            <button type="submit" form="form-abono-prov" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Abonando…' : 'Abonar'}
            </button>
          </>
        }
      >
        {abono && (
          <form id="form-abono-prov" onSubmit={confirmarAbono} className="rejilla-campos">
            <div className="dato-cabecera">
              <dt>Saldo actual</dt>
              <dd className="cifra">{pesos(abono.deuda.saldo_pendiente)}</dd>
            </div>
            <CampoTexto etiqueta="Monto" type="number" min={1} step={1} requerido value={abono.monto}
              onChange={(e) => setAbono({ ...abono, monto: Number(e.target.value) })}
              ayuda="Abonar de más deja el saldo en 0, nunca en negativo" />
            <CampoTexto etiqueta="Fecha" type="date" value={abono.fecha}
              onChange={(e) => setAbono({ ...abono, fecha: e.target.value })} />
            <CampoTexto etiqueta="Descripción" value={abono.descripcion}
              onChange={(e) => setAbono({ ...abono, descripcion: e.target.value })} />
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
