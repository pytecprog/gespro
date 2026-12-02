# GESPRO v4

Sistema de gestión de Taller41: proyectos, presupuestos, costos, cobros,
deudas, informes y optimizador de corte.

El contrato funcional completo está en [ESPECIFICACION.md](ESPECIFICACION.md).
Ante cualquier duda de cálculo, la fórmula escrita ahí manda.

## Arquitectura

| Capa | Qué es |
|---|---|
| Frontend | React + TypeScript + Vite, con `lazy()` por ruta |
| API | Una sola Vercel Function (`api/[...ruta].ts`) con tabla de despacho |
| Lógica de negocio | ~149 funciones Postgres `api_*` en Supabase |
| Archivos | Supabase Storage, buckets privados con URL firmada |
| App móvil | Capacitor con `server.url` al sitio desplegado |

La API no se reescribió: concentra ~146 rutas en una función porque el plan
Hobby de Vercel limita a 12, y toda la aritmética del negocio vive en SQL,
probada contra datos reales.

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:5173
```

`vite.config.ts` manda `/api` al despliegue de Vercel, así que no hacen falta
secretos en la máquina local. Para apuntar a otro backend:

```bash
GESPRO_API=https://otro-despliegue.vercel.app npm run dev
```

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | `tsc -b` y build de producción a `dist/` |
| `npm run typecheck` | Solo comprobación de tipos |
| `npm run preview` | Sirve `dist/` localmente |

## Presupuesto de rendimiento

La sección 5 de la especificación fija límites que se miden, no se estiman:

| Métrica | Límite | Estado |
|---|---|---|
| JS inicial (gzip) | ≤ 150 KB | 88,2 KB |
| CSS inicial (gzip) | ≤ 20 KB | 5,0 KB |
| Llamadas API antes de pintar | ≤ 2 | 1 (`auth.me`) |
| Pantallas del menú construidas | 17 | 17 |
| Scroll horizontal entre 320 y 1920 px | ninguno | regla dura en `src/estilos/base.css` |

## Qué está verificado contra la base real

No son estimaciones: cada cifra se comparó con lo que devuelve Postgres.

| Qué | Cómo |
|---|---|
| `dias_habiles` | 11 rangos contra la función SQL, incluidos el 18-19 de septiembre, un año bisiesto, un domingo suelto y un rango invertido |
| Valor, descuento y margen | Los 14 proyectos vivos, 5 comprobaciones cada uno, con `neto + IVA = total` exacto |
| Totales de presupuesto | Los 10 presupuestos reales contra su `total_venta` guardado |
| Guardado atómico | Presupuesto de prueba con un bloque de 6 líneas más una suelta: el servidor emparejó las 6 con su bloque, dejó la suelta en NULL y recalculó el subtotal del bloque (285.250) desde las líneas guardadas. Archivado después; los 10 reales intactos |
| Traspaso al aprobar (migración 0014) | Aprobación completa de un presupuesto de prueba: la lista de compras salió con sus 7 precios reales sumando 306.250, y la pestaña mostró «Presupuestado $306.250» donde antes había $0. Proyecto y presupuesto de prueba archivados después; los datos reales, en sus cifras de partida |
| Responsive | Las 23 rutas a 320 px, una por una, sin scroll horizontal |

Antes de esa prueba, `pyg_presupuesto_productos` tenía **cero filas**: el
camino de bloques nunca se había ejercitado con datos reales.

## Despliegue

El sitio vive en [gespro-xi.vercel.app](https://gespro-xi.vercel.app) y se
construye desde este repositorio con `npm run build`: assets estáticos a
`dist/` más una única función en `api/[...ruta].ts`.

Las variables de entorno (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`JWT_SECRET`) viven solo en el proyecto de Vercel. Nunca en el repositorio
ni en el bundle del cliente.

La APK no se recompila al cambiar la interfaz: apunta a `server.url`, así
que se despliega una vez y todos los teléfonos quedan al día. Se descarga
desde `/GestProyectos.apk`, servida con el Content-Type de paquete Android
para que el teléfono ofrezca instalarla.

## Estructura

```
api/[...ruta].ts     Función única con la tabla de despacho recurso.accion
lib/                 rpc (PostgREST), token (JWT), storage, externo
src/api/             Cliente tipado y tipos del dominio
src/componentes/     Tabla→tarjetas, modal, campos, KPI, estados, armazón
src/paginas/         Una por ruta, cargadas con lazy()
src/estilos/         tokens.css y base.css: el único sitio con medidas
supabase/migrations/ Esquema y funciones SQL
herramientas/        Scripts locales de un solo uso (migración, iconos)
```
