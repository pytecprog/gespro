/**
 * Lista de presupuestos (seccion 8.4): estado y total.
 *
 * El total que se muestra es total_venta, no total: es el precio al cliente
 * con utilidad y descuento ya aplicados, y manda sobre total (9.14).
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { consultar, enviar } from '../api/cliente';
import type { EstadoPresupuesto, Presupuesto } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, pesos, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { Insignia, type Tono } from '../componentes/Insignia';
import { CampoTexto } from '../componentes/Campo';
import { useSesion } from '../auth/contexto';

const ESTADOS: readonly EstadoPresupuesto[] = ['Borrador', 'Enviado', 'Aprobado', 'Rechazado'];

function tono(estado: EstadoPresupuesto): Tono {
  switch (estado) {
    case 'Aprobado':  return 'exito';
    case 'Enviado':   return 'info';
    case 'Rechazado': return 'peligro';
    default:          return 'neutro';
  }
}

export default function Presupuestos() {
  const { esAdmin } = useSesion();
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Presupuesto[]>('presupuestos', 'list'),
  );
  const [busqueda, setBusqueda] = useState('');
  const [estados, setEstados] = useState<readonly EstadoPresupuesto[]>(ESTADOS);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (datos ?? []).filter((p) => {
      if (!estados.includes(p.estado)) return false;
      if (!q) return true;
      return [p.titulo, p.cliente_nombre].some((v) => v?.toLowerCase().includes(q));
    });
  }, [datos, busqueda, estados]);

  function alternar(e: EstadoPresupuesto) {
    setEstados((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));
  }

  async function archivar(p: Presupuesto) {
    if (!confirm(`¿Archivar «${p.titulo}»? Queda recuperable desde la Papelera.`)) return;
    try {
      await enviar('presupuestos', 'archive', { id: p.id });
      recargar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo archivar');
    }
  }

  const columnas: readonly Columna<Presupuesto>[] = [
    {
      titulo: 'Título',
      celda: (p) => (
        <Link to={`/presupuestos/${p.id}`} className="font-medium text-[var(--color-primario)]">
          {p.titulo}
        </Link>
      ),
    },
    { titulo: 'Cliente', celda: (p) => texto(p.cliente_nombre) },
    { titulo: 'Fecha', celda: (p) => fecha(p.fecha) },
    { titulo: 'Validez', celda: (p) => fecha(p.fecha_validez) },
    {
      titulo: 'Estado',
      celda: (p) => (
        <span className="flex flex-wrap items-center gap-1">
          <Insignia tono={tono(p.estado)}>{p.estado}</Insignia>
          {/* Un presupuesto aprobado queda bloqueado y solo lo edita un
              admin (9.7). Se marca aqui para no descubrirlo al entrar. */}
          {p.bloqueado === 1 && <Insignia tono="alerta">Bloqueado</Insignia>}
        </span>
      ),
    },
    { titulo: 'Costo', numerica: true, celda: (p) => pesos(p.total_costo) },
    { titulo: 'Total al cliente', numerica: true, celda: (p) => <strong>{pesos(p.total_venta)}</strong> },
    {
      titulo: 'Acciones',
      sinEtiqueta: true,
      celda: (p) => (
        <span className="flex gap-2">
          <Link to={`/presupuestos/${p.id}`} className="btn btn-plano">Abrir</Link>
          {esAdmin && (
            <button type="button" className="btn btn-peligro" onClick={() => void archivar(p)}>
              Archivar
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Presupuestos">
        <Link to="/presupuestos/nuevo" className="btn btn-primario">Nuevo presupuesto</Link>
      </Encabezado>

      <div className="mb-3 max-w-sm">
        <CampoTexto
          etiqueta="Buscar" type="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Título o cliente…"
        />
      </div>

      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
        {ESTADOS.map((e) => {
          const activo = estados.includes(e);
          return (
            <button
              key={e} type="button" aria-pressed={activo}
              className={activo ? 'btn btn-primario' : 'btn btn-plano'}
              onClick={() => alternar(e)}
            >
              <span aria-hidden="true">{activo ? '✓' : '+'}</span>
              {e}
            </button>
          );
        })}
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos ? filtrados : null} clave={(p) => p.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="Ningún presupuesto con esos filtros."
        />
      </div>
    </>
  );
}
