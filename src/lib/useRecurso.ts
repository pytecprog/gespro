/**
 * Carga de un recurso con sus tres estados explicitos: cargando, vacio y
 * error. La seccion 5 los exige en todo listado, y un error de red nunca
 * debe dejar la pantalla en blanco.
 */
import { useCallback, useEffect, useState } from 'react';
import { ErrorApi } from '../api/cliente';

export type Recurso<T> = {
  datos: T | null;
  cargando: boolean;
  error: string | null;
  recargar: () => void;
};

export function useRecurso<T>(
  cargar: () => Promise<T>,
  dependencias: readonly unknown[] = [],
): Recurso<T> {
  const [datos, setDatos] = useState<T | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fn = useCallback(cargar, dependencias);

  const ejecutar = useCallback(() => {
    let vigente = true;
    setCargando(true);
    setError(null);
    fn()
      .then((r) => { if (vigente) setDatos(r); })
      .catch((e: unknown) => {
        // El 401 ya lo gestiono el cliente (borra el token y vuelve al
        // login); mostrar aqui su mensaje solo pondria un error sobre una
        // pantalla que se esta desmontando.
        if (e instanceof ErrorApi && e.status === 401) return;
        if (vigente) setError(e instanceof Error ? e.message : 'Error inesperado');
      })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [fn]);

  useEffect(ejecutar, [ejecutar]);

  return { datos, cargando, error, recargar: ejecutar };
}
