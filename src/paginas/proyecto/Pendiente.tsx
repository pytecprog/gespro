/**
 * Pestaña declarada pero no construida. Se muestra en vez de ocultarla:
 * la seccion 8.3 fija las nueve pestañas, y el usuario tiene que ver que
 * existe y cuando llega.
 */
export default function Pendiente({ titulo, etapa }: { titulo: string; etapa: number }) {
  return (
    <div className="ficha flex flex-col gap-2 p-5">
      <p className="m-0 flex items-center gap-2 font-medium text-[var(--color-alerta)]">
        <span aria-hidden="true">⌛</span>
        {titulo}: pendiente
      </p>
      <p className="m-0 text-sm text-[var(--color-texto-suave)]">
        Entra en la etapa {etapa} del orden de construcción. Las funciones que
        necesita ya existen en la base.
      </p>
    </div>
  );
}
