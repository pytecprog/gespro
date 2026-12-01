-- Lote 7b: informes.
--
-- Diez informes con los mismos cinco filtros opcionales. El PHP los armaba
-- con una funcion que concatenaba el WHERE; aqui cada funcion recibe los
-- cinco parametros y los aplica con el patron "OR el filtro viene vacio".

/*
 * Dias habiles entre dos fechas, con los feriados fijos de Chile.
 *
 * Ojo: cuenta el sabado como habil (el PHP usaba dow <= 6, que solo excluye
 * el domingo). Es deliberado, el taller trabaja los sabados; se conserva.
 * Sin fecha de termino se cuenta hasta hoy, lo que da la duracion corrida de
 * un proyecto abierto.
 */
CREATE OR REPLACE FUNCTION dias_habiles(p_desde date, p_hasta date)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_hasta date;
  v_n     integer;
BEGIN
  IF p_desde IS NULL THEN RETURN 0; END IF;
  v_hasta := COALESCE(p_hasta, hoy_santiago());
  IF v_hasta < p_desde THEN RETURN 0; END IF;

  SELECT count(*)::int INTO v_n
    FROM generate_series(p_desde, v_hasta, interval '1 day') d
   WHERE extract(isodow FROM d) <= 6
     AND to_char(d, 'MM-DD') NOT IN (
       -- Solo los feriados de fecha fija; los moviles no estaban en el PHP.
       '01-01','05-01','05-21','06-29','08-15','09-18','09-19','10-12',
       '10-31','11-01','12-08','12-25');
  RETURN v_n;
END;
$fn$;

-- Fecha de inicio efectiva: el hito 'Inicio' marcado como real si existe,
-- si no la fecha planificada.
CREATE OR REPLACE FUNCTION inf_inicio_real(p_pid integer, p_fecha_inicio date)
RETURNS date LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE((SELECT min(fh.fecha_real) FROM fechas_hitos fh
                    WHERE fh.proyecto_id = p_pid AND fh.tipo_hito = 'Inicio'
                      AND fh.fecha_real IS NOT NULL),
                  p_fecha_inicio);
$$;

-- Fecha de termino efectiva. Un proyecto abierto no tiene: su duracion se
-- mide hasta hoy, no hasta una fecha planificada que aun puede moverse.
CREATE OR REPLACE FUNCTION inf_termino_real(p_estado text, p_cierre date, p_termino date)
RETURNS date LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT CASE WHEN p_estado IN ('Finalizado','Cancelado')
              THEN COALESCE(p_cierre, p_termino) END;
$$;

-- Ingresos, costos, cobrado, por cobrar y margen agrupados por tipo.
CREATE OR REPLACE FUNCTION api_informes_por_tipo(
  p_tipo text DEFAULT NULL, p_encargado_id text DEFAULT NULL,
  p_estado text DEFAULT NULL, p_fecha_desde text DEFAULT NULL,
  p_fecha_hasta text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.ingresos DESC), '[]'::jsonb)
  FROM (
    SELECT p.tipo,
           count(p.id)::int AS cantidad,
           COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0) AS ingresos,
           COALESCE(sum(COALESCE(co.total, 0)), 0) AS costos,
           COALESCE(sum(COALESCE(ab.total, 0)), 0) AS cobrado,
           greatest(0, COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0)
                       - COALESCE(sum(COALESCE(ab.total, 0)), 0)) AS por_cobrar,
           COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0)
             - COALESCE(sum(COALESCE(co.total, 0)), 0) AS margen
    FROM proyectos p
    LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_total) AS total FROM costos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) co
           ON co.proyecto_id = p.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_recibido) AS total FROM abonos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) ab
           ON ab.proyecto_id = p.id
    WHERE p.deleted_at IS NULL
      AND (COALESCE(p_tipo, '') = ''        OR p.tipo = p_tipo)
      AND (COALESCE(p_encargado_id, '') = '' OR p.encargado_id = a_entero(p_encargado_id))
      AND (COALESCE(p_estado, '') = ''      OR p.estado = p_estado)
      AND (a_fecha(p_fecha_desde) IS NULL   OR p.fecha_inicio >= a_fecha(p_fecha_desde))
      AND (a_fecha(p_fecha_hasta) IS NULL   OR p.fecha_inicio <= a_fecha(p_fecha_hasta))
    GROUP BY p.tipo
  ) f;
$$;

/*
 * Facturacion y margen por dia habil, promediados por tipo.
 *
 * Es un promedio de razones (la media de valor/dias de cada proyecto), no la
 * razon de los totales: asi un proyecto corto y uno largo pesan igual.
 * Se replica tal cual del PHP.
 */
CREATE OR REPLACE FUNCTION api_informes_productividad_tipo(
  p_tipo text DEFAULT NULL, p_encargado_id text DEFAULT NULL,
  p_estado text DEFAULT NULL, p_fecha_desde text DEFAULT NULL,
  p_fecha_hasta text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH base AS (
    SELECT COALESCE(NULLIF(p.tipo, ''), '—') AS tipo,
           COALESCE(vp.valor_total, p.valor_total, 0) AS vt,
           COALESCE(co.total, 0) AS costos,
           dias_habiles(
             inf_inicio_real(p.id, p.fecha_inicio),
             inf_termino_real(p.estado, p.fecha_cierre, p.fecha_termino)) AS dias
    FROM proyectos p
    LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_total) AS total FROM costos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) co
           ON co.proyecto_id = p.id
    WHERE p.deleted_at IS NULL
      AND COALESCE(vp.valor_total, p.valor_total, 0) > 0
      AND (COALESCE(p_tipo, '') = ''        OR p.tipo = p_tipo)
      AND (COALESCE(p_encargado_id, '') = '' OR p.encargado_id = a_entero(p_encargado_id))
      AND (COALESCE(p_estado, '') = ''      OR p.estado = p_estado)
      AND (a_fecha(p_fecha_desde) IS NULL   OR p.fecha_inicio >= a_fecha(p_fecha_desde))
      AND (a_fecha(p_fecha_hasta) IS NULL   OR p.fecha_inicio <= a_fecha(p_fecha_hasta))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'tipo', tipo,
           'proyectos', n,
           'fact_dia_promedio',   round(suma_fact / n),
           'margen_dia_promedio', round(suma_margen / n),
           'dias_promedio',       round(suma_dias::numeric / n))), '[]'::jsonb)
  FROM (
    SELECT tipo, count(*)::int AS n,
           sum(vt::numeric / dias)            AS suma_fact,
           sum((vt - costos)::numeric / dias) AS suma_margen,
           sum(dias)                          AS suma_dias
    FROM base
    -- Un proyecto sin dias habiles aun no ha corrido: no promedia.
    WHERE dias >= 1
    GROUP BY tipo
  ) g;
$$;

CREATE OR REPLACE FUNCTION api_informes_duraciones(
  p_tipo text DEFAULT NULL, p_encargado_id text DEFAULT NULL,
  p_estado text DEFAULT NULL, p_fecha_desde text DEFAULT NULL,
  p_fecha_hasta text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH base AS (
    SELECT p.id, p.nombre, p.tipo, p.estado, c.nombre AS cliente_nombre,
           dias_habiles(
             inf_inicio_real(p.id, p.fecha_inicio),
             inf_termino_real(p.estado, p.fecha_cierre, p.fecha_termino)) AS dias,
           p.estado IN ('Finalizado','Cancelado') AS cerrado
    FROM proyectos p
    LEFT JOIN clientes c ON p.cliente_id = c.id
    WHERE p.deleted_at IS NULL AND p.fecha_inicio IS NOT NULL
      AND (COALESCE(p_tipo, '') = ''        OR p.tipo = p_tipo)
      AND (COALESCE(p_encargado_id, '') = '' OR p.encargado_id = a_entero(p_encargado_id))
      AND (COALESCE(p_estado, '') = ''      OR p.estado = p_estado)
      AND (a_fecha(p_fecha_desde) IS NULL   OR p.fecha_inicio >= a_fecha(p_fecha_desde))
      AND (a_fecha(p_fecha_hasta) IS NULL   OR p.fecha_inicio <= a_fecha(p_fecha_hasta))
  ),
  filt AS (SELECT * FROM base WHERE dias >= 1)
  SELECT jsonb_build_object(
    'mas_largo', COALESCE((SELECT to_jsonb(f) FROM filt f
                            ORDER BY f.dias DESC LIMIT 1), 'null'::jsonb),
    'mas_corto', COALESCE((SELECT to_jsonb(f) FROM filt f
                            ORDER BY f.dias ASC LIMIT 1), 'null'::jsonb),
    'promedio_dias',   COALESCE((SELECT round(avg(dias)) FROM filt), 0),
    'total_proyectos', (SELECT count(*)::int FROM filt));
$$;

/*
 * Deudas agrupadas por naturaleza y estado.
 *
 * El PHP traia las deudas y repetia la aritmetica de calcSaldo() a mano, con
 * dos consultas extra por deuda. Aqui reutiliza deuda_con_saldo(), que ya es
 * la unica definicion de ese calculo, y agrupa sobre su resultado: si la
 * regla cambia, cambia en un solo lugar.
 */
CREATE OR REPLACE FUNCTION api_informes_deudas_por_tipo()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'naturaleza',      naturaleza,
           'estado',          estado,
           'cantidad',        cantidad,
           'total_deuda',     total_deuda,
           'total_pagado',    total_pagado,
           'saldo_pendiente', saldo_pendiente)
         ORDER BY naturaleza, estado), '[]'::jsonb)
  FROM (
    SELECT s->>'naturaleza' AS naturaleza,
           s->>'estado'     AS estado,
           count(*)::int    AS cantidad,
           sum((s->>'total_deuda')::numeric)     AS total_deuda,
           sum((s->>'total_pagado')::numeric)    AS total_pagado,
           sum((s->>'saldo_pendiente')::numeric) AS saldo_pendiente
    FROM (SELECT deuda_con_saldo(d) AS s FROM deudas d
           WHERE d.deleted_at IS NULL) x
    GROUP BY 1, 2
  ) g;
$$;

CREATE OR REPLACE FUNCTION api_informes_kpis(
  p_tipo text DEFAULT NULL, p_encargado_id text DEFAULT NULL,
  p_estado text DEFAULT NULL, p_fecha_desde text DEFAULT NULL,
  p_fecha_hasta text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_total integer; v_abiertos integer; v_cerrados integer;
  v_cobrado numeric; v_cob_cer numeric; v_cob_abi numeric;
  v_costos numeric; v_por_cobrar numeric;
  v_presup integer; v_aprobados integer; v_con_presup integer;
  v_cobrar_mes numeric; v_deudas7 integer;
BEGIN
  WITH filtrados AS (
    SELECT p.id, p.estado,
           COALESCE(vp.valor_total, p.valor_total, 0) AS vt,
           COALESCE(ab.total, 0) AS cobrado,
           COALESCE(co.total, 0) AS costos
    FROM proyectos p
    LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_recibido) AS total FROM abonos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) ab
           ON ab.proyecto_id = p.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_total) AS total FROM costos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) co
           ON co.proyecto_id = p.id
    WHERE p.deleted_at IS NULL
      AND (COALESCE(p_tipo, '') = ''        OR p.tipo = p_tipo)
      AND (COALESCE(p_encargado_id, '') = '' OR p.encargado_id = a_entero(p_encargado_id))
      AND (COALESCE(p_estado, '') = ''      OR p.estado = p_estado)
      AND (a_fecha(p_fecha_desde) IS NULL   OR p.fecha_inicio >= a_fecha(p_fecha_desde))
      AND (a_fecha(p_fecha_hasta) IS NULL   OR p.fecha_inicio <= a_fecha(p_fecha_hasta))
  )
  SELECT count(*)::int,
         count(*) FILTER (WHERE estado NOT IN ('Finalizado','Cancelado'))::int,
         count(*) FILTER (WHERE estado IN ('Finalizado','Cancelado'))::int,
         COALESCE(sum(cobrado), 0),
         COALESCE(sum(cobrado) FILTER (WHERE estado IN ('Finalizado','Cancelado')), 0),
         COALESCE(sum(cobrado) FILTER (WHERE estado NOT IN ('Finalizado','Cancelado')), 0),
         COALESCE(sum(costos), 0),
         COALESCE(sum(greatest(0, vt - cobrado)) FILTER (WHERE vt > 0), 0)
    INTO v_total, v_abiertos, v_cerrados, v_cobrado, v_cob_cer, v_cob_abi,
         v_costos, v_por_cobrar
    FROM filtrados;

  SELECT count(*)::int,
         count(*) FILTER (WHERE estado = 'Aprobado')::int
    INTO v_presup, v_aprobados
    FROM presupuestos WHERE deleted_at IS NULL;

  SELECT count(*)::int INTO v_con_presup FROM proyectos
   WHERE deleted_at IS NULL
     AND id IN (SELECT proyecto_id FROM presupuestos
                 WHERE proyecto_id IS NOT NULL AND deleted_at IS NULL);

  -- Cuotas de este mes aun no cobradas del todo.
  SELECT COALESCE(sum(monto_esperado - monto_recibido), 0) INTO v_cobrar_mes
    FROM abonos
   WHERE deleted_at IS NULL AND estado <> 'Pagado'
     AND to_char(fecha_venc, 'YYYY-MM') = to_char(hoy_santiago(), 'YYYY-MM');

  SELECT count(*)::int INTO v_deudas7
    FROM deudas d JOIN deuda_cuotas dc ON dc.deuda_id = d.id
   WHERE d.deleted_at IS NULL AND d.estado = 'Activo'
     AND dc.estado = 'Pendiente'
     AND dc.fecha_venc BETWEEN hoy_santiago() AND hoy_santiago() + 7;

  RETURN jsonb_build_object(
    'proyectos_total',        v_total,
    'proyectos_abiertos',     v_abiertos,
    'proyectos_cerrados',     v_cerrados,
    'total_cobrado',          v_cobrado,
    'cobrado_cerrados',       v_cob_cer,
    'cobrado_abiertos',       v_cob_abi,
    'total_costos',           v_costos,
    'por_cobrar',             v_por_cobrar,
    'por_cobrar_mes',         v_cobrar_mes,
    'deudas_proximas_7d',     v_deudas7,
    'presupuestos_total',     v_presup,
    'presupuestos_aprobados', v_aprobados,
    -- Proyectos que nacieron de un presupuesto sobre el total de
    -- presupuestos. No se filtra por los filtros de arriba, igual que el PHP.
    'tasa_conversion', CASE WHEN v_presup > 0
                            THEN round(v_con_presup::numeric / v_presup * 100, 1)
                            ELSE 0 END);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_informes_por_encargado(
  p_tipo text DEFAULT NULL, p_encargado_id text DEFAULT NULL,
  p_estado text DEFAULT NULL, p_fecha_desde text DEFAULT NULL,
  p_fecha_hasta text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.cantidad DESC), '[]'::jsonb)
  FROM (
    SELECT t.nombre AS encargado, t.id AS encargado_id,
           count(p.id)::int AS cantidad,
           COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0) AS ingresos,
           COALESCE(sum(COALESCE(co.total, 0)), 0) AS costos,
           COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0)
             - COALESCE(sum(COALESCE(co.total, 0)), 0) AS margen,
           CASE WHEN count(p.id) > 0
                THEN round((COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0)
                            - COALESCE(sum(COALESCE(co.total, 0)), 0)) / count(p.id))
                ELSE 0 END AS margen_promedio
    FROM proyectos p
    LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
    LEFT JOIN trabajadores t ON p.encargado_id = t.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_total) AS total FROM costos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) co
           ON co.proyecto_id = p.id
    WHERE p.deleted_at IS NULL
      AND (COALESCE(p_tipo, '') = ''        OR p.tipo = p_tipo)
      AND (COALESCE(p_encargado_id, '') = '' OR p.encargado_id = a_entero(p_encargado_id))
      AND (COALESCE(p_estado, '') = ''      OR p.estado = p_estado)
      AND (a_fecha(p_fecha_desde) IS NULL   OR p.fecha_inicio >= a_fecha(p_fecha_desde))
      AND (a_fecha(p_fecha_hasta) IS NULL   OR p.fecha_inicio <= a_fecha(p_fecha_hasta))
    GROUP BY p.encargado_id, t.nombre, t.id
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_informes_carga_actual()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.proyectos_activos DESC), '[]'::jsonb)
  FROM (
    SELECT t.nombre AS encargado, t.id AS encargado_id,
           count(p.id)::int AS proyectos_activos
    FROM proyectos p
    LEFT JOIN trabajadores t ON p.encargado_id = t.id
    WHERE p.deleted_at IS NULL
      AND p.estado NOT IN ('Finalizado','Cancelado')
    GROUP BY p.encargado_id, t.nombre, t.id
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_informes_ranking_clientes()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.volumen DESC), '[]'::jsonb)
  FROM (
    SELECT c.id, c.nombre, c.tipo,
           count(DISTINCT p.id)::int AS proyectos,
           COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0) AS volumen,
           COALESCE(sum(COALESCE(ab.total, 0)), 0) AS cobrado,
           greatest(0, COALESCE(sum(COALESCE(vp.valor_total, p.valor_total, 0)), 0)
                       - COALESCE(sum(COALESCE(ab.total, 0)), 0)) AS deuda_pendiente
    FROM clientes c
    LEFT JOIN proyectos p ON p.cliente_id = c.id AND p.deleted_at IS NULL
    LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
    LEFT JOIN (SELECT proyecto_id, sum(monto_recibido) AS total FROM abonos
                WHERE deleted_at IS NULL GROUP BY proyecto_id) ab
           ON ab.proyecto_id = p.id
    WHERE c.deleted_at IS NULL
    GROUP BY c.id, c.nombre, c.tipo
    -- Postgres no admite el alias en HAVING, a diferencia de MySQL.
    HAVING count(DISTINCT p.id) > 0
  ) f;
$$;

-- Cuotas vencidas y no pagadas, con los dias de atraso.
CREATE OR REPLACE FUNCTION api_informes_morosidad()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_rows  jsonb;
  v_monto numeric;
  v_n     integer;
BEGIN
  SELECT COALESCE(jsonb_agg(f ORDER BY f.dias_vencido DESC), '[]'::jsonb),
         COALESCE(sum(f.monto_esperado - f.monto_recibido), 0),
         count(*)::int
    INTO v_rows, v_monto, v_n
    FROM (
      SELECT a.*, p.nombre AS proyecto_nombre, p.tipo AS proyecto_tipo,
             c.nombre AS cliente_nombre,
             (hoy_santiago() - a.fecha_venc) AS dias_vencido
      FROM abonos a
      LEFT JOIN proyectos p ON a.proyecto_id = p.id
      LEFT JOIN clientes c ON p.cliente_id = c.id
      WHERE a.deleted_at IS NULL AND a.estado <> 'Pagado'
        AND a.fecha_venc IS NOT NULL AND a.fecha_venc < hoy_santiago()
    ) f;

  RETURN jsonb_build_object('registros', v_rows, 'total_monto', v_monto,
                            'cantidad', v_n);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_informes_conversion_presupuestos()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_total integer;
  v_conv  integer;
BEGIN
  SELECT count(*)::int,
         count(*) FILTER (WHERE proyecto_id IS NOT NULL)::int
    INTO v_total, v_conv
    FROM presupuestos WHERE deleted_at IS NULL;

  RETURN jsonb_build_object(
    'total', v_total,
    'convertidos', v_conv,
    'tasa', CASE WHEN v_total > 0
                 THEN round(v_conv::numeric / v_total * 100, 1) ELSE 0 END,
    'por_estado', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('estado', estado, 'c', c))
      FROM (SELECT estado, count(*)::int AS c FROM presupuestos
             WHERE deleted_at IS NULL GROUP BY estado) g
    ), '[]'::jsonb));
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
