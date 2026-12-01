/**
 * Sesion del usuario.
 *
 * El rol que vive aqui sirve para no dibujar lo que el usuario no puede
 * usar, pero NO es control de acceso: cada ruta admin la verifica el
 * servidor contra el token (seccion 14). Ocultar un item del menu no
 * protege nada.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { borrarToken, consultar, enviar, guardarToken, leerToken, registrarExpiracion } from '../api/cliente';
import type { Usuario } from '../api/tipos';

type Sesion = {
  usuario: Usuario | null;
  /** true mientras se valida el token guardado, para no parpadear al login. */
  comprobando: boolean;
  esAdmin: boolean;
  entrar: (rut: string, clave: string) => Promise<void>;
  salir: () => void;
};

const Contexto = createContext<Sesion | null>(null);

type RespMe = { loggedIn: boolean; user?: Usuario };
type RespLogin = { ok: true; user: Usuario; token: string };

export function ProveedorSesion({ children }: { children: React.ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [comprobando, setComprobando] = useState(true);

  const salir = useCallback(() => {
    borrarToken();
    setUsuario(null);
    // El servidor no guarda estado de sesion: con JWT el cierre es
    // descartar el token. La llamada queda por simetria y por si algun dia
    // hay lista de revocacion; que falle no debe impedir salir.
    void enviar('auth', 'logout').catch(() => undefined);
  }, []);

  // Un 401 en cualquier peticion significa token expirado o invalido: se
  // cae la sesion y el guardia de rutas manda al login.
  useEffect(() => {
    registrarExpiracion(() => setUsuario(null));
  }, []);

  // Al arrancar se valida el token guardado contra el servidor. Es una sola
  // llamada, dentro del presupuesto de 2 peticiones antes de pintar.
  useEffect(() => {
    if (!leerToken()) {
      setComprobando(false);
      return;
    }
    let vigente = true;
    consultar<RespMe>('auth', 'me')
      .then((r) => { if (vigente) setUsuario(r.loggedIn && r.user ? r.user : null); })
      .catch(() => { if (vigente) setUsuario(null); })
      .finally(() => { if (vigente) setComprobando(false); });
    return () => { vigente = false; };
  }, []);

  const entrar = useCallback(async (rut: string, clave: string) => {
    const r = await enviar<RespLogin>('auth', 'login', { rut, clave });
    guardarToken(r.token);
    setUsuario(r.user);
  }, []);

  const valor = useMemo<Sesion>(
    () => ({ usuario, comprobando, esAdmin: usuario?.rol === 'admin', entrar, salir }),
    [usuario, comprobando, entrar, salir],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSesion(): Sesion {
  const c = useContext(Contexto);
  if (!c) throw new Error('useSesion debe usarse dentro de ProveedorSesion');
  return c;
}
