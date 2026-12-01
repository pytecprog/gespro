/**
 * Token de sesion firmado (JWT).
 *
 * Reemplaza las sesiones PHP ($_SESSION + cookie), que no sobreviven ni al
 * modelo serverless ni a un WebView de otro origen: la cookie SameSite=Lax
 * del esquema anterior se descartaba. Con Bearer token la misma API sirve a
 * la web y a la APK sin cambios.
 *
 * Aqui solo se firma y se verifica. La validacion de credenciales vive en
 * Postgres (api_auth_login), junto al limite de intentos.
 */
import { SignJWT, jwtVerify } from 'jose';

export type Usuario = {
  id: number;
  rut: string;
  nombre: string;
  rol: 'admin' | 'operador';
};

// Una semana. Es de uso diario, pero guarda datos de clientes: una
// expiracion corta limita la ventana si roban el token.
const VIGENCIA = '7d';

function secreto(): Uint8Array {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) {
    throw new Error('Falta JWT_SECRET (minimo 32 caracteres) en el entorno.');
  }
  return new TextEncoder().encode(s);
}

export async function emitir(u: Usuario): Promise<string> {
  return new SignJWT({ rut: u.rut, nombre: u.nombre, rol: u.rol })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(u.id))
    .setIssuedAt()
    .setExpirationTime(VIGENCIA)
    .sign(secreto());
}

/**
 * Usuario a partir del header Authorization, o null si falta, expiro o es
 * invalido. Recibe el valor del header ya extraido (y no el request) porque
 * en el runtime de Node de Vercel los headers son un objeto plano, no un
 * Headers con .get().
 */
export async function usuarioDe(authorization: string): Promise<Usuario | null> {
  const h = authorization ?? '';
  if (!h.startsWith('Bearer ')) return null;

  try {
    const { payload } = await jwtVerify(h.slice(7), secreto());
    return {
      id: Number(payload.sub),
      rut: String(payload.rut ?? ''),
      nombre: String(payload.nombre ?? ''),
      rol: payload.rol === 'admin' ? 'admin' : 'operador',
    };
  } catch {
    return null;
  }
}
