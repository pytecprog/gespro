# GESPRO v4 — Especificación para reconstrucción

> **Qué es este documento.** El contrato funcional completo del sistema de gestión
> de Taller41. Está escrito para entregárselo a un agente de código (o a un
> desarrollador) como única fuente de verdad: todo lo que el sistema debe hacer,
> cómo debe calcular cada cifra, y qué errores de la versión actual no debe repetir.
>
> **Cómo usarlo.** Las secciones 1 a 6 son contexto y restricciones: léelas antes de
> escribir código. Las secciones 7 a 16 son el inventario funcional: son el alcance,
> y nada de ahí es opcional. La sección 17 es la lista de lo que está mal hoy y no
> debe volver. La 18 son los criterios con los que se acepta el resultado. La 19 es
> el orden de construcción y la 20, la migración de datos.
>
> **Las tres secciones que no se pueden saltar**, porque contienen lo que no se
> deduce leyendo el código viejo:
> - **7.B — Relaciones entre tablas.** Incluye 16 columnas `*_id` que relacionan de
>   verdad pero **sin clave foránea declarada**. Un sistema nuevo no las descubriría.
> - **9 — Cálculos y reglas.** Las fórmulas exactas, con sus casos borde.
> - **17 — Lo que no se debe repetir.** Diez errores concretos que ya costaron caro.
>
> **Regla general:** ante cualquier duda de cálculo, la fórmula escrita en este
> documento manda. Están transcritas del sistema en producción y están
> verificadas contra datos reales.

---

## 1. El negocio en una página

Taller41 es un taller chileno de camperización y habilitación de vehículos
(campers, overland, muebles a medida, proyectos especiales). Opera con un equipo
pequeño y un volumen de proyectos simultáneos bajo pero de ticket alto y duración
larga (semanas a meses).

El sistema cubre el ciclo completo de un trabajo:

```
Cliente → Presupuesto → (aprobación) → Proyecto → Ejecución → Cierre
                │                          │
                │                          ├── Tareas (avance)
                │                          ├── Compras (vs. presupuestado)
                │                          ├── Costos (gasto real)
                │                          ├── Abonos (cobros)
                │                          ├── Ficha técnica
                │                          └── Planos e imágenes
                │
                └── Optimizador de corte (despiece de tableros)

En paralelo: Pagos pendientes (deudas), Plan de cuentas, KPIs financieros, Informes
```

Hay dos roles: **admin** (dueño: ve KPIs financieros, plan de cuentas, usuarios,
papelera, aprueba presupuestos) y **operador** (taller: proyectos, tareas, costos,
compras, sin acceso a lo financiero agregado).

**El sistema es la contabilidad de gestión real del taller.** No es un CRM
decorativo: las cifras que muestra se usan para decidir precios, aceptar trabajos
y pagar cuentas. Un cálculo equivocado tiene consecuencias de plata. Por eso las
fórmulas de este documento no son sugerencias.

---

## 2. Alcance de la reconstrucción

**Importante, y conviene decidirlo antes de empezar.**

El sistema actual tiene dos mitades de calidad muy distinta:

| Capa | Estado | Recomendación |
|---|---|---|
| **Datos y lógica** — 29 tablas Postgres + ~146 funciones SQL (`api_*`) con toda la aritmética del negocio | Sólida. Probada contra datos reales. Corrigió tres bugs que la versión PHP tenía en producción. | **Conservar.** Reescribirla es tirar trabajo bueno y arriesgarse a reintroducir errores de cálculo. |
| **Interfaz** — un único `index.html` de 440 KB que genera todo el HTML concatenando strings | Es el origen de todas las quejas: peso, pantallas que se salen del viewport, mantenimiento imposible. | **Rehacer entera.** |

La reconstrucción recomendada es **del frontend, sobre la base de datos existente**.
Este documento especifica el sistema *completo* de todos modos, para que sirva
también si se decide rehacer todo: las fórmulas y reglas de las secciones 9 a 13
son la parte que no se puede perder, venga de donde venga.

Si se rehace también la capa de datos, el esquema de la sección 7 y las fórmulas
de la 9 a la 13 son el contrato que la nueva implementación debe cumplir.

---

## 3. Diagnóstico de la versión actual

No es opinión: son mediciones del archivo en producción.

| Medición | Valor actual | Por qué importa |
|---|---|---|
| Tamaño del frontend | **440 KB** en un solo `index.html` | Se descarga entero antes de ver la primera pantalla. En 4G del taller son segundos de espera en cada arranque sin caché. |
| Estilos inline (`style="…"`) | **1.387** | Ninguno responde a media queries. Es la causa directa de que las pantallas se salgan del viewport. |
| `onclick=` inline | **294** | Obliga a que toda función sea global; impide dividir el código. |
| Media queries | **3** en 5.185 líneas | Cubren la barra lateral y dos grids. Todo el resto del layout es de ancho fijo. |
| `grid-template-columns:repeat(4,1fr)` inline | 6 ocurrencias (+ 6 de 3, 1 de 5) | Cuatro columnas fijas en un teléfono: **esto es lo que se sale de la pantalla.** |
| Llamadas API al arrancar | **11**, de las cuales 5 en paralelo y 6 **secuenciales** | El arranque espera seis viajes de red en fila. |
| Datos cargados al arrancar | Todos los proyectos, costos, abonos y tareas, completos | Se filtra y pagina en el cliente. Crece sin techo con la antigüedad del taller. |

### Los tres problemas de fondo

**1. El layout no es responsive, es de escritorio con parches.**
Las tres media queries arreglan la barra lateral y la grilla de KPIs. Pero los
anchos reales están en atributos `style` inline, a los que las media queries no
llegan. El detalle de proyecto apila `grid-template-columns:repeat(4,1fr)`,
`repeat(3,1fr)` y tablas de 8 columnas: en un teléfono eso desborda, y es
exactamente el síntoma reportado.

**2. El peso viene de la arquitectura, no del contenido.**
440 KB no son datos ni imágenes: es HTML generado por concatenación de strings con
los estilos repetidos en cada fila de cada tabla. La misma declaración de estilo
aparece cientos de veces porque no hay clases. No se arregla minificando; se
arregla con hojas de estilo y componentes.

**3. El detalle de proyecto es una sola página infinita.**
Hoy muestra, apilado verticalmente y todo a la vez: KPIs de avance/valor/margen,
contador de productividad, planos, info, valor, compras, optimizaciones,
adicionales, costos, ficha técnica y tareas. Se carga completo aunque el usuario
venga a ver una sola cosa. Debe pasar a pestañas con carga por demanda.

---

## 4. Stack y restricciones

### Restricciones duras (no negociables)

- **Sin hosting propio y sin cPanel.** El usuario no tiene ni quiere contratar
  hosting. Nada de PHP, nada de servidor persistente.
- **Plan gratuito.** Vercel Hobby y Supabase free tier. El límite de Hobby a
  **12 funciones serverless** obliga a concentrar la API (ver abajo).
- **Debe funcionar como web y como app de teléfono.** Misma base de código.
- **Chile:** pesos chilenos sin decimales, IVA 19%, zona horaria
  `America/Santiago`, RUT como identificador de persona.

### Stack

| Pieza | Elección | Motivo |
|---|---|---|
| Hosting | Vercel | Ya está, es gratis, despliega desde GitHub. |
| Base de datos | Supabase (Postgres) | Ya está, con los datos migrados. |
| Archivos | Supabase Storage | Buckets privados con URLs firmadas. |
| Frontend | **React + TypeScript + Vite**, o **Next.js App Router** | Lo que importa es que haya componentes y hojas de estilo reales, no que sea un framework concreto. Next.js es lo más natural en Vercel. |
| Estilos | Tailwind, o CSS modules con design tokens | Obligatorio: **cero estilos inline con medidas**. |
| App móvil | Capacitor con `server.url` apuntando al sitio | La APK es un envoltorio delgado: se despliega una vez y todos los teléfonos quedan actualizados sin reinstalar. |

### La API: una sola función con despacho interno

El plan Hobby de Vercel limita a 12 funciones serverless. El sistema tiene ~146
rutas. **No se puede hacer un archivo por endpoint.**

La solución que ya funciona y debe conservarse: una única función catch-all
(`api/[...ruta].ts`) con una tabla de despacho que mapea `recurso.accion` a una
función de Postgres, declarando por ruta si requiere admin, si es POST, y qué
parámetros toma:

```ts
type Ruta = {
  fn: string;          // función Postgres a invocar
  admin?: boolean;     // exige rol admin
  post?: boolean;      // solo POST
  cuerpo?: boolean;    // pasa el body completo como p_datos jsonb
  params?: string[];   // parámetros de query string permitidos
  usuario?: boolean;   // inyecta el id del usuario autenticado
  rolAdmin?: boolean;  // inyecta si es admin (para reglas que dependen del rol)
};
```

**Regla de seguridad crítica:** el id del usuario y su rol se toman **siempre del
token verificado en el servidor, nunca del cuerpo de la petición.** Si vinieran
del cliente serían falsificables y cualquier operador podría actuar como admin.

La lógica de negocio vive en funciones de Postgres, invocadas vía PostgREST RPC
(`POST /rest/v1/rpc/<fn>`) con la clave `service_role` desde el servidor.

---

## 5. Requisitos no funcionales

Estos son los que motivan la reconstrucción. Son medibles y se verifican en la
aceptación.

### Peso y carga

| Métrica | Objetivo |
|---|---|
| JS inicial (gzip) | **≤ 150 KB** |
| CSS inicial (gzip) | ≤ 20 KB |
| Tiempo a primera pantalla útil, 4G simulada | ≤ 2,5 s |
| Llamadas API antes de pintar la primera pantalla | **≤ 2** |

Cómo se consigue:
- Dividir el código por ruta (`lazy` + `Suspense`). El optimizador de corte, los
  KPIs y los informes **no** se descargan hasta que se entra en ellos.
- Ninguna vista carga datos de otra vista. Hoy el arranque trae todos los costos y
  abonos para calcular saldos del dashboard; eso debe resolverlo un endpoint de
  resumen en el servidor.
- Paginación y filtrado **en el servidor**, no en el cliente.

### Responsive: el requisito central

**Regla dura: ninguna pantalla produce scroll horizontal entre 320 px y 1920 px de
ancho.** Se verifica una por una.

- Mobile first: se diseña a 360 px y se expande, no al contrario.
- **Cero medidas en atributos `style`.** Toda dimensión, en hoja de estilo o
  utilidades.
- Las grillas de KPIs usan `repeat(auto-fit, minmax(…, 1fr))`, nunca un número
  fijo de columnas.
- **Tablas anchas en teléfono: se convierten en tarjetas, no en scroll horizontal.**
  Cada fila pasa a ser una ficha con etiqueta y valor. El scroll horizontal en
  tabla es el parche actual y es lo que hay que eliminar.
- Las áreas táctiles mínimas, 44×44 px. Los botones `btn-sm` actuales son
  inaccesibles con el dedo.
- Modales: a pantalla completa en teléfono, centrados en escritorio.
- Probar en el ancho real de la APK, que es donde más duele.

### Accesibilidad y robustez

- Navegación completa por teclado; foco visible.
- Contraste AA en texto y en los colores de estado (el semáforo de KPIs no puede
  comunicar solo por color: lleva icono o texto).
- Todo listado tiene sus tres estados explícitos: cargando, vacío, error.
- Un error de red nunca deja la pantalla en blanco.
- Formatos chilenos: miles con punto, fechas `dd-mm-aaaa` en pantalla, ISO en la API.

---

## 6. Invariantes técnicas heredadas

Decisiones ya tomadas y verificadas contra producción. Romperlas reintroduce bugs
que ya se pagaron una vez.

| Invariante | Por qué |
|---|---|
| Las funciones Postgres son **`SECURITY INVOKER`**, nunca `DEFINER` | `DEFINER` haría un túnel por encima de RLS. |
| Toda migración cierra con `REVOKE ALL … FROM PUBLIC` + `GRANT EXECUTE … TO service_role` | Postgres concede EXECUTE a PUBLIC al crear una función. Sin el revoke, queda expuesta. |
| RLS activo en las 29 tablas, con cero políticas | El acceso es solo por `service_role` desde el servidor; ninguna tabla se expone al cliente. |
| **`hoy_santiago()`, nunca `now()::date`** | En UTC, entre las 21:00 y medianoche de Chile, `now()::date` da el día siguiente. Fechas de pago y vencimiento mal registradas. |
| **`ILIKE`, nunca `LIKE`**, en búsquedas de texto | MySQL es case-insensitive por collation; Postgres no. Al migrar, las búsquedas se rompían en silencio. |
| Sesión por **JWT (HS256, 7 días) en cabecera `Authorization`** | Las cookies no sobreviven al modelo serverless ni al WebView de la APK (otro origen). |
| Subida de archivos con **URL firmada directa a Storage** | El límite de cuerpo de una función Vercel es 4,5 MB; los archivos llegan a 20 MB. Además mantiene la clave `service_role` en el servidor. |
| El nombre del archivo en disco **se genera en el servidor** | Un nombre malicioso del cliente podría escapar del bucket. |
| El service worker **nunca cachea `/api/`** | Datos financieros obsoletos servidos desde caché. |
| Convención de error: `{"__error": "mensaje", "__status": 400}` | Permite a las funciones SQL devolver errores HTTP sin excepciones. |
| jsonb: `COALESCE(jsonb_agg(…), '[]')` y `COUNT(…)::int` | Sin el COALESCE, una lista vacía devuelve `null` en vez de `[]` y el cliente revienta. |
| **`.vercelignore` es un límite de seguridad** | Todo lo que queda en la raíz del deployment se sirve por URL. Sin esa lista, el dump con RUTs, contactos y `usuarios.clave_hash` sería descargable. Mantener excluidos: `.env*`, `*.sql`, dumps, `supabase/`, `*.md`, `uploads/`, el proyecto de la app y los fuentes de iconos. |

---

## 7. Modelo de datos

29 tablas. Columnas en `snake_case`. Ids `integer GENERATED BY DEFAULT AS IDENTITY`.
Montos `numeric(14,0)` — **pesos chilenos sin decimales**, y eso significa que los
totales redondean a peso entero (comportamiento deliberado, heredado de MariaDB).

Los flags son `smallint CHECK (x IN (0,1))`, no boolean, y los enums son
`text CHECK (… IN (…))`. Si se rehace el esquema puede modernizarse, pero hay que
migrar los datos y ajustar el cliente.

### Borrado lógico

Las tablas con `deleted_at timestamptz` usan borrado lógico y alimentan la
**Papelera**: `clientes`, `proyectos`, `adicionales`, `fechas_hitos`, `abonos`,
`costos`, `compras_proyecto`, `tareas`, `presupuestos`, `deudas`, `referencias`,
`activos_herramientas`, `activos_vehiculos`.

Patrón de tres acciones, todas restringidas a admin:
- `archive` → `deleted_at = now()` (recuperable)
- `restore` → `deleted_at = NULL`
- `delete` → borrado físico definitivo

`materiales` y `pyg_plantillas` usan `activo = 0/1` en vez de `deleted_at`, porque
los presupuestos ya emitidos siguen apuntando a ellos y no deben verse afectados.

### Maestros

**`clientes`** — `rut` (único), `nombre`*, `tipo` (Empresa|PYME|Persona|Público),
`contacto`, `telefono`, `email`, `direccion`, `ciudad`, `region`,
`estado` (Activo|Inactivo|Potencial), `notas`, `deleted_at`

**`trabajadores`** — `rut`* (único), `nombre`*, `cargo`, `telefono`, `email`,
`estado` (Activo|Inactivo), `fecha_inicio`, `afp`, `salud`,
`seguro_cesantia` (Sí|No), `sueldo_base`, `comisiones numeric(5,2)`

**`usuarios`** — `rut`* (único), `nombre`*, `clave_hash`*, `rol` (admin|operador),
`estado` (activo|inactivo). La columna `session_id` es vestigial del control de
sesión PHP: **eliminarla en la reconstrucción.**

**`materiales`** — `nombre`*, `largo`*, `ancho`* (ambos en mm), `descripcion`,
`activo`. Es el catálogo de tableros del optimizador. **Solo medidas, sin precio.**

**`pyg_cuentas`** — plan de cuentas. `codigo`*, `nombre`*, `clase`*, `grupo`*,
`clasif_kpi` (operativo|financiero|depreciacion|impuesto|na),
`liquidez` (corriente|no_corriente|na), `activo`.
Regla E-23: **niveles 1 y 2 inmutables; nivel 3 con código ≥ 50 editable.**

**`pyg_plantillas`** — catálogo de Productos Estándar. `nombre`*, `marca`,
`modelo`, `generacion`, `categoria`, `activo`.

**`pyg_plantilla_items`** — el BOM de cada producto estándar. `plantilla_id`*,
`descripcion`*, `cantidad_unitaria`, `unidad`, `valor_unitario`, `cuenta_id`, `orden`.

### Proyectos (eje del sistema)

**`proyectos`** — `cliente_id`*, `fecha_solicitud`, `encargado_id` → trabajadores,
`nombre`*, `descripcion`, `tipo`,
`estado` (Planificación|En ejecución|Pausado|Finalizado|Cancelado),
`avance smallint` (0-100, **calculado, nunca escrito a mano**),
`prioridad` (Alta|Normal|Baja), `fecha_inicio`, `fecha_termino`, `fecha_cierre`,
`factura` (Sí|No), `num_factura`, `observaciones`, `valor_total`,
`descuento_tipo` (porcentaje|monto), `descuento_valor`, `deleted_at`

**`valor_proyecto`** — 1:1 con proyecto (`proyecto_id` único). `valor_base`,
`valor_neto`, `iva`, `valor_total`, `moneda`, `tipo_contrato`, `num_contrato`,
`fecha_contrato`, `garantia`, `pct_retencion`, `monto_retencion`,
`estado_contrato`, `modificaciones`

**`adicionales`** — trabajos extra sobre un proyecto en curso. `proyecto_id`*,
`descripcion`*, `valor_total`, `valor_neto`, `iva`, `fecha`, `deleted_at`

**`fechas_hitos`** — `proyecto_id`*, `tipo_hito`, `descripcion`, `fecha_plan`,
`fecha_real`, `dias_diferencia`, `estado` (Pendiente|Completado|Atrasado),
`responsable`, `impacto` (Alto|Medio|Bajo), `deleted_at`

**`tareas`** — árbol de **exactamente dos niveles**. `proyecto_id`*,
`tarea_padre_id` (NULL = primer nivel), `descripcion`*, `responsable_id`,
`fecha_limite`, `fecha_inicio`, `duracion_dias`,
`prioridad` (Normal|Alta|Urgente), `estado` (Pendiente|En curso|Completada),
`avance smallint`, `orden`, `deleted_at`

**`costos`** — gasto real. `proyecto_id`*, `cuenta_id`, `categoria`,
`subcategoria`, `descripcion`, `proveedor`, `rut_proveedor`, `factura` (Sí|No),
`num_factura`, `fecha`, `monto_neto`, `iva`, `monto_total`, `pagado` (Sí|No),
`fecha_pago`, `comprobante`, `deleted_at`

**`abonos`** — cobros al cliente. `proyecto_id`*, `cuenta_id`, `num_cuota`, `tipo`,
`concepto`, `fecha_venc`, `fecha_recep`, `monto_esperado`, `monto_recibido`,
`diferencia`, `forma_pago`, `num_documento`,
`estado` (Pendiente|Pagado|Parcial|Atrasado|Anulado), `deleted_at`

**`compras_proyecto`** — lista de compras con presupuestado vs. real.
`proyecto_id`*, `cuenta_id`, `presupuesto_item_id`, `descripcion`*,
`cantidad_ppto`, `precio_unit_ppto`, `subtotal_ppto`, `cantidad_real`,
`precio_unit_real`, `subtotal_real`,
`estado` (Pendiente|Comprado parcial|Comprado), `proveedor`, `fecha_compra`,
`notas`, **`es_referencia smallint`**, `presupuesto_id`, `deleted_at`

> `es_referencia = 1` marca ítems traídos de un presupuesto **solo como
> comparación**, que no cuentan como compras propias del proyecto. Esta distinción
> atraviesa todos los KPIs de compras.

**`ficha_familias`** / **`ficha_campos`** — ficha técnica, dos niveles de
pares campo/valor libres por proyecto. Familias con `nombre` y `orden`; campos con
`familia_id`, `proyecto_id`, `campo`, `valor`, `orden`.

**`planos`** — `proyecto_id`*, `nombre_orig`*, `nombre_disco`* (ruta del objeto en
Storage), `tipo_archivo`, `tamano_kb`, `subido_por`

### Presupuestos

**`presupuestos`** — `cliente_id`, `proyecto_id`, `cuenta_id`, `titulo`*, `fecha`,
`fecha_validez`, `estado` (Borrador|Enviado|Aprobado|Rechazado),
**`bloqueado smallint`**, `total`, `notas`,
`utilidad_tipo` (porcentaje|monto), `utilidad_valor`,
`descuento_tipo` (porcentaje|monto), `descuento_valor`,
`total_costo`, `total_venta`, `detalle_cliente`, `imagen_url`, `deleted_at`

**`pyg_presupuesto_productos`** — bloques de Producto Estándar dentro de un
presupuesto. `presupuesto_id`*, `plantilla_id`, **`nombre_producto`*** (snapshot:
editar la plantilla no altera presupuestos ya emitidos), `cantidad`, `subtotal`,
`orden`

**`presupuesto_items`** — líneas. `presupuesto_id`*, `presupuesto_producto_id`,
`modificado smallint`, `cuenta_id`, `descripcion`, `cantidad`,
`cantidad_unitaria` (snapshot de la plantilla), `precio_unit`,
**`precio_compra`** (el costo real), `costo_total`, `subtotal`, `orden`

> Cuidado: `precio_unit` está en 0 en todas las filas reales. El campo de costo que
> se usa es **`precio_compra`**.

### Finanzas

**`deudas`** — compromisos de pago.
**`naturaleza` (Variable|Fijo|Amortizable|Proveedor) es el campo que determina
toda la aritmética** (ver 9.6). `acreedor`*, `descripcion`, `valor_cuota`,
`cuotas_total`, `cuotas_pagadas`, `monto_base`, `saldo_proveedor`,
`dia_vencimiento` (**acotado 1-28** para que exista en febrero),
`periodicidad` (Semanal|Quincenal|Mensual|Semestral), `fecha_inicio`, `fecha_fin`,
`estado` (Activo|Pausado|Liquidado), `deleted_at`

**`deuda_cuotas`** — `deuda_id`*, `numero`*, `cuotas_total`, `monto`,
`fecha_venc`*, `estado` (Pendiente|Pagado), `fecha_pago`, `notas_pago`

**`deuda_abonos`** — abonos a cuenta de proveedor. `deuda_id`*, `monto`, `fecha`*,
`descripcion`, `comprobante`

**`pyg_presupuesto`** — presupuesto contable mensual por cuenta.
`empresa_id`*, `cuenta_id`*, `anio`*, `mes`*, `monto`*, único por los cuatro.

### Resto

**`optimizaciones`** — resultado guardado de un despiece. `titulo`*, `material_id`,
`proyecto_id`, `presupuesto_id`, `material_nombre`, `largo_tablero`*,
`ancho_tablero`*, `espesor_hoja` (default 3,00 mm), **`piezas_json`***,
**`resultado_json`***, `tableros_necesarios`

> Los nombres de columna son `piezas_json` y `resultado_json`. La versión PHP
> insertaba en `piezas`, `tableros` y `resultado` — columnas que nunca existieron —
> y por eso **guardar una optimización devolvía siempre error 500**. Bug real, ya
> corregido. No reintroducirlo.

**`referencias`** — biblioteca de enlaces. `titulo`*, `url`*,
`tipo` (Link|Proveedor|Tutorial|Ejemplo|Otros),
`familia` (Overland|Camper|Muebles|Proyectos Especiales|Otros), `tags`, `notas`,
`resumen_ia`, `creado_por`, `updated_at` (por trigger), `deleted_at`

**`activos_herramientas`** — `nombre`*, `marca`, `modelo`, `num_serie`, `tipo`,
`estado` (Operativa|En mantención|Dada de baja), `ubicacion`, `fecha_adq`,
`deleted_at`

**`activos_vehiculos`** — `patente`*, `marca`*, `modelo`*, `anio`, `tipo`,
`km_actuales`, `estado` (Operativo|En mantención|Dado de baja), `deleted_at`

> Las dos tablas de activos **no registran monto de compra**. Es la causa de que
> los KPIs de CAPEX, patrimonio y endeudamiento no se puedan calcular (ver 11).
> Agregar un campo de valor de adquisición desbloquearía cuatro KPIs: es la mejora
> de mayor retorno por esfuerzo de todo el sistema.

**`login_intentos`** — `rut`*, `exitoso`*, `ip`, `creado_en`. Limitador de fuerza
bruta (ver 14).

---

## 7.B Relaciones entre tablas

### Forma del modelo

```
clientes ──┬──< proyectos >──── trabajadores (encargado)
           │        │
           │        ├──1:1── valor_proyecto
           │        ├──< adicionales
           │        ├──< abonos ──────────> pyg_cuentas
           │        ├──< costos ──────────> pyg_cuentas
           │        ├──< fechas_hitos
           │        ├──< compras_proyecto ─> pyg_cuentas
           │        │         └───────────> presupuesto_items  (trazabilidad)
           │        ├──< tareas ──┬──> trabajadores (responsable)
           │        │             └──< tareas  (autorreferencia, 2 niveles)
           │        ├──< ficha_familias ──< ficha_campos
           │        ├──< planos ──────────> usuarios (subido_por)
           │        └──< optimizaciones ──> materiales
           │
           └──< presupuestos ──┬──< pyg_presupuesto_productos ──> pyg_plantillas
                               │              │
                               └──< presupuesto_items
                                  (una línea cuelga de un bloque, o es suelta)

deudas ──┬──< deuda_cuotas
         └──< deuda_abonos

pyg_plantillas ──< pyg_plantilla_items ──> pyg_cuentas
pyg_cuentas ──< pyg_presupuesto

Sin relación con el resto: activos_herramientas, activos_vehiculos, referencias,
login_intentos
```

### Las 23 claves foráneas declaradas

**La acción de borrado importa:** define qué se lleva consigo un borrado físico
desde la Papelera.

| Tabla.columna | Apunta a | Al borrar el padre |
|---|---|---|
| `proyectos.cliente_id` *(NOT NULL)* | `clientes` | **RESTRICT** — bloquea |
| `proyectos.encargado_id` | `trabajadores` | **RESTRICT** — bloquea |
| `valor_proyecto.proyecto_id` *(NOT NULL, **UNIQUE** → 1:1)* | `proyectos` | RESTRICT |
| `abonos.proyecto_id` *(NOT NULL)* | `proyectos` | RESTRICT |
| `costos.proyecto_id` *(NOT NULL)* | `proyectos` | RESTRICT |
| `fechas_hitos.proyecto_id` *(NOT NULL)* | `proyectos` | RESTRICT |
| `planos.proyecto_id` *(NOT NULL)* | `proyectos` | RESTRICT |
| `planos.subido_por` | `usuarios` | RESTRICT |
| `presupuestos.cliente_id` | `clientes` | RESTRICT |
| `presupuestos.proyecto_id` | `proyectos` | RESTRICT |
| `adicionales.proyecto_id` *(NOT NULL)* | `proyectos` | **CASCADE** |
| `compras_proyecto.proyecto_id` *(NOT NULL)* | `proyectos` | **CASCADE** |
| `ficha_familias.proyecto_id` *(NOT NULL)* | `proyectos` | **CASCADE** |
| `ficha_campos.proyecto_id` *(NOT NULL)* | `proyectos` | **CASCADE** |
| `ficha_campos.familia_id` *(NOT NULL)* | `ficha_familias` | **CASCADE** |
| `tareas.proyecto_id` *(NOT NULL)* | `proyectos` | **CASCADE** |
| `presupuesto_items.presupuesto_id` *(NOT NULL)* | `presupuestos` | **CASCADE** |
| `deuda_cuotas.deuda_id` *(NOT NULL)* | `deudas` | **CASCADE** |
| `deuda_abonos.deuda_id` *(NOT NULL)* | `deudas` | **CASCADE** |
| `tareas.responsable_id` | `trabajadores` | **SET NULL** |
| `referencias.creado_por` | `usuarios` | **SET NULL** |
| `optimizaciones.material_id` | `materiales` | **SET NULL** |
| `optimizaciones.proyecto_id` | `proyectos` | **SET NULL** |

Consecuencias que hay que conocer:

- **Borrar un proyecto físicamente está bloqueado** si tiene abonos, costos,
  hitos, planos, valor o presupuesto asociado. La Papelera debe o borrar los
  hijos primero, o informar que no se puede. No es un bug: protege el historial
  financiero.
- `deudas.delete` **sí** puede ser un `DELETE` simple: cuotas y abonos caen por
  CASCADE. La versión PHP hacía esa cascada a mano; ya no hace falta.
- Borrar un material o un proyecto **no destruye las optimizaciones**: quedan
  con la referencia en NULL y el `material_nombre` guardado como snapshot.
- Borrar un trabajador deja sus tareas con responsable NULL, pero **está
  bloqueado** si es encargado de algún proyecto.

### Relaciones implícitas — sin FK declarada

**Esto es lo que un sistema nuevo no descubriría solo leyendo el esquema.** Son
16 columnas que relacionan de verdad pero sin restricción en la base (heredado del
esquema MySQL original). La integridad depende del código.

| Columna | Apunta en realidad a | Nota |
|---|---|---|
| `tareas.tarea_padre_id` | `tareas.id` | **Autorreferencia.** Sin FK a propósito; el límite de dos niveles se valida en código |
| `abonos.cuenta_id` | `pyg_cuentas.id` | Asignada automáticamente (ver 9.12) |
| `costos.cuenta_id` | `pyg_cuentas.id` | Asignada automáticamente por categoría |
| `presupuestos.cuenta_id` | `pyg_cuentas.id` | |
| `presupuesto_items.cuenta_id` | `pyg_cuentas.id` | |
| `compras_proyecto.cuenta_id` | `pyg_cuentas.id` | |
| `pyg_plantilla_items.cuenta_id` | `pyg_cuentas.id` | |
| `pyg_presupuesto.cuenta_id` *(NOT NULL)* | `pyg_cuentas.id` | |
| `pyg_plantilla_items.plantilla_id` *(NOT NULL)* | `pyg_plantillas.id` | |
| `pyg_presupuesto_productos.presupuesto_id` *(NOT NULL)* | `presupuestos.id` | **Sin CASCADE:** borrar un presupuesto deja bloques huérfanos |
| `pyg_presupuesto_productos.plantilla_id` | `pyg_plantillas.id` | |
| `presupuesto_items.presupuesto_producto_id` | `pyg_presupuesto_productos.id` | NULL = línea suelta, no parte de un bloque |
| `compras_proyecto.presupuesto_item_id` | `presupuesto_items.id` | Trazabilidad compra ← línea de presupuesto |
| `compras_proyecto.presupuesto_id` | `presupuestos.id` | De qué presupuesto se incorporó |
| `optimizaciones.presupuesto_id` | `presupuestos.id` | |
| `pyg_cuentas.empresa_id` / `pyg_presupuesto.empresa_id` | **nada** | No existe tabla `empresas`. Multiempresa planificado y nunca implementado; siempre NULL o 1 |

> **Decisión para la reconstrucción:** si se rehace el esquema, declarar estas FKs
> (al menos las de `*_id` hacia `pyg_cuentas`, `pyg_plantillas` y
> `pyg_presupuesto_productos`) y poner **CASCADE en
> `pyg_presupuesto_productos.presupuesto_id`**, que hoy deja huérfanos. Requiere
> limpiar antes las filas que ya quedaron colgadas.
>
> `tareas.tarea_padre_id` conviene dejarla con `ON DELETE CASCADE` hacia sí misma,
> para que borrar una tarea padre se lleve sus subtareas.
>
> `empresa_id` se puede eliminar, o crear la tabla `empresas` si alguna vez se
> quiere multiempresa. Hoy es peso muerto.

### Campos derivados por JOIN

Los endpoints de lista no devuelven solo la tabla: agregan nombres legibles con
`LEFT JOIN`. **El cliente los espera; si faltan, la interfaz muestra ids.**
Siempre `LEFT`, nunca `INNER`: un proyecto sin encargado debe seguir apareciendo.

| Endpoint | Campos añadidos |
|---|---|
| `proyectos.list` / `.get` | `cliente_nombre`, `encargado_nombre` |
| `abonos.list` / `.trash` | `proyecto_nombre` |
| `costos.list` / `.trash` | `proyecto_nombre` |
| `adicionales.trash` | `proyecto_nombre` |
| `task_manager.list` | `responsable_nombre` |
| `presupuestos.list` / `.get` | `cliente_nombre` |
| `plantillas.listAll` | `num_items` (conteo de su BOM) |
| `deudas.list` | `total_deuda`, `total_pagado`, `saldo_pendiente`, `proxima_cuota` (objeto) |

`proyectos.get` además anida `costos`, `abonos` y `planos` del proyecto.

`ficha_tecnica.get` devuelve el árbol completo familias → campos en **una sola
consulta anidada**. La versión PHP hacía una consulta por familia (N+1).

---

## 8. Navegación y pantallas

### Menú (conservar la agrupación: refleja cómo piensa el usuario)

```
Dashboard

Proyectos
  ├── Proyectos
  ├── Presupuestos
  └── Clientes

Finanzas
  ├── Costos
  ├── Cuentas Contables
  └── Pagos pendientes

Análisis
  ├── Informes
  ├── Gantt
  └── KPIs Financieros          [solo admin]

Herramientas
  ├── Optimizador
  ├── Materiales
  ├── Productos estándar        [solo admin]
  ├── Referencias
  └── Equipo de trabajo

Sistema                          [solo admin]
  ├── Usuarios
  └── Papelera
```

En teléfono el menú es un cajón lateral. **La protección por rol se aplica en el
servidor, no solo ocultando el ítem del menú.**

### 8.1 Dashboard

Resumen de un vistazo. Hoy calcula todo en el cliente tras cargar cuatro
colecciones completas; **debe pasar a un único endpoint de resumen en el servidor.**

- **Saldos por cobrar en tres cubetas**, cada una con drill-down a su lista:
  - Proyectos terminados con saldo pendiente (lo que hay que ir a cobrar)
  - Proyectos en ejecución o pausados con saldo
  - Proyectable: presupuestos en Borrador/Enviado + proyectos en Planificación
- Proyectos abiertos, ordenados por fecha de término más cercana
- El proyecto abierto de mayor duración en días hábiles
- Carga de trabajo: los 3 encargados con más proyectos abiertos
- Compromisos de pago: deudas con cuota en los próximos 16 días, y las ya vencidas
- Último presupuesto emitido
- Indicadores económicos del día (UF, dólar, UTM) desde mindicador.cl

### 8.2 Proyectos

Lista partida en dos: **En ejecución** siempre visible, y **Restantes**
colapsado con chips para filtrar por estado (Planificación, Pausado, Finalizado,
Cancelado). Ordenada por fecha de término ascendente, con los nulos al final.

Columnas: nombre, cliente, tipo, estado, avance (barra), encargado, valor, saldo.

### 8.3 Detalle de proyecto — **rehacer con pestañas**

Hoy es una página única e infinita con once bloques apilados. **Debe pasar a
pestañas con carga por demanda**, con un encabezado fijo que muestre siempre:

> nombre · estado · avance · valor total · saldo por cobrar

Pestañas:

| Pestaña | Contenido |
|---|---|
| **Resumen** | KPIs (avance, valor, margen bruto, cobrado, saldo, costos), contador de productividad, info del proyecto, desglose del valor |
| **Tareas** | Árbol de dos niveles, carga masiva, avance propagado |
| **Compras** | Lista con presupuestado vs. real, KPIs de desvío, incorporar presupuesto |
| **Costos** | Tabla editable en línea con totales |
| **Abonos** | Cobros con estado, y el saldo |
| **Adicionales** | Trabajos extra con su total |
| **Ficha técnica** | Familias y campos, exportable a PDF |
| **Planos** | Miniaturas con subida y URL firmada |
| **Optimizaciones** | Despieces asociados |

Acciones del encabezado: cerrar proyecto, estado de cuenta (PDF), ficha PDF, ficha
de trabajo (imprimible), editar, archivar.

### 8.4 Presupuestos

Lista con estado y total. El editor es la pantalla más compleja del sistema:

- Bloques de **Producto Estándar** cargados desde el catálogo, cada uno con su
  cantidad, que multiplica las cantidades unitarias de su BOM
- Líneas libres dentro o fuera de un bloque
- Utilidad y descuento, cada uno en porcentaje o monto
- Vista previa con subtotales por bloque
- Optimizaciones de corte asociadas al presupuesto
- Exportación a PDF para el cliente, con imagen de cabecera
- Al aprobar: **bloqueo** (un presupuesto aprobado no se edita, salvo admin)

### 8.5 Gantt

Vista semanal (lunes a domingo) de tareas con fecha. Color por prioridad
(Normal/Alta/Urgente), opacidad por estado (Pendiente 0,5 · En curso 0,85 ·
Completada 1), columna de hoy resaltada. Hoy solo cubre la semana actual:
**permitir navegar entre semanas es una mejora evidente.**

### 8.6 Pagos pendientes (deudas)

Agrupadas por naturaleza, ordenadas por día de vencimiento. Cada una con total,
pagado, saldo pendiente y próxima cuota. Acciones según naturaleza (ver 9.6):
pagar cuota, registrar variable, abonar a proveedor, adjuntar comprobante.
Exportable.

### 8.7 Informes

Ocho pestañas sobre un filtro común (tipo, encargado, estado, rango de fechas):
Resumen · Por tipo · Productividad · Encargados · Clientes · Deudas · Morosidad ·
Presupuestos. Con drill-down a modal de detalle. Ver sección 12.

### 8.8 KPIs Financieros *(admin)*

18 indicadores con semáforo, selector de período (año/mes), serie histórica de
hasta 24 meses, y el **eje de análisis** jerárquico: Tipo de proyecto → Proyecto →
Clase contable, con ingresos y egresos. Ver sección 11.

### 8.9 Optimizador de corte

Catálogo de tableros, entrada de piezas (manual, pegado masivo o plantilla
descargable), ejecución del algoritmo, visualización del despiece por tablero,
exportación, y guardado asociado a proyecto o presupuesto. Ver sección 13.

### 8.10 Mantenedores

Clientes · Trabajadores (Equipo) · Usuarios *(admin)* · Materiales ·
Cuentas Contables *(admin)* · Productos estándar *(admin)* · Referencias

Todos con el mismo patrón: lista con búsqueda y filtros, alta/edición en modal,
borrado lógico. Deben compartir componentes: hoy cada uno reimplementa su tabla.

### 8.11 Papelera *(admin)*

Todo lo archivado, por tipo, con restaurar y eliminar definitivamente.

---

## 9. Cálculos y reglas de negocio

**La parte crítica del documento.** Transcrito del sistema en producción.

### 9.1 IVA y valor del proyecto

IVA de Chile: **19%**. Los montos son enteros en pesos.

```
descuento_monto = descuento_tipo = 'porcentaje' → round(subtotal_bruto × descuento_valor / 100)
                  descuento_tipo = 'monto'      → descuento_valor
                  en otro caso                  → 0

subtotal_bruto = valor_proyecto.valor_total, o si es 0: valor_base + Σ adicionales.valor_total
valor_total    = subtotal_bruto − descuento_monto
valor_neto     = round(valor_total / 1,19)
iva            = valor_total − valor_neto
```

**Invariante verificado:** `valor_neto + iva = valor_total`, exacto. El IVA se
calcula por diferencia, nunca como `neto × 0,19`, precisamente para que cuadre.

### 9.2 Margen y saldo de un proyecto

```
total_costos  = Σ costos.monto_total   (del proyecto, no borrados)
total_cobrado = Σ abonos.monto_recibido
margen_bruto  = valor_total − total_costos
saldo         = valor_total − total_cobrado
```

En agregados a nivel empresa el saldo se acota: `max(0, …)` — un cliente que pagó
de más no debe restar del saldo por cobrar del resto.

### 9.3 Días hábiles y productividad

```
dias_habiles(desde, hasta):
  si desde es NULL → 0
  hasta = hasta ?? hoy_santiago()
  si hasta < desde → 0
  cuenta los días d en [desde, hasta] donde:
    extract(isodow FROM d) <= 6        -- lunes a sábado
    AND to_char(d,'MM-DD') NOT IN ('01-01','05-01','05-21','06-29','08-15',
                                   '09-18','09-19','10-12','10-31','11-01',
                                   '12-08','12-25')
```

> **El sábado cuenta como hábil. Es deliberado: el taller trabaja los sábados.**
> Solo feriados chilenos de fecha fija; los móviles (Viernes Santo, Glorias
> Navales trasladadas, etc.) no están incluidos. Si se quieren incluir, es una
> decisión del usuario, no un bug a corregir por iniciativa propia.

Fecha de inicio efectiva de un proyecto: el hito de tipo 'Inicio' con `fecha_real`
si existe; si no, `proyectos.fecha_inicio`.

Contador de productividad (en el detalle de proyecto, solo si días ≥ 1 y
valor_total > 0):

```
facturacion_dia = round(valor_total / dias_habiles)
margen_dia      = round(margen_bruto / dias_habiles)
pct_margen      = round(margen_bruto / valor_total × 100)

semáforo: ≥ 40% verde · ≥ 20% azul · < 20% rojo
```

Cuando el proyecto está Finalizado o Cancelado el bloque cambia de título a
"Resumen de productividad (proyecto cerrado)" y usa la duración final.

### 9.4 Avance de tareas — propagación en árbol

El árbol tiene **exactamente dos niveles**. Una subtarea no puede tener subtareas
(se rechaza con error 400).

**Avance del proyecto** — solo cuentan las tareas de primer nivel:

```
avance_proyecto = round(tareas_nivel1_completadas / tareas_nivel1_totales × 100)
                  (0 si no hay tareas de primer nivel)
```

> Deliberado: si contaran las subtareas, un proyecto con una tarea muy subdividida
> pesaría más que otro con el mismo trabajo sin desglosar.

**Avance de una tarea padre** — derivado de sus hijas, nunca de lo que mande el
cliente. Al guardar cualquier tarea:

```
si la tarea tiene hijas → recalcular su estado y avance desde ellas
                          (se ignora lo que envió el cliente)
si es hoja              → sincronizar estado ↔ avance entre sí
después                 → recalcular el padre, si tiene
finalmente              → recalcular el avance del proyecto
```

Sincronización estado ↔ avance en una hoja (coherencia en ambos sentidos: mover
el avance al 100% completa la tarea, y completarla la pone en 100%).

### 9.5 Compras: presupuestado vs. real

Solo ítems con `es_referencia = 0` cuentan como compras del proyecto.

```
total_items          = COUNT(*)
total_presupuestado  = Σ subtotal_ppto
total_gastado        = Σ subtotal_real  donde estado <> 'Pendiente'
total_por_gastar     = Σ subtotal_ppto  donde estado  = 'Pendiente'
ppto_items_comprados = Σ subtotal_ppto  donde estado <> 'Pendiente'

variacion_pct = ppto_items_comprados > 0
                → round((total_gastado − ppto_items_comprados) / ppto_items_comprados × 100, 1)
                → 0 en otro caso
```

> **El desvío se mide contra lo presupuestado de lo ya comprado, no contra el
> total.** Comparar con el total castigaría a un proyecto a medio comprar: aparecería
> con un ahorro enorme solo porque aún no ha comprado.

Y con `es_referencia = 1`:

```
total_referencia = Σ subtotal_ppto
variacion_vs_referencia_pct = total_referencia > 0
                              → round((total_gastado − total_referencia) / total_referencia × 100, 1)
                              → NULL  ← no 0
```

> **`NULL`, no `0`**: el frontend tiene que poder distinguir "no hay presupuesto de
> referencia" de "el desvío es cero".

### 9.6 Deudas: tres aritméticas según naturaleza

**Esta es la regla más fácil de romper al reescribir.** Cada naturaleza calcula el
saldo de forma distinta porque modela una realidad distinta.

| Naturaleza | Qué modela | Total | Pagado | Saldo |
|---|---|---|---|---|
| **Amortizable** | Crédito con calendario conocido | `valor_cuota × cuotas_total` | Σ cuotas pagadas | total − pagado |
| **Proveedor** | Cuenta corriente, sin cuotas | `saldo_proveedor + Σ abonos` | Σ `deuda_abonos.monto` | `saldo_proveedor` (vive en la deuda) |
| **Fijo** | Gasto recurrente sin fin (arriendo) | Σ cuotas existentes | Σ cuotas pagadas | total − pagado |
| **Variable** | Monto desconocido hasta que llega (luz, agua) | Σ cuotas existentes | Σ cuotas pagadas | total − pagado |

Todas devuelven además `proxima_cuota`: la cuota Pendiente de `fecha_venc` más
antigua, o `null`.

**Generación de calendario al crear la deuda:**

```
dia_vencimiento se acota a [1, 28]       ← para que el día exista en febrero
fecha_inicio = la dada, o hoy_santiago()

primera = make_date(año(fecha_inicio), mes(fecha_inicio), dia_vencimiento)
si primera < fecha_inicio → primera += 1 mes

Amortizable (con valor_cuota > 0 y cuotas_total > 0):
    genera las cuotas_total cuotas de una vez
Fijo (con monto_base > 0):
    genera solo la primera; las siguientes nacen al pagar
Variable / Proveedor:
    no genera calendario
```

Avance de fecha por periodicidad:

```
Semanal    → base + 7 × n días
Quincenal  → base + 15 × n días
Mensual    → base + n meses,      día = min(dia_vencimiento, último día del mes)
Semestral  → base + 6 × n meses,  idem
```

**Al pagar una cuota:**

```
1. marca la cuota: estado='Pagado', fecha_pago=hoy_santiago(), notas_pago
2. recuenta pagadas; estado de la deuda = pagadas >= cuotas_total ? 'Liquidado' : 'Activo'
3. si naturaleza = 'Fijo':
     calcula el siguiente vencimiento desde el mayor fecha_venc existente
     si NO existe ya una cuota en esa fecha  ← evita duplicar al pagar dos veces
       crea la cuota siguiente por monto_base, Pendiente
       y reabre la deuda a 'Activo'          ← acaba de aparecer un pendiente
```

**Deuda variable:** la cuota **se crea ya pagada**, porque el monto no se conoce
hasta que llega la cuenta.

**Abonar a proveedor:**

```
inserta en deuda_abonos
saldo_proveedor = greatest(0, saldo_proveedor − monto)   ← nunca negativo
si saldo_proveedor queda en 0 → estado = 'Liquidado'
devuelve el id del abono                 ← necesario para adjuntar el comprobante
```

> El `id` de retorno es un bug corregido: la versión PHP no lo devolvía y por eso
> **adjuntar un comprobante a un abono nunca funcionó, en silencio.**

### 9.7 Presupuestos: guardado atómico

Un presupuesto se guarda con sus bloques y sus líneas **en una sola operación
atómica**:

1. Insertar los bloques de producto → devuelve el mapa
   `{referencia_del_editor: id_real}`. Los bloques van primero porque las líneas
   necesitan ese id. El índice avanza incluso con un bloque descartado, para que
   las referencias por posición sigan cuadrando.
2. Insertar las líneas, resolviendo su `bloque_ref` contra ese mapa.
3. **Recalcular el subtotal de cada bloque desde las líneas efectivamente
   guardadas, no desde lo que mandó el cliente.**

`total_venta` manda sobre `total`: es el precio al cliente con utilidad y descuento
ya aplicados.

**Al aprobar un presupuesto** *(solo admin)* — seis tablas en una transacción:

```
1. crea el proyecto
2. crea su valor_proyecto
3. crea su primer hito
4. traspasa los items del presupuesto como lista de compras (compras_proyecto)
5. traspasa las optimizaciones: UPDATE optimizaciones SET proyecto_id = nuevo
     WHERE presupuesto_id = este AND COALESCE(proyecto_id,0) = 0
6. bloquea el presupuesto (bloqueado = 1) y lo pasa a 'Aprobado'
```

Un presupuesto bloqueado solo lo edita un admin (de ahí el flag `rolAdmin` en la
tabla de rutas).

### 9.8 Cierre de proyecto

Marca `fecha_cierre` y pasa el estado a Finalizado. Desde ese momento el proyecto
deja de contar como abierto en el dashboard y su contador de productividad se
congela con la duración final.

### 9.9 Sugerencias de precio de insumos

El único lugar del sistema con precios reales de insumos es el histórico de
`presupuesto_items` (la tabla `materiales` solo guarda medidas). Por eso:

```
por cada descripcion distinta con precio_compra > 0,
toma la fila de id más alto   ← "último precio conocido"
```

### 9.10 Sincronización del valor del proyecto

Hay **dos lugares** donde vive el valor, y se mantienen sincronizados por una
función que se dispara al guardar el valor del contrato y al crear, editar o
archivar un adicional:

```
sincronizar_valor(proyecto_id):
  base  = valor_proyecto.valor_base            (0 si no hay fila)
  adic  = Σ adicionales.valor_total  donde proyecto_id = X y deleted_at IS NULL
  total = base + adic
  neto  = round(total / 1,19)

  UPDATE valor_proyecto SET valor_total = total,
                            valor_neto  = neto,
                            iva         = total − neto
  UPDATE proyectos      SET valor_total = total     ← duplicado deliberado
```

> `proyectos.valor_total` está **desnormalizado a propósito**: permite listar
> proyectos con su valor sin unir contra `valor_proyecto`. Hay que recordar
> mantenerlo al día; es la clase de duplicación que se desincroniza sola si el
> cálculo se hace en más de un sitio. **Por eso vive en una única función.**

**Ojo con el descuento:** `sincronizar_valor` **no** lo aplica. El descuento
(`proyectos.descuento_tipo` / `descuento_valor`) se aplica en la presentación y en
los agregados (ver 9.1 y `cxc` en la sección 11). Es decir: `valor_total` en la
base es el valor **bruto**, antes de descuento.

### 9.11 Costos: el neto se deriva del total

```
total = monto_total del formulario
neto  = total ≠ 0 → round(total / 1,19)
        total = 0 → el monto_neto que venga, y total queda en 0
iva   = total − neto
```

> Igual que la versión PHP: lo que se escribe es el total con IVA (que es lo que
> dice la boleta), y el neto se deriva. El caso `total = 0` existe para registrar
> un costo del que solo se conoce el neto.

### 9.12 Asignación automática de cuenta contable

Si el formulario no manda `cuenta_id`, el sistema la asigna solo. **No es un
detalle cosmético: de esta clasificación dependen los KPIs y el eje de análisis.**

**Costos**, por categoría:

| Categoría | Cuenta |
|---|---|
| Materiales | `5.1.01` |
| Mano de Obra | `5.1.02` |
| Subcontratos | `5.1.03` |
| *cualquier otra* | `5.1.04` |

**Abonos:** siempre `4.1.01`.

Regla crítica en el **update**: si el payload no trae `cuenta_id`, **se conserva la
que ya tenía la fila** y solo se cae al default si estaba vacía. Así una
reclasificación manual no se pisa al editar cualquier otro campo del registro.

El plan de cuentas tiene la forma **`C.G.NN`** (clase.grupo.número), y al crear una
cuenta el campo `grupo` —que es NOT NULL y el formulario no envía— se deriva del
código con `split_part(codigo, '.', 2)`.

`cuentas.update` es un **update parcial**: solo toca los campos presentes en el
payload, y devuelve error 400 si no hay ninguno.

### 9.13 Abonos: el modelo de cobro está colapsado

**Hay que saber esto antes de rediseñar la pantalla de abonos.**

El esquema tiene columnas para cobro programado vs. recibido
(`monto_esperado` / `monto_recibido` / `diferencia`, `fecha_venc` / `fecha_recep`,
y estados Pendiente / Parcial / Atrasado). **En la práctica el sistema no las usa
como tal:** al crear o editar un abono escribe

```
monto_esperado = monto_recibido = el monto ingresado
diferencia     = 0
fecha_venc     = fecha_recep   = la fecha ingresada
estado         = 'Pagado'      (si el formulario no manda otro)
```

Es decir, **un abono es un cobro ya efectuado**, no una cuota por cobrar. Las
columnas de planificación son residuo del esquema original.

Dos caminos, y es decisión del usuario:
- **Mantenerlo así** (recomendado para no cambiar el significado de los datos
  históricos): entonces la interfaz debe mostrar un solo monto y una sola fecha, y
  no prometer un calendario de cobros que no existe.
- **Implementar cobros programados de verdad**: aprovechar las columnas, con
  `diferencia = monto_esperado − monto_recibido` y estado derivado. Es
  funcionalidad nueva, no una corrección, y cambia los KPIs de base caja.

El endpoint acepta el monto con **tres nombres distintos** (`monto`,
`monto_recibido`, `monto_esperado`) y la fecha con otros tres (`fecha_pago`,
`fecha_recep`, `fecha_venc`), porque distintas pantallas los enviaban distinto.
**En la reconstrucción: un solo nombre para cada cosa.**

### 9.14 Presupuestos: subtotales por línea y por bloque

```
Por línea (presupuesto_items):
  subtotal    = round(cantidad × precio_unit,    2)   ← precio de venta
  costo_total = round(cantidad × precio_compra,  2)   ← costo real

Por bloque (pyg_presupuesto_productos):
  subtotal = Σ costo_total de las líneas que cuelgan de ese bloque
             ← recalculado desde lo guardado, no desde lo que mandó el cliente
```

> Recordatorio de la sección 7: **`precio_unit` está en 0 en todas las filas
> reales**, así que `subtotal` por línea también. El valor que se usa de verdad es
> `costo_total` (vía `precio_compra`), y el precio al cliente sale de
> `presupuestos.total_venta` con la utilidad y el descuento ya aplicados.
>
> Esto es confuso y merece limpiarse en la reconstrucción: o se usan las dos
> columnas con un significado claro, o se elimina `precio_unit`.

Una línea pertenece a un bloque **solo si su `bloque_ref` está en el mapa** de
bloques recién insertados; si no, es una línea suelta del presupuesto
(`presupuesto_producto_id = NULL`).

El flag `modificado` marca las líneas que el usuario editó respecto de la
plantilla de origen. Se interpreta laxo: `''`, `'0'` y `'false'` cuentan como 0.

### 9.15 Coerción de entrada — el contrato con los formularios

La base expone helpers que replican el comportamiento laxo de PHP, porque los
formularios HTML mandan cadenas vacías donde debería ir NULL o cero. Son la razón
de que el sistema no reviente con entradas parciales:

| Helper | Comportamiento |
|---|---|
| `a_entero(texto, defecto=0)` | `''` y NULL → defecto; no numérico → defecto. Como el `(int)` de PHP |
| `a_decimal(texto, defecto=0)` | Ídem, con decimales |
| `a_fecha(texto)` | `''` → **NULL**, no error de conversión |
| `si_no(texto)` | Solo `'Sí'`/`'No'`; cualquier otra cosa → `'No'`, en vez de violar el CHECK |
| `uno_de(valor, validos[], defecto)` | Valida contra lista cerrada con caída a default |
| `hoy_santiago()` | Fecha de hoy en `America/Santiago` |

> Si la reconstrucción valida la entrada en el cliente con tipos estrictos, estos
> helpers siguen siendo la red de seguridad del servidor. **No eliminarlos:** un
> `''` llegando a una columna `date` es un error 500, y llega más seguido de lo que
> parece.

### 9.16 Campos declarados que nadie calcula

Para que no se pierda tiempo buscando la fórmula: **existen en el esquema pero
ningún código los escribe.**

| Campo | Estado |
|---|---|
| `abonos.diferencia` | Siempre 0 (ver 9.13) |
| `fechas_hitos.dias_diferencia` | Nunca calculado. La fórmula natural sería `fecha_real − fecha_plan` |
| `valor_proyecto.pct_retencion` / `monto_retencion` | Declarados, nunca calculados ni usados |
| `valor_proyecto.garantia` | Se guarda si se escribe, no participa en ningún cálculo |
| `proyectos.avance` escrito a mano | **Nunca**: siempre lo calcula la propagación de tareas (9.4) |
| `deudas.cuotas_pagadas` | Recalculado al pagar, no editable |

Son candidatos a eliminar en la reconstrucción, o a implementar si el usuario los
quiere. `dias_diferencia` es el único con valor evidente: mediría el atraso real de
cada hito.

---

## 10. Catálogo de endpoints

~146 rutas sobre 25 recursos, todas a través de la función catch-all.
Convención: `recurso.accion`.

### Patrón CRUD estándar
`list` · `get` · `create` · `update` · `archive`\* · `delete`\* · `restore`\* · `trash`\*
— \* = solo admin

| Recurso | Acciones |
|---|---|
| `auth` | `login`, `me`, `logout` |
| `clientes` | CRUD completo + trash |
| `trabajadores` | list, get, create, update |
| `usuarios` *(admin)* | list, create, update |
| `proyectos` | CRUD + **`cerrar`** + trash |
| `valor_proyecto` | get, save |
| `adicionales` | CRUD + trash |
| `fechas` (hitos) | CRUD + trash |
| `abonos` | CRUD + trash |
| `costos` | CRUD + trash |
| `cuentas` | list (por clase/activo), create, update, archive, delete *(admin)* |
| `materiales` | list, **listAll**, create, update, delete |
| `task_manager` | list, create, update, **completar**, **create_bulk**, archive, delete |
| `ficha_tecnica` | get, crear_familia, update_familia, delete_familia, crear_campo, update_campo, delete_campo |
| `planos` | list, **firmar_subida**, **ver_archivo**, registrar, delete |
| `referencias` | CRUD + trash + búsqueda por tipo/familia/texto |
| `compras` | list, **kpis**, agregar, registrar, archivar, eliminar_referencia |
| `deudas` | list, cuotas, abonos, create, update, update_cuota, delete_cuota, **pagar_cuota**, **pagar_variable**, **abonar**, **registrar_comprobante**, archive/delete/restore/trash |
| `plantillas` | list, listAll, get, **sugerencias**, create, update, delete, restore |
| `optimizaciones` | list, get, create/save, delete, **traspasar** |
| `presupuestos` | list, get, create, update, cambiar_estado, **aprobar**, archive/delete/restore/trash |
| `kpi` *(admin)* | **resumen**, **serie**, **eje_analisis** |
| `informes` | por_tipo, productividad_tipo, duraciones, kpis, por_encargado, deudas_por_tipo, carga_actual, ranking_clientes, morosidad, conversion_presupuestos |
| `externo` | indicadores (mindicador.cl), ia_resumen |

Filtros comunes de informes: `tipo`, `encargado_id`, `estado`, `fecha_desde`,
`fecha_hasta` — todos opcionales, con el patrón "aplica el filtro O el filtro
viene vacío".

---

## 11. KPIs financieros *(admin)*

18 indicadores. **Seis devuelven "sin datos" a propósito**, con el motivo
explícito: el sistema no lleva patrimonio contable, activo fijo valorizado ni
inventario. Se devuelven igual para que el panel **muestre el hueco en vez de
omitir la fila** — el usuario tiene que saber que ese número no existe, no
creer que vale cero.

### Bloques de construcción

Todos contra las tablas reales (`proyectos`/`costos`/`abonos`/`deudas`/
`trabajadores`/`compras_proyecto`), **no** contra las tablas `pyg_*`
transaccionales, que están vacías.

```
cobrado(ini,fin)        = Σ abonos.monto_recibido        por fecha_recep
costo_directo(ini,fin)  = Σ costos.monto_neto            por fecha        (devengado, neto)
gastos_fijos(ini,fin)   = Σ deuda_cuotas.monto pagadas de naturaleza Fijo|Variable, por fecha_pago
gastos_finan(ini,fin)   = Σ deuda_cuotas.monto pagadas de naturaleza Amortizable, por fecha_pago
costos_caja(ini,fin)    = Σ costos.monto_total  donde pagado='Sí', por COALESCE(fecha_pago, fecha)
headcount               = COUNT trabajadores estado='Activo'
```

> Base de medición deliberada: los ingresos son **base caja** (lo efectivamente
> recibido). El costo directo es **base devengada y neto de IVA**. Los egresos de
> caja van **con IVA y por fecha de pago**, para calzar con los ingresos.
> Las deudas amortizables son financiamiento, no operación: no entran en el gasto
> operativo.

```
cxc = Σ por proyecto vivo (estado <> 'Cancelado'):
        max(0, max(0, valor_total − descuento) − cobrado)

cxp = Σ costos.monto_total donde pagado='No'
    + Σ deudas.saldo_proveedor donde naturaleza='Proveedor' y estado='Activo'

saldo_deudas = Σ para deudas Activas de naturaleza Amortizable|Proveedor:
                 Proveedor → saldo_proveedor
                 otra      → max(0, valor_cuota × cuotas_total − pagado)

pasivo_corriente = Σ cuotas Pendientes con venc en [hoy, hoy+365] + cxp

caja (aproximada, desde siempre)
    = Σ abonos.monto_recibido
    − Σ costos.monto_total donde pagado='Sí'
    − Σ deuda_cuotas.monto pagadas
    − Σ deuda_abonos.monto

ebitda_mes = cobrado − costo_directo − gastos_fijos
```

### Los 18 indicadores

| # | KPI | Fórmula | Verde | Amarillo |
|---|---|---|---|---|
| 1 | Margen EBITDA | (cobrado − costo_directo − gastos_fijos) / cobrado | ≥ 15% | ≥ 5% |
| 2 | Margen bruto | (cobrado − costo_directo) / cobrado | ≥ 30% | ≥ 15% |
| 3 | Margen operativo | = EBITDA, otro umbral | ≥ 10% | ≥ 3% |
| 4 | Margen neto | (cobrado − costo_directo − gastos_fijos − gastos_finan) / cobrado | ≥ 8% | ≥ 2% |
| 5 | CAPEX | — | *sin datos* | |
| 6 | Ingreso por empleado | cobrado / headcount | neutro | |
| 7 | DSO (días de cobro) | cxc / cobrado_90d × 90 | ≤ 30 d | ≤ 60 d |
| 8 | Rotación de inventario | — | *sin datos* | |
| 9 | DPO (días de pago) | cxp / costos_90d × 90 | neutro | |
| 10 | Ciclo de conversión de caja | — | *sin datos* | |
| 11 | Deuda / Patrimonio | — | *sin datos* | |
| 12 | Endeudamiento | — | *sin datos* | |
| 13 | Cobertura de intereses | — | *sin datos* | |
| 14 | Deuda neta / EBITDA | (saldo_deudas − caja) / ebitda_12m | ≤ 2,0× | ≤ 3,5× |
| 15 | Liquidez corriente | (caja + cxc) / pasivo_corriente | ≥ 1,5 | ≥ 1,0 |
| 16 | Flujo de caja libre | cobrado − (costos_caja + gastos_fijos) | neutro | |
| 17 | Desviación de presupuesto | (real − ppto) / ppto, acumulado sobre todos los ítems con ppto cargado | ≤ 10% | ≤ 25% |
| 18 | Runway (meses de caja) | caja / burn_promedio_6m | ≥ 6 m | ≥ 3 m |

En DSO, Deuda/EBITDA y Desviación **menos es mejor**: el semáforo se invierte.
DPO, Ingreso/empleado y FCL son neutros: no tienen un "bueno" absoluto.

### Casos borde que ya están resueltos y deben conservarse

- **Sin cobros en el período** → los cuatro márgenes devuelven "sin datos" con
  motivo, no cero. Dividir por cero no es cero.
- **Margen operativo = margen EBITDA**, con otro umbral y una nota que lo explica:
  el sistema no registra depreciación por separado.
- **Margen neto** lleva nota: los gastos financieros se aproximan con la cuota
  completa de las amortizables (incluye capital, no solo interés) y no hay dato de
  impuesto a la renta. Es una aproximación declarada, no un número exacto.
- **EBITDA 12m ≤ 0** → Deuda/EBITDA devuelve rojo **sin valor**: el ratio no
  significa nada con EBITDA negativo.
- **Deuda neta < 0** (más caja que deuda) → verde con el valor negativo, que es
  informativo.
- **Burn ≤ 0** (la empresa genera caja) → Runway verde sin valor: sería infinito.
- **Pasivo corriente = 0** → Liquidez verde sin valor.
- **Sin ítems con presupuesto cargado** → Desviación "sin datos" con el motivo.
- `kpi_serie` **valida el código contra la lista, sin llamar a la función**:
  calcular `deuda_neta_ebitda` recorre 12 meses y sería un gasto inútil solo para
  comprobar que el código existe.

### Serie histórica y eje de análisis

**Serie:** 1 a 24 meses (acotado), devuelta en orden cronológico ascendente
(se recorre hacia atrás y se antepone, para que el gráfico dibuje de izquierda a
derecha). Solo los 12 KPIs calculables.

**Eje de análisis:** árbol Tipo de proyecto → Proyecto → Clase contable, con
ingresos y egresos del período. Los egresos van **en base caja** (fecha de pago)
para calzar con los ingresos, que son abonos y ya son caja. Se agrega de abajo
hacia arriba en una sola consulta (la versión PHP lo armaba en memoria con un
closure sobre tres niveles de arrays).

---

## 12. Informes

Diez informes sobre los mismos cinco filtros opcionales.

| Informe | Qué entrega |
|---|---|
| **Resumen (kpis)** | Totales del período: proyectos, valor, costos, margen, cobrado |
| **Por tipo** | Agregado por tipo de proyecto: cantidad, valor, costo, margen |
| **Productividad por tipo** | Facturación y margen por día hábil, por tipo |
| **Duraciones** | Duración planificada vs. real en días hábiles, por proyecto |
| **Por encargado** | Proyectos, valor y margen por encargado |
| **Deudas por tipo** | Saldos agrupados por naturaleza |
| **Carga actual** | Proyectos abiertos por encargado, ahora |
| **Ranking de clientes** | Clientes por valor facturado acumulado |
| **Morosidad** | Saldos por cobrar con antigüedad |
| **Conversión de presupuestos** | Emitidos vs. aprobados, tasa de conversión |

### Fórmulas

Base común a los informes de proyecto. **El valor sale de `valor_proyecto` y cae a
`proyectos.valor_total` si no hay fila** — ese `COALESCE` importa, hay proyectos
antiguos sin registro de valor:

```
valor   = COALESCE(valor_proyecto.valor_total, proyectos.valor_total, 0)
costos  = Σ costos.monto_total      por proyecto, deleted_at IS NULL
cobrado = Σ abonos.monto_recibido   por proyecto, deleted_at IS NULL
```

**Por tipo** — agrupa por `proyectos.tipo`:

```
cantidad   = COUNT(proyectos.id)
ingresos   = Σ valor
costos     = Σ costos
cobrado    = Σ cobrado
por_cobrar = greatest(0, Σ valor − Σ cobrado)     ← nunca negativo
margen     = Σ valor − Σ costos
```

**Productividad por tipo** — promedia los ratios *por proyecto*, no divide los
totales:

```
por cada proyecto con dias > 0:
    fact_dia   = valor / dias_habiles
    margen_dia = (valor − costos) / dias_habiles

por tipo:
    fact_dia_promedio   = round(Σ fact_dia   / n)
    margen_dia_promedio = round(Σ margen_dia / n)
    dias_promedio       = round(Σ dias       / n)
```

> Deliberado: promediar ratios por proyecto, no dividir la suma de valores por la
> suma de días. Lo segundo haría que un proyecto largo domine el promedio.

**Resumen (kpis)** — totales del período con cortes por estado:

```
proyectos_total     = COUNT(*)
proyectos_abiertos  = COUNT(*) donde estado NOT IN ('Finalizado','Cancelado')
proyectos_cerrados  = COUNT(*) donde estado     IN ('Finalizado','Cancelado')
cobrado_total       = Σ cobrado
cobrado_cerrados    = Σ cobrado donde estado     IN ('Finalizado','Cancelado')
cobrado_abiertos    = Σ cobrado donde estado NOT IN ('Finalizado','Cancelado')
costos_total        = Σ costos
por_cobrar          = Σ greatest(0, valor − cobrado)  solo donde valor > 0
```

**Ranking de clientes:**

```
proyectos        = COUNT(DISTINCT proyectos.id)
volumen          = Σ valor
cobrado          = Σ cobrado
deuda_pendiente  = greatest(0, Σ valor − Σ cobrado)
HAVING COUNT(DISTINCT proyectos.id) > 0     ← excluye clientes sin proyectos
ordenado por volumen descendente
```

**Morosidad:**

```
monto_moroso = Σ (abonos.monto_esperado − abonos.monto_recibido)
cantidad     = COUNT(*)
```

> **Atención:** con el modelo de abonos colapsado (9.13), `monto_esperado =
> monto_recibido` siempre, así que **este informe da 0 hoy**. No está roto: refleja
> que no hay cobros programados. Si se implementan (9.13), el informe empieza a
> tener sentido solo. Decirlo en la interfaz es mejor que mostrar un 0 sin
> explicación.

**Conversión de presupuestos:**

```
total       = COUNT(presupuestos)
convertidos = COUNT(*) donde proyecto_id IS NOT NULL
tasa        = total > 0 → round(convertidos / total × 100, 1)
              total = 0 → 0
desglose    = COUNT(*) agrupado por estado (Borrador|Enviado|Aprobado|Rechazado)
```

> La conversión se mide por **tener proyecto asociado**, no por estado `'Aprobado'`.
> Es más fiable: refleja que el trabajo efectivamente se hizo.

**Duraciones** — compara planificado contra real en días hábiles, usando la fecha
de inicio efectiva de 9.3 (hito 'Inicio' real, o `fecha_inicio`).

**Carga actual** — proyectos abiertos por encargado, sin filtro de fechas: es una
foto de ahora.

**Deudas por tipo** — saldos agrupados por `naturaleza`, con las tres aritméticas
de 9.6.

Nota de implementación: `api_informes_duraciones` **no puede usar una tabla
temporal** — es una función `STABLE` y Postgres lo rechaza. Debe resolverse con
CTEs.

---

## 13. Optimizador de corte

Resuelve el despiece de piezas rectangulares sobre tableros de medida fija,
minimizando el número de tableros.

**Algoritmo: MaxRects con heurística Best Area Fit.**

```
Estado por tablero: lista de rectángulos libres. Inicial: uno del tamaño del tablero.

Para cada pieza (ordenadas de mayor a menor área):
  intentar colocarla en cada tablero existente, en orden
  si no cabe en ninguno → abrir un tablero nuevo

Colocar una pieza en un tablero:
  para cada rectángulo libre y cada orientación permitida:
    si la pieza cabe → score = (área del libre) − (área de la pieza)
  elegir el de menor score            ← Best Area Fit: menor desperdicio residual
  si ninguno sirve → false

  colocar la pieza en la esquina del rectángulo elegido
  pw = ancho_pieza + espesor_hoja     ← el grosor de la sierra consume material
  ph = alto_pieza  + espesor_hoja
  dividir cada rectángulo libre que se intersecte con el área ocupada,
    en hasta 4 sub-rectángulos (arriba, abajo, izquierda, derecha)
  purgar los rectángulos contenidos dentro de otros
```

Orientación por pieza: `largo` (fija), `ancho` (rotada 90°), o `libre` (ambas; sin
duplicar si es cuadrada).

El **espesor de hoja** (default 3,00 mm) es el grosor de corte de la sierra y debe
sumarse al ocupar: ignorarlo produce despieces que no se pueden ejecutar en el
taller real.

Entrada de piezas: manual, pegado masivo de texto, o plantilla descargable.
Salida: dibujo por tablero, número de tableros, exportación, y guardado asociado a
proyecto o presupuesto.

---

## 14. Autenticación y seguridad

### Login

Credenciales: **RUT + clave**. La validación vive en Postgres
(`api_auth_login(rut, clave, ip)`) y no en TypeScript, por dos razones: se puede
probar sin desplegar, y deja el límite de intentos y la verificación del hash en
**una sola operación atómica**.

Devuelve `{ok:true, user:{…}}` o `{ok:false, status:N, error:"…"}`.

### Hashes heredados

Los hashes vienen de `password_hash` de PHP, con prefijo `$2y$`. **pgcrypto solo
entiende `$2a$`.** Es el mismo algoritmo — el `2y` era un marcador de versión de
PHP y el digest es idéntico — pero sin normalizar, **el login falla con la
contraseña correcta**. Ya está normalizado en la base:

```sql
UPDATE usuarios SET clave_hash = overlay(clave_hash placing '2a' from 2 for 2)
 WHERE clave_hash LIKE '$2y$%';
```

Las claves nuevas se generan ya compatibles.

### Límite de intentos

Tabla `login_intentos` con ventana de **15 minutos por RUT**. Reemplaza la
protección anti-fuerza-bruta que habría dado Supabase Auth.

> La versión PHP guardaba el contador en `$_SESSION`: era por sesión y no por RUT,
> y se reiniciaba solo. **No servía de nada.** El contador tiene que estar en la
> base y ser por RUT.

Purga: los registros de más de 7 días se eliminan. Solo interesa la ventana, no es
una bitácora permanente.

### Sesión

JWT HS256, vigencia **7 días**, en la cabecera `Authorization: Bearer`.
`JWT_SECRET` de 32+ caracteres en el entorno. Payload: `sub` = id de usuario,
`rut`, `nombre`, `rol`.

Siete días es un compromiso: es de uso diario, pero guarda datos de clientes, y una
expiración corta limita la ventana si roban el token.

**El cliente debe:** guardar el token, enviarlo en cada petición, y ante un **401
borrarlo y volver al login**.

### Autorización

- El rol se lee del token verificado **en el servidor**. Nunca del cuerpo.
- Ocultar un ítem del menú **no es** control de acceso: cada ruta `admin: true` lo
  verifica por su cuenta.
- RLS activo en las 29 tablas, con cero políticas: nada se expone al cliente
  directamente.

### Higiene de secretos

- `JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_URL` solo como variables de
  entorno. **Nunca en el repositorio ni en el bundle del cliente.**
- Los dumps con datos reales de clientes (RUTs, contactos, `clave_hash`) **no se
  comitean y no se despliegan**. Están en `.gitignore` y en `.vercelignore`.
- La clave `service_role` jamás llega al navegador.

---

## 15. Archivos

Buckets privados en Supabase Storage. Dos usos: **planos** (planos e imágenes de
proyecto) y **comprobantes** (de abonos a proveedor).

Flujo de subida, en tres pasos — **no se sube el archivo a través de la función**:

```
1. cliente → API: firmar_subida(nombre, tipo)
   el servidor genera el nombre en disco y devuelve una URL firmada de subida
2. cliente → Storage: PUT del archivo directo a la URL firmada
3. cliente → API: registrar(proyecto_id, nombre_orig, nombre_disco, tamano_kb)
```

Lectura: la API devuelve una **URL firmada temporal**; nunca una ruta pública.
El cliente las pide por demanda para las miniaturas (hoy con un `MutationObserver`;
en la reconstrucción, con un componente de imagen que las pida al montarse).

Al borrar un registro de plano **se borra también el objeto en Storage.** Sin eso,
los archivos quedan huérfanos consumiendo cuota del plan gratuito.

Motivos de este diseño, no negociables:
- El cuerpo de una función Vercel está limitado a 4,5 MB; los archivos llegan a 20 MB.
- Mantiene la clave `service_role` en el servidor.
- El nombre en disco lo genera el servidor: un nombre malicioso del cliente podría
  escapar del bucket.

---

## 16. Integraciones, PWA y APK

### Externas

**mindicador.cl** — UF, dólar y UTM del día para el dashboard. Las peticiones van
**en paralelo con timeout de 10 s**; un fallo no debe bloquear el dashboard.

**Resumen con IA de referencias** — resume el contenido de un enlace guardado.
Requiere `ANTHROPIC_API_KEY` en el entorno. **El usuario ha decidido no
configurarla**, así que la función devuelve un **503 con un mensaje claro**, no un
error genérico. Mantener así: la capacidad existe, está desactivada por decisión,
y lo dice.

### PWA

- `manifest.webmanifest` con iconos 192, 512 y maskable
- Service worker: **nunca cachea `/api/`**; network-first para navegación;
  stale-while-revalidate para el resto
- `sw.js` servido con `must-revalidate`, o el service worker viejo se queda pegado
- Registro condicionado a https o localhost

### APK (Capacitor)

Envoltorio delgado: `server.url` apunta al sitio desplegado.

```ts
appId: 'cl.taller41.gespro'
appName: 'GestProyectos'
webDir: 'www'                       // exigido por el CLI aunque no se use
server: { url: 'https://<dominio>', cleartext: false }
android: { backgroundColor: '#1F232B' }
```

**Deliberado:** empaquetar los archivos dentro de la APK obligaría a recompilar e
instalar en cada teléfono por cada cambio de interfaz. Así se despliega una vez y
todos los teléfonos quedan actualizados. No queda sin red: el service worker
funciona igual dentro del WebView, así que el arranque sale de la caché y solo los
datos necesitan conexión.

`cleartext: false` es obligatorio: la sesión viaja en la cabecera `Authorization`,
y en texto plano cualquiera en la misma red podría leerla.

Iconos adaptativos de Android: foreground y background separados, con el dibujo
dentro del **66% central** (zona segura). Permiso único: `INTERNET`.

La APK compilada se publica en la raíz del sitio para tener un **enlace de descarga
fijo**, servida como `application/vnd.android.package-archive` para que Android
ofrezca instalarla.

---

## 17. Lo que NO se debe repetir

Lista de verificación contra la versión actual.

### Arquitectura de interfaz

- ❌ **Un archivo HTML monolítico.** Componentes en archivos separados, división por ruta.
- ❌ **Generar HTML concatenando strings.** 89 asignaciones a `innerHTML` hoy.
- ❌ **`onclick=` en el markup.** 294 hoy; obligan a que todo sea global.
- ❌ **Estilos inline con medidas.** 1.387 hoy; es la causa del desborde de pantalla.
- ❌ **Columnas de grid fijas.** `repeat(auto-fit, minmax(…))` siempre.
- ❌ **Scroll horizontal como solución a tablas anchas.** Tarjetas en teléfono.
- ❌ **Estado global en un objeto `S` con campos `_temporales`.** Estado con dueño claro.
- ❌ **Cada mantenedor reimplementando su tabla, su filtro y su modal.** Componentes compartidos.

### Datos y rendimiento

- ❌ **Cargar todas las colecciones al arrancar.** Cada vista pide lo suyo.
- ❌ **Seis llamadas secuenciales en el arranque.** Un endpoint de resumen.
- ❌ **Filtrar y paginar en el cliente.** En el servidor.
- ❌ **Recalcular en el cliente lo que el servidor ya sabe.** Los saldos del
  dashboard se calculan hoy en el navegador tras traer cuatro colecciones completas.

### Errores concretos ya corregidos — no reintroducir

| Error | Consecuencia que tuvo |
|---|---|
| Columnas `piezas`/`tableros`/`resultado` en `optimizaciones` (no existen; son `piezas_json`/`resultado_json`) | Guardar una optimización devolvía **500 siempre**. |
| `deudas.abonar` sin devolver `id` | Adjuntar comprobante a un abono **nunca funcionó, en silencio**. |
| `LIKE` en vez de `ILIKE` | Búsqueda de referencias rota al pasar a Postgres (MySQL es insensible por collation). |
| `now()::date` en vez de `hoy_santiago()` | Entre 21:00 y medianoche en Chile, fechas de pago **un día adelantadas**. |
| Hash `$2y$` sin normalizar a `$2a$` | **Login fallaba con la contraseña correcta.** |
| Contador de intentos en `$_SESSION` | Protección anti-fuerza-bruta **inservible**. |
| `TEMP TABLE` en función `STABLE` | La función no se puede crear. |
| Sin `.vercelignore` | El dump con RUTs, contactos y hashes de clave **sería descargable del sitio público**. |
| `COALESCE(jsonb_agg(…), '[]')` omitido | Lista vacía devuelve `null` y el cliente revienta. |
| Olvidar el `REVOKE … FROM PUBLIC` | Postgres concede EXECUTE a PUBLIC al crear la función: queda expuesta. |

---

## 18. Criterios de aceptación

### Funcional

- [ ] Las 25 áreas funcionales de la sección 10 operativas, con sus acciones.
- [ ] Las 11 pantallas de la sección 8, con el detalle de proyecto en pestañas.
- [ ] Los 7 mantenedores con alta, edición y borrado lógico.
- [ ] Papelera con restaurar y eliminar definitivo para los 13 tipos con `deleted_at`.
- [ ] Los 18 KPIs, incluidos los 6 que devuelven "sin datos" **con su motivo visible**.
- [ ] Los 10 informes con los 5 filtros.
- [ ] Optimizador con MaxRects, espesor de hoja, y guardado a proyecto/presupuesto.
- [ ] Aprobación de presupuesto creando proyecto, valor, hito, compras y traspasando
      optimizaciones, **en una transacción**.
- [ ] Exportaciones: presupuesto a cliente, estado de cuenta, ficha de proyecto,
      ficha de trabajo, ficha técnica, deudas.

### Cálculos — verificar con casos concretos

- [ ] `valor_neto + iva = valor_total`, exacto, con descuento en porcentaje y en monto.
- [ ] Avance de proyecto cuenta **solo** tareas de primer nivel.
- [ ] Avance de tarea padre derivado de las hijas, **ignorando** lo que mande el cliente.
- [ ] Se rechaza con 400 la subtarea de una subtarea.
- [ ] Las tres aritméticas de deuda, una prueba por naturaleza.
- [ ] Pagar cuota de deuda Fija genera la siguiente **y no la duplica al pagar dos veces**.
- [ ] Deuda variable crea la cuota **ya pagada**.
- [ ] Abonar de más deja `saldo_proveedor` en 0, **nunca negativo**.
- [ ] Desvío de compras contra **lo presupuestado de lo ya comprado**, no contra el total.
- [ ] `variacion_vs_referencia_pct` es **`NULL`** sin referencia, no 0.
- [ ] Días hábiles: **el sábado cuenta**; los 12 feriados fijos no.
- [ ] Márgenes con cobrado = 0 → "sin datos", no 0, no error.
- [ ] Deuda/EBITDA con EBITDA ≤ 0 → rojo sin valor.
- [ ] Runway con burn ≤ 0 → verde sin valor.
- [ ] Fechas correctas a las 23:00 hora de Chile (la prueba de `hoy_santiago()`).
- [ ] `sincronizar_valor`: crear, editar y archivar un adicional actualiza
      `valor_proyecto` **y** `proyectos.valor_total`, los dos.
- [ ] Costo con total 150.000 → neto 126.050, IVA 23.950 (suma exacta).
- [ ] Costo de categoría "Materiales" sin `cuenta_id` → queda en `5.1.01`.
- [ ] **Editar otro campo de un costo reclasificado a mano no pisa su `cuenta_id`.**
- [ ] Subtotal de bloque de presupuesto = Σ `costo_total` de sus líneas,
      recalculado desde lo guardado e ignorando lo que mande el cliente.
- [ ] Línea con `bloque_ref` inexistente → queda suelta, no revienta.
- [ ] Cadena vacía en un campo de fecha → NULL, no error 500.
- [ ] Valor fuera de un enum → cae al default, no viola el CHECK.

### Integridad referencial

- [ ] Borrar una deuda se lleva sus cuotas y abonos (CASCADE).
- [ ] Borrar un proyecto con abonos o costos **está bloqueado**, y la Papelera lo
      informa en vez de fallar con un error de base de datos.
- [ ] Borrar un material deja sus optimizaciones con `material_id` NULL y el
      `material_nombre` intacto.
- [ ] Borrar un trabajador que es encargado de un proyecto está bloqueado;
      si solo tiene tareas, quedan con responsable NULL.
- [ ] Los campos derivados por JOIN llegan en cada lista
      (`cliente_nombre`, `encargado_nombre`, `proyecto_nombre`,
      `responsable_nombre`, `num_items`) — con `LEFT JOIN`, nunca `INNER`.
- [ ] `ficha_tecnica.get` devuelve el árbol en **una** consulta, sin N+1.

### No funcional — se mide, no se estima

- [ ] JS inicial ≤ 150 KB gzip (hoy: 440 KB sin comprimir en un archivo).
- [ ] **Ninguna pantalla con scroll horizontal entre 320 px y 1920 px.** Una por una.
- [ ] Primera pantalla útil ≤ 2,5 s en 4G simulada.
- [ ] ≤ 2 llamadas API antes de pintar.
- [ ] Cero atributos `style` con medidas en el código fuente.
- [ ] Navegación completa por teclado, foco visible.
- [ ] Contraste AA; el semáforo **no comunica solo por color**.
- [ ] Cargando / vacío / error en todo listado.
- [ ] Probado en el ancho real de la APK.

### Seguridad

- [ ] Rol e identidad **solo** del token verificado en el servidor.
- [ ] Cada ruta de admin verificada en el servidor, no solo oculta en el menú.
- [ ] 401 borra el token en el cliente y vuelve al login.
- [ ] Límite de intentos por RUT en base de datos, ventana de 15 min.
- [ ] RLS activo en todas las tablas.
- [ ] Todas las funciones `SECURITY INVOKER` con su `REVOKE … FROM PUBLIC`.
- [ ] `service_role` nunca en el bundle del cliente.
- [ ] `.vercelignore` cubre `.env*`, dumps SQL, `supabase/`, `*.md`, proyecto Android.
- [ ] Buckets privados; lectura solo por URL firmada temporal.
- [ ] Borrar un plano borra el objeto en Storage.

---

## 19. Orden de construcción

Cada etapa deja algo usable. No pasar a la siguiente con la anterior a medias.

| # | Etapa | Entrega |
|---|---|---|
| 1 | **Base y sistema de diseño** | Proyecto, rutas, tokens de color y tipografía, componentes base (tabla→tarjeta, modal, formulario, KPI, estados de carga). **Aquí se gana o se pierde el requisito responsive.** |
| 2 | **Autenticación** | Login por RUT, JWT, guardia de rutas, manejo de 401, roles. |
| 3 | **Capa de datos** | Cliente de API tipado sobre la tabla de despacho, con tipos generados del esquema. |
| 4 | **Mantenedores** | Clientes, trabajadores, usuarios, materiales, cuentas, referencias. Validan los componentes de la etapa 1 contra siete pantallas parecidas. |
| 5 | **Proyectos** | Lista, detalle con pestañas, costos, abonos, adicionales, hitos. El núcleo. |
| 6 | **Tareas y Gantt** | Árbol de dos niveles, propagación de avance, carga masiva, vista semanal. |
| 7 | **Presupuestos** | Editor con bloques, utilidad y descuento, PDF, aprobación transaccional. La pantalla más compleja: va después de que los componentes estén probados. |
| 8 | **Compras y ficha técnica** | Presupuestado vs. real con sus KPIs; familias y campos. |
| 9 | **Deudas** | Las tres aritméticas, calendarios, pagos, abonos, comprobantes. |
| 10 | **Optimizador** | MaxRects, entrada de piezas, dibujo, guardado. Carga diferida. |
| 11 | **Informes y KPIs** | Los 10 informes y los 18 indicadores con serie y eje. Carga diferida. |
| 12 | **Dashboard** | Al final, porque consume de todo lo anterior. Con endpoint de resumen propio. |
| 13 | **PWA y APK** | Manifest, service worker, Capacitor, iconos, publicación del enlace. |

---

## 20. Migración de datos desde MySQL

**Estado actual, para que nadie se confunda:** los datos **ya están migrados** a
Supabase/Postgres. La MariaDB local (`taller41_gesproV3`, XAMPP en el puerto 3306)
sigue viva como respaldo y está intacta.

Un sistema nuevo **no debería importar desde MySQL**: debería leer de Supabase, que
ya tiene los datos y el esquema correcto. Esta sección existe por tres razones
legítimas:

1. Si la MariaDB local acumuló cambios después de la migración y hay que
   re-sincronizar.
2. Si se rehace el esquema desde cero y hay que recargar los datos.
3. Para tener documentado el mapeo, que es donde están las trampas.

### Herramienta

El script que hizo la migración está preservado en
[`herramientas/exportar-mysql-a-postgres.php`](herramientas/exportar-mysql-a-postgres.php).
Lee la MariaDB local y emite un archivo de `INSERT` para Postgres.

```powershell
php herramientas/exportar-mysql-a-postgres.php
```

> Es PHP, y el sistema ya no usa PHP. Da igual: es una herramienta **local y de un
> solo uso**, no parte del despliegue (`herramientas/` está excluido en
> `.vercelignore`). Si molesta, portarlo a Node es media hora. Lo que importa es el
> mapeo que documenta.
>
> **La salida contiene RUTs, contactos de clientes y hashes de clave. No se
> versiona**: va al scratchpad y de ahí directo a Supabase.

### Mapeo de tipos MariaDB → Postgres

| MariaDB | Postgres | Nota |
|---|---|---|
| `AUTO_INCREMENT` | `integer GENERATED BY DEFAULT AS IDENTITY` | **`BY DEFAULT`, no `ALWAYS`**: permite insertar ids explícitos durante la carga |
| `int(N) unsigned` | `integer` | Postgres no tiene unsigned |
| `tinyint(1)` (flags) | `smallint CHECK (x IN (0,1))` | Se mantiene 0/1 en vez de boolean para no tocar el cliente |
| `enum(…)` | `text CHECK (… IN (…))` | Conserva la validación |
| `decimal(p,s)` | `numeric(p,s)` | |
| `timestamp DEFAULT current_timestamp()` | `timestamptz DEFAULT now()` | |
| `mediumtext` | `text` | |
| `ON UPDATE current_timestamp()` | **trigger** | Postgres no lo tiene. Ver `trg_referencias_updated_at` |

### Las seis trampas

Cada una rompió algo durante la migración real:

**1. Codificación.** 16 tablas estaban en `latin1`. La conexión se abre con
`charset=utf8mb4` para que MariaDB transcodifique al leer. Verificado: `'Díaz'`
pasa del byte `ED` a `C3AD`. Sin esto, todos los acentos quedan corruptos.

**2. Fechas cero.** MySQL acepta `'0000-00-00'`; **Postgres lo rechaza**. Se
convierten a NULL.

**3. Hashes de clave `$2y$` → `$2a$`.** Imprescindible, y silencioso: sin
normalizar, **el login falla con la contraseña correcta**. Ver sección 14.

**4. Secuencias desincronizadas.** Las columnas son `GENERATED BY DEFAULT`, así que
aceptan los ids explícitos de la carga, pero **sus secuencias quedan en 1**. El
primer registro nuevo choca con la clave primaria. Hay que adelantarlas:

```sql
SELECT setval(pg_get_serial_sequence('<tabla>', 'id'),
              COALESCE((SELECT MAX(id) FROM <tabla>), 1), true);
```

**5. Orden de carga.** Debe respetar las dependencias de FK. El orden verificado:

```
1. Sin dependencias:  clientes, trabajadores, usuarios, materiales, deudas,
                      activos_herramientas, activos_vehiculos, pyg_cuentas,
                      pyg_plantillas, pyg_presupuesto
2. El eje:            proyectos
3. Dependientes:      abonos, adicionales, compras_proyecto, costos,
                      fechas_hitos, ficha_familias, ficha_campos, planos,
                      presupuestos, pyg_presupuesto_productos,
                      presupuesto_items, tareas, valor_proyecto
4. De segundo nivel:  deuda_abonos, deuda_cuotas, optimizaciones,
                      referencias, pyg_plantilla_items
```

**6. Comillas y JSON.** Con `standard_conforming_strings` activo (el default), la
barra invertida es literal, así que basta duplicar las comillas simples. Importa
para `optimizaciones.piezas_json` y `resultado_json`, que **contienen JSON** y se
corromperían con un escapado estilo MySQL.

### Estrategia de tipos en la carga

Todos los valores no nulos se emiten como **literal de texto entre comillas
simples**, y Postgres los coacciona al tipo de la columna. Es deliberado: evita
errores de detección de tipo, y en Postgres un literal sin tipo se castea solo en
un `INSERT`.

Los nombres de columna se emiten **explícitos** (desde `SHOW COLUMNS`), nunca
confiando en el orden de `SELECT *`.

### Las 10 tablas que NO se migran

Están vacías y sin ninguna referencia en el código. **No recrearlas:**

```
gastos_generales, mantenciones_herramientas, mantenciones_vehiculos,
pyg_activos, pyg_caja_mov, pyg_compras, pyg_deudas, pyg_empleados,
pyg_inventario_snap, pyg_ventas, pyg_venta_items
```

Tampoco la vista `v_resumen_proyectos`, que no se usa en ninguna parte.

> Eran el esquema de una contabilidad formal que nunca se llenó. Es la razón de que
> los KPIs se calculen contra las tablas operativas reales (`proyectos`, `costos`,
> `abonos`, `deudas`) y no contra las `pyg_*` transaccionales. Ver sección 11.

### Verificación posterior a una recarga

```
[ ] Conteo de filas por tabla, MariaDB vs. Postgres
[ ] Acentos correctos: buscar un cliente con tilde en el nombre
[ ] Login funciona con una clave real conocida   ← prueba del $2a$
[ ] Un INSERT nuevo en cada tabla no choca con la PK  ← prueba de las secuencias
[ ] Una optimización guardada abre bien  ← prueba del JSON escapado
[ ] Ningún proyecto con cliente_id huérfano
[ ] Totales financieros cuadran: Σ abonos y Σ costos iguales en ambas bases
```

---

## Apéndice: decisiones que quedan abiertas al usuario

No son bugs ni descuidos. Son elecciones hechas, y cambiarlas es decisión del
usuario, no del que implemente:

1. **Los feriados chilenos móviles no están** en el cálculo de días hábiles (solo
   los 12 de fecha fija). Añadirlos cambiaría las métricas de productividad
   históricas.
2. **El sábado cuenta como día hábil.** Correcto hoy porque el taller trabaja los
   sábados.
3. **Los activos no registran monto de compra.** Es lo que bloquea cuatro KPIs
   (CAPEX, deuda/patrimonio, endeudamiento, cobertura). Agregar un campo de valor
   de adquisición es la mejora de mayor retorno por esfuerzo del sistema.
4. **El Gantt solo muestra la semana actual.** Navegar entre semanas es una mejora
   evidente y de bajo costo.
5. **`ia_resumen` está desactivado** por decisión del usuario (sin
   `ANTHROPIC_API_KEY`). La capacidad existe y devuelve un 503 que lo explica.
6. **Las tablas `pyg_*` transaccionales están vacías** y los KPIs se calculan
   contra las tablas operativas reales. Llenarlas permitiría contabilidad formal,
   pero es otro proyecto.
7. **Montos enteros en pesos** (`numeric(14,0)`): los totales redondean a peso.
   Heredado de MariaDB y correcto para Chile.
8. **Los abonos son cobros ya efectuados, no cuotas por cobrar** (ver 9.13). Las
   columnas de cobro programado existen y están colapsadas. Implementarlas de
   verdad es funcionalidad nueva — y es lo que haría que el **informe de morosidad
   deje de dar 0**.
9. **`presupuesto_items.precio_unit` está en 0 en todas las filas** y el valor real
   vive en `precio_compra`. Conviene aclarar o eliminar una de las dos columnas.
10. **`empresa_id` no apunta a ninguna tabla**: no existe `empresas`. Multiempresa
    quedó planificado y nunca se implementó. Hoy es peso muerto: eliminarlo, o
    crear la tabla si alguna vez se quiere.
11. **16 relaciones no tienen clave foránea declarada** (ver 7.B). Declararlas
    protegería la integridad, pero exige limpiar primero las filas ya huérfanas —
    sobre todo en `pyg_presupuesto_productos`, que hoy no tiene CASCADE.
12. **`fechas_hitos.dias_diferencia` nunca se calcula.** Sería
    `fecha_real − fecha_plan` y mediría el atraso real de cada hito: es el campo
    muerto con más valor potencial.
