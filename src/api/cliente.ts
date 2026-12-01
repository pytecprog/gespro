/**
 * Cliente de la API.
 *
 * Unico sitio del frontend que habla con la red. La forma de la URL la fija
 * api/[...ruta].ts: /api/<recurso>?action=<accion>, con los parametros
 * sueltos en el query y el resto en el cuerpo. No se cambia, porque esa
 * funcion esta verificada en produccion y la APK ya publicada la llama asi.
 *
 * La sesion va en la cabecera Authorization, no en cookie: una cookie no
 * sobrevive al WebView de la APK, que es otro origen (seccion 6).
 */

const CLAVE_TOKEN = 'gespro.token';

/** Error con el status HTTP, para que la vista distinga 403 de 500. */
export class ErrorApi extends Error {
  constructor(mensaje: string, readonly status: number) {
    super(mensaje);
    this.name = 'ErrorApi';
  }
}

export function leerToken(): string | null {
  try {
    return localStorage.getItem(CLAVE_TOKEN);
  } catch {
    // Modo privado con almacenamiento bloqueado: se opera sin sesion
    // persistente en vez de reventar al arrancar.
    return null;
  }
}

export function guardarToken(token: string): void {
  try { localStorage.setItem(CLAVE_TOKEN, token); } catch { /* ignorado */ }
}

export function borrarToken(): void {
  try { localStorage.removeItem(CLAVE_TOKEN); } catch { /* ignorado */ }
}

/**
 * Suscriptores al 401. El contexto de sesion se registra aqui para volver
 * al login sin que este modulo tenga que conocer el router.
 */
type AlExpirar = () => void;
let alExpirar: AlExpirar | null = null;
export function registrarExpiracion(fn: AlExpirar): void { alExpirar = fn; }

type Parametros = Record<string, string | number | null | undefined>;

function construirUrl(recurso: string, accion: string, params?: Parametros): string {
  const q = new URLSearchParams({ action: accion });
  for (const [k, v] of Object.entries(params ?? {})) {
    // Un filtro vacio se omite: las funciones SQL usan el patron
    // "aplica el filtro O el filtro viene vacio", y mandar '' obligaria a
    // distinguir vacio de ausente en cada una.
    if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
  }
  return `/api/${recurso}?${q.toString()}`;
}

async function pedir<T>(url: string, init: RequestInit): Promise<T> {
  const token = leerToken();
  const cabeceras = new Headers(init.headers);
  if (token) cabeceras.set('Authorization', `Bearer ${token}`);
  if (init.body) cabeceras.set('Content-Type', 'application/json');

  let r: Response;
  try {
    r = await fetch(url, { ...init, headers: cabeceras });
  } catch {
    // Un fallo de red nunca debe dejar la pantalla en blanco (seccion 5):
    // se convierte en un error con mensaje util para el estado de error.
    throw new ErrorApi('Sin conexión con el servidor. Revisa la red.', 0);
  }

  // Un 401 solo significa token caducado si se envio un token: entonces se
  // borra y se vuelve al login, como exige la seccion 14.
  //
  // En el login no hay token todavia, y ahi el 401 es la respuesta del
  // endpoint a unas credenciales malas (api_auth_login devuelve 401 con
  // "RUT o clave incorrectos", y 429 al quinto intento). Sin esta
  // distincion, equivocarse de clave mostraba "La sesión expiró", que no
  // dice nada util y oculta el aviso de demasiados intentos.
  if (r.status === 401 && token) {
    borrarToken();
    alExpirar?.();
    throw new ErrorApi('La sesión expiró. Vuelve a entrar.', 401);
  }

  const texto = await r.text();
  let datos: unknown = null;
  if (texto) {
    try {
      datos = JSON.parse(texto);
    } catch {
      // La funcion tiene una red de seguridad que siempre responde JSON,
      // pero un error de la plataforma (502 de Vercel) llega como HTML.
      throw new ErrorApi('El servidor devolvió una respuesta ilegible.', r.status);
    }
  }

  if (!r.ok) {
    const mensaje = typeof datos === 'object' && datos !== null && 'error' in datos
      ? String((datos as { error: unknown }).error)
      : `Error ${r.status}`;
    throw new ErrorApi(mensaje, r.status);
  }

  return datos as T;
}

/** Lectura. Los parametros declarados en la tabla de rutas van en el query. */
export function consultar<T>(recurso: string, accion: string, params?: Parametros): Promise<T> {
  return pedir<T>(construirUrl(recurso, accion, params), { method: 'GET' });
}

/**
 * Escritura. El cuerpo entero llega a la funcion SQL como p_datos jsonb, asi
 * que se manda el objeto del formulario tal cual.
 */
export function enviar<T>(
  recurso: string,
  accion: string,
  cuerpo?: Record<string, unknown>,
  params?: Parametros,
): Promise<T> {
  return pedir<T>(construirUrl(recurso, accion, params), {
    method: 'POST',
    body: JSON.stringify(cuerpo ?? {}),
  });
}
