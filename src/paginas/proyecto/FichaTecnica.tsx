/**
 * Pestaña Ficha tecnica: dos niveles de pares campo/valor libres.
 *
 * ficha_tecnica.get devuelve el arbol completo —familias con sus campos
 * anidados— en UNA consulta. La version PHP hacia una consulta por familia
 * (N+1) y evitarlo es criterio de aceptacion de la seccion 18, asi que aqui
 * no se pide nada por familia.
 *
 * El orden lo asigna el servidor (max + 1) y por eso no se manda.
 */
import { useState } from 'react';
import { consultar, enviar } from '../../api/cliente';
import type { FichaCampo, FichaFamilia, ProyectoDetalle } from '../../api/tipos';
import { useRecurso } from '../../lib/useRecurso';
import { texto } from '../../lib/formato';
import { Cargando, ErrorCarga, Vacio } from '../../componentes/Estados';
import { Modal } from '../../componentes/Modal';
import { CampoTexto } from '../../componentes/Campo';
import { useSesion } from '../../auth/contexto';

type EdicionFamilia = { id?: number; nombre: string };
type EdicionCampo = { id?: number; familia_id: number; campo: string; valor: string };

export default function FichaTecnica({ proyecto }: { proyecto: ProyectoDetalle }) {
  const { esAdmin } = useSesion();
  const ficha = useRecurso(
    () => consultar<FichaFamilia[]>('ficha_tecnica', 'get', { proyecto_id: proyecto.id }),
    [proyecto.id],
  );

  const [familia, setFamilia] = useState<EdicionFamilia | null>(null);
  const [campo, setCampo] = useState<EdicionCampo | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  async function guardarFamilia(e: React.FormEvent) {
    e.preventDefault();
    if (!familia) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar(
        'ficha_tecnica',
        familia.id ? 'update_familia' : 'crear_familia',
        familia.id
          ? { id: familia.id, nombre: familia.nombre }
          : { proyecto_id: proyecto.id, nombre: familia.nombre },
      );
      setFamilia(null);
      ficha.recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function guardarCampo(e: React.FormEvent) {
    e.preventDefault();
    if (!campo) return;
    setErrorForm(null);
    setGuardando(true);
    try {
      await enviar(
        'ficha_tecnica',
        campo.id ? 'update_campo' : 'crear_campo',
        campo.id
          ? { id: campo.id, campo: campo.campo, valor: campo.valor }
          : {
              proyecto_id: proyecto.id, familia_id: campo.familia_id,
              campo: campo.campo, valor: campo.valor,
            },
      );
      setCampo(null);
      ficha.recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function borrarFamilia(f: FichaFamilia) {
    // ficha_campos.familia_id es CASCADE (7.B): borrar la familia se lleva
    // sus campos, y conviene decirlo con el numero delante.
    const aviso = f.campos.length > 0
      ? `¿Eliminar la familia «${f.nombre}»? Se borran también sus ${f.campos.length} campo(s).`
      : `¿Eliminar la familia «${f.nombre}»?`;
    if (!confirm(aviso)) return;
    try {
      await enviar('ficha_tecnica', 'delete_familia', { id: f.id });
      ficha.recargar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo eliminar');
    }
  }

  async function borrarCampo(c: FichaCampo) {
    if (!confirm(`¿Eliminar el campo «${c.campo}»?`)) return;
    try {
      await enviar('ficha_tecnica', 'delete_campo', { id: c.id });
      ficha.recargar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo eliminar');
    }
  }

  if (ficha.error) return <ErrorCarga mensaje={ficha.error} onReintentar={ficha.recargar} />;
  if (ficha.cargando && !ficha.datos) return <Cargando texto="Cargando ficha…" />;

  const familias = ficha.datos ?? [];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-base">Ficha técnica</h2>
        <button
          type="button" className="btn btn-primario ml-auto"
          onClick={() => setFamilia({ nombre: '' })}
        >
          Nueva familia
        </button>
      </div>

      {familias.length === 0 ? (
        <Vacio
          texto="Este proyecto no tiene ficha técnica."
          accion={
            <button type="button" className="btn btn-plano" onClick={() => setFamilia({ nombre: '' })}>
              Crear la primera familia
            </button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {familias.map((f) => (
            <section key={f.id} className="ficha p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">{f.nombre}</h3>
                <span className="text-xs text-[var(--color-texto-suave)]">
                  {f.campos.length} campo(s)
                </span>
                <div className="ml-auto flex flex-wrap gap-2">
                  <button
                    type="button" className="btn btn-plano"
                    onClick={() => setCampo({ familia_id: f.id, campo: '', valor: '' })}
                  >
                    + Campo
                  </button>
                  <button
                    type="button" className="btn btn-plano"
                    onClick={() => setFamilia({ id: f.id, nombre: f.nombre })}
                  >
                    Renombrar
                  </button>
                  {esAdmin && (
                    <button type="button" className="btn btn-peligro" onClick={() => void borrarFamilia(f)}>
                      Eliminar
                    </button>
                  )}
                </div>
              </div>

              {f.campos.length === 0 ? (
                <p className="m-0 text-sm text-[var(--color-texto-suave)]">Sin campos todavía.</p>
              ) : (
                <dl className="rejilla-campos">
                  {f.campos.map((c) => (
                    <div key={c.id} className="dato-cabecera">
                      <dt>{c.campo}</dt>
                      <dd className="flex flex-wrap items-center gap-2">
                        <span>{texto(c.valor)}</span>
                        <button
                          type="button" className="btn btn-plano"
                          onClick={() => setCampo({ id: c.id, familia_id: f.id, campo: c.campo, valor: c.valor ?? '' })}
                        >
                          Editar
                        </button>
                        <button type="button" className="btn btn-peligro" onClick={() => void borrarCampo(c)}>
                          Quitar
                        </button>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          ))}
        </div>
      )}

      <Modal
        titulo={familia?.id ? 'Renombrar familia' : 'Nueva familia'}
        abierto={familia !== null} onCerrar={() => setFamilia(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setFamilia(null)}>Cancelar</button>
            <button type="submit" form="form-familia" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {familia && (
          <form id="form-familia" onSubmit={guardarFamilia} className="flex flex-col gap-3">
            <CampoTexto etiqueta="Nombre de la familia" requerido value={familia.nombre}
              onChange={(e) => setFamilia({ ...familia, nombre: e.target.value })}
              ayuda="Por ejemplo: Dimensiones, Eléctrico, Mobiliario" />
            {errorForm && (
              <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>{errorForm}
              </p>
            )}
          </form>
        )}
      </Modal>

      <Modal
        titulo={campo?.id ? 'Editar campo' : 'Nuevo campo'}
        abierto={campo !== null} onCerrar={() => setCampo(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setCampo(null)}>Cancelar</button>
            <button type="submit" form="form-campo" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {campo && (
          <form id="form-campo" onSubmit={guardarCampo} className="rejilla-campos">
            <CampoTexto etiqueta="Campo" requerido value={campo.campo}
              onChange={(e) => setCampo({ ...campo, campo: e.target.value })} />
            <CampoTexto etiqueta="Valor" value={campo.valor}
              onChange={(e) => setCampo({ ...campo, valor: e.target.value })} />
            {errorForm && (
              <p role="alert" className="m-0 text-sm text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>{errorForm}
              </p>
            )}
          </form>
        )}
      </Modal>
    </>
  );
}
