/**
 * Armazon de la aplicacion: barra lateral en escritorio, cajon lateral en
 * telefono (seccion 8).
 *
 * La agrupacion del menu se conserva tal cual porque refleja como piensa el
 * usuario. Los items marcados admin se ocultan por comodidad; la proteccion
 * real la hace el servidor en cada ruta (seccion 14).
 */
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSesion } from '../auth/contexto';

type Item = { a: string; texto: string; admin?: boolean };
type Grupo = { titulo: string; admin?: boolean; items: Item[] };

const MENU: Grupo[] = [
  { titulo: '', items: [{ a: '/', texto: 'Dashboard' }] },
  {
    titulo: 'Proyectos',
    items: [
      { a: '/proyectos', texto: 'Proyectos' },
      { a: '/presupuestos', texto: 'Presupuestos' },
      { a: '/clientes', texto: 'Clientes' },
    ],
  },
  {
    titulo: 'Finanzas',
    items: [
      { a: '/costos', texto: 'Costos' },
      { a: '/cuentas', texto: 'Cuentas Contables' },
      { a: '/deudas', texto: 'Pagos pendientes' },
    ],
  },
  {
    titulo: 'Análisis',
    items: [
      { a: '/informes', texto: 'Informes' },
      { a: '/gantt', texto: 'Gantt' },
      { a: '/kpis', texto: 'KPIs Financieros', admin: true },
    ],
  },
  {
    titulo: 'Herramientas',
    items: [
      { a: '/optimizador', texto: 'Optimizador' },
      { a: '/materiales', texto: 'Materiales' },
      { a: '/plantillas', texto: 'Productos estándar', admin: true },
      { a: '/referencias', texto: 'Referencias' },
      { a: '/equipo', texto: 'Equipo de trabajo' },
    ],
  },
  {
    titulo: 'Sistema',
    admin: true,
    items: [
      { a: '/usuarios', texto: 'Usuarios' },
      { a: '/papelera', texto: 'Papelera' },
    ],
  },
];

export function Armazon({ children }: { children: React.ReactNode }) {
  const { usuario, esAdmin, salir } = useSesion();
  const [cajonAbierto, setCajonAbierto] = useState(false);
  const { pathname } = useLocation();

  // Navegar cierra el cajon: dejarlo abierto tapa la pantalla a la que
  // acabas de entrar.
  useEffect(() => { setCajonAbierto(false); }, [pathname]);

  const grupos = MENU
    .filter((g) => !g.admin || esAdmin)
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.admin || esAdmin) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="armazon" data-cajon={cajonAbierto ? 'abierto' : 'cerrado'}>
      <header className="armazon-barra">
        <button
          type="button"
          className="btn btn-icono btn-plano armazon-hamburguesa"
          onClick={() => setCajonAbierto((v) => !v)}
          aria-expanded={cajonAbierto}
          aria-controls="menu-principal"
          aria-label={cajonAbierto ? 'Cerrar menú' : 'Abrir menú'}
        >
          <span aria-hidden="true">☰</span>
        </button>
        <span className="font-semibold">GESPRO</span>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-sm text-[var(--color-texto-suave)] sm:inline">
            {usuario?.nombre}
            {esAdmin && ' · admin'}
          </span>
          <button type="button" className="btn btn-plano" onClick={salir}>Salir</button>
        </div>
      </header>

      <nav id="menu-principal" className="armazon-menu" aria-label="Navegación principal">
        {grupos.map((g) => (
          <div key={g.titulo || 'inicio'} className="mb-3">
            {g.titulo && (
              <h2 className="mb-1 px-3 text-xs font-semibold tracking-wide text-[var(--color-texto-tenue)] uppercase">
                {g.titulo}
              </h2>
            )}
            <ul className="m-0 list-none p-0">
              {g.items.map((i) => (
                <li key={i.a}>
                  <NavLink to={i.a} end={i.a === '/'} className="enlace-menu">
                    {i.texto}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}

        {/* Enlace fijo de descarga de la APK (seccion 16). Se sirve desde la
            raiz con Content-Type de paquete Android para que el telefono
            ofrezca instalarla. Se oculta dentro de la propia APK, donde no
            tiene sentido. */}
        <a className="enlace-menu mt-2 text-xs" href="/GestProyectos.apk" download>
          Descargar app para Android
        </a>
      </nav>

      {/* Capa que cierra el cajon al tocar fuera. Solo existe en telefono. */}
      <button
        type="button"
        className="armazon-velo"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => setCajonAbierto(false)}
      />

      <main className="armazon-contenido">{children}</main>
    </div>
  );
}

/** Encabezado de pantalla, con su titulo y acciones. */
export function Encabezado({ titulo, children }: { titulo: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <h1 className="text-xl">{titulo}</h1>
      {children && <div className="ml-auto flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
