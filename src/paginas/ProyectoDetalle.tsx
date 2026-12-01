/**
 * Detalle de proyecto con pestañas (seccion 8.3).
 *
 * Reemplaza la pagina unica e infinita que apilaba once bloques y los
 * cargaba todos aunque el usuario viniera a ver uno solo.
 *
 * Carga: UNA llamada. proyectos.get devuelve el proyecto con costos,
 * abonos, hitos y planos anidados, asi que cuatro pestañas no cuestan
 * ninguna peticion extra. Adicionales no viene ahi y se pide solo al abrir
 * su pestaña.
 *
 * La pestaña activa vive en el query (?pestana=costos) y no en useState:
 * asi el boton Atras funciona y un enlace a una pestaña concreta se puede
 * compartir.
 */
import { lazy, Suspense } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { consultar, enviar } from '../api/cliente';
import type { ProyectoDetalle as Detalle } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { pesos, texto } from '../lib/formato';
import { desglosarValor, sumaCobrado, sumaCostos } from '../lib/calculos';
import { Cargando, ErrorCarga } from '../componentes/Estados';
import { Insignia, tonoProyecto } from '../componentes/Insignia';
import { Barra } from '../componentes/Kpi';
import { useSesion } from '../auth/contexto';

const Resumen     = lazy(() => import('./proyecto/Resumen'));
const Costos      = lazy(() => import('./proyecto/Costos'));
const Abonos      = lazy(() => import('./proyecto/Abonos'));
const Adicionales = lazy(() => import('./proyecto/Adicionales'));
const Hitos       = lazy(() => import('./proyecto/Hitos'));
const Tareas      = lazy(() => import('./proyecto/Tareas'));
const Compras     = lazy(() => import('./proyecto/Compras'));
const Ficha       = lazy(() => import('./proyecto/FichaTecnica'));
const Planos      = lazy(() => import('./proyecto/Planos'));
const Optims      = lazy(() => import('./proyecto/Optimizaciones'));
const Pendiente   = lazy(() => import('./proyecto/Pendiente'));

type Pestana = { id: string; texto: string; etapa?: number };

const PESTANAS: readonly Pestana[] = [
  { id: 'resumen',        texto: 'Resumen' },
  { id: 'costos',         texto: 'Costos' },
  { id: 'abonos',         texto: 'Abonos' },
  { id: 'adicionales',    texto: 'Adicionales' },
  { id: 'hitos',          texto: 'Hitos' },
  { id: 'tareas',         texto: 'Tareas' },
  { id: 'compras',        texto: 'Compras' },
  { id: 'ficha',          texto: 'Ficha técnica' },
  { id: 'planos',         texto: 'Planos' },
  { id: 'optimizaciones', texto: 'Optimizaciones' },
];

export default function ProyectoDetalle() {
  const { id } = useParams<{ id: string }>();
  const { esAdmin } = useSesion();
  const [params, setParams] = useSearchParams();
  const activa = params.get('pestana') ?? 'resumen';

  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Detalle>('proyectos', 'get', { id: id ?? '' }),
    [id],
  );

  async function cerrar() {
    if (!datos) return;
    // api_proyectos_cerrar hace bastante mas que cambiar el estado:
    // completa todas las tareas, da por pagados los costos pendientes,
    // marca los abonos como Pagado y, si queda saldo, inserta un abono de
    // cierre para cuadrarlo. Nada de eso se deshace solo, asi que la
    // advertencia dice exactamente que va a pasar.
    const valor = desglosarValor(datos.valor_total ?? 0, datos.descuento_tipo, datos.descuento_valor);
    const saldo = valor.total - sumaCobrado(datos.abonos);
    const aviso = [
      `¿Cerrar «${datos.nombre}»?`,
      '',
      'Esta acción además:',
      '• completa todas las tareas y subtareas,',
      '• marca como pagados los costos pendientes,',
      '• pasa los abonos pendientes a Pagado,',
      saldo > 0
        ? `• y registra un abono de cierre por ${pesos(saldo)} para cuadrar el saldo.`
        : '• no registra abono de cierre, porque no queda saldo por cobrar.',
      '',
      'No se deshace sola.',
    ].join('\n');
    if (!confirm(aviso)) return;
    try {
      await enviar('proyectos', 'cerrar', { id: datos.id });
      recargar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo cerrar el proyecto');
    }
  }

  if (error) return <ErrorCarga mensaje={error} onReintentar={recargar} />;
  if (!datos) return <Cargando texto="Cargando proyecto…" />;

  const valor = desglosarValor(datos.valor_total ?? 0, datos.descuento_tipo, datos.descuento_valor);
  const costos = sumaCostos(datos.costos);
  const cobrado = sumaCobrado(datos.abonos);
  // Saldo de UN proyecto: sin acotar a 0. El max(0,...) de la seccion 9.2 es
  // para los agregados de empresa, donde un cliente que pago de mas no debe
  // restar del saldo del resto. Aqui el sobrepago hay que verlo.
  const saldo = valor.total - cobrado;
  const cerrado = datos.estado === 'Finalizado' || datos.estado === 'Cancelado';

  function irA(pestana: string) {
    setParams(pestana === 'resumen' ? {} : { pestana }, { replace: false });
  }

  return (
    <>
      {/* Encabezado fijo: siempre a la vista, como pide la seccion 8.3. */}
      <header className="cabecera-proyecto">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Link to="/proyectos" className="btn btn-plano btn-icono" aria-label="Volver a proyectos">
            <span aria-hidden="true">←</span>
          </Link>
          <h1 className="text-lg">{datos.nombre}</h1>
          <Insignia tono={tonoProyecto(datos.estado)}>{datos.estado}</Insignia>
          <div className="ml-auto flex flex-wrap gap-2">
            {!cerrado && (
              <button type="button" className="btn btn-plano" onClick={() => void cerrar()}>
                Cerrar proyecto
              </button>
            )}
            {esAdmin && <button type="button" className="btn btn-plano" disabled>Archivar</button>}
          </div>
        </div>

        <dl className="rejilla-kpis">
          <div className="dato-cabecera">
            <dt>Cliente</dt>
            <dd>{texto(datos.cliente_nombre)}</dd>
          </div>
          <div className="dato-cabecera">
            <dt>Avance</dt>
            <dd><Barra valor={datos.avance ?? 0} /></dd>
          </div>
          <div className="dato-cabecera">
            <dt>Valor total</dt>
            <dd className="cifra">{pesos(valor.total)}</dd>
          </div>
          <div className="dato-cabecera">
            <dt>Saldo por cobrar</dt>
            <dd className="cifra">
              {pesos(saldo)}
              {saldo < 0 && (
                <span className="ms-2"><Insignia tono="alerta">Pagado de más</Insignia></span>
              )}
            </dd>
          </div>
        </dl>

        <nav className="pestanas" aria-label="Secciones del proyecto">
          {PESTANAS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="pestana"
              aria-current={activa === p.id ? 'page' : undefined}
              onClick={() => irA(p.id)}
            >
              {p.texto}
            </button>
          ))}
        </nav>
      </header>

      <Suspense fallback={<Cargando />}>
        {activa === 'resumen' && (
          <Resumen proyecto={datos} valor={valor} costos={costos} cobrado={cobrado} saldo={saldo} />
        )}
        {activa === 'costos' && <Costos proyecto={datos} onCambio={recargar} />}
        {activa === 'abonos' && <Abonos proyecto={datos} onCambio={recargar} />}
        {activa === 'adicionales' && <Adicionales proyectoId={datos.id} onCambio={recargar} />}
        {activa === 'hitos' && <Hitos proyecto={datos} onCambio={recargar} />}
        {activa === 'tareas' && <Tareas proyecto={datos} onCambio={recargar} />}
        {activa === 'compras' && <Compras proyecto={datos} />}
        {activa === 'ficha' && <Ficha proyecto={datos} />}
        {activa === 'planos' && <Planos proyecto={datos} />}
        {activa === 'optimizaciones' && <Optims proyecto={datos} />}
        {PESTANAS.find((p) => p.id === activa)?.etapa && (
          <Pendiente
            titulo={PESTANAS.find((p) => p.id === activa)!.texto}
            etapa={PESTANAS.find((p) => p.id === activa)!.etapa!}
          />
        )}
      </Suspense>

      {cargando && <p className="mt-3 text-sm text-[var(--color-texto-suave)]">Actualizando…</p>}
    </>
  );
}
