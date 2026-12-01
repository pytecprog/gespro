/**
 * Formulas de negocio de las secciones 9.1, 9.2 y 9.3.
 *
 * Estan aqui, en el cliente, porque los datos que necesitan ya vienen en la
 * respuesta de proyectos.get (costos y abonos anidados) y no hay endpoint
 * que las devuelva calculadas. No es el antipatron de la seccion 17: no se
 * trae nada extra para sumarlas.
 *
 * Son transcripciones literales de lo que corre en Postgres. Cualquier
 * cambio tiene que hacerse en los dos sitios, o las cifras de la pantalla
 * dejaran de cuadrar con las que usa api_proyectos_cerrar al cerrar.
 */
import type { Abono, Costo, EstadoProyecto, Hito, TipoAjuste } from '../api/tipos';

/** IVA de Chile. Los montos son enteros en pesos. */
const IVA = 1.19;

/**
 * Feriados chilenos de fecha fija, copiados de dias_habiles() en Postgres.
 * Los moviles (Viernes Santo, Glorias Navales trasladadas) NO estan, y es
 * una decision del usuario, no un bug: incluirlos cambiaria las metricas de
 * productividad historicas (apendice 1).
 */
const FERIADOS_FIJOS = new Set([
  '01-01', '05-01', '05-21', '06-29', '08-15',
  '09-18', '09-19', '10-12', '10-31', '11-01', '12-08', '12-25',
]);

/**
 * Fecha de hoy en America/Santiago, el equivalente de hoy_santiago().
 *
 * No se usa la fecha local del equipo: en UTC, entre las 21:00 y medianoche
 * de Chile, el dia cambia antes de tiempo y la duracion de un proyecto sale
 * un dia larga. Es el mismo error que la seccion 6 marca como invariante.
 * 'en-CA' da el formato aaaa-mm-dd.
 */
export function hoySantiago(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

/**
 * Dias habiles entre dos fechas ISO, ambas inclusive.
 *
 * Transcripcion de dias_habiles(p_desde, p_hasta):
 *   extract(isodow FROM d) <= 6  ->  lunes a sabado
 *
 * EL SABADO CUENTA COMO HABIL. Es deliberado: el taller trabaja los
 * sabados (apendice 2). En JS getUTCDay() devuelve 0 para domingo, asi que
 * la condicion equivalente es "no es domingo".
 *
 * Se itera en UTC para que ningun cambio de horario de verano salte o
 * repita un dia.
 */
export function diasHabiles(desde: string | null | undefined, hasta?: string | null): number {
  if (!desde) return 0;
  const ini = desde.slice(0, 10);
  const fin = (hasta ?? hoySantiago()).slice(0, 10);
  // Comparar cadenas ISO equivale a comparar fechas, y evita construir Date
  // solo para descartar el caso.
  if (fin < ini) return 0;

  const d = new Date(`${ini}T00:00:00Z`);
  const tope = new Date(`${fin}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || Number.isNaN(tope.getTime())) return 0;

  let n = 0;
  // Tope de seguridad: una fecha corrupta en la base no debe colgar la
  // pestaña con un bucle de millones de vueltas.
  let vueltas = 0;
  while (d <= tope && vueltas < 20000) {
    if (d.getUTCDay() !== 0 && !FERIADOS_FIJOS.has(d.toISOString().slice(5, 10))) n++;
    d.setUTCDate(d.getUTCDate() + 1);
    vueltas++;
  }
  return n;
}

/**
 * Descuento del proyecto (9.1).
 *
 * Mismo criterio que api_proyectos_cerrar, incluido el guard de > 0: un
 * descuento_tipo con valor 0 no descuenta nada.
 */
export function descuentoMonto(
  bruto: number,
  tipo: TipoAjuste | null | undefined,
  valor: number | null | undefined,
): number {
  const v = valor ?? 0;
  if (v <= 0) return 0;
  if (tipo === 'porcentaje') return Math.round((bruto * v) / 100);
  if (tipo === 'monto') return v;
  return 0;
}

export type ValorDesglosado = {
  /** valor_total de la base: BRUTO, antes de descuento (9.10). */
  bruto: number;
  descuento: number;
  total: number;
  neto: number;
  iva: number;
};

/**
 * Desglose del valor (9.1).
 *
 * El IVA se calcula POR DIFERENCIA, nunca como neto x 0,19, precisamente
 * para que neto + iva = total sea exacto. Es un invariante verificado.
 */
export function desglosarValor(
  bruto: number,
  tipo: TipoAjuste | null | undefined,
  valor: number | null | undefined,
): ValorDesglosado {
  const descuento = descuentoMonto(bruto, tipo, valor);
  // GREATEST(0, ...) como en api_proyectos_cerrar: un descuento mayor que
  // el valor no produce un total negativo.
  const total = Math.max(0, bruto - descuento);
  const neto = Math.round(total / IVA);
  return { bruto, descuento, total, neto, iva: total - neto };
}

export function sumaCostos(costos: readonly Costo[]): number {
  return costos.reduce((s, c) => s + (c.monto_total ?? 0), 0);
}

export function sumaCobrado(abonos: readonly Abono[]): number {
  return abonos.reduce((s, a) => s + (a.monto_recibido ?? 0), 0);
}

/**
 * Fecha de inicio efectiva (9.3): el hito de tipo 'Inicio' con fecha_real
 * si existe, y si no la fecha_inicio del proyecto.
 */
export function inicioEfectivo(
  fechaInicio: string | null | undefined,
  hitos: readonly Hito[],
): string | null {
  const hito = hitos.find((h) => h.tipo_hito === 'Inicio' && h.fecha_real);
  return hito?.fecha_real ?? fechaInicio ?? null;
}

export type Productividad = {
  dias: number;
  facturacionDia: number;
  margenDia: number;
  pctMargen: number;
  semaforo: 'verde' | 'azul' | 'rojo';
  /** El proyecto esta cerrado: la duracion ya no avanza. */
  cerrado: boolean;
  /**
   * Fecha hasta la que se contaron los dias. Se devuelve porque un proyecto
   * cerrado sin fecha_cierre cae en fecha_termino, y la pantalla no puede
   * decir "al cierre" de una fecha de cierre que no existe.
   */
  hasta: string;
};

/**
 * Contador de productividad (9.3).
 *
 * Devuelve null si los dias son menos de 1 o el valor no es positivo: son
 * las dos condiciones con las que el bloque no se muestra. Dividir por cero
 * no es cero.
 */
export function productividad(
  valorTotal: number,
  margenBruto: number,
  estado: EstadoProyecto,
  fechaInicio: string | null,
  fechaCierre: string | null | undefined,
  fechaTermino: string | null | undefined,
): Productividad | null {
  const cerrado = estado === 'Finalizado' || estado === 'Cancelado';
  // Un proyecto cerrado congela su duracion en la fecha de cierre; uno
  // abierto sigue contando hasta hoy.
  const hasta = cerrado ? (fechaCierre ?? fechaTermino ?? null) : null;
  const dias = diasHabiles(fechaInicio, hasta);

  if (dias < 1 || valorTotal <= 0) return null;

  const pctMargen = Math.round((margenBruto / valorTotal) * 100);
  return {
    dias,
    facturacionDia: Math.round(valorTotal / dias),
    margenDia: Math.round(margenBruto / dias),
    pctMargen,
    semaforo: pctMargen >= 40 ? 'verde' : pctMargen >= 20 ? 'azul' : 'rojo',
    cerrado,
    hasta: hasta ?? hoySantiago(),
  };
}

/**
 * Avance que se MUESTRA de una tarea.
 *
 * Replica sincronizar_hoja(), que al guardar fuerza avance = 100 cuando el
 * estado es Completada. Hace falta porque 43 de las 53 tareas completadas
 * que vinieron de MySQL tienen avance = 0: nunca pasaron por la API nueva,
 * asi que la regla no se les aplico. Sin esto la pantalla se contradice —
 * "Completada" con la barra en cero— y ademas contradice al proyecto, cuyo
 * avance se calcula contando ESTADOS, no avances.
 *
 * Solo afecta a la presentacion: no escribe nada. Corregir las filas es un
 * UPDATE de una linea y una decision del usuario.
 */
export function avanceMostrado(
  estado: string | null | undefined,
  avance: number | null | undefined,
): number {
  if (estado === 'Completada') return 100;
  return Math.max(0, Math.min(100, avance ?? 0));
}

export type TotalesPresupuesto = {
  costo: number;
  utilidad: number;
  descuento: number;
  venta: number;
};

/**
 * Totales de un presupuesto.
 *
 * La especificacion dice que utilidad y descuento van en porcentaje o
 * monto, y que total_venta es el precio al cliente con ambos aplicados
 * (9.14), pero no dice sobre QUE base se calcula cada uno. La formula se
 * dedujo de los 10 presupuestos reales de la base:
 *
 *   id 13: costo 305.000, utilidad 120%  -> venta 671.000 = 305.000 x 2,20
 *   id  6: costo 135.000, utilidad monto -> venta 425.000 = 135.000 + 290.000
 *   id  7: costo 2.452.995, utilidad 110%, descuento monto 1.290
 *          -> 2.452.995 x 2,10 = 5.151.289,5 ; menos 1.290 = 5.149.999,5
 *          -> redondeado 5.150.000, que es el total_venta guardado
 *
 * Es decir: la utilidad se aplica SOBRE EL COSTO y el descuento SOBRE EL
 * PRECIO DE VENTA ya con utilidad. Los 10 cuadran.
 */
export function totalesPresupuesto(
  costo: number,
  utilidadTipo: TipoAjuste | null | undefined,
  utilidadValor: number | null | undefined,
  descuentoTipo: TipoAjuste | null | undefined,
  descuentoValor: number | null | undefined,
): TotalesPresupuesto {
  const uv = utilidadValor ?? 0;
  const utilidad = uv <= 0 ? 0
    : utilidadTipo === 'porcentaje' ? (costo * uv) / 100
    : utilidadTipo === 'monto' ? uv
    : 0;

  const base = costo + utilidad;

  const dv = descuentoValor ?? 0;
  const descuento = dv <= 0 ? 0
    : descuentoTipo === 'porcentaje' ? (base * dv) / 100
    : descuentoTipo === 'monto' ? dv
    : 0;

  return {
    costo,
    utilidad: Math.round(utilidad),
    descuento: Math.round(descuento),
    // Se redondea el resultado final, no cada sumando, que es como cuadra
    // el presupuesto 7.
    venta: Math.max(0, Math.round(base - descuento)),
  };
}
