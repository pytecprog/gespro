/**
 * Papelera (seccion 8.11, solo admin): lo archivado, por tipo, con
 * restaurar y eliminar definitivamente.
 *
 * La seccion 7 lista TRECE tablas con borrado logico, pero solo NUEVE
 * tienen endpoint .trash en la tabla de rutas. Faltan compras_proyecto,
 * tareas, activos_herramientas y activos_vehiculos: se archivan pero no
 * hay forma de listarlas ni recuperarlas. Se dice abajo en la pantalla en
 * vez de dejar creer que la papelera lo cubre todo.
 *
 * CUIDADO con el borrado definitivo de un PROYECTO. La seccion 7.B dice
 * que las claves foraneas son RESTRICT para proteger el historial
 * financiero, pero api_proyectos_delete las esquiva: borra a mano tareas,
 * planos, hitos, ABONOS, COSTOS, adicionales, valor, optimizaciones, ficha
 * y compras, y solo despues borra el proyecto. Los presupuestos son la
 * unica excepcion: se desvinculan (proyecto_id = NULL), no se borran.
 *
 * Es decir, no se bloquea: se lleva por delante los cobros y los gastos
 * del proyecto. Comprobado borrando uno de prueba. Por eso el aviso
 * enumera lo que va a desaparecer en vez de prometer una proteccion que
 * la funcion no aplica.
 */
import { useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import { useRecurso } from '../lib/useRecurso';
import { fecha, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Cargando, ErrorCarga } from '../componentes/Estados';

type Tipo = { recurso: string; titulo: string; campo: string };

/** Los nueve recursos con endpoint .trash, en el orden del menu. */
const TIPOS: readonly Tipo[] = [
  { recurso: 'clientes',     titulo: 'Clientes',        campo: 'nombre' },
  { recurso: 'proyectos',    titulo: 'Proyectos',       campo: 'nombre' },
  { recurso: 'presupuestos', titulo: 'Presupuestos',    campo: 'titulo' },
  { recurso: 'adicionales',  titulo: 'Adicionales',     campo: 'descripcion' },
  { recurso: 'costos',       titulo: 'Costos',          campo: 'descripcion' },
  { recurso: 'abonos',       titulo: 'Abonos',          campo: 'concepto' },
  { recurso: 'fechas',       titulo: 'Hitos',           campo: 'descripcion' },
  { recurso: 'deudas',       titulo: 'Deudas',          campo: 'acreedor' },
  { recurso: 'referencias',  titulo: 'Referencias',     campo: 'titulo' },
];

const SIN_PAPELERA = ['Compras de proyecto', 'Tareas', 'Herramientas', 'Vehículos'];

type Fila = Record<string, unknown> & { id: number; deleted_at?: string | null };

function GrupoPapelera({ tipo }: { tipo: Tipo }) {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Fila[]>(tipo.recurso, 'trash'),
    [tipo.recurso],
  );
  const [ocupado, setOcupado] = useState<number | null>(null);

  async function restaurar(f: Fila) {
    setOcupado(f.id);
    try { await enviar(tipo.recurso, 'restore', { id: f.id }); recargar(); }
    catch (e) { alert(e instanceof Error ? e.message : 'No se pudo restaurar'); }
    finally { setOcupado(null); }
  }

  async function eliminar(f: Fila) {
    const nombre = String(f[tipo.campo] ?? `#${f.id}`);
    // Borrar un proyecto NO se bloquea: api_proyectos_delete arrastra sus
    // abonos y costos. El aviso tiene que decirlo con esas palabras.
    const extra = tipo.recurso === 'proyectos'
      ? '\n\nSe borrarán también sus abonos, costos, tareas, hitos, planos, '
        + 'adicionales, compras y ficha técnica. Los presupuestos no se '
        + 'borran: solo quedan desvinculados.'
      : '';
    if (!confirm(
      `¿Eliminar definitivamente «${nombre}»?\n\nEsto NO se puede deshacer.${extra}`,
    )) return;
    setOcupado(f.id);
    try { await enviar(tipo.recurso, 'delete', { id: f.id }); recargar(); }
    catch (e) { alert(e instanceof Error ? e.message : 'No se pudo eliminar'); }
    finally { setOcupado(null); }
  }

  if (error) return <ErrorCarga mensaje={`${tipo.titulo}: ${error}`} onReintentar={recargar} />;
  if (cargando && !datos) return <Cargando texto={`Cargando ${tipo.titulo.toLowerCase()}…`} />;
  if ((datos ?? []).length === 0) return null;

  return (
    <section className="mb-5">
      <h2 className="mb-2 text-base">
        {tipo.titulo}{' '}
        <span className="cifra text-sm font-normal text-[var(--color-texto-suave)]">
          ({datos?.length})
        </span>
      </h2>
      <div className="flex flex-col gap-2">
        {(datos ?? []).map((f) => (
          <article key={f.id} className="ficha flex flex-wrap items-center gap-2 p-3">
            <span className="font-medium">{texto(String(f[tipo.campo] ?? ''))}</span>
            {typeof f.proyecto_nombre === 'string' && (
              <span className="text-sm text-[var(--color-texto-suave)]">{f.proyecto_nombre}</span>
            )}
            <span className="text-xs text-[var(--color-texto-tenue)]">
              Archivado {fecha(f.deleted_at)}
            </span>
            <span className="ml-auto flex gap-2">
              <button
                type="button" className="btn btn-plano"
                onClick={() => void restaurar(f)} disabled={ocupado === f.id}
              >
                Restaurar
              </button>
              <button
                type="button" className="btn btn-peligro"
                onClick={() => void eliminar(f)} disabled={ocupado === f.id}
              >
                Eliminar
              </button>
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function Papelera() {
  return (
    <>
      <Encabezado titulo="Papelera" />

      <p className="mb-4 text-sm text-[var(--color-texto-suave)]">
        Lo archivado sigue existiendo y se puede recuperar. Eliminar es
        definitivo: en un proyecto se lleva además sus abonos, costos y
        demás registros asociados.
      </p>

      {TIPOS.map((t) => <GrupoPapelera key={t.recurso} tipo={t} />)}

      <p className="ficha mt-6 p-3 text-xs text-[var(--color-texto-tenue)]">
        Esta papelera cubre nueve tipos. {SIN_PAPELERA.join(', ')} también se
        archivan, pero la API no expone con qué listarlos ni recuperarlos, así
        que no aparecen aquí. Sale con cuatro funciones nuevas en la base.
      </p>
    </>
  );
}
