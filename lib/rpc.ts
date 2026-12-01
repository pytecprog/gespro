/**
 * Llama funciones de Postgres a traves de PostgREST, con la clave
 * service_role.
 *
 * Por que RPC y no una conexion directa a Postgres: la contraseña de la base
 * no es obtenible por las herramientas disponibles, y la service_role si.
 * Resulto mejor de lo esperado: la logica en SQL se puede probar contra la
 * base real antes de desplegar nada.
 *
 * service_role ignora RLS, que es justo lo que permite tener RLS activo sin
 * politicas (ver supabase/migrations/0002). Las funciones son SECURITY
 * INVOKER, asi que una llamada con la clave anon chocaria con RLS; ademas se
 * les revoco EXECUTE a PUBLIC (ver 0005).
 */
const BASE = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

export class ErrorRpc extends Error {
  constructor(
    mensaje: string,
    readonly status: number,
    readonly detalle?: unknown,
  ) {
    super(mensaje);
  }
}

export async function rpc<T = unknown>(
  fn: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  if (!BASE || !KEY) {
    throw new ErrorRpc('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY', 500);
  }

  const r = await fetch(`${BASE}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });

  const texto = await r.text();

  if (!r.ok) {
    // El detalle va al log de Vercel, no al cliente: un error de PostgREST
    // revela nombres de funciones y columnas.
    console.error('[GESPRO] fallo RPC', { fn, status: r.status, cuerpo: texto });
    throw new ErrorRpc('Error interno del servidor', 500, texto);
  }

  return texto ? (JSON.parse(texto) as T) : (null as T);
}
