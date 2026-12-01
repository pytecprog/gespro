/**
 * Pestaña Optimizaciones: despieces guardados del proyecto.
 *
 * Solo lectura: el despiece se calcula en la pantalla del Optimizador, que
 * es donde esta el algoritmo y la entrada de piezas. Aqui se consultan los
 * guardados y se puede volver a dibujarlos desde resultado_json.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { consultar } from '../../api/cliente';
import type { ProyectoDetalle } from '../../api/tipos';
import { useRecurso } from '../../lib/useRecurso';
import { fecha, miles, texto } from '../../lib/formato';
import type { Resultado } from '../../lib/optimizador';
import { Cargando, ErrorCarga, Vacio } from '../../componentes/Estados';
import { Insignia } from '../../componentes/Insignia';

type Fila = {
  id: number;
  titulo: string;
  material_nombre: string | null;
  largo_tablero: number;
  ancho_tablero: number;
  espesor_hoja: number | null;
  tableros_necesarios: number | null;
  resultado_json: string | null;
  created_at?: string | null;
};

const PALETA = ['#4c8dff', '#3fb950', '#e3b341', '#f85149', '#a371f7', '#39c5cf', '#db6d28'];

function Dibujo({ fila }: { fila: Fila }) {
  let r: Resultado | null = null;
  try {
    r = fila.resultado_json ? (JSON.parse(fila.resultado_json) as Resultado) : null;
  } catch {
    // Un resultado_json corrupto no debe tumbar la pestaña entera.
    r = null;
  }
  if (!r?.tableros?.length) {
    return (
      <p className="m-0 text-sm text-[var(--color-texto-suave)]">
        No se pudo leer el despiece guardado.
      </p>
    );
  }
  const ids = [...new Set(r.tableros.flatMap((t) => t.colocadas.map((c) => c.piezaId)))];
  return (
    <div className="flex flex-col gap-3">
      {r.tableros.map((t, i) => (
        <svg key={i} viewBox={`0 0 ${fila.largo_tablero} ${fila.ancho_tablero}`}
             className="tablero-svg" role="img"
             aria-label={`Tablero ${i + 1} con ${t.colocadas.length} piezas`}>
          <rect x={0} y={0} width={fila.largo_tablero} height={fila.ancho_tablero}
                fill="var(--color-fondo)" stroke="var(--color-borde)" strokeWidth={4} />
          {t.colocadas.map((c, j) => {
            const color = PALETA[ids.indexOf(c.piezaId) % PALETA.length];
            return (
              <g key={j}>
                <rect x={c.x} y={c.y} width={c.w} height={c.h}
                      fill={color} fillOpacity={0.35} stroke={color} strokeWidth={3} />
                <text x={c.x + c.w / 2} y={c.y + c.h / 2}
                      textAnchor="middle" dominantBaseline="middle"
                      fill="var(--color-texto)"
                      fontSize={Math.max(28, Math.min(c.w, c.h) / 5)}>
                  {c.w}×{c.h}
                </text>
              </g>
            );
          })}
        </svg>
      ))}
    </div>
  );
}

export default function Optimizaciones({ proyecto }: { proyecto: ProyectoDetalle }) {
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Fila[]>('optimizaciones', 'list', { proyecto_id: proyecto.id }),
    [proyecto.id],
  );
  const [abierta, setAbierta] = useState<number | null>(null);

  if (error) return <ErrorCarga mensaje={error} onReintentar={recargar} />;
  if (cargando && !datos) return <Cargando texto="Cargando optimizaciones…" />;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-base">Optimizaciones</h2>
        <Link to="/optimizador" className="btn btn-primario ml-auto">Nuevo despiece</Link>
      </div>

      {(datos ?? []).length === 0 ? (
        <Vacio
          texto="Este proyecto no tiene despieces guardados."
          accion={<Link to="/optimizador" className="btn btn-plano">Ir al optimizador</Link>}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {(datos ?? []).map((o) => (
            <article key={o.id} className="ficha p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{o.titulo}</span>
                <Insignia tono="neutro">{o.tableros_necesarios ?? 0} tablero(s)</Insignia>
                <span className="text-xs text-[var(--color-texto-suave)]">
                  {texto(o.material_nombre)} · {miles(o.largo_tablero)}×{miles(o.ancho_tablero)} mm
                  · corte {o.espesor_hoja ?? 3} mm · {fecha(o.created_at)}
                </span>
                <button
                  type="button" className="btn btn-plano ml-auto"
                  onClick={() => setAbierta(abierta === o.id ? null : o.id)}
                  aria-expanded={abierta === o.id}
                >
                  <span aria-hidden="true">{abierta === o.id ? '▾' : '▸'}</span>
                  Ver despiece
                </button>
              </div>
              {abierta === o.id && <div className="mt-3"><Dibujo fila={o} /></div>}
            </article>
          ))}
        </div>
      )}
    </>
  );
}
