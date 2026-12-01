/**
 * Rutas de la aplicacion.
 *
 * Cada pantalla entra con lazy(): el presupuesto de la seccion 5 es 150 KB
 * de JS inicial, y el optimizador, los KPIs y los informes no deben
 * descargarse hasta que se entra en ellos. Eso es imposible con el modelo
 * anterior de un solo archivo.
 */
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useSesion } from './auth/contexto';
import { Armazon } from './componentes/Armazon';
import { Cargando } from './componentes/Estados';
import Login from './auth/Login';

const Dashboard     = lazy(() => import('./paginas/Dashboard'));
const Clientes      = lazy(() => import('./paginas/Clientes'));
const Proyectos     = lazy(() => import('./paginas/Proyectos'));
const ProyectoDetalle = lazy(() => import('./paginas/ProyectoDetalle'));
const Equipo        = lazy(() => import('./paginas/Equipo'));
const Materiales    = lazy(() => import('./paginas/Materiales'));
const Gantt         = lazy(() => import('./paginas/Gantt'));
const Presupuestos  = lazy(() => import('./paginas/Presupuestos'));
const Deudas        = lazy(() => import('./paginas/Deudas'));
const Optimizador   = lazy(() => import('./paginas/Optimizador'));
const PresupuestoEditor = lazy(() => import('./paginas/PresupuestoEditor'));
const EnConstruccion = lazy(() => import('./paginas/EnConstruccion'));

export default function App() {
  const { usuario, comprobando } = useSesion();

  // Mientras se valida el token guardado no se decide nada: pintar el login
  // aqui lo haria parpadear en cada recarga con sesion valida.
  if (comprobando) return <Cargando texto="Comprobando sesión…" />;

  // Guardia de rutas. El 401 del cliente de API vacia la sesion, asi que
  // una sesion caida llega sola a esta rama.
  if (!usuario) return <Login />;

  return (
    <Armazon>
      <Suspense fallback={<Cargando />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/clientes" element={<Clientes />} />
          <Route path="/proyectos" element={<Proyectos />} />
          <Route path="/proyectos/:id" element={<ProyectoDetalle />} />
          <Route path="/equipo" element={<Equipo />} />
          <Route path="/materiales" element={<Materiales />} />
          <Route path="/gantt"      element={<Gantt />} />
          <Route path="/presupuestos" element={<Presupuestos />} />
          <Route path="/deudas"     element={<Deudas />} />
          <Route path="/optimizador" element={<Optimizador />} />
          <Route path="/presupuestos/:id" element={<PresupuestoEditor />} />

          {/* Pendientes de las etapas 6 a 13 del orden de construccion.
              Cada una declara que trae, para que la pantalla diga en que
              esta en vez de dar un 404. */}
          <Route path="/costos"      element={<EnConstruccion titulo="Costos" etapa={5} />} />
          <Route path="/cuentas"     element={<EnConstruccion titulo="Cuentas Contables" etapa={4} />} />
          <Route path="/informes"    element={<EnConstruccion titulo="Informes" etapa={11} />} />
          <Route path="/kpis"        element={<EnConstruccion titulo="KPIs Financieros" etapa={11} />} />
          <Route path="/plantillas"  element={<EnConstruccion titulo="Productos estándar" etapa={7} />} />
          <Route path="/referencias" element={<EnConstruccion titulo="Referencias" etapa={4} />} />
          <Route path="/usuarios"    element={<EnConstruccion titulo="Usuarios" etapa={4} />} />
          <Route path="/papelera"    element={<EnConstruccion titulo="Papelera" etapa={4} />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Armazon>
  );
}
