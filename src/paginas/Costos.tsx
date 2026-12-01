/**
 * Costos de toda la empresa (menu Finanzas).
 *
 * costos.list sin proyecto_id devuelve todos con proyecto_nombre por LEFT
 * JOIN. El alta y la edicion viven en la pestaña del proyecto, porque un
 * costo siempre pertenece a uno: aqui es una vista de consulta con filtros.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { consultar } from '../api/cliente';
import type { Costo } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { fecha, pesos, texto } from '../lib/formato';
import { Encabezado } from '../componentes/Armazon';
import { Tabla, type Columna } from '../componentes/Tabla';
import { CampoSelect, CampoTexto } from '../componentes/Campo';
import { Insignia } from '../componentes/Insignia';
import { Kpi } from '../componentes/Kpi';

export default function Costos() {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Costo[]>('costos', 'list'),
  );
  const [busqueda, setBusqueda] = useState('');
  const [pagado, setPagado] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (datos ?? []).filter((c) => {
      if (pagado && (c.pagado ?? 'No') !== pagado) return false;
      const f = c.fecha?.slice(0, 10) ?? '';
      if (desde && (!f || f < desde)) return false;
      if (hasta && (!f || f > hasta)) return false;
      if (!q) return true;
      return [c.descripcion, c.proveedor, c.categoria, c.proyecto_nombre]
        .some((v) => v?.toLowerCase().includes(q));
    });
  }, [datos, busqueda, pagado, desde, hasta]);

  const totales = useMemo(() => {
    const total = filtrados.reduce((s, c) => s + (c.monto_total ?? 0), 0);
    const pag = filtrados.filter((c) => c.pagado === 'Sí')
      .reduce((s, c) => s + (c.monto_total ?? 0), 0);
    return { total, pagado: pag, porPagar: total - pag };
  }, [filtrados]);

  const columnas: readonly Columna<Costo>[] = [
    { titulo: 'Fecha', celda: (c) => fecha(c.fecha) },
    {
      titulo: 'Proyecto',
      celda: (c) => (
        <Link to={`/proyectos/${c.proyecto_id}?pestana=costos`}
              className="text-[var(--color-primario)]">
          {texto(c.proyecto_nombre)}
        </Link>
      ),
    },
    { titulo: 'Categoría', celda: (c) => texto(c.categoria) },
    { titulo: 'Descripción', celda: (c) => texto(c.descripcion) },
    { titulo: 'Proveedor', celda: (c) => texto(c.proveedor) },
    { titulo: 'Neto', numerica: true, celda: (c) => pesos(c.monto_neto) },
    { titulo: 'Total', numerica: true, celda: (c) => <strong>{pesos(c.monto_total)}</strong> },
    {
      titulo: 'Pagado',
      celda: (c) => (
        <Insignia tono={c.pagado === 'Sí' ? 'exito' : 'alerta'}>
          {c.pagado === 'Sí' ? 'Sí' : 'No'}
        </Insignia>
      ),
    },
  ];

  return (
    <>
      <Encabezado titulo="Costos" />

      <div className="rejilla-campos mb-4">
        <CampoTexto etiqueta="Buscar" type="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Descripción, proveedor, proyecto…" />
        <CampoSelect etiqueta="Pagado" value={pagado} vacio="Todos"
          opciones={[{ valor: 'Sí', texto: 'Sí' }, { valor: 'No', texto: 'No' }]}
          onChange={(e) => setPagado(e.target.value)} />
        <CampoTexto etiqueta="Desde" type="date" value={desde}
          onChange={(e) => setDesde(e.target.value)} />
        <CampoTexto etiqueta="Hasta" type="date" value={hasta}
          onChange={(e) => setHasta(e.target.value)} />
      </div>

      <div className="rejilla-kpis mb-4">
        <Kpi etiqueta="Total" valor={pesos(totales.total)} nota={`${filtrados.length} registros`} />
        <Kpi etiqueta="Pagado" valor={pesos(totales.pagado)} />
        <Kpi etiqueta="Por pagar" valor={pesos(totales.porPagar)}
          tono={totales.porPagar > 0 ? 'alerta' : 'exito'}
          estado={totales.porPagar > 0 ? 'Pendiente' : 'Al día'} />
      </div>

      <div className="ficha overflow-hidden p-0 md:p-1">
        <Tabla
          columnas={columnas} filas={datos ? filtrados : null} clave={(c) => c.id}
          cargando={cargando} error={error} onReintentar={recargar}
          textoVacio="Ningún costo con esos filtros."
        />
      </div>

      <p className="mt-3 text-xs text-[var(--color-texto-tenue)]">
        Los costos se crean y editan dentro de su proyecto.
      </p>
    </>
  );
}
