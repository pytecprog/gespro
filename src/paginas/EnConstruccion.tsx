/**
 * Pantalla declarada pero no construida todavia.
 *
 * Existe en vez de un 404 porque el menu de la seccion 8 se conserva
 * completo: el usuario tiene que ver que la pantalla esta prevista y en que
 * etapa del orden de construccion entra, no que la aplicacion se rompio.
 */
import { Encabezado } from '../componentes/Armazon';

const ETAPAS: Record<number, string> = {
  4: 'Mantenedores',
  5: 'Proyectos',
  6: 'Tareas y Gantt',
  7: 'Presupuestos',
  9: 'Deudas',
  10: 'Optimizador',
  11: 'Informes y KPIs',
};

export default function EnConstruccion({ titulo, etapa }: { titulo: string; etapa: number }) {
  return (
    <>
      <Encabezado titulo={titulo} />
      <div className="ficha flex flex-col gap-2 p-5">
        <p className="m-0 flex items-center gap-2 font-medium text-[var(--color-alerta)]">
          <span aria-hidden="true">⌛</span>
          Pantalla pendiente
        </p>
        <p className="m-0 text-sm text-[var(--color-texto-suave)]">
          Corresponde a la etapa {etapa} del orden de construcción
          {ETAPAS[etapa] ? ` (${ETAPAS[etapa]})` : ''} de la especificación.
          Los datos y las funciones que necesita ya están en la base; falta la interfaz.
        </p>
      </div>
    </>
  );
}
