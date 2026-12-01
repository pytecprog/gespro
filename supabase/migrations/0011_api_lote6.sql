-- Lote 6: presupuestos.
--
-- El endpoint mas grande del sistema (454 lineas de PHP). La mayor parte era
-- ruido: cada INSERT y UPDATE estaba duplicado tras un SHOW COLUMNS para
-- decidir si la columna cuenta_id existia, y _guardarItems armaba el SQL
-- columna a columna con cuatro comprobaciones mas. En el esquema nuevo todas
-- esas columnas existen, asi que queda una sola version de cada sentencia.
--
-- Lo que si es logica de verdad y se conserva entera:
--  - el presupuesto se guarda con sus bloques de producto y sus lineas en una
--    sola operacion atomica, mapeando la referencia temporal del editor
--    (bloque_ref) al id real del bloque;
--  - el subtotal de cada bloque se recalcula desde las lineas efectivamente
--    guardadas, no desde lo que mande el cliente;
--  - aprobar un presupuesto crea el proyecto, su valor, su primer hito, le
--    traspasa los items como lista de compras y las optimizaciones de corte,
--    y bloquea el presupuesto.

-- Inserta los bloques de producto y devuelve el mapa
-- {referencia_del_editor: id_real}. Los bloques van primero porque las
-- lineas necesitan ese id.
CREATE OR REPLACE FUNCTION guardar_ppto_productos(p_ps_id integer, p_productos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_map    jsonb := '{}'::jsonb;
  v_p      jsonb;
  v_nombre text;
  v_i      integer := 0;
  v_id     integer;
  v_ref    text;
BEGIN
  IF jsonb_typeof(p_productos) <> 'array' THEN RETURN v_map; END IF;

  FOR v_p IN SELECT * FROM jsonb_array_elements(p_productos) LOOP
    v_nombre := trim(COALESCE(v_p->>'nombre_producto', ''));
    IF v_nombre <> '' THEN
      INSERT INTO pyg_presupuesto_productos (presupuesto_id, plantilla_id,
                                             nombre_producto, cantidad,
                                             subtotal, orden)
      VALUES (p_ps_id, NULLIF(a_entero(v_p->>'plantilla_id'), 0), v_nombre,
              a_decimal(v_p->>'cantidad', 1), 0,
              a_entero(v_p->>'orden', v_i))
      RETURNING id INTO v_id;

      -- El editor identifica cada bloque con 'ref'; si no viene, con su
      -- posicion en el array.
      v_ref  := COALESCE(NULLIF(v_p->>'ref', ''), v_i::text);
      v_map  := v_map || jsonb_build_object(v_ref, v_id);
    END IF;
    -- El indice avanza siempre, tambien con un bloque descartado, para que
    -- las referencias por posicion sigan cuadrando.
    v_i := v_i + 1;
  END LOOP;

  RETURN v_map;
END;
$fn$;

CREATE OR REPLACE FUNCTION guardar_ppto_items(p_ps_id integer, p_items jsonb,
                                              p_map jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_it      jsonb;
  v_i       integer := 0;
  v_cant    numeric;
  v_punit   numeric;
  v_pcompra numeric;
  v_ref     text;
  v_cu      text;
BEGIN
  IF jsonb_typeof(p_items) <> 'array' THEN RETURN; END IF;

  FOR v_it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_cant    := a_decimal(v_it->>'cantidad', 1);
    v_punit   := a_decimal(v_it->>'precio_unit');
    v_pcompra := a_decimal(v_it->>'precio_compra');
    v_ref     := NULLIF(v_it->>'bloque_ref', '');
    v_cu      := v_it->>'cantidad_unitaria';

    INSERT INTO presupuesto_items (presupuesto_id, descripcion, cantidad,
                                   precio_unit, subtotal, orden, precio_compra,
                                   costo_total, cuenta_id,
                                   presupuesto_producto_id, modificado,
                                   cantidad_unitaria)
    VALUES (p_ps_id, trim(COALESCE(v_it->>'descripcion', '')),
            v_cant, v_punit, round(v_cant * v_punit, 2),
            a_entero(v_it->>'orden', v_i),
            v_pcompra, round(v_cant * v_pcompra, 2),
            NULLIF(a_entero(v_it->>'cuenta_id'), 0),
            -- La linea cuelga de un bloque solo si su bloque_ref esta en el
            -- mapa; si no, es una linea suelta del presupuesto.
            CASE WHEN v_ref IS NOT NULL AND p_map ? v_ref
                 THEN (p_map->>v_ref)::integer END,
            CASE WHEN COALESCE(v_it->>'modificado', '') IN ('', '0', 'false')
                 THEN 0 ELSE 1 END,
            CASE WHEN v_cu IS NULL OR v_cu = '' THEN NULL
                 ELSE a_decimal(v_cu) END);
    v_i := v_i + 1;
  END LOOP;
END;
$fn$;

-- Bloques + lineas, y el subtotal de cada bloque recalculado desde lo
-- guardado. En Postgres toda la funcion es una transaccion, asi que el
-- beginTransaction/rollBack del PHP sobra.
CREATE OR REPLACE FUNCTION guardar_ppto_detalle(p_ps_id integer, p_datos jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_map jsonb;
  v_id  integer;
BEGIN
  v_map := guardar_ppto_productos(p_ps_id, COALESCE(p_datos->'productos', '[]'::jsonb));
  PERFORM guardar_ppto_items(p_ps_id, COALESCE(p_datos->'items', '[]'::jsonb), v_map);

  FOR v_id IN SELECT (e.value #>> '{}')::integer FROM jsonb_each(v_map) e LOOP
    UPDATE pyg_presupuesto_productos SET subtotal = (
      SELECT COALESCE(sum(costo_total), 0) FROM presupuesto_items
       WHERE presupuesto_producto_id = v_id)
     WHERE id = v_id;
  END LOOP;
END;
$fn$;

CREATE OR REPLACE FUNCTION api_presupuestos_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.id DESC), '[]'::jsonb)
  FROM (
    SELECT p.*, c.nombre AS cliente_nombre
    FROM presupuestos p
    LEFT JOIN clientes c ON c.id = p.cliente_id
    WHERE p.deleted_at IS NULL
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_presupuestos_trash()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.deleted_at DESC), '[]'::jsonb)
  FROM (
    SELECT p.*, c.nombre AS cliente_nombre
    FROM presupuestos p
    LEFT JOIN clientes c ON c.id = p.cliente_id
    WHERE p.deleted_at IS NOT NULL
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_presupuestos_get(p_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id integer := a_entero(p_id);
  v_ps jsonb;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;

  SELECT to_jsonb(f) INTO v_ps FROM (
    SELECT p.*, c.nombre AS cliente_nombre
    FROM presupuestos p
    LEFT JOIN clientes c ON c.id = p.cliente_id
    WHERE p.id = v_id AND p.deleted_at IS NULL) f;

  IF v_ps IS NULL THEN
    RETURN jsonb_build_object('__error', 'No encontrado', '__status', 404);
  END IF;

  RETURN v_ps || jsonb_build_object(
    'items', COALESCE((
      SELECT jsonb_agg(i ORDER BY i.orden ASC)
      FROM (SELECT * FROM presupuesto_items WHERE presupuesto_id = v_id) i
    ), '[]'::jsonb),
    'productos', COALESCE((
      SELECT jsonb_agg(p ORDER BY p.orden ASC, p.id ASC)
      FROM (SELECT * FROM pyg_presupuesto_productos
             WHERE presupuesto_id = v_id) p
    ), '[]'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION api_presupuestos_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer;
BEGIN
  INSERT INTO presupuestos (cliente_id, proyecto_id, cuenta_id, titulo, fecha,
                            fecha_validez, estado, total, total_costo,
                            total_venta, utilidad_tipo, utilidad_valor,
                            descuento_tipo, descuento_valor, detalle_cliente,
                            notas, imagen_url, bloqueado)
  VALUES (NULLIF(a_entero(p_datos->>'cliente_id'), 0),
          NULLIF(a_entero(p_datos->>'proyecto_id'), 0),
          NULLIF(a_entero(p_datos->>'cuenta_id'), 0),
          trim(COALESCE(p_datos->>'titulo', '')),
          COALESCE(a_fecha(p_datos->>'fecha'), hoy_santiago()),
          a_fecha(p_datos->>'fecha_validez'),
          uno_de(p_datos->>'estado',
                 ARRAY['Borrador','Enviado','Aprobado','Rechazado'], 'Borrador'),
          a_decimal(p_datos->>'total'),
          a_decimal(p_datos->>'total_costo'),
          a_decimal(p_datos->>'total_venta'),
          -- NULL y no '': la columna tiene un CHECK que solo admite
          -- 'porcentaje' o 'monto'.
          uno_de(p_datos->>'utilidad_tipo', ARRAY['porcentaje','monto'], NULL),
          a_decimal(p_datos->>'utilidad_valor'),
          uno_de(p_datos->>'descuento_tipo', ARRAY['porcentaje','monto'], NULL),
          a_decimal(p_datos->>'descuento_valor'),
          NULLIF(trim(COALESCE(p_datos->>'detalle_cliente', '')), ''),
          NULLIF(trim(COALESCE(p_datos->>'notas', '')), ''),
          NULLIF(trim(COALESCE(p_datos->>'imagen_url', '')), ''), 0)
  RETURNING id INTO v_id;

  PERFORM guardar_ppto_detalle(v_id, p_datos);
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

-- Un presupuesto bloqueado (ya aprobado y convertido en proyecto) solo lo
-- edita un admin: sus cifras son la base del valor del proyecto.
CREATE OR REPLACE FUNCTION api_presupuestos_update(p_datos jsonb, p_es_admin boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id    integer := a_entero(p_datos->>'id');
  v_bloq  integer;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;

  SELECT COALESCE(bloqueado, 0) INTO v_bloq FROM presupuestos WHERE id = v_id;
  IF COALESCE(v_bloq, 0) = 1 AND NOT COALESCE(p_es_admin, false) THEN
    RETURN jsonb_build_object(
      '__error', 'Presupuesto bloqueado. Solo admin puede editar.',
      '__status', 403);
  END IF;

  UPDATE presupuestos SET
    cliente_id      = NULLIF(a_entero(p_datos->>'cliente_id'), 0),
    proyecto_id     = NULLIF(a_entero(p_datos->>'proyecto_id'), 0),
    cuenta_id       = NULLIF(a_entero(p_datos->>'cuenta_id'), 0),
    titulo          = trim(COALESCE(p_datos->>'titulo', '')),
    fecha           = COALESCE(a_fecha(p_datos->>'fecha'), hoy_santiago()),
    fecha_validez   = a_fecha(p_datos->>'fecha_validez'),
    estado          = uno_de(p_datos->>'estado',
                        ARRAY['Borrador','Enviado','Aprobado','Rechazado'], 'Borrador'),
    total           = a_decimal(p_datos->>'total'),
    total_costo     = a_decimal(p_datos->>'total_costo'),
    total_venta     = a_decimal(p_datos->>'total_venta'),
    utilidad_tipo   = uno_de(p_datos->>'utilidad_tipo', ARRAY['porcentaje','monto'], NULL),
    utilidad_valor  = a_decimal(p_datos->>'utilidad_valor'),
    descuento_tipo  = uno_de(p_datos->>'descuento_tipo', ARRAY['porcentaje','monto'], NULL),
    descuento_valor = a_decimal(p_datos->>'descuento_valor'),
    detalle_cliente = NULLIF(trim(COALESCE(p_datos->>'detalle_cliente', '')), ''),
    notas           = NULLIF(trim(COALESCE(p_datos->>'notas', '')), ''),
    imagen_url      = NULLIF(trim(COALESCE(p_datos->>'imagen_url', '')), '')
  WHERE id = v_id AND deleted_at IS NULL;

  IF p_datos ? 'bloqueado' THEN
    UPDATE presupuestos SET bloqueado = CASE
      WHEN a_entero(p_datos->>'bloqueado') = 1 THEN 1 ELSE 0 END
     WHERE id = v_id;
  END IF;

  -- El detalle se reemplaza solo si viene algo. Un update de la cabecera sin
  -- items no debe vaciar el presupuesto.
  IF jsonb_array_length(COALESCE(p_datos->'items', '[]'::jsonb)) > 0
     OR jsonb_array_length(COALESCE(p_datos->'productos', '[]'::jsonb)) > 0 THEN
    DELETE FROM presupuesto_items WHERE presupuesto_id = v_id;
    DELETE FROM pyg_presupuesto_productos WHERE presupuesto_id = v_id;
    PERFORM guardar_ppto_detalle(v_id, p_datos);
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_presupuestos_cambiar_estado(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id  integer := a_entero(p_datos->>'id');
  v_est text := trim(COALESCE(p_datos->>'estado', ''));
BEGIN
  IF v_id = 0 OR v_est NOT IN ('Borrador','Enviado','Aprobado','Rechazado') THEN
    RETURN jsonb_build_object('__error', 'Datos inválidos', '__status', 400);
  END IF;
  UPDATE presupuestos SET estado = v_est WHERE id = v_id AND deleted_at IS NULL;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_presupuestos_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;
  UPDATE presupuestos SET deleted_at = now() WHERE id = v_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_presupuestos_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE presupuestos SET deleted_at = NULL
     WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_presupuestos_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;
  -- presupuesto_items cae por ON DELETE CASCADE; los bloques no tienen FK
  -- declarada, asi que se borran a mano.
  DELETE FROM pyg_presupuesto_productos WHERE presupuesto_id = v_id;
  DELETE FROM presupuestos WHERE id = v_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

/*
 * Aprobar: convierte el presupuesto en proyecto.
 *
 * Es la operacion mas encadenada del sistema y toca seis tablas. Al ser una
 * sola funcion, o pasa todo o no pasa nada: el PHP envolvia los traspasos de
 * compras y optimizaciones en try/catch que se tragaban el error, asi que un
 * fallo ahi dejaba el proyecto creado pero sin lista de compras.
 */
CREATE OR REPLACE FUNCTION api_presupuestos_aprobar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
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

  -- total_venta manda sobre total: es el precio al cliente con utilidad y
  -- descuento ya aplicados.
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

  -- Los items pasan a ser la lista de compras del proyecto.
  INSERT INTO compras_proyecto (proyecto_id, presupuesto_item_id, descripcion,
                                cantidad_ppto, precio_unit_ppto, subtotal_ppto,
                                estado)
  SELECT v_proy, i.id, i.descripcion,
         COALESCE(i.cantidad, 1), COALESCE(i.precio_unit, 0),
         COALESCE(NULLIF(i.subtotal, 0),
                  round(COALESCE(i.cantidad, 1) * COALESCE(i.precio_unit, 0), 2)),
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
$fn$;

DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;
