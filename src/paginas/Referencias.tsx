/**
 * Biblioteca de enlaces (seccion 8.10).
 *
 * El filtrado por tipo, familia y texto va al SERVIDOR: la ruta declara
 * los parametros tipo, familia y q, y la busqueda usa ILIKE, no LIKE.
 * MySQL era insensible a mayusculas por collation y Postgres no, asi que
 * al migrar las busquedas se rompieron en silencio (seccion 17). Filtrar
 * aqui en el cliente volveria a esconder ese comportamiento.
 *
 * El resumen con IA existe pero esta apagado por decision del usuario: sin
 * ANTHROPIC_API_KEY la funcion devuelve 503 con el motivo, y la interfaz
 * lo dice en vez de fingir que fallo.
 */
import { useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Referencia } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Modal } from '../componentes/Modal';
import { CampoArea, CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';
import { useSesion } from '../auth/contexto';

const TIPOS = ['Link', 'Proveedor', 'Tutorial', 'Ejemplo', 'Otros'];
const FAMILIAS = ['Overland', 'Camper', 'Muebles', 'Proyectos Especiales', 'Otros'];

export default function Referencias() {
  const { esAdmin } = useSesion();
  const [tipo, setTipo] = useState('');
  const [familia, setFamilia] = useState('');
  const [q, setQ] = useState('');
  const [aplicado, setAplicado] = useState({ tipo: '', familia: '', q: '' });

  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Referencia[]>('referencias', 'list', aplicado),
    [aplicado],
  );

  const [editando, setEditando] = useState<Partial<Referencia> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [resumiendo, setResumiendo] = useState<number | null>(null);

  function buscar(e: React.FormEvent) {
    e.preventDefault();
    setAplicado({ tipo, familia, q });
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setErrorForm(null); setGuardando(true);
    try {
      await enviar('referencias', editando.id ? 'update' : 'create', editando as Record<string, unknown>);
      setEditando(null);
      recargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally { setGuardando(false); }
  }

  async function archivar(r: Referencia) {
    if (!confirm(`¿Archivar «${r.titulo}»? Queda recuperable desde la Papelera.`)) return;
    try { await enviar('referencias', 'archive', { id: r.id }); recargar(); }
    catch (e) { alert(e instanceof Error ? e.message : 'No se pudo archivar'); }
  }

  async function resumir(r: Referencia) {
    setResumiendo(r.id);
    try {
      await enviar('ia_resumen', 'resumen', { url: r.url });
      recargar();
    } catch (e) {
      // El 503 llega con su motivo desde el servidor; se muestra tal cual.
      alert(e instanceof Error ? e.message : 'No se pudo resumir');
    } finally { setResumiendo(null); }
  }

  const columnas: readonly Columna<Referencia>[] = [
    {
      titulo: 'Título',
      celda: (r) => (
        <a href={r.url} target="_blank" rel="noopener noreferrer"
           className="font-medium text-[var(--color-primario)]">
          {r.titulo}
        </a>
      ),
    },
    { titulo: 'Tipo', celda: (r) => <Insignia tono="neutro">{texto(r.tipo)}</Insignia> },
    { titulo: 'Familia', celda: (r) => texto(r.familia) },
    { titulo: 'Tags', celda: (r) => texto(r.tags) },
    { titulo: 'Actualizada', celda: (r) => fecha(r.updated_at) },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (r) => (
        <span className="flex gap-2">
          <button type="button" className="btn btn-plano" onClick={() => setEditando(r)}>Editar</button>
          <button
            type="button" className="btn btn-plano"
            onClick={() => void resumir(r)} disabled={resumiendo === r.id}
          >
            {resumiendo === r.id ? 'Resumiendo…' : 'Resumir con IA'}
          </button>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(r)}>
              Archivar
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Referencias">
        <button
          type="button" className="btn btn-primario"
          onClick={() => setEditando({ titulo: '', url: '', tipo: 'Link', familia: 'Otros' })}
        >
          Nueva referencia
        </button>
      </Encabezado>

      <form onSubmit={buscar} className="rejilla-campos mb-4">
        <CampoTexto etiqueta="Buscar" type="search" value={q}
          onChange={(e) => setQ(e.target.value)} placeholder="Título, tags o notas…" />
        <CampoSelect etiqueta="Tipo" value={tipo} vacio="Todos"
          opciones={TIPOS.map((t) => ({ valor: t, texto: t }))}
          onChange={(e) => setTipo(e.target.value)} />
        <CampoSelect etiqueta="Familia" value={familia} vacio="Todas"
          opciones={FAMILIAS.map((f) => ({ valor: f, texto: f }))}
          onChange={(e) => setFamilia(e.target.value)} />
        <button type="submit" className="btn btn-plano self-end">Filtrar</button>
      </form>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos} clave={(r) => r.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="Ninguna referencia con esos filtros."
        />
      </div>

      {(datos ?? []).some((r) => r.resumen_ia) && (
        <section className="mt-6">
          <h2 className="mb-2 text-base">Resúmenes guardados</h2>
          <div className="flex flex-col gap-2">
            {(datos ?? []).filter((r) => r.resumen_ia).map((r) => (
              <article key={r.id} className="ficha p-3">
                <h3 className="mb-1 text-sm font-semibold">{r.titulo}</h3>
                <p className="m-0 text-sm text-[var(--color-texto-suave)]">{r.resumen_ia}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <Modal
        titulo={editando?.id ? 'Editar referencia' : 'Nueva referencia'}
        abierto={editando !== null} onCerrar={() => setEditando(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" form="form-ref" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {editando && (
          <form id="form-ref" onSubmit={guardar} className="rejilla-campos">
            <CampoTexto etiqueta="Título" requerido value={editando.titulo ?? ''}
              onChange={(e) => setEditando({ ...editando, titulo: e.target.value })} />
            <CampoTexto etiqueta="URL" type="url" requerido value={editando.url ?? ''}
              onChange={(e) => setEditando({ ...editando, url: e.target.value })} />
            <CampoSelect etiqueta="Tipo" value={editando.tipo ?? ''} vacio="—"
              opciones={TIPOS.map((t) => ({ valor: t, texto: t }))}
              onChange={(e) => setEditando({ ...editando, tipo: e.target.value as Referencia['tipo'] })} />
            <CampoSelect etiqueta="Familia" value={editando.familia ?? ''} vacio="—"
              opciones={FAMILIAS.map((f) => ({ valor: f, texto: f }))}
              onChange={(e) => setEditando({ ...editando, familia: e.target.value as Referencia['familia'] })} />
            <CampoTexto etiqueta="Tags" value={editando.tags ?? ''}
              onChange={(e) => setEditando({ ...editando, tags: e.target.value })}
              ayuda="Separados por coma" />
            <CampoArea etiqueta="Notas" value={editando.notas ?? ''}
              onChange={(e) => setEditando({ ...editando, notas: e.target.value })} />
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
