-- Lote 3: abonos, costos, cuentas y materiales.
--
-- Los tres primeros giran en torno al plan de cuentas (pyg_cuentas): cada
-- abono y cada costo se imputa a una cuenta para que los informes de P&G
-- puedan agrupar por clase. El PHP original resolvia esa imputacion con un
-- SHOW COLUMNS defensivo ("si existe la columna cuenta_id..."), que aqui se
-- elimina: la columna existe en el esquema y el default esta garantizado.

-- ---------------------------------------------------------------- helpers

-- Cuenta por defecto de un costo segun su categoria. Es solo el punto de
-- partida: queda reclasificable a mano desde la UI.
CREATE OR REPLACE FUNCTION cuenta_id_por_categoria(p_categoria text)
RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT cuenta_id_por_codigo(
    CASE p_categoria
      WHEN 'Materiales'   THEN '5.1.01'
      WHEN 'Mano de Obra' THEN '5.1.02'
      WHEN 'Subcontratos' THEN '5.1.03'
      ELSE '5.1.04'
    END);
$$;

-- 'Si'/'No' validado igual que el in_array() del PHP: cualquier otra cosa cae
-- en 'No' en vez de reventar contra el CHECK.
CREATE OR REPLACE FUNCTION si_no(p_valor text)
RETURNS varchar LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT CASE WHEN p_valor IN ('Sí','No') THEN p_valor ELSE 'No' END::varchar;
$$;

-- Texto a entero tolerante: '' y NULL dan 0, igual que el (int) de PHP.
CREATE OR REPLACE FUNCTION a_entero(p_valor text, p_defecto integer DEFAULT 0)
RETURNS integer LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT CASE
    WHEN p_valor IS NULL OR btrim(p_valor) = '' THEN p_defecto
    WHEN btrim(p_valor) ~ '^-?[0-9]+$'          THEN btrim(p_valor)::integer
    ELSE p_defecto
  END;
$$;

-- Fecha opcional: '' llega desde los formularios y debe guardarse como NULL,
-- no reventar la conversion.
CREATE OR REPLACE FUNCTION a_fecha(p_valor text)
RETURNS date LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT CASE WHEN p_valor IS NULL OR btrim(p_valor) = '' THEN NULL
              ELSE btrim(p_valor)::date END;
$$;

-- ----------------------------------------------------------------- abonos

CREATE OR REPLACE FUNCTION api_abonos_list(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.num_cuota), '[]'::jsonb)
  FROM (
    SELECT a.*, p.nombre AS proyecto_nombre
    FROM abonos a
    LEFT JOIN proyectos p ON a.proyecto_id = p.id
    WHERE a.deleted_at IS NULL
      AND (p_proyecto_id IS NULL OR a.proyecto_id = a_entero(p_proyecto_id))
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_abonos_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_monto  numeric;
  v_fecha  date;
  v_cuenta integer;
  v_id     integer;
BEGIN
  -- El frontend manda el monto con tres nombres distintos segun la pantalla.
  v_monto := a_entero(COALESCE(p_datos->>'monto',
                               p_datos->>'monto_recibido',
                               p_datos->>'monto_esperado'));
  v_fecha := a_fecha(COALESCE(p_datos->>'fecha_pago',
                              p_datos->>'fecha_recep',
                              p_datos->>'fecha_venc'));

  v_cuenta := NULLIF(a_entero(p_datos->>'cuenta_id'), 0);
  IF v_cuenta IS NULL THEN
    v_cuenta := cuenta_id_por_codigo('4.1.01');
  END IF;

  INSERT INTO abonos (proyecto_id, num_cuota, tipo, concepto, fecha_venc,
                      fecha_recep, monto_esperado, monto_recibido, diferencia,
                      forma_pago, num_documento, estado, observaciones, cuenta_id)
  VALUES (a_entero(p_datos->>'proyecto_id'),
          a_entero(p_datos->>'num_cuota', 1),
          trim(COALESCE(p_datos->>'tipo', '')),
          trim(COALESCE(p_datos->>'concepto', '')),
          v_fecha, v_fecha, v_monto, v_monto, 0,
          trim(COALESCE(p_datos->>'forma_pago', '')),
          trim(COALESCE(p_datos->>'num_documento', '')),
          COALESCE(NULLIF(trim(COALESCE(p_datos->>'estado', '')), ''), 'Pagado'),
          trim(COALESCE(p_datos->>'observaciones', '')),
          v_cuenta)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_abonos_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_monto  numeric;
  v_fecha  date;
  v_cuenta integer;
BEGIN
  v_monto := a_entero(COALESCE(p_datos->>'monto',
                               p_datos->>'monto_recibido',
                               p_datos->>'monto_esperado'));
  v_fecha := a_fecha(COALESCE(p_datos->>'fecha_pago',
                              p_datos->>'fecha_recep',
                              p_datos->>'fecha_venc'));

  v_cuenta := NULLIF(a_entero(p_datos->>'cuenta_id'), 0);
  IF v_cuenta IS NULL THEN
    -- Sin cuenta_id en el payload no se pisa una reclasificacion manual previa.
    SELECT cuenta_id INTO v_cuenta FROM abonos WHERE id = v_id;
    v_cuenta := COALESCE(NULLIF(v_cuenta, 0), cuenta_id_por_codigo('4.1.01'));
  END IF;

  UPDATE abonos SET
    num_cuota      = a_entero(p_datos->>'num_cuota', 1),
    tipo           = trim(COALESCE(p_datos->>'tipo', '')),
    concepto       = trim(COALESCE(p_datos->>'concepto', '')),
    fecha_venc     = v_fecha,
    fecha_recep    = v_fecha,
    monto_esperado = v_monto,
    monto_recibido = v_monto,
    diferencia     = 0,
    forma_pago     = trim(COALESCE(p_datos->>'forma_pago', '')),
    num_documento  = trim(COALESCE(p_datos->>'num_documento', '')),
    estado         = COALESCE(NULLIF(trim(COALESCE(p_datos->>'estado', '')), ''), 'Pagado'),
    observaciones  = trim(COALESCE(p_datos->>'observaciones', '')),
    cuenta_id      = v_cuenta
  WHERE id = v_id;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_abonos_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE abonos SET deleted_at = now() WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_abonos_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE abonos SET deleted_at = NULL WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_abonos_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (
    DELETE FROM abonos WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_abonos_trash()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.deleted_at DESC), '[]'::jsonb)
  FROM (
    SELECT a.*, p.nombre AS proyecto_nombre
    FROM abonos a
    LEFT JOIN proyectos p ON a.proyecto_id = p.id
    WHERE a.deleted_at IS NOT NULL
  ) f;
$$;

-- ----------------------------------------------------------------- costos

CREATE OR REPLACE FUNCTION api_costos_list(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.fecha DESC NULLS LAST), '[]'::jsonb)
  FROM (
    SELECT c.*, p.nombre AS proyecto_nombre
    FROM costos c
    LEFT JOIN proyectos p ON c.proyecto_id = p.id
    WHERE c.deleted_at IS NULL
      AND (p_proyecto_id IS NULL OR c.proyecto_id = a_entero(p_proyecto_id))
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_costos_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_cat    text := trim(COALESCE(p_datos->>'categoria', ''));
  v_total  numeric := a_entero(p_datos->>'monto_total');
  v_neto   numeric;
  v_cuenta integer;
  v_id     integer;
BEGIN
  -- Igual que el PHP: si viene el total se deriva el neto; si no, se toma el
  -- neto que manden y el total queda en 0.
  v_neto := CASE WHEN v_total <> 0 THEN round(v_total / 1.19)
                 ELSE a_entero(p_datos->>'monto_neto') END;

  v_cuenta := NULLIF(a_entero(p_datos->>'cuenta_id'), 0);
  IF v_cuenta IS NULL THEN
    v_cuenta := cuenta_id_por_categoria(v_cat);
  END IF;

  INSERT INTO costos (proyecto_id, cuenta_id, categoria, descripcion, proveedor,
                      rut_proveedor, factura, num_factura, fecha, monto_neto,
                      iva, monto_total, pagado, fecha_pago)
  VALUES (a_entero(p_datos->>'proyecto_id'), v_cuenta, v_cat,
          trim(COALESCE(p_datos->>'descripcion', '')),
          trim(COALESCE(p_datos->>'proveedor', '')),
          trim(COALESCE(p_datos->>'rut_proveedor', '')),
          si_no(p_datos->>'factura'),
          trim(COALESCE(p_datos->>'num_factura', '')),
          a_fecha(p_datos->>'fecha'),
          v_neto, v_total - v_neto, v_total,
          si_no(p_datos->>'pagado'),
          a_fecha(p_datos->>'fecha_pago'))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_costos_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_cat    text := trim(COALESCE(p_datos->>'categoria', ''));
  v_total  numeric := a_entero(p_datos->>'monto_total');
  v_neto   numeric;
  v_cuenta integer;
BEGIN
  v_neto := CASE WHEN v_total <> 0 THEN round(v_total / 1.19)
                 ELSE a_entero(p_datos->>'monto_neto') END;

  v_cuenta := NULLIF(a_entero(p_datos->>'cuenta_id'), 0);
  IF v_cuenta IS NULL THEN
    SELECT cuenta_id INTO v_cuenta FROM costos WHERE id = v_id;
    v_cuenta := COALESCE(NULLIF(v_cuenta, 0), cuenta_id_por_categoria(v_cat));
  END IF;

  UPDATE costos SET
    proyecto_id   = a_entero(p_datos->>'proyecto_id'),
    cuenta_id     = v_cuenta,
    categoria     = v_cat,
    descripcion   = trim(COALESCE(p_datos->>'descripcion', '')),
    proveedor     = trim(COALESCE(p_datos->>'proveedor', '')),
    rut_proveedor = trim(COALESCE(p_datos->>'rut_proveedor', '')),
    factura       = si_no(p_datos->>'factura'),
    num_factura   = trim(COALESCE(p_datos->>'num_factura', '')),
    fecha         = a_fecha(p_datos->>'fecha'),
    monto_neto    = v_neto,
    iva           = v_total - v_neto,
    monto_total   = v_total,
    pagado        = si_no(p_datos->>'pagado'),
    fecha_pago    = a_fecha(p_datos->>'fecha_pago')
  WHERE id = v_id;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_costos_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE costos SET deleted_at = now() WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_costos_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE costos SET deleted_at = NULL WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_costos_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (
    DELETE FROM costos WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_costos_trash()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.deleted_at DESC), '[]'::jsonb)
  FROM (
    SELECT c.*, p.nombre AS proyecto_nombre
    FROM costos c
    LEFT JOIN proyectos p ON c.proyecto_id = p.id
    WHERE c.deleted_at IS NOT NULL
  ) f;
$$;

-- ---------------------------------------------------------------- cuentas

-- clase = 0 no filtra (el if($clase) del PHP trata 0 como ausente);
-- activo si distingue ausente (NULL) de 0.
CREATE OR REPLACE FUNCTION api_cuentas_list(p_clase text DEFAULT NULL,
                                            p_activo text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.codigo), '[]'::jsonb)
  FROM (
    SELECT * FROM pyg_cuentas
    WHERE (a_entero(p_clase) = 0 OR clase = a_entero(p_clase))
      AND (p_activo IS NULL OR activo = a_entero(p_activo))
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_cuentas_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_codigo text := trim(COALESCE(p_datos->>'codigo', ''));
  v_nombre text := trim(COALESCE(p_datos->>'nombre', ''));
  v_id     integer;
BEGIN
  IF v_codigo = '' OR v_nombre = '' THEN
    RETURN jsonb_build_object('__error', 'Código y nombre son obligatorios',
                              '__status', 400);
  END IF;

  -- grupo es NOT NULL y el PHP no lo manda: se deriva del codigo, que en este
  -- plan de cuentas tiene la forma C.G.NN (clase.grupo.numero).
  INSERT INTO pyg_cuentas (codigo, nombre, clase, grupo, activo)
  VALUES (v_codigo, v_nombre,
          a_entero(p_datos->>'clase'),
          COALESCE(NULLIF(split_part(v_codigo, '.', 2), ''), '0'),
          a_entero(p_datos->>'activo', 1))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_cuentas_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_nombre text;
  v_toca   boolean := false;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'ID requerido', '__status', 400);
  END IF;

  -- Update parcial: solo los campos presentes en el payload, igual que el PHP.
  IF p_datos ? 'nombre' THEN
    v_nombre := trim(COALESCE(p_datos->>'nombre', ''));
    IF v_nombre = '' THEN
      RETURN jsonb_build_object('__error', 'Nombre requerido', '__status', 400);
    END IF;
    UPDATE pyg_cuentas SET nombre = v_nombre WHERE id = v_id;
    v_toca := true;
  END IF;

  IF p_datos ? 'activo' THEN
    UPDATE pyg_cuentas SET activo = a_entero(p_datos->>'activo') WHERE id = v_id;
    v_toca := true;
  END IF;

  IF NOT v_toca THEN
    RETURN jsonb_build_object('__error', 'Sin cambios', '__status', 400);
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_cuentas_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE pyg_cuentas SET activo = 0 WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_cuentas_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (
    DELETE FROM pyg_cuentas WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

-- ------------------------------------------------------------- materiales

CREATE OR REPLACE FUNCTION api_materiales_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.nombre), '[]'::jsonb)
  FROM (SELECT * FROM materiales WHERE activo = 1) f;
$$;

CREATE OR REPLACE FUNCTION api_materiales_list_all()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.nombre), '[]'::jsonb)
  FROM (SELECT * FROM materiales) f;
$$;

CREATE OR REPLACE FUNCTION api_materiales_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_nombre text := trim(COALESCE(p_datos->>'nombre', ''));
  v_largo  numeric := COALESCE((p_datos->>'largo')::numeric, 0);
  v_ancho  numeric := COALESCE((p_datos->>'ancho')::numeric, 0);
  v_id     integer;
BEGIN
  IF v_nombre = '' OR v_largo <= 0 OR v_ancho <= 0 THEN
    RETURN jsonb_build_object('__error', 'Nombre, largo y ancho son obligatorios',
                              '__status', 400);
  END IF;

  INSERT INTO materiales (nombre, largo, ancho, descripcion)
  VALUES (v_nombre, v_largo, v_ancho, trim(COALESCE(p_datos->>'descripcion', '')))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_materiales_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_nombre text := trim(COALESCE(p_datos->>'nombre', ''));
  v_largo  numeric := COALESCE((p_datos->>'largo')::numeric, 0);
  v_ancho  numeric := COALESCE((p_datos->>'ancho')::numeric, 0);
BEGIN
  IF v_id = 0 OR v_nombre = '' OR v_largo <= 0 OR v_ancho <= 0 THEN
    RETURN jsonb_build_object('__error', 'Datos inválidos', '__status', 400);
  END IF;

  UPDATE materiales SET
    nombre      = v_nombre,
    largo       = v_largo,
    ancho       = v_ancho,
    descripcion = trim(COALESCE(p_datos->>'descripcion', '')),
    activo      = a_entero(p_datos->>'activo', 1)
  WHERE id = v_id;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- delete es logico (activo = 0), igual que el PHP: los materiales se
-- referencian desde las optimizaciones de corte y borrarlos de verdad
-- dejaria planos huerfanos.
CREATE OR REPLACE FUNCTION api_materiales_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE materiales SET activo = 0 WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

-- Postgres concede EXECUTE a PUBLIC al crear una funcion; anon lo hereda.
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
