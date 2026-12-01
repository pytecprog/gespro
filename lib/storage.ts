/**
 * Supabase Storage: URLs firmadas para subir y para ver.
 *
 * Por que el archivo no pasa por la funcion: el limite de cuerpo de una
 * Vercel Function es 4,5 MB y el sistema admite planos de hasta 20 MB. Asi
 * que el navegador sube directo a Storage, pero no con una clave: pide aqui
 * una URL firmada de un solo uso, que se genera server-side con service_role.
 * El navegador nunca ve una credencial y el limite de tamaño deja de aplicar.
 *
 * Los buckets son privados. Para mostrar una imagen se firma una URL de
 * lectura de vida corta, en vez de dejar los documentos de clientes
 * accesibles con un enlace permanente.
 */

const BUCKETS = ['planos', 'comprobantes'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Extensiones aceptadas, en linea con allowed_mime_types de los buckets. */
const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function entorno(): { url: string; clave: string } {
  const url = process.env.SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.');
  }
  return { url: url.replace(/\/$/, ''), clave };
}

export function esBucket(v: unknown): v is Bucket {
  return typeof v === 'string' && (BUCKETS as readonly string[]).includes(v);
}

/**
 * Nombre en disco: prefijo, aleatorio y extension. Se genera aqui y no se
 * toma del cliente, para que un nombre de archivo malicioso no pueda
 * escapar del bucket ni pisar un archivo existente.
 */
export function nombreEnDisco(prefijo: string, nombreOriginal: string): {
  nombre: string;
  mime: string;
} | null {
  const ext = (nombreOriginal.split('.').pop() ?? '').toLowerCase();
  const mime = EXT_MIME[ext];
  if (!mime) return null;
  return {
    nombre: `${prefijo}_${Date.now().toString(36)}_${crypto.randomUUID()}.${ext}`,
    mime,
  };
}

/** URL de subida de un solo uso para que el navegador haga el PUT. */
export async function urlDeSubida(bucket: Bucket, ruta: string): Promise<string> {
  const { url, clave } = entorno();
  const r = await fetch(
    `${url}/storage/v1/object/upload/sign/${bucket}/${encodeURIComponent(ruta)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  if (!r.ok) {
    console.error('[GESPRO] Storage no firmo la subida', r.status, await r.text());
    throw new Error('No se pudo preparar la subida del archivo');
  }
  const j = (await r.json()) as { url?: string };
  if (!j.url) throw new Error('No se pudo preparar la subida del archivo');
  return `${url}/storage/v1${j.url}`;
}

/** URL de lectura temporal. Una hora alcanza para ver o descargar. */
export async function urlDeLectura(
  bucket: Bucket,
  ruta: string,
  segundos = 3600,
): Promise<string | null> {
  const { url, clave } = entorno();
  const r = await fetch(
    `${url}/storage/v1/object/sign/${bucket}/${encodeURIComponent(ruta)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: segundos }),
    },
  );
  if (!r.ok) {
    // Lo normal aqui es que el objeto no exista (un registro antiguo cuyo
    // archivo nunca se migro). No es un error que deba cortar la pagina.
    console.error('[GESPRO] Storage no firmo la lectura', bucket, r.status);
    return null;
  }
  const j = (await r.json()) as { signedURL?: string };
  return j.signedURL ? `${url}/storage/v1${j.signedURL}` : null;
}

/** Borra un objeto. Se usa al eliminar un plano, para no dejarlo huerfano. */
export async function borrarObjeto(bucket: Bucket, ruta: string): Promise<void> {
  const { url, clave } = entorno();
  const r = await fetch(`${url}/storage/v1/object/${bucket}/${encodeURIComponent(ruta)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${clave}` },
  });
  if (!r.ok && r.status !== 404) {
    // Se registra pero no se propaga: la fila ya se borro y fallar aqui solo
    // dejaria la UI en un estado raro por un archivo residual.
    console.error('[GESPRO] Storage no borro el objeto', bucket, ruta, r.status);
  }
}
