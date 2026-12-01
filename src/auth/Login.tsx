/**
 * Pantalla de entrada. Credenciales: RUT + clave (seccion 14).
 *
 * La validacion y el limite de intentos viven en Postgres
 * (api_auth_login), asi que aqui no hay logica de autenticacion: solo el
 * formulario y el mensaje que devuelve el servidor.
 */
import { useState } from 'react';
import { useSesion } from './contexto';
import { CampoTexto } from '../componentes/Campo';

export default function Login() {
  const { entrar } = useSesion();
  const [rut, setRut] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      await entrar(rut.trim(), clave);
    } catch (err) {
      // El mensaje viene del servidor: distingue credenciales malas de
      // demasiados intentos, y conviene no reescribirlo aqui.
      setError(err instanceof Error ? err.message : 'No se pudo entrar');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <form onSubmit={onSubmit} className="ficha flex w-full max-w-sm flex-col gap-4 p-6">
        <div className="flex flex-col items-center gap-2">
          <img src="/logo.png" alt="" width={48} height={48} />
          <h1 className="text-lg">GESPRO</h1>
          <p className="m-0 text-sm text-[var(--color-texto-suave)]">Gestión de proyectos · Taller41</p>
        </div>

        <CampoTexto
          etiqueta="RUT"
          name="rut"
          value={rut}
          onChange={(e) => setRut(e.target.value)}
          autoComplete="username"
          inputMode="text"
          placeholder="12345678-9"
          requerido
          autoFocus
        />

        <CampoTexto
          etiqueta="Clave"
          name="clave"
          type="password"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          autoComplete="current-password"
          requerido
        />

        {error && (
          <p role="alert" className="m-0 flex items-start gap-2 text-sm text-[var(--color-peligro)]">
            <span aria-hidden="true">⚠</span>
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primario" disabled={enviando}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
