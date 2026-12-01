/**
 * Formatos chilenos (seccion 5): miles con punto, fechas dd-mm-aaaa en
 * pantalla e ISO en la API, pesos sin decimales.
 */

const PESOS = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});

const MILES = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });

/** Monto en pesos. Un null se muestra como raya, no como $0. */
export function pesos(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return PESOS.format(v);
}

export function miles(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return MILES.format(v);
}

export function porcentaje(v: number | null | undefined, decimales = 0): string {
  if (v === null || v === undefined) return '—';
  return `${v.toFixed(decimales).replace('.', ',')}%`;
}

/**
 * Fecha ISO (aaaa-mm-dd) a dd-mm-aaaa. Se parte la cadena en vez de usar
 * Date: new Date('2026-03-01') se interpreta en UTC y en Chile muestra el
 * dia anterior. Es el mismo error que hoy_santiago() evita en el servidor.
 */
export function fecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  if (!a || !m || !d) return '—';
  return `${d}-${m}-${a}`;
}

/** Fecha de hoy en ISO para los valores por defecto de los formularios. */
export function hoyIso(): string {
  const ahora = new Date();
  const local = new Date(ahora.getTime() - ahora.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/** 12.345.678-5 a partir de 123456785. Deja pasar lo que ya viene con guion. */
export function rut(v: string | null | undefined): string {
  if (!v) return '—';
  const limpio = v.replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return v;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  return `${MILES.format(Number(cuerpo))}-${dv}`;
}
