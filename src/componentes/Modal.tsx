/**
 * Modal compartido: a pantalla completa en telefono y centrado en
 * escritorio, como pide la seccion 5.
 *
 * Usa <dialog> nativo para no reimplementar el foco atrapado ni el cierre
 * con Escape, que es donde los modales a mano fallan en accesibilidad.
 */
import { useEffect, useRef } from 'react';

type Props = {
  titulo: string;
  abierto: boolean;
  onCerrar: () => void;
  children: React.ReactNode;
  /** Botones del pie. Van pegados abajo para quedar alcanzables con el pulgar. */
  pie?: React.ReactNode;
};

export function Modal({ titulo, abierto, onCerrar, children, pie }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierto && !d.open) d.showModal();
    if (!abierto && d.open) d.close();
  }, [abierto]);

  // Escape dispara 'cancel' en <dialog>: se intercepta para que el estado
  // del padre quede sincronizado y no se reabra al siguiente render.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const cancelar = (e: Event) => { e.preventDefault(); onCerrar(); };
    d.addEventListener('cancel', cancelar);
    return () => d.removeEventListener('cancel', cancelar);
  }, [onCerrar]);

  return (
    <dialog ref={ref} className="modal" aria-label={titulo}>
      <div className="modal-caja">
        <header className="modal-cabecera">
          <h2 className="text-base">{titulo}</h2>
          <button
            type="button"
            className="btn btn-icono btn-plano"
            onClick={onCerrar}
            aria-label="Cerrar"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </header>
        <div className="modal-cuerpo">{children}</div>
        {pie && <footer className="modal-pie">{pie}</footer>}
      </div>
    </dialog>
  );
}
