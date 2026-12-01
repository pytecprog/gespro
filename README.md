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
| JS inicial (gzip) | ≤ 150 KB | 88,0 KB |
| CSS inicial (gzip) | ≤ 20 KB | 4,6 KB |
| Llamadas API antes de pintar | ≤ 2 | 1 (`auth.me`) |
| Scroll horizontal entre 320 y 1920 px | ninguno | regla dura en `src/estilos/base.css` |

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
