/**
 * Tipos del dominio, segun la seccion 7 de ESPECIFICACION.md.
 *
 * Incluyen los campos derivados por JOIN (cliente_nombre, encargado_nombre,
 * proyecto_nombre, responsable_nombre, num_items): los endpoints de lista
 * los agregan con LEFT JOIN y el cliente los espera. Si faltan, la interfaz
 * muestra ids (seccion 7.B).
 *
 * Los montos son numeric(14,0) en la base —pesos chilenos sin decimales— y
 * PostgREST los serializa como numero. Los flags son 0/1, no boolean.
 */

export type Flag = 0 | 1;
export type SiNo = 'Sí' | 'No';
export type Rol = 'admin' | 'operador';

export type EstadoProyecto =
  | 'Planificación' | 'En ejecución' | 'Pausado' | 'Finalizado' | 'Cancelado';

export type EstadoTarea = 'Pendiente' | 'En curso' | 'Completada';
export type PrioridadTarea = 'Normal' | 'Alta' | 'Urgente';
export type EstadoAbono = 'Pendiente' | 'Pagado' | 'Parcial' | 'Atrasado' | 'Anulado';
export type EstadoPresupuesto = 'Borrador' | 'Enviado' | 'Aprobado' | 'Rechazado';
export type EstadoCompra = 'Pendiente' | 'Comprado parcial' | 'Comprado';
export type NaturalezaDeuda = 'Variable' | 'Fijo' | 'Amortizable' | 'Proveedor';
export type TipoAjuste = 'porcentaje' | 'monto';

export type Usuario = {
  id: number;
  rut: string;
  nombre: string;
  rol: Rol;
};

export type Cliente = {
  id: number;
  rut: string | null;
  nombre: string;
  tipo: 'Empresa' | 'PYME' | 'Persona' | 'Público' | null;
  contacto: string | null;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  ciudad: string | null;
  region: string | null;
  estado: 'Activo' | 'Inactivo' | 'Potencial' | null;
  notas: string | null;
  deleted_at: string | null;
};

export type Trabajador = {
  id: number;
  rut: string;
  nombre: string;
  cargo: string | null;
  telefono: string | null;
  email: string | null;
  estado: 'Activo' | 'Inactivo' | null;
  fecha_inicio: string | null;
  afp: string | null;
  salud: string | null;
  seguro_cesantia: SiNo | null;
  sueldo_base: number | null;
  comisiones: number | null;
};

export type Proyecto = {
  id: number;
  cliente_id: number;
  fecha_solicitud: string | null;
  encargado_id: number | null;
  nombre: string;
  descripcion: string | null;
  tipo: string | null;
  estado: EstadoProyecto;
  /** Calculado por la propagacion de tareas (9.4). Nunca se escribe a mano. */
  avance: number;
  prioridad: 'Alta' | 'Normal' | 'Baja' | null;
  fecha_inicio: string | null;
  fecha_termino: string | null;
  fecha_cierre: string | null;
  factura: SiNo | null;
  num_factura: string | null;
  observaciones: string | null;
  /** Valor BRUTO, antes de descuento: sincronizar_valor no lo aplica (9.10). */
  valor_total: number | null;
  descuento_tipo: TipoAjuste | null;
  descuento_valor: number | null;
  deleted_at: string | null;
  /* --- Derivados por LEFT JOIN --- */
  cliente_nombre?: string | null;
  encargado_nombre?: string | null;
};

export type ValorProyecto = {
  id: number;
  proyecto_id: number;
  valor_base: number | null;
  valor_neto: number | null;
  iva: number | null;
  valor_total: number | null;
  moneda: string | null;
  tipo_contrato: string | null;
  num_contrato: string | null;
  fecha_contrato: string | null;
  garantia: string | null;
  pct_retencion: number | null;
  monto_retencion: number | null;
  estado_contrato: string | null;
  modificaciones: string | null;
};

export type Tarea = {
  id: number;
  proyecto_id: number;
  /** NULL = primer nivel. El arbol tiene exactamente dos niveles (9.4). */
  tarea_padre_id: number | null;
  descripcion: string;
  responsable_id: number | null;
  fecha_limite: string | null;
  fecha_inicio: string | null;
  duracion_dias: number | null;
  prioridad: PrioridadTarea | null;
  estado: EstadoTarea;
  avance: number;
  orden: number | null;
  deleted_at: string | null;
  responsable_nombre?: string | null;
};

export type Costo = {
  id: number;
  proyecto_id: number;
  cuenta_id: number | null;
  categoria: string | null;
  subcategoria: string | null;
  descripcion: string | null;
  proveedor: string | null;
  rut_proveedor: string | null;
  factura: SiNo | null;
  num_factura: string | null;
  fecha: string | null;
  monto_neto: number | null;
  iva: number | null;
  monto_total: number | null;
  pagado: SiNo | null;
  fecha_pago: string | null;
  comprobante: string | null;
  deleted_at: string | null;
  proyecto_nombre?: string | null;
};

export type Abono = {
  id: number;
  proyecto_id: number;
  cuenta_id: number | null;
  num_cuota: number | null;
  tipo: string | null;
  concepto: string | null;
  fecha_venc: string | null;
  fecha_recep: string | null;
  monto_esperado: number | null;
  monto_recibido: number | null;
  /** Siempre 0: el modelo de cobro esta colapsado (9.13). */
  diferencia: number | null;
  forma_pago: string | null;
  num_documento: string | null;
  estado: EstadoAbono | null;
  observaciones: string | null;
  deleted_at: string | null;
  proyecto_nombre?: string | null;
};

export type Adicional = {
  id: number;
  proyecto_id: number;
  descripcion: string;
  valor_total: number | null;
  valor_neto: number | null;
  iva: number | null;
  fecha: string | null;
  deleted_at: string | null;
  proyecto_nombre?: string | null;
};

export type Hito = {
  id: number;
  proyecto_id: number;
  tipo_hito: string | null;
  descripcion: string | null;
  fecha_plan: string | null;
  fecha_real: string | null;
  /** Nunca calculado hoy (9.16). */
  dias_diferencia: number | null;
  estado: 'Pendiente' | 'Completado' | 'Atrasado' | null;
  responsable: string | null;
  impacto: 'Alto' | 'Medio' | 'Bajo' | null;
  observaciones: string | null;
  deleted_at: string | null;
};

export type Compra = {
  id: number;
  proyecto_id: number;
  cuenta_id: number | null;
  presupuesto_item_id: number | null;
  descripcion: string;
  cantidad_ppto: number | null;
  precio_unit_ppto: number | null;
  subtotal_ppto: number | null;
  cantidad_real: number | null;
  precio_unit_real: number | null;
  subtotal_real: number | null;
  estado: EstadoCompra | null;
  proveedor: string | null;
  fecha_compra: string | null;
  notas: string | null;
  /** 1 = traido de un presupuesto solo como comparacion; no es compra propia. */
  es_referencia: Flag | null;
  presupuesto_id: number | null;
  deleted_at: string | null;
};

/** Lo que devuelve compras.kpis (9.5). */
export type KpisCompras = {
  total_items: number;
  total_presupuestado: number;
  total_gastado: number;
  total_por_gastar: number;
  ppto_items_comprados: number;
  variacion_pct: number;
  total_referencia: number;
  /** NULL, no 0, cuando no hay presupuesto de referencia (9.5). */
  variacion_vs_referencia_pct: number | null;
  /** Cuantos presupuestos distintos se incorporaron como referencia. */
  presupuestos_incorporados: number;
};

export type Presupuesto = {
  id: number;
  cliente_id: number | null;
  proyecto_id: number | null;
  cuenta_id: number | null;
  titulo: string;
  fecha: string | null;
  fecha_validez: string | null;
  estado: EstadoPresupuesto;
  /** 1 = aprobado: solo un admin lo edita (9.7). */
  bloqueado: Flag | null;
  total: number | null;
  notas: string | null;
  utilidad_tipo: TipoAjuste | null;
  utilidad_valor: number | null;
  descuento_tipo: TipoAjuste | null;
  descuento_valor: number | null;
  total_costo: number | null;
  /** Manda sobre total: es el precio al cliente ya con utilidad y descuento. */
  total_venta: number | null;
  detalle_cliente: string | null;
  imagen_url: string | null;
  deleted_at: string | null;
  cliente_nombre?: string | null;
};

export type Deuda = {
  id: number;
  /** Determina toda la aritmetica del saldo (9.6). */
  naturaleza: NaturalezaDeuda;
  acreedor: string;
  descripcion: string | null;
  valor_cuota: number | null;
  cuotas_total: number | null;
  cuotas_pagadas: number | null;
  monto_base: number | null;
  saldo_proveedor: number | null;
  /** Acotado a 1-28 para que el dia exista en febrero. */
  dia_vencimiento: number | null;
  periodicidad: 'Semanal' | 'Quincenal' | 'Mensual' | 'Semestral' | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  estado: 'Activo' | 'Pausado' | 'Liquidado' | null;
  deleted_at: string | null;
  /* --- Derivados en deudas.list --- */
  total_deuda?: number;
  total_pagado?: number;
  saldo_pendiente?: number;
  proxima_cuota?: CuotaDeuda | null;
};

export type CuotaDeuda = {
  id: number;
  deuda_id: number;
  numero: number;
  cuotas_total: number | null;
  monto: number | null;
  fecha_venc: string;
  estado: 'Pendiente' | 'Pagado';
  fecha_pago: string | null;
  notas_pago: string | null;
};

export type Material = {
  id: number;
  nombre: string;
  /** Milimetros. El catalogo solo guarda medidas, sin precio (seccion 7). */
  largo: number;
  ancho: number;
  descripcion: string | null;
  activo: Flag | null;
};

export type Cuenta = {
  id: number;
  codigo: string;
  nombre: string;
  clase: string;
  grupo: string;
  clasif_kpi: 'operativo' | 'financiero' | 'depreciacion' | 'impuesto' | 'na' | null;
  liquidez: 'corriente' | 'no_corriente' | 'na' | null;
  activo: Flag | null;
};

export type Referencia = {
  id: number;
  titulo: string;
  url: string;
  tipo: 'Link' | 'Proveedor' | 'Tutorial' | 'Ejemplo' | 'Otros' | null;
  familia: 'Overland' | 'Camper' | 'Muebles' | 'Proyectos Especiales' | 'Otros' | null;
  tags: string | null;
  notas: string | null;
  resumen_ia: string | null;
  creado_por: number | null;
  updated_at: string | null;
  deleted_at: string | null;
};

export type Plano = {
  id: number;
  proyecto_id: number;
  nombre_orig: string;
  nombre_disco: string;
  tipo_archivo: string | null;
  tamano_kb: number | null;
  subido_por: number | null;
};

/**
 * Indicadores del dia desde mindicador.cl (seccion 16).
 *
 * La forma la fija lib/externo.ts: cuatro claves fijas, cada una con el
 * valor y el anterior (que es lo que permite mostrar la variacion), o un
 * objeto VACIO cuando mindicador.cl no respondio. El objeto vacio no es un
 * error: el servicio se consulta con timeout de 10 s y un fallo suyo no
 * debe bloquear el dashboard.
 *
 * Ojo: no hay dolar. La seccion 8.1 menciona "UF, dolar y UTM", pero lo que
 * la API pide de verdad es uf, utm, uta y sueldo_minimo.
 */
export type Indicador = { valor: number; valor_ant: number | null };

export type Indicadores = Partial<Record<ClaveIndicador, Indicador | Record<string, never>>>;

export const CLAVES_INDICADOR = ['uf', 'utm', 'uta', 'sueldo_minimo'] as const;
export type ClaveIndicador = (typeof CLAVES_INDICADOR)[number];

/** true cuando mindicador.cl no entrego ese indicador. */
export function sinValor(i: Indicador | Record<string, never> | undefined): boolean {
  return !i || typeof (i as Indicador).valor !== 'number';
}

/**
 * Lo que devuelve proyectos.get: el proyecto con sus hijos anidados en UNA
 * consulta. Es lo que permite que el detalle cargue con una sola llamada en
 * vez de las cinco que haria pidiendo cada lista por separado.
 *
 * Ojo: NO incluye adicionales. Esos van por adicionales.list, y por eso esa
 * pestaña carga por demanda.
 */
export type ProyectoDetalle = Proyecto & {
  costos: Costo[];
  abonos: Abono[];
  hitos: Hito[];
  planos: Plano[];
};

/** Linea de presupuesto (presupuesto_items). */
export type PresupuestoItem = {
  id: number;
  presupuesto_id: number;
  presupuesto_producto_id: number | null;
  modificado: Flag | null;
  cuenta_id: number | null;
  descripcion: string | null;
  cantidad: number | null;
  /** Snapshot de la cantidad unitaria de la plantilla de origen. */
  cantidad_unitaria: number | null;
  /** Esta en 0 en TODAS las filas reales. El costo vive en precio_compra. */
  precio_unit: number | null;
  precio_compra: number | null;
  costo_total: number | null;
  subtotal: number | null;
  orden: number | null;
};

/**
 * Bloque de Producto Estandar dentro de un presupuesto.
 *
 * nombre_producto es un SNAPSHOT: editar la plantilla no altera los
 * presupuestos ya emitidos (seccion 7).
 */
export type PresupuestoProducto = {
  id: number;
  presupuesto_id: number;
  plantilla_id: number | null;
  nombre_producto: string;
  cantidad: number | null;
  /** Recalculado por el servidor desde las lineas guardadas, no desde el cliente. */
  subtotal: number | null;
  orden: number | null;
};

/** Lo que devuelve presupuestos.get: cabecera mas lineas y bloques. */
export type PresupuestoDetalle = Presupuesto & {
  items: PresupuestoItem[];
  productos: PresupuestoProducto[];
};

/** Catalogo de Productos Estandar. */
export type Plantilla = {
  id: number;
  nombre: string;
  marca: string | null;
  modelo: string | null;
  generacion: string | null;
  categoria: string | null;
  activo: Flag | null;
  num_items?: number;
};

/** BOM de un producto estandar. */
export type PlantillaItem = {
  id: number;
  plantilla_id: number;
  descripcion: string;
  cantidad_unitaria: number | null;
  unidad: string | null;
  valor_unitario: number | null;
  cuenta_id: number | null;
  orden: number | null;
};

export type PlantillaDetalle = Plantilla & { items: PlantillaItem[] };

/** Campo de la ficha tecnica: par campo/valor libre. */
export type FichaCampo = {
  id: number;
  familia_id: number;
  proyecto_id: number;
  campo: string;
  valor: string | null;
  orden: number | null;
};

/**
 * Familia de la ficha tecnica con sus campos anidados.
 *
 * ficha_tecnica.get devuelve el arbol completo en UNA consulta. La version
 * PHP hacia una consulta por familia (N+1), y evitarlo es criterio de
 * aceptacion de la seccion 18.
 */
export type FichaFamilia = {
  id: number;
  proyecto_id: number;
  nombre: string;
  orden: number | null;
  campos: FichaCampo[];
};
