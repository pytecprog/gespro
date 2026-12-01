-- 0014 — Al aprobar un presupuesto, traspasar el COSTO REAL a la lista de compras.
--
-- EL PROBLEMA
--
-- api_presupuestos_aprobar traspasaba las lineas del presupuesto a
-- compras_proyecto leyendo presupuesto_items.precio_unit:
--
--     precio_unit_ppto <- COALESCE(i.precio_unit, 0)
--     subtotal_ppto    <- COALESCE(NULLIF(i.subtotal, 0),
--                                  round(cantidad * precio_unit, 2))
--
-- Pero precio_unit esta en 0 en TODAS las filas reales de la base, y el
-- costo del insumo vive en precio_compra (secciones 7 y 9.14 de la
-- especificacion). subtotal se deriva de precio_unit, asi que tambien es 0.
--
-- Consecuencia: cada presupuesto aprobado creaba una lista de compras con
-- todos los precios en cero, y eso deja sin sentido:
--   - los KPIs de compras de la seccion 9.5 (total_presupuestado,
--     variacion_pct, variacion_vs_referencia_pct),
--   - el KPI 17 "Desviacion de presupuesto" de la seccion 11.
--
-- Comprobado en el proyecto 17 (SILLAS COMEDOR), que llego por este camino
-- desde el presupuesto 12: sus 8 filas tienen cantidad pero subtotal_ppto = 0.
--
-- EL ARREGLO
--
-- Leer primero el costo real y dejar precio_unit solo como ultimo recurso,
-- por si alguna fila futura si lo usara:
--
--     precio_unit_ppto <- primer valor no nulo y no cero de
--                         (precio_compra, precio_unit, 0)
--     subtotal_ppto    <- primer valor no nulo y no cero de
--                         (costo_total, subtotal, cantidad * precio elegido)
--
-- costo_total ya viene calculado por guardar_ppto_items como
-- round(cantidad * precio_compra, 2), asi que preferirlo evita recalcular.
--
-- ALCANCE: esto corrige los traspasos FUTUROS. Las listas de compras ya
-- creadas siguen con sus ceros; repararlas es un UPDATE aparte y una
-- decision del usuario, porque pisaria datos existentes.
--
-- El resto de la funcion queda exactamente igual: mismo orden de
-- operaciones sobre las seis tablas, misma transaccion.

CREATE OR REPLACE FUNCTION public.api_presupuestos_aprobar(p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ps    integer := a_entero(p_datos->>'presupuesto_id');
  v_p     presupuestos;
  v_valor numeric;
  v_neto  numeric;
  v_proy  integer;
BEGIN
  IF v_ps = 0 THEN
    RETURN jsonb_build_object('__error', 'presupuesto_id requerido', '__status', 400);
  END IF;

  SELECT * INTO v_p FROM presupuestos WHERE id = v_ps AND deleted_at IS NULL;
  IF v_p.id IS NULL THEN
    RETURN jsonb_build_object('__error', 'Presupuesto no encontrado', '__status', 404);
  END IF;

  v_valor := COALESCE(NULLIF(v_p.total_venta, 0), NULLIF(v_p.total, 0), 0);

  INSERT INTO proyectos (cliente_id, nombre, tipo, estado, avance, prioridad,
                         fecha_solicitud, valor_total)
  VALUES (v_p.cliente_id, COALESCE(NULLIF(v_p.titulo, ''), 'Proyecto'),
          'OTROS NO RELACIONADOS', 'Planificación', 0, 'Normal',
          hoy_santiago(), v_valor)
  RETURNING id INTO v_proy;

  v_neto := round(v_valor / 1.19, 2);
  INSERT INTO valor_proyecto (proyecto_id, valor_base, valor_neto, iva,
                              valor_total, fecha_contrato)
  VALUES (v_proy, v_valor, v_neto, round(v_valor - v_neto, 2), v_valor,
          hoy_santiago());

  UPDATE presupuestos SET proyecto_id = v_proy, estado = 'Aprobado', bloqueado = 1
   WHERE id = v_ps;

  -- UNICO CAMBIO DE ESTA MIGRACION: se lee precio_compra / costo_total,
  -- que es donde esta el costo real, en vez de precio_unit / subtotal, que
  -- estan en 0 en todas las filas reales.
  INSERT INTO compras_proyecto (proyecto_id, presupuesto_item_id, descripcion,
                                cantidad_ppto, precio_unit_ppto, subtotal_ppto,
                                estado)
  SELECT v_proy, i.id, i.descripcion,
         COALESCE(i.cantidad, 1),
         COALESCE(NULLIF(i.precio_compra, 0), NULLIF(i.precio_unit, 0), 0),
         COALESCE(NULLIF(i.costo_total, 0),
                  NULLIF(i.subtotal, 0),
                  round(COALESCE(i.cantidad, 1)
                        * COALESCE(NULLIF(i.precio_compra, 0),
                                   NULLIF(i.precio_unit, 0), 0), 2)),
         'Pendiente'
    FROM presupuesto_items i
   WHERE i.presupuesto_id = v_ps
   ORDER BY i.orden ASC;

  UPDATE optimizaciones SET proyecto_id = v_proy
   WHERE presupuesto_id = v_ps AND COALESCE(proyecto_id, 0) = 0;

  INSERT INTO fechas_hitos (proyecto_id, tipo_hito, descripcion, fecha_plan, estado)
  VALUES (v_proy, 'Planificación', 'Proyecto creado desde presupuesto',
          hoy_santiago(), 'Pendiente');

  RETURN jsonb_build_object('ok', true, 'proyecto_id', v_proy);
END;
$function$;

-- Invariante de la seccion 6: Postgres concede EXECUTE a PUBLIC al crear una
-- funcion. Sin este revoke, queda expuesta a cualquier rol.
REVOKE ALL ON FUNCTION public.api_presupuestos_aprobar(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.api_presupuestos_aprobar(jsonb) TO service_role;
