/**
 * Punto de entrada unico de la API.
 *
 * Por que una sola funcion y no 26: el plan Hobby de Vercel limita las
 * funciones por despliegue. Una ruta comodin con despacho interno ademas
 * reduce arranques en frio, y refleja el patron que ya tenia el PHP (un
 * archivo por recurso con ?action= adentro).
 *
 * Con el diseño por RPC los handlers dejan de ser codigo y pasan a ser la
 * tabla RUTAS: cada accion declara que funcion de Postgres llama, que
 * parametros le pasa y si exige rol admin. Agregar un endpoint es agregar
 * una fila aqui mas su funcion en una migracion.
 *
 * FIRMA: se usa la de Node (req, res), no la web (Request -> Response).
 * Comprobado desplegando: con la firma web, Vercel entrega req.url como ruta
 * RELATIVA ('/api/clientes?action=list'), asi que new URL(req.url) lanza
 * ERR_INVALID_URL; y por lo mismo req.headers.get() y req.json() tampoco
 * serian fiables. Con la firma de Node, Vercel ya entrega query y body
 * parseados.
 *
 * Los imports van con .js: Vercel compila lib/*.ts a lib/*.js y en ejecucion
 * el .ts no existe (con .ts el build pasa pero la funcion muere con
 * ERR_MODULE_NOT_FOUND). TypeScript resuelve el .js al fuente .ts al
 * compilar, asi que es la convencion correcta en ESM.
 */
import { rpc, ErrorRpc } from '../lib/rpc.js';
import { emitir, usuarioDe } from '../lib/token.js';
import { indicadores, resumenIa } from '../lib/externo.js';
import { nombreEnDisco, urlDeSubida, urlDeLectura, borrarObjeto } from '../lib/storage.js';
import type { Usuario } from '../lib/token.js';

/** Lo que Vercel entrega en el runtime de Node. Tipado a mano para no sumar @vercel/node. */
type Req = {
  method?: string;
  url?: string;
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
};

type Res = {
  status(code: number): Res;
  setHeader(nombre: string, valor: string): void;
  json(data: unknown): void;
  end(data?: string): void;
};

type Ruta = {
  /** Funcion de Postgres a invocar. */
  fn: string;
  /** Exige rol admin (equivalente de requireAdmin() en el PHP). */
  admin?: boolean;
  /** Exige metodo POST. */
  post?: boolean;
  /**
   * Pasa el cuerpo completo de la peticion como un unico parametro p_datos
   * jsonb. Evita declarar un parametro por campo en funciones con 12 columnas.
   */
  cuerpo?: boolean;
  /**
   * Parametros sueltos que recibe la funcion, SIN el prefijo p_. Se toman del
   * query. Hay que declararlos porque PostgREST rechaza una llamada con
   * parametros que la funcion no declara.
   */
  params?: string[];
  /**
   * Pasa el id del usuario autenticado como p_usuario_id. Reemplaza los
   * $_SESSION['user_id'] que el PHP leia directo de la sesion (por ejemplo
   * referencias.creado_por o planos.subido_por). Nunca se toma del cuerpo:
   * vendria del cliente y seria falsificable.
   */
  usuario?: boolean;
  /**
   * Pasa si el usuario es admin como p_es_admin. Para los casos en que el rol
   * no decide si se puede llamar, sino que cambia lo que la funcion hace:
   * presupuestos.update lo usa para dejar editar uno bloqueado.
   */
  rolAdmin?: boolean;
};

/**
 * Rutas protegidas: "<endpoint>.<action>".
 *
 * Que exija admin se copia de donde el PHP llamaba requireAdmin(): en
 * clientes solo las acciones destructivas, y en usuarios todas (el PHP tenia
 * requireAdmin() al inicio del archivo).
 *
 * Los 25 endpoints de api/*.php estan portados. indicadores e ia_resumen no
 * aparecen en esta tabla: salen a internet, no a la base, y viven en
 * lib/externo.ts (ver el despacho mas abajo).
 */
const FILTROS_INFORME = ['tipo', 'encargado_id', 'estado',
                         'fecha_desde', 'fecha_hasta'];

const RUTAS: Record<string, Ruta> = {
  'clientes.list':    { fn: 'api_clientes_list' },
  'clientes.get':     { fn: 'api_clientes_get', params: ['id'] },
  'clientes.create':  { fn: 'api_clientes_create', post: true, cuerpo: true },
  'clientes.update':  { fn: 'api_clientes_update', post: true, cuerpo: true },
  'clientes.archive': { fn: 'api_clientes_archive', post: true, cuerpo: true, admin: true },
  'clientes.delete':  { fn: 'api_clientes_delete', post: true, cuerpo: true, admin: true },
  'clientes.restore': { fn: 'api_clientes_restore', post: true, cuerpo: true, admin: true },
  'clientes.trash':   { fn: 'api_clientes_trash', admin: true },

  'trabajadores.list':   { fn: 'api_trabajadores_list' },
  'trabajadores.get':    { fn: 'api_trabajadores_get', params: ['id'] },
  'trabajadores.create': { fn: 'api_trabajadores_create', post: true, cuerpo: true },
  'trabajadores.update': { fn: 'api_trabajadores_update', post: true, cuerpo: true },

  'usuarios.list':   { fn: 'api_usuarios_list', admin: true },
  'usuarios.create': { fn: 'api_usuarios_create', post: true, cuerpo: true, admin: true },
  'usuarios.update': { fn: 'api_usuarios_update', post: true, cuerpo: true, admin: true },

  'valor_proyecto.get':  { fn: 'api_valor_proyecto_get', params: ['proyecto_id'] },
  'valor_proyecto.save': { fn: 'api_valor_proyecto_save', post: true, cuerpo: true },

  'proyectos.list':    { fn: 'api_proyectos_list', params: ['cliente_id'] },
  'proyectos.get':     { fn: 'api_proyectos_get', params: ['id'] },
  'proyectos.create':  { fn: 'api_proyectos_create', post: true, cuerpo: true },
  'proyectos.update':  { fn: 'api_proyectos_update', post: true, cuerpo: true },
  'proyectos.cerrar':  { fn: 'api_proyectos_cerrar', post: true, cuerpo: true },
  'proyectos.archive': { fn: 'api_proyectos_archive', post: true, cuerpo: true, admin: true },
  'proyectos.delete':  { fn: 'api_proyectos_delete', post: true, cuerpo: true, admin: true },
  'proyectos.restore': { fn: 'api_proyectos_restore', post: true, cuerpo: true, admin: true },
  'proyectos.trash':   { fn: 'api_proyectos_trash', admin: true },

  'adicionales.list':    { fn: 'api_adicionales_list', params: ['proyecto_id'] },
  'adicionales.create':  { fn: 'api_adicionales_create', post: true, cuerpo: true },
  'adicionales.update':  { fn: 'api_adicionales_update', post: true, cuerpo: true },
  'adicionales.archive': { fn: 'api_adicionales_archive', post: true, cuerpo: true, admin: true },
  'adicionales.delete':  { fn: 'api_adicionales_delete', post: true, cuerpo: true, admin: true },
  'adicionales.restore': { fn: 'api_adicionales_restore', post: true, cuerpo: true, admin: true },
  'adicionales.trash':   { fn: 'api_adicionales_trash', admin: true },

  'fechas.list':    { fn: 'api_fechas_list', params: ['proyecto_id'] },
  'fechas.create':  { fn: 'api_fechas_create', post: true, cuerpo: true },
  'fechas.update':  { fn: 'api_fechas_update', post: true, cuerpo: true },
  'fechas.archive': { fn: 'api_fechas_archive', post: true, cuerpo: true, admin: true },
  'fechas.delete':  { fn: 'api_fechas_delete', post: true, cuerpo: true, admin: true },
  'fechas.restore': { fn: 'api_fechas_restore', post: true, cuerpo: true, admin: true },
  'fechas.trash':   { fn: 'api_fechas_trash', admin: true },

  'abonos.list':    { fn: 'api_abonos_list', params: ['proyecto_id'] },
  'abonos.create':  { fn: 'api_abonos_create', post: true, cuerpo: true },
  'abonos.update':  { fn: 'api_abonos_update', post: true, cuerpo: true },
  'abonos.archive': { fn: 'api_abonos_archive', post: true, cuerpo: true, admin: true },
  'abonos.delete':  { fn: 'api_abonos_delete', post: true, cuerpo: true, admin: true },
  'abonos.restore': { fn: 'api_abonos_restore', post: true, cuerpo: true, admin: true },
  'abonos.trash':   { fn: 'api_abonos_trash', admin: true },

  'costos.list':    { fn: 'api_costos_list', params: ['proyecto_id'] },
  'costos.create':  { fn: 'api_costos_create', post: true, cuerpo: true },
  'costos.update':  { fn: 'api_costos_update', post: true, cuerpo: true },
  'costos.archive': { fn: 'api_costos_archive', post: true, cuerpo: true, admin: true },
  'costos.delete':  { fn: 'api_costos_delete', post: true, cuerpo: true, admin: true },
  'costos.restore': { fn: 'api_costos_restore', post: true, cuerpo: true, admin: true },
  'costos.trash':   { fn: 'api_costos_trash', admin: true },

  'cuentas.list':    { fn: 'api_cuentas_list', params: ['clase', 'activo'] },
  'cuentas.create':  { fn: 'api_cuentas_create', post: true, cuerpo: true, admin: true },
  'cuentas.update':  { fn: 'api_cuentas_update', post: true, cuerpo: true, admin: true },
  'cuentas.archive': { fn: 'api_cuentas_archive', post: true, cuerpo: true, admin: true },
  'cuentas.delete':  { fn: 'api_cuentas_delete', post: true, cuerpo: true, admin: true },

  'materiales.list':    { fn: 'api_materiales_list' },
  'materiales.listAll': { fn: 'api_materiales_list_all' },
  'materiales.create':  { fn: 'api_materiales_create', post: true, cuerpo: true },
  'materiales.update':  { fn: 'api_materiales_update', post: true, cuerpo: true },
  'materiales.delete':  { fn: 'api_materiales_delete', post: true, cuerpo: true, admin: true },

  'task_manager.list':        { fn: 'api_task_manager_list', params: ['proyecto_id'] },
  'task_manager.create':      { fn: 'api_task_manager_create', post: true, cuerpo: true },
  'task_manager.update':      { fn: 'api_task_manager_update', post: true, cuerpo: true },
  'task_manager.completar':   { fn: 'api_task_manager_completar', post: true, cuerpo: true },
  'task_manager.archive':     { fn: 'api_task_manager_archive', post: true, cuerpo: true },
  'task_manager.delete':      { fn: 'api_task_manager_delete', post: true, cuerpo: true },
  'task_manager.create_bulk': { fn: 'api_task_manager_create_bulk', post: true, cuerpo: true },

  'ficha_tecnica.get':            { fn: 'api_ficha_tecnica_get', params: ['proyecto_id'] },
  'ficha_tecnica.crear_familia':  { fn: 'api_ficha_tecnica_crear_familia', post: true, cuerpo: true },
  'ficha_tecnica.update_familia': { fn: 'api_ficha_tecnica_update_familia', post: true, cuerpo: true },
  'ficha_tecnica.delete_familia': { fn: 'api_ficha_tecnica_delete_familia', post: true, cuerpo: true, admin: true },
  'ficha_tecnica.crear_campo':    { fn: 'api_ficha_tecnica_crear_campo', post: true, cuerpo: true },
  'ficha_tecnica.update_campo':   { fn: 'api_ficha_tecnica_update_campo', post: true, cuerpo: true },
  'ficha_tecnica.delete_campo':   { fn: 'api_ficha_tecnica_delete_campo', post: true, cuerpo: true },

  'planos.list':      { fn: 'api_planos_list', params: ['proyecto_id'] },
  // La subida va directo del cliente a Storage; aqui solo se registra el
  // metadato. Las acciones firmar_subida y ver_archivo no estan en esta
  // tabla: no son RPC, se despachan aparte mas abajo.
  'planos.registrar': { fn: 'api_planos_registrar', post: true, cuerpo: true, usuario: true },
  'planos.delete':    { fn: 'api_planos_delete', post: true, cuerpo: true, admin: true },

  'referencias.list':    { fn: 'api_referencias_list', params: ['tipo', 'familia', 'q'] },
  'referencias.get':     { fn: 'api_referencias_get', params: ['id'] },
  'referencias.create':  { fn: 'api_referencias_create', post: true, cuerpo: true, usuario: true },
  'referencias.update':  { fn: 'api_referencias_update', post: true, cuerpo: true },
  'referencias.archive': { fn: 'api_referencias_archive', post: true, cuerpo: true, admin: true },
  'referencias.delete':  { fn: 'api_referencias_delete', post: true, cuerpo: true, admin: true },
  'referencias.restore': { fn: 'api_referencias_restore', post: true, cuerpo: true, admin: true },
  'referencias.trash':   { fn: 'api_referencias_trash', admin: true },

  'compras.list':                { fn: 'api_compras_list', params: ['proyecto_id'] },
  'compras.kpis':                { fn: 'api_compras_kpis', params: ['proyecto_id'] },
  'compras.agregar':             { fn: 'api_compras_agregar', post: true, cuerpo: true },
  'compras.registrar':           { fn: 'api_compras_registrar', post: true, cuerpo: true },
  'compras.archivar':            { fn: 'api_compras_archivar', post: true, cuerpo: true, admin: true },
  'compras.eliminar_referencia': { fn: 'api_compras_eliminar_referencia', post: true, cuerpo: true, admin: true },

  'deudas.list':            { fn: 'api_deudas_list' },
  'deudas.cuotas':          { fn: 'api_deudas_cuotas', params: ['id'] },
  'deudas.abonos':          { fn: 'api_deudas_abonos', params: ['id'] },
  'deudas.create':          { fn: 'api_deudas_create', post: true, cuerpo: true },
  'deudas.update':          { fn: 'api_deudas_update', post: true, cuerpo: true },
  'deudas.update_cuota':    { fn: 'api_deudas_update_cuota', post: true, cuerpo: true },
  'deudas.delete_cuota':    { fn: 'api_deudas_delete_cuota', post: true, cuerpo: true },
  'deudas.pagar_cuota':     { fn: 'api_deudas_pagar_cuota', post: true, cuerpo: true },
  'deudas.pagar_variable':  { fn: 'api_deudas_pagar_variable', post: true, cuerpo: true },
  'deudas.abonar':          { fn: 'api_deudas_abonar', post: true, cuerpo: true },
  'deudas.archive':         { fn: 'api_deudas_archive', post: true, cuerpo: true, admin: true },
  'deudas.delete':          { fn: 'api_deudas_delete', post: true, cuerpo: true, admin: true },
  'deudas.restore':         { fn: 'api_deudas_restore', post: true, cuerpo: true, admin: true },
  'deudas.trash':           { fn: 'api_deudas_trash', admin: true },
  'deudas.registrar_comprobante': { fn: 'api_deudas_registrar_comprobante', post: true, cuerpo: true },

  'plantillas.list':        { fn: 'api_plantillas_list' },
  'plantillas.listAll':     { fn: 'api_plantillas_list_all', admin: true },
  'plantillas.get':         { fn: 'api_plantillas_get', params: ['id'] },
  'plantillas.sugerencias': { fn: 'api_plantillas_sugerencias' },
  'plantillas.create':      { fn: 'api_plantillas_create', post: true, cuerpo: true, admin: true },
  'plantillas.update':      { fn: 'api_plantillas_update', post: true, cuerpo: true, admin: true },
  'plantillas.delete':      { fn: 'api_plantillas_delete', post: true, cuerpo: true, admin: true },
  'plantillas.restore':     { fn: 'api_plantillas_restore', post: true, cuerpo: true, admin: true },

  'optimizaciones.list':      { fn: 'api_optimizaciones_list', params: ['proyecto_id', 'presupuesto_id'] },
  'optimizaciones.get':       { fn: 'api_optimizaciones_get', params: ['id'] },
  'optimizaciones.create':    { fn: 'api_optimizaciones_create', post: true, cuerpo: true },
  // El PHP aceptaba create y save como sinonimos; el frontend solo usa create.
  'optimizaciones.save':      { fn: 'api_optimizaciones_create', post: true, cuerpo: true },
  'optimizaciones.delete':    { fn: 'api_optimizaciones_delete', post: true, cuerpo: true, admin: true },
  'optimizaciones.traspasar': { fn: 'api_optimizaciones_traspasar', post: true, cuerpo: true },

  'presupuestos.list':           { fn: 'api_presupuestos_list' },
  'presupuestos.get':            { fn: 'api_presupuestos_get', params: ['id'] },
  'presupuestos.create':         { fn: 'api_presupuestos_create', post: true, cuerpo: true },
  // rolAdmin, no admin: cualquiera edita un presupuesto normal, pero uno
  // bloqueado (ya convertido en proyecto) solo el administrador.
  'presupuestos.update':         { fn: 'api_presupuestos_update', post: true, cuerpo: true, rolAdmin: true },
  'presupuestos.cambiar_estado': { fn: 'api_presupuestos_cambiar_estado', post: true, cuerpo: true },
  'presupuestos.aprobar':        { fn: 'api_presupuestos_aprobar', post: true, cuerpo: true, admin: true },
  'presupuestos.archive':        { fn: 'api_presupuestos_archive', post: true, cuerpo: true, admin: true },
  'presupuestos.delete':         { fn: 'api_presupuestos_delete', post: true, cuerpo: true, admin: true },
  'presupuestos.restore':        { fn: 'api_presupuestos_restore', post: true, cuerpo: true, admin: true },
  'presupuestos.trash':          { fn: 'api_presupuestos_trash', admin: true },

  // Resumen del dashboard (migracion 0015). Una sola llamada en vez de las
  // cuatro colecciones completas que traia la version anterior para
  // calcular los saldos en el navegador (secciones 8.1 y 17).
  'dashboard.resumen': { fn: 'api_dashboard_resumen' },

  // kpi.php tenia requireAdmin() al inicio del archivo: son cifras de toda
  // la empresa, no de un proyecto.
  'kpi.resumen':      { fn: 'api_kpi_resumen', params: ['anio', 'mes'], admin: true },
  'kpi.serie':        { fn: 'api_kpi_serie', params: ['kpi', 'anio', 'mes', 'meses'], admin: true },
  'kpi.eje_analisis': { fn: 'api_kpi_eje_analisis', params: ['anio', 'mes'], admin: true },

  // Los diez informes comparten los mismos cinco filtros opcionales.
  'informes.por_tipo':           { fn: 'api_informes_por_tipo', params: FILTROS_INFORME },
  'informes.productividad_tipo': { fn: 'api_informes_productividad_tipo', params: FILTROS_INFORME },
  'informes.duraciones':         { fn: 'api_informes_duraciones', params: FILTROS_INFORME },
  'informes.kpis':               { fn: 'api_informes_kpis', params: FILTROS_INFORME },
  'informes.por_encargado':      { fn: 'api_informes_por_encargado', params: FILTROS_INFORME },
  'informes.deudas_por_tipo':    { fn: 'api_informes_deudas_por_tipo' },
  'informes.carga_actual':       { fn: 'api_informes_carga_actual' },
  'informes.ranking_clientes':   { fn: 'api_informes_ranking_clientes' },
  'informes.morosidad':          { fn: 'api_informes_morosidad' },
  'informes.conversion_presupuestos': { fn: 'api_informes_conversion_presupuestos' },
};

/**
 * CORS abierto a proposito: la autenticacion es por Bearer token, no por
 * cookie, asi que no hay credencial ambiente que otro origen pueda explotar.
 * Es lo que permite que la APK llame a la API sin pelear con SameSite, que
 * era el bloqueo del esquema de sesiones PHP.
 */
function cors(res: Res): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/** Un valor de query puede venir repetido; se toma el primero. */
function uno(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
}

function cabecera(req: Req, nombre: string): string {
  return uno(req.headers[nombre.toLowerCase()]);
}

/** Igual que el PHP: un cuerpo invalido o ausente no es error, cae en {}. */
function leerBody(req: Req): Record<string, unknown> {
  const b = req.body;
  if (b && typeof b === 'object') return b as Record<string, unknown>;
  if (typeof b === 'string') {
    try {
      const p = JSON.parse(b);
      return p && typeof p === 'object' ? p : {};
    } catch {
      return {};
    }
  }
  return {};
}

type RespLogin =
  | { ok: true; user: Usuario }
  | { ok: false; status: number; error: string };

export default async function handler(req: Req, res: Res): Promise<void> {
  cors(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const json = (data: unknown, status = 200) => res.status(status).json(data);
  const fail = (mensaje: string, status = 400) => json({ error: mensaje }, status);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // req.url es relativo: '/api/clientes?action=list&...ruta=clientes'
  const ruta = (req.url ?? '').split('?')[0];
  const endpoint = (ruta.split('/').filter(Boolean).pop() ?? '').replace(/\.php$/, '');
  const action = uno(req.query.action) || 'list';

  if (!endpoint) {
    fail('Endpoint no especificado', 404);
    return;
  }

  try {
    // auth es el unico publico: es donde se obtiene el token.
    if (endpoint === 'auth') {
      if (action === 'login' && req.method === 'POST') {
        const b = leerBody(req);
        const r = await rpc<RespLogin>('api_auth_login', {
          p_rut: typeof b.rut === 'string' ? b.rut.trim() : '',
          p_clave: typeof b.clave === 'string' ? b.clave : '',
          // Vercel entrega aqui la IP real del cliente.
          p_ip: cabecera(req, 'x-forwarded-for').split(',')[0].trim() || null,
        });
        if (!r.ok) {
          fail(r.error, r.status);
          return;
        }
        json({ ok: true, user: r.user, token: await emitir(r.user) });
        return;
      }

      if (action === 'logout') {
        // Con JWT el cierre es del lado del cliente, que descarta el token.
        // Invalidarlo antes de que expire exigiria una lista de revocacion,
        // innecesaria para un token de 7 dias en uso interno.
        json({ ok: true });
        return;
      }

      if (action === 'me') {
        const u = await usuarioDe(cabecera(req, 'authorization'));
        json(u ? { loggedIn: true, user: u } : { loggedIn: false });
        return;
      }

      fail('Acción no válida', 400);
      return;
    }

    // Todo lo que sigue exige sesion. La comprobacion va antes del despacho
    // porque la comparten las rutas de Postgres y las dos que salen a
    // internet (indicadores e ia_resumen).
    const usuario = await usuarioDe(cabecera(req, 'authorization'));
    if (!usuario) {
      fail('No autenticado', 401);
      return;
    }

    // Indicadores economicos (mindicador.cl). El PHP cacheaba el JSON en un
    // archivo de /tmp durante una hora; en serverless ese disco no se
    // comparte entre instancias, asi que la cache pasa al CDN de Vercel con
    // s-maxage. Efecto equivalente y sin estado local.
    if (endpoint === 'indicadores') {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
      json(await indicadores());
      return;
    }

    if (endpoint === 'ia_resumen') {
      if (req.method !== 'POST') {
        fail('Método no válido', 405);
        return;
      }
      const b = leerBody(req);
      const r = await resumenIa(typeof b.url === 'string' ? b.url : '');
      if (!r.ok) {
        fail(r.error, r.status);
        return;
      }
      json({ ok: true, resumen: r.resumen });
      return;
    }

    // Subida y lectura de archivos (planos, comprobantes de abono).
    //
    // El archivo NO pasa por aqui: la funcion solo entrega una URL firmada y
    // el navegador sube directo a Storage. Ver el encabezado de lib/storage.ts
    // (limite de 4,5 MB de cuerpo contra planos de hasta 20 MB).
    if (action === 'firmar_subida' && (endpoint === 'planos' || endpoint === 'deudas')) {
      if (req.method !== 'POST') {
        fail('Acción no válida', 400);
        return;
      }
      const b = leerBody(req);
      const bucket = endpoint === 'planos' ? 'planos' : 'comprobantes';
      const nombre = typeof b.nombre_archivo === 'string' ? b.nombre_archivo : '';
      const d = nombreEnDisco(endpoint === 'planos' ? 'plano' : 'comp', nombre);
      if (!d) {
        fail('Tipo de archivo no permitido. Solo imágenes (JPG, PNG, WEBP)', 400);
        return;
      }
      json({ ok: true, nombre_disco: d.nombre, tipo_archivo: d.mime,
             url: await urlDeSubida(bucket, d.nombre) });
      return;
    }

    if (action === 'ver_archivo' && (endpoint === 'planos' || endpoint === 'deudas')) {
      const fn = endpoint === 'planos' ? 'api_planos_disco'
                                       : 'api_deudas_comprobante_disco';
      const r = await rpc<{ nombre_disco?: string; __error?: string; __status?: number }>(
        fn, { p_id: uno(req.query.id) || null });
      if (r.__error) {
        fail(r.__error, r.__status ?? 400);
        return;
      }
      const bucket = endpoint === 'planos' ? 'planos' : 'comprobantes';
      const url = await urlDeLectura(bucket, r.nombre_disco!);
      if (!url) {
        fail('El archivo no está disponible', 404);
        return;
      }
      json({ ok: true, url });
      return;
    }

    const def = RUTAS[`${endpoint}.${action}`];
    if (!def) {
      fail('Acción no válida', 400);
      return;
    }

    if (def.admin && usuario.rol !== 'admin') {
      fail('Solo el administrador puede realizar esta acción', 403);
      return;
    }
    if (def.post && req.method !== 'POST') {
      fail('Acción no válida', 400);
      return;
    }

    const params: Record<string, unknown> = {};
    if (def.cuerpo) params.p_datos = leerBody(req);
    for (const nombre of def.params ?? []) {
      params[`p_${nombre}`] = uno(req.query[nombre]) || null;
    }
    if (def.usuario) params.p_usuario_id = usuario.id;
    if (def.rolAdmin) params.p_es_admin = usuario.rol === 'admin';

    const r = await rpc<unknown>(def.fn, params);

    // Borrar un plano borra tambien su archivo. La funcion devuelve el nombre
    // en disco justamente para esto: si no, el objeto quedaria en Storage
    // ocupando espacio sin ninguna fila que lo referencie.
    if (def.fn === 'api_planos_delete' && r && typeof r === 'object') {
      const disco = (r as { nombre_disco?: string }).nombre_disco;
      if (disco) await borrarObjeto('planos', disco);
    }

    // Convencion de error: la funcion devuelve {"__error","__status"} para
    // señalar un fallo con su codigo HTTP (el PHP respondia 400/404/409 segun
    // el caso). Cualquier otra cosa es la respuesta real y pasa tal cual.
    if (r && typeof r === 'object' && !Array.isArray(r) && '__error' in r) {
      const e = r as { __error: string; __status?: number };
      fail(e.__error, e.__status ?? 400);
      return;
    }

    json(r);
  } catch (e) {
    if (e instanceof ErrorRpc) {
      fail(e.message, e.status);
      return;
    }
    // Red de seguridad: sin esto Vercel devolveria un HTML de error y el
    // r.json() del frontend fallaria con un mensaje incomprensible.
    console.error('[GESPRO] fallo no controlado', { endpoint, action }, e);
    fail('Error interno del servidor', 500);
  }
}
