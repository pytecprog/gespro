/**
 * Pestaña Resumen (seccion 8.3): KPIs, contador de productividad, datos del
 * proyecto y desglose del valor.
 *
 * No pide nada: todo sale de la respuesta de proyectos.get que ya tiene el
 * contenedor.
 */
import type { ProyectoDetalle } from '../../api/tipos';
import type { ValorDesglosado } from '../../lib/calculos';
import { inicioEfectivo, productividad } from '../../lib/calculos';
import { fecha, pesos, porcentaje, texto } from '../../lib/formato';
import { Kpi } from '../../componentes/Kpi';
import { Insignia, type Tono } from '../../componentes/Insignia';

type Props = {
  proyecto: ProyectoDetalle;
  valor: ValorDesglosado;
  costos: number;
  cobrado: number;
  saldo: number;
};

/** Semaforo de la seccion 9.3: >= 40% verde, >= 20% azul, < 20% rojo. */
const TONO: Record<'verde' | 'azul' | 'rojo', Tono> = {
  verde: 'exito', azul: 'info', rojo: 'peligro',
};

export default function Resumen({ proyecto, valor, costos, cobrado, saldo }: Props) {
  const margen = valor.total - costos;
  const inicio = inicioEfectivo(proyecto.fecha_inicio, proyecto.hitos);
  const prod = productividad(
    valor.total, margen, proyecto.estado, inicio,
    proyecto.fecha_cierre, proyecto.fecha_termino,
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="mb-2 text-base">Cifras</h2>
        <div className="rejilla-kpis">
          <Kpi etiqueta="Avance" valor={`${proyecto.avance ?? 0}%`} nota="Desde las tareas de primer nivel" />
          <Kpi etiqueta="Valor total" valor={pesos(valor.total)} />
          <Kpi etiqueta="Costos" valor={pesos(costos)} nota={`${proyecto.costos.length} registros`} />
          <Kpi
            etiqueta="Margen bruto"
            valor={pesos(margen)}
            nota={valor.total > 0 ? porcentaje((margen / valor.total) * 100) : undefined}
          />
          <Kpi etiqueta="Cobrado" valor={pesos(cobrado)} nota={`${proyecto.abonos.length} abonos`} />
          <Kpi
            etiqueta="Saldo por cobrar"
            valor={pesos(saldo)}
            tono={saldo > 0 ? 'alerta' : 'exito'}
            estado={saldo > 0 ? 'Pendiente' : saldo < 0 ? 'Pagado de más' : 'Al día'}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-base">
          {prod?.cerrado ? 'Resumen de productividad (proyecto cerrado)' : 'Productividad'}
        </h2>
        {prod ? (
          <div className="rejilla-kpis">
            <Kpi
              etiqueta="Días hábiles"
              valor={prod.dias}
              /* Las dos fechas reales del tramo, no una etiqueta vaga: un
                 proyecto cerrado sin fecha_cierre cuenta hasta la de
                 termino, y decir "al cierre" ahi seria falso. */
              nota={`${fecha(inicio)} → ${fecha(prod.hasta)} · el sábado cuenta`}
            />
            <Kpi etiqueta="Facturación por día" valor={pesos(prod.facturacionDia)} />
            <Kpi etiqueta="Margen por día" valor={pesos(prod.margenDia)} />
            <Kpi
              etiqueta="Margen"
              valor={porcentaje(prod.pctMargen)}
              tono={TONO[prod.semaforo]}
              estado={prod.semaforo === 'verde' ? 'Bueno' : prod.semaforo === 'azul' ? 'Aceptable' : 'Bajo'}
            />
          </div>
        ) : (
          // Las dos condiciones de la seccion 9.3 con las que el bloque no
          // se muestra. Se dice el motivo en vez de pintar ceros.
          <p className="ficha m-0 p-4 text-sm text-[var(--color-texto-suave)]">
            Sin datos de productividad:{' '}
            {valor.total <= 0
              ? 'el proyecto todavía no tiene valor asignado.'
              : 'no hay fecha de inicio, o no ha pasado ningún día hábil desde ella.'}
          </p>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-base">Desglose del valor</h2>
        <div className="ficha p-4">
          <dl className="rejilla-campos">
            <div className="dato-cabecera"><dt>Valor bruto</dt><dd className="cifra">{pesos(valor.bruto)}</dd></div>
            <div className="dato-cabecera">
              <dt>Descuento</dt>
              <dd className="cifra">
                {valor.descuento > 0 ? `− ${pesos(valor.descuento)}` : pesos(0)}
                {proyecto.descuento_tipo === 'porcentaje' && valor.descuento > 0 && (
                  <span className="ms-1 text-xs text-[var(--color-texto-suave)]">
                    ({porcentaje(proyecto.descuento_valor ?? 0)})
                  </span>
                )}
              </dd>
            </div>
            <div className="dato-cabecera"><dt>Neto</dt><dd className="cifra">{pesos(valor.neto)}</dd></div>
            <div className="dato-cabecera"><dt>IVA (19%)</dt><dd className="cifra">{pesos(valor.iva)}</dd></div>
            <div className="dato-cabecera"><dt>Total</dt><dd className="cifra font-semibold">{pesos(valor.total)}</dd></div>
          </dl>
          <p className="mt-3 mb-0 text-xs text-[var(--color-texto-tenue)]">
            El IVA se calcula por diferencia, nunca como neto × 0,19, para que
            neto + IVA sea exactamente el total.
          </p>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-base">Datos del proyecto</h2>
        <div className="ficha p-4">
          <dl className="rejilla-campos">
            <div className="dato-cabecera"><dt>Tipo</dt><dd>{texto(proyecto.tipo)}</dd></div>
            <div className="dato-cabecera"><dt>Encargado</dt><dd>{proyecto.encargado_nombre ?? 'Sin asignar'}</dd></div>
            <div className="dato-cabecera">
              <dt>Prioridad</dt>
              <dd>
                <Insignia tono={proyecto.prioridad === 'Alta' ? 'alerta' : 'neutro'}>
                  {texto(proyecto.prioridad)}
                </Insignia>
              </dd>
            </div>
            <div className="dato-cabecera"><dt>Solicitud</dt><dd>{fecha(proyecto.fecha_solicitud)}</dd></div>
            <div className="dato-cabecera"><dt>Inicio</dt><dd>{fecha(proyecto.fecha_inicio)}</dd></div>
            <div className="dato-cabecera"><dt>Término</dt><dd>{fecha(proyecto.fecha_termino)}</dd></div>
            <div className="dato-cabecera"><dt>Cierre</dt><dd>{fecha(proyecto.fecha_cierre)}</dd></div>
            <div className="dato-cabecera"><dt>Factura</dt><dd>{texto(proyecto.factura)} {proyecto.num_factura}</dd></div>
          </dl>
          {proyecto.descripcion && (
            <p className="mt-3 mb-0 text-sm text-[var(--color-texto-suave)]">{proyecto.descripcion}</p>
          )}
        </div>
      </section>
    </div>
  );
}
