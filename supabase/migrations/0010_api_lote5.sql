-- Lote 5: compras, deudas, plantillas y optimizaciones.
--
-- deudas es el endpoint con la aritmetica mas delicada: el saldo se calcula
-- distinto segun la naturaleza de la deuda, y las cuotas de una deuda fija se
-- van generando sola cada vez que se paga la anterior.

-- ---------------------------------------------------------------- helpers

-- Decimal tolerante: '' y NULL dan el default, igual que el (float) de PHP.
CREATE OR REPLACE FUNCTION a_decimal(p_valor text, p_defecto numeric DEFAULT 0)
RETURNS numeric LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT CASE
    WHEN p_valor IS NULL OR btrim(p_valor) = ''        THEN p_defecto
    WHEN btrim(p_valor) ~ '^-?[0-9]*\.?[0-9]+$'        THEN btrim(p_valor)::numeric
    ELSE p_defecto
  END;
$$;

-- ---------------------------------------------------------------- compras

CREATE OR REPLACE FUNCTION api_compras_list(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_pid integer := a_entero(p_proyecto_id);
BEGIN
  IF v_pid = 0 THEN
    RETURN jsonb_build_object('__error', 'proyecto_id requerido', '__status', 400);
  END IF;
  RETURN (
    -- es_referencia ASC: los items propios del proyecto van antes que las
    -- lineas de referencia importadas de un presupuesto.
    SELECT COALESCE(jsonb_agg(f ORDER BY f.es_referencia, f.id), '[]'::jsonb)
    FROM (SELECT * FROM compras_proyecto
           WHERE proyecto_id = v_pid AND deleted_at IS NULL) f
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION api_compras_agregar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid    integer := a_entero(p_datos->>'proyecto_id');
  v_desc   text := trim(COALESCE(p_datos->>'descripcion', ''));
  v_cant   numeric := a_decimal(p_datos->>'cantidad_ppto', 1);
  v_precio numeric := a_decimal(p_datos->>'precio_unit_ppto');
  v_id     integer;
BEGIN
  IF v_pid = 0 OR v_desc = '' THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;

  INSERT INTO compras_proyecto (proyecto_id, descripcion, cantidad_ppto,
                                precio_unit_ppto, subtotal_ppto,
                                es_referencia, presupuesto_id)
  VALUES (v_pid, v_desc, v_cant, v_precio, round(v_cant * v_precio, 2),
          CASE WHEN a_entero(p_datos->>'es_referencia') = 1 THEN 1 ELSE 0 END,
          NULLIF(a_entero(p_datos->>'presupuesto_id'), 0))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

-- Solo toca items propios (es_referencia = 0): una linea de referencia refleja
-- un presupuesto y se edita alla, no aqui.
CREATE OR REPLACE FUNCTION api_compras_registrar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_cant   numeric := a_decimal(p_datos->>'cantidad_real');
  v_precio numeric := a_decimal(p_datos->>'precio_unit_real');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;

  UPDATE compras_proyecto SET
    cantidad_real    = v_cant,
    precio_unit_real = v_precio,
    subtotal_real    = round(v_cant * v_precio, 2),
    estado           = uno_de(p_datos->>'estado',
                         ARRAY['Pendiente','Comprado parcial','Comprado'], 'Pendiente'),
    proveedor        = NULLIF(trim(COALESCE(p_datos->>'proveedor', '')), ''),
    fecha_compra     = a_fecha(p_datos->>'fecha_compra'),
    notas            = NULLIF(trim(COALESCE(p_datos->>'notas', '')), '')
  WHERE id = v_id AND deleted_at IS NULL AND es_referencia = 0;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_compras_archivar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id integer := a_entero(p_datos->>'id');
  v_n  integer;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;

  WITH u AS (
    UPDATE compras_proyecto SET deleted_at = now()
     WHERE id = v_id AND es_referencia = 0 RETURNING 1
  ) SELECT count(*) INTO v_n FROM u;

  IF v_n = 0 THEN
    RETURN jsonb_build_object('__error', 'Ítem no encontrado o es referencia fija',
                              '__status', 400);
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Quitar un presupuesto de la lista de compras tambien lo desbloquea: queda
-- otra vez editable y sin proyecto asignado.
CREATE OR REPLACE FUNCTION api_compras_eliminar_referencia(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid  integer := a_entero(p_datos->>'proyecto_id');
  v_ppto integer := a_entero(p_datos->>'presupuesto_id');
BEGIN
  IF v_pid = 0 OR v_ppto = 0 THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;

  UPDATE compras_proyecto SET deleted_at = now()
   WHERE proyecto_id = v_pid AND presupuesto_id = v_ppto AND es_referencia = 1;

  UPDATE presupuestos SET proyecto_id = NULL, bloqueado = 0
   WHERE id = v_ppto AND proyecto_id = v_pid;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_compras_kpis(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid   integer := a_entero(p_proyecto_id);
  v_items integer; v_ppto numeric; v_gastado numeric; v_por_gastar numeric;
  v_ppto_comp numeric; v_ref numeric; v_incorp integer;
BEGIN
  IF v_pid = 0 THEN
    RETURN jsonb_build_object('__error', 'proyecto_id requerido', '__status', 400);
  END IF;

  SELECT count(*)::int,
         COALESCE(sum(subtotal_ppto), 0),
         COALESCE(sum(CASE WHEN estado <> 'Pendiente' THEN subtotal_real ELSE 0 END), 0),
         COALESCE(sum(CASE WHEN estado  = 'Pendiente' THEN subtotal_ppto ELSE 0 END), 0),
         COALESCE(sum(CASE WHEN estado <> 'Pendiente' THEN subtotal_ppto ELSE 0 END), 0)
    INTO v_items, v_ppto, v_gastado, v_por_gastar, v_ppto_comp
    FROM compras_proyecto
   WHERE proyecto_id = v_pid AND es_referencia = 0 AND deleted_at IS NULL;

  SELECT COALESCE(sum(subtotal_ppto), 0),
         count(DISTINCT presupuesto_id)::int
    INTO v_ref, v_incorp
    FROM compras_proyecto
   WHERE proyecto_id = v_pid AND es_referencia = 1 AND deleted_at IS NULL;

  RETURN jsonb_build_object(
    'total_items',          v_items,
    'total_presupuestado',  v_ppto,
    'total_gastado',        v_gastado,
    'total_por_gastar',     v_por_gastar,
    'ppto_items_comprados', v_ppto_comp,
    -- Desvio contra lo presupuestado de lo YA comprado (no contra el total):
    -- comparar con el total castigaria a un proyecto a medio comprar.
    'variacion_pct',        CASE WHEN v_ppto_comp > 0
                              THEN round(((v_gastado - v_ppto_comp) / v_ppto_comp) * 100, 1)
                              ELSE 0 END,
    'total_referencia',     v_ref,
    -- null (no 0) cuando no hay presupuesto de referencia: el frontend
    -- distingue "sin referencia" de "desvio cero".
    'variacion_vs_referencia_pct',
                            CASE WHEN v_ref > 0
                              THEN round(((v_gastado - v_ref) / v_ref) * 100, 1)
                              ELSE NULL END,
    'presupuestos_incorporados', v_incorp);
END;
$fn$;

-- ----------------------------------------------------------------- deudas

-- Fecha de la n-esima cuota a partir de una base.
--
-- El PHP hacia modify('+N months') y despues forzaba el dia con setDate().
-- Postgres al sumar meses recorta al ultimo dia del mes en vez de desbordar
-- al mes siguiente, pero da igual: la fecha base siempre se construye con
-- dia_vencimiento, que esta acotado a 1..28, asi que no hay desborde posible
-- en ninguno de los dos. El resultado coincide.
CREATE OR REPLACE FUNCTION siguiente_fecha(p_base date, p_periodicidad text,
                                           p_dia_venc integer, p_n integer)
RETURNS date LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER AS $fn$
DECLARE
  v_f    date;
  v_meses integer;
BEGIN
  IF p_periodicidad = 'Semanal' THEN
    RETURN p_base + (7 * p_n);
  ELSIF p_periodicidad = 'Quincenal' THEN
    RETURN p_base + (15 * p_n);
  END IF;

  v_meses := CASE WHEN p_periodicidad = 'Semestral' THEN p_n * 6 ELSE p_n END;
  v_f := p_base + (v_meses || ' months')::interval;
  -- Dia fijo de vencimiento, sin pasarse del ultimo dia del mes.
  RETURN make_date(
    extract(year  FROM v_f)::int,
    extract(month FROM v_f)::int,
    least(p_dia_venc, extract(day FROM (date_trunc('month', v_f)
                                        + interval '1 month - 1 day'))::int));
END;
$fn$;

/*
 * Saldo de una deuda. Son tres aritmeticas distintas:
 *
 *  - Amortizable: el total se conoce de antemano (valor_cuota x cuotas_total)
 *    y se descuenta lo pagado.
 *  - Proveedor: no hay cuotas; el saldo vive en la propia deuda y el total se
 *    reconstruye sumandole los abonos ya hechos.
 *  - Fijo y Variable: no hay total conocido, se suma lo que haya de cuotas.
 */
CREATE OR REPLACE FUNCTION deuda_con_saldo(p_d deudas)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_total  numeric;
  v_pagado numeric;
  v_saldo  numeric;
  v_prox   jsonb;
BEGIN
  IF p_d.naturaleza = 'Amortizable' THEN
    v_total := COALESCE(p_d.valor_cuota, 0) * COALESCE(p_d.cuotas_total, 0);
    SELECT COALESCE(sum(monto), 0) INTO v_pagado FROM deuda_cuotas
     WHERE deuda_id = p_d.id AND estado = 'Pagado';
    v_saldo := v_total - v_pagado;

  ELSIF p_d.naturaleza = 'Proveedor' THEN
    SELECT COALESCE(sum(monto), 0) INTO v_pagado FROM deuda_abonos
     WHERE deuda_id = p_d.id;
    v_total := COALESCE(p_d.saldo_proveedor, 0) + v_pagado;
    v_saldo := COALESCE(p_d.saldo_proveedor, 0);

  ELSE
    SELECT COALESCE(sum(monto), 0),
           COALESCE(sum(monto) FILTER (WHERE estado = 'Pagado'), 0)
      INTO v_total, v_pagado
      FROM deuda_cuotas WHERE deuda_id = p_d.id;
    v_saldo := v_total - v_pagado;
  END IF;

  SELECT to_jsonb(c) INTO v_prox FROM (
    SELECT * FROM deuda_cuotas
     WHERE deuda_id = p_d.id AND estado = 'Pendiente'
     ORDER BY fecha_venc ASC LIMIT 1) c;

  RETURN to_jsonb(p_d) || jsonb_build_object(
    'total_deuda',     v_total,
    'total_pagado',    v_pagado,
    'saldo_pendiente', v_saldo,
    'proxima_cuota',   COALESCE(v_prox, 'null'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION api_deudas_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(deuda_con_saldo(d) ORDER BY d.dia_vencimiento ASC), '[]'::jsonb)
  FROM deudas d WHERE d.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION api_deudas_cuotas(p_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.numero ASC), '[]'::jsonb)
  FROM (SELECT * FROM deuda_cuotas WHERE deuda_id = a_entero(p_id)) f;
$$;

CREATE OR REPLACE FUNCTION api_deudas_abonos(p_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.fecha DESC), '[]'::jsonb)
  FROM (SELECT * FROM deuda_abonos WHERE deuda_id = a_entero(p_id)) f;
$$;

CREATE OR REPLACE FUNCTION api_deudas_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_acreedor text := trim(COALESCE(p_datos->>'acreedor', ''));
  v_nat      text;
  v_per      text;
  v_cuota    numeric;
  v_ctotal   integer;
  v_base     numeric;
  v_dia      integer;
  v_fi       date;
  v_primera  date;
  v_did      integer;
  v_i        integer;
BEGIN
  IF v_acreedor = '' THEN
    RETURN jsonb_build_object('__error', 'El acreedor es obligatorio', '__status', 400);
  END IF;

  v_nat  := uno_de(p_datos->>'naturaleza',
              ARRAY['Variable','Fijo','Amortizable','Proveedor'], 'Fijo');
  v_per  := uno_de(p_datos->>'periodicidad',
              ARRAY['Semanal','Quincenal','Mensual','Semestral'], 'Mensual');
  v_cuota  := a_entero(p_datos->>'valor_cuota');
  v_ctotal := a_entero(p_datos->>'cuotas_total', 1);
  v_base   := a_entero(p_datos->>'monto_base');
  -- 1..28 para que el dia exista en cualquier mes, febrero incluido.
  v_dia    := greatest(1, least(28, a_entero(p_datos->>'dia_vencimiento', 1)));
  v_fi     := COALESCE(a_fecha(p_datos->>'fecha_inicio'), hoy_santiago());

  INSERT INTO deudas (naturaleza, acreedor, descripcion, valor_cuota, cuotas_total,
                      monto_base, saldo_proveedor, dia_vencimiento, periodicidad,
                      fecha_inicio, fecha_fin, estado, notas)
  VALUES (v_nat, v_acreedor, trim(COALESCE(p_datos->>'descripcion', '')),
          v_cuota, v_ctotal, v_base, a_entero(p_datos->>'saldo_proveedor'),
          v_dia, v_per, a_fecha(p_datos->>'fecha_inicio'),
          a_fecha(p_datos->>'fecha_fin'), 'Activo',
          trim(COALESCE(p_datos->>'notas', '')))
  RETURNING id INTO v_did;

  -- Primer vencimiento: el dia pactado del mes de inicio; si ya paso, el del
  -- mes siguiente.
  v_primera := make_date(extract(year FROM v_fi)::int,
                         extract(month FROM v_fi)::int, v_dia);
  IF v_primera < v_fi THEN
    v_primera := v_primera + interval '1 month';
  END IF;

  -- Amortizable: se genera el calendario completo de una vez.
  IF v_nat = 'Amortizable' AND v_cuota > 0 AND v_ctotal > 0 THEN
    FOR v_i IN 1..v_ctotal LOOP
      INSERT INTO deuda_cuotas (deuda_id, numero, cuotas_total, monto,
                                fecha_venc, estado)
      VALUES (v_did, v_i, v_ctotal, v_cuota,
              siguiente_fecha(v_primera, v_per, v_dia, v_i - 1), 'Pendiente');
    END LOOP;
  END IF;

  -- Fijo: solo la proxima. Las siguientes las crea pagar_cuota, porque no
  -- tiene fin conocido (un arriendo, una cuenta mensual).
  IF v_nat = 'Fijo' AND v_base > 0 THEN
    INSERT INTO deuda_cuotas (deuda_id, numero, cuotas_total, monto,
                              fecha_venc, estado)
    VALUES (v_did, 1, 1, v_base,
            make_date(extract(year FROM v_fi)::int,
                      extract(month FROM v_fi)::int, v_dia), 'Pendiente');
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_did);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_deudas_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'ID no válido', '__status', 400);
  END IF;

  UPDATE deudas SET
    acreedor        = trim(COALESCE(p_datos->>'acreedor', '')),
    descripcion     = trim(COALESCE(p_datos->>'descripcion', '')),
    monto_base      = a_entero(p_datos->>'monto_base'),
    saldo_proveedor = a_entero(p_datos->>'saldo_proveedor'),
    dia_vencimiento = greatest(1, least(28, a_entero(p_datos->>'dia_vencimiento', 1))),
    periodicidad    = uno_de(p_datos->>'periodicidad',
                        ARRAY['Semanal','Quincenal','Mensual','Semestral'], 'Mensual'),
    fecha_inicio    = a_fecha(p_datos->>'fecha_inicio'),
    fecha_fin       = a_fecha(p_datos->>'fecha_fin'),
    estado          = uno_de(p_datos->>'estado',
                        ARRAY['Activo','Pausado','Liquidado'], 'Activo'),
    notas           = trim(COALESCE(p_datos->>'notas', ''))
  WHERE id = v_id;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Solo cuotas pendientes: una cuota ya pagada es historia y no se reescribe.
CREATE OR REPLACE FUNCTION api_deudas_update_cuota(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_cid   integer := a_entero(p_datos->>'cuota_id');
  v_monto numeric := a_entero(p_datos->>'monto');
  v_fecha date := a_fecha(p_datos->>'fecha_venc');
BEGIN
  IF v_cid = 0 OR v_monto = 0 OR v_fecha IS NULL THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;
  UPDATE deuda_cuotas SET fecha_venc = v_fecha, monto = v_monto
   WHERE id = v_cid AND estado = 'Pendiente';
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_deudas_delete_cuota(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_cid integer := a_entero(p_datos->>'cuota_id');
BEGIN
  IF v_cid = 0 THEN
    RETURN jsonb_build_object('__error', 'ID no válido', '__status', 400);
  END IF;
  DELETE FROM deuda_cuotas WHERE id = v_cid AND estado = 'Pendiente';
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

/*
 * Pagar una cuota. Ademas de marcarla:
 *  - recuenta las pagadas y liquida la deuda si no queda ninguna, y
 *  - si la deuda es Fija, crea la cuota del periodo siguiente, que es lo que
 *    mantiene vivo un gasto recurrente sin fin conocido.
 */
CREATE OR REPLACE FUNCTION api_deudas_pagar_cuota(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_cid     integer := a_entero(p_datos->>'cuota_id');
  v_did     integer := a_entero(p_datos->>'deuda_id');
  v_pagadas integer;
  v_total   integer;
  v_estado  text;
  v_d       deudas;
  v_last    date;
  v_next    date;
  v_num     integer;
BEGIN
  IF v_cid = 0 THEN
    RETURN jsonb_build_object('__error', 'ID de cuota no válido', '__status', 400);
  END IF;

  UPDATE deuda_cuotas SET estado = 'Pagado',
                          fecha_pago = hoy_santiago(),
                          notas_pago = trim(COALESCE(p_datos->>'notas', ''))
   WHERE id = v_cid;

  SELECT count(*)::int INTO v_pagadas FROM deuda_cuotas
   WHERE deuda_id = v_did AND estado = 'Pagado';

  SELECT * INTO v_d FROM deudas WHERE id = v_did;
  v_total  := COALESCE(NULLIF(v_d.cuotas_total, 0), 1);
  v_estado := CASE WHEN v_pagadas >= v_total THEN 'Liquidado' ELSE 'Activo' END;

  UPDATE deudas SET cuotas_pagadas = v_pagadas, estado = v_estado WHERE id = v_did;

  IF v_d.naturaleza = 'Fijo' THEN
    SELECT max(fecha_venc) INTO v_last FROM deuda_cuotas WHERE deuda_id = v_did;
    IF v_last IS NOT NULL THEN
      v_next := siguiente_fecha(v_last, COALESCE(v_d.periodicidad, 'Mensual'),
                                COALESCE(v_d.dia_vencimiento, 1), 1);
      -- Solo si no existe ya: evita duplicar la cuota si se paga dos veces.
      IF NOT EXISTS (SELECT 1 FROM deuda_cuotas
                      WHERE deuda_id = v_did AND fecha_venc = v_next) THEN
        SELECT COALESCE(max(numero), 0) + 1 INTO v_num
          FROM deuda_cuotas WHERE deuda_id = v_did;
        INSERT INTO deuda_cuotas (deuda_id, numero, cuotas_total, monto,
                                  fecha_venc, estado)
        VALUES (v_did, v_num, 1, v_d.monto_base, v_next, 'Pendiente');
        -- Reabre la deuda: acaba de aparecer una cuota pendiente.
        UPDATE deudas SET estado = 'Activo' WHERE id = v_did;
        v_estado := 'Activo';
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'estado', v_estado);
END;
$fn$;

-- Deuda variable: el monto no se sabe hasta que llega la cuenta, asi que la
-- cuota se crea ya pagada.
CREATE OR REPLACE FUNCTION api_deudas_pagar_variable(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_did   integer := a_entero(p_datos->>'deuda_id');
  v_monto numeric := a_entero(p_datos->>'monto');
  v_num   integer;
BEGIN
  IF v_did = 0 OR v_monto = 0 THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;

  SELECT COALESCE(max(numero), 0) + 1 INTO v_num
    FROM deuda_cuotas WHERE deuda_id = v_did;

  INSERT INTO deuda_cuotas (deuda_id, numero, cuotas_total, monto, fecha_venc,
                            estado, fecha_pago, notas_pago)
  VALUES (v_did, v_num, 1, v_monto,
          COALESCE(a_fecha(p_datos->>'fecha_venc'), hoy_santiago()),
          'Pagado', hoy_santiago(), trim(COALESCE(p_datos->>'notas', '')));

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_deudas_abonar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_did   integer := a_entero(p_datos->>'deuda_id');
  v_monto numeric := a_entero(p_datos->>'monto');
  v_saldo numeric;
BEGIN
  IF v_did = 0 OR v_monto = 0 THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;

  INSERT INTO deuda_abonos (deuda_id, monto, fecha, descripcion, comprobante)
  VALUES (v_did, v_monto,
          COALESCE(a_fecha(p_datos->>'fecha'), hoy_santiago()),
          trim(COALESCE(p_datos->>'descripcion', '')),
          NULLIF(trim(COALESCE(p_datos->>'comprobante', '')), ''));

  -- GREATEST(0, ...): un abono de mas no deja el saldo en negativo.
  UPDATE deudas SET saldo_proveedor = greatest(0, saldo_proveedor - v_monto)
   WHERE id = v_did
  RETURNING saldo_proveedor INTO v_saldo;

  IF v_saldo = 0 THEN
    UPDATE deudas SET estado = 'Liquidado' WHERE id = v_did;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_deudas_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE deudas SET deleted_at = now() WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_deudas_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE deudas SET deleted_at = NULL WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

-- La cascada manual del PHP sobra: deuda_cuotas y deuda_abonos tienen
-- ON DELETE CASCADE en el esquema nuevo.
CREATE OR REPLACE FUNCTION api_deudas_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'ID no válido', '__status', 400);
  END IF;
  DELETE FROM deudas WHERE id = v_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_deudas_trash()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.deleted_at DESC), '[]'::jsonb)
  FROM (SELECT * FROM deudas WHERE deleted_at IS NOT NULL) f;
$$;

-- ------------------------------------------------------------- plantillas

-- Reemplazo total de los items de una plantilla: es como guarda la UI (manda
-- la lista completa), y evita tener que diferenciar altas de bajas.
CREATE OR REPLACE FUNCTION guardar_plantilla_items(p_pid integer, p_items jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_it    jsonb;
  v_desc  text;
  v_orden integer := 0;
BEGIN
  DELETE FROM pyg_plantilla_items WHERE plantilla_id = p_pid;
  IF jsonb_typeof(p_items) <> 'array' THEN RETURN; END IF;

  FOR v_it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_desc := trim(COALESCE(v_it->>'descripcion', ''));
    CONTINUE WHEN v_desc = '';
    INSERT INTO pyg_plantilla_items (plantilla_id, descripcion, cantidad_unitaria,
                                     unidad, valor_unitario, cuenta_id, orden)
    VALUES (p_pid, v_desc,
            a_decimal(v_it->>'cantidad_unitaria', 1),
            NULLIF(trim(COALESCE(v_it->>'unidad', '')), ''),
            a_decimal(v_it->>'valor_unitario'),
            NULLIF(a_entero(v_it->>'cuenta_id'), 0),
            v_orden);
    v_orden := v_orden + 1;
  END LOOP;
END;
$fn$;

CREATE OR REPLACE FUNCTION api_plantillas_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.nombre), '[]'::jsonb)
  FROM (SELECT * FROM pyg_plantillas WHERE activo = 1) f;
$$;

CREATE OR REPLACE FUNCTION api_plantillas_list_all()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.nombre), '[]'::jsonb)
  FROM (
    SELECT p.*, (SELECT count(*)::int FROM pyg_plantilla_items i
                  WHERE i.plantilla_id = p.id) AS num_items
    FROM pyg_plantillas p
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_plantillas_get(p_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id integer := a_entero(p_id);
  v_p  jsonb;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;

  SELECT to_jsonb(p) INTO v_p FROM pyg_plantillas p WHERE p.id = v_id;
  IF v_p IS NULL THEN
    RETURN jsonb_build_object('__error', 'Plantilla no encontrada', '__status', 404);
  END IF;

  RETURN v_p || jsonb_build_object('items', COALESCE((
    SELECT jsonb_agg(i ORDER BY i.orden, i.id)
    FROM (SELECT * FROM pyg_plantilla_items WHERE plantilla_id = v_id) i
  ), '[]'::jsonb));
END;
$fn$;

/*
 * Sugerencias de insumo con su ultimo precio conocido.
 *
 * Sale del historico de presupuesto_items porque es el unico lugar del
 * sistema con precios reales de insumos: la tabla materiales solo guarda
 * medidas. "Ultimo" = el id mas alto por descripcion.
 */
CREATE OR REPLACE FUNCTION api_plantillas_sugerencias()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.descripcion), '[]'::jsonb)
  FROM (
    SELECT DISTINCT ON (pi.descripcion) pi.descripcion, pi.precio_compra
    FROM presupuesto_items pi
    WHERE COALESCE(pi.descripcion, '') <> '' AND pi.precio_compra > 0
    ORDER BY pi.descripcion, pi.id DESC
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_plantillas_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_nombre text := trim(COALESCE(p_datos->>'nombre', ''));
  v_id     integer;
BEGIN
  IF v_nombre = '' THEN
    RETURN jsonb_build_object('__error', 'El nombre es obligatorio', '__status', 400);
  END IF;

  INSERT INTO pyg_plantillas (nombre, marca, modelo, generacion, categoria, activo)
  VALUES (v_nombre,
          NULLIF(trim(COALESCE(p_datos->>'marca', '')), ''),
          NULLIF(trim(COALESCE(p_datos->>'modelo', '')), ''),
          NULLIF(trim(COALESCE(p_datos->>'generacion', '')), ''),
          NULLIF(trim(COALESCE(p_datos->>'categoria', '')), ''), 1)
  RETURNING id INTO v_id;

  PERFORM guardar_plantilla_items(v_id, COALESCE(p_datos->'items', '[]'::jsonb));
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_plantillas_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_nombre text := trim(COALESCE(p_datos->>'nombre', ''));
BEGIN
  IF v_id = 0 OR v_nombre = '' THEN
    RETURN jsonb_build_object('__error', 'Datos inválidos', '__status', 400);
  END IF;

  UPDATE pyg_plantillas SET
    nombre     = v_nombre,
    marca      = NULLIF(trim(COALESCE(p_datos->>'marca', '')), ''),
    modelo     = NULLIF(trim(COALESCE(p_datos->>'modelo', '')), ''),
    generacion = NULLIF(trim(COALESCE(p_datos->>'generacion', '')), ''),
    categoria  = NULLIF(trim(COALESCE(p_datos->>'categoria', '')), ''),
    activo     = a_entero(p_datos->>'activo', 1)
  WHERE id = v_id;

  -- Solo si vienen: un update sin items no debe borrar el BOM.
  IF jsonb_typeof(p_datos->'items') = 'array' THEN
    PERFORM guardar_plantilla_items(v_id, p_datos->'items');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Baja logica, igual que materiales: los presupuestos ya hechos siguen
-- apuntando a la plantilla y no se ven afectados.
CREATE OR REPLACE FUNCTION api_plantillas_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;
  UPDATE pyg_plantillas SET activo = 0 WHERE id = v_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_plantillas_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;
  UPDATE pyg_plantillas SET activo = 1 WHERE id = v_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- -------------------------------------------------------- optimizaciones

/*
 * ARREGLO: el PHP insertaba en las columnas `piezas`, `tableros` y
 * `resultado`, que no existen ni existieron en la tabla (verificado contra
 * MariaDB: las columnas son piezas_json y resultado_json). Los dos INSERT
 * del try/catch usaban los mismos nombres, asi que ambos fallaban y guardar
 * una optimizacion de corte devolvia siempre 500.
 *
 * El frontend ya mandaba piezas_json y resultado_json con los nombres
 * correctos; el error estaba solo en el SQL. `tableros` se descarta: no hay
 * columna donde ponerlo y el resultado de la optimizacion ya lo contiene.
 */
CREATE OR REPLACE FUNCTION api_optimizaciones_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer;
BEGIN
  INSERT INTO optimizaciones (proyecto_id, presupuesto_id, titulo, piezas_json,
                              resultado_json, material_id, material_nombre,
                              largo_tablero, ancho_tablero, espesor_hoja,
                              tableros_necesarios)
  VALUES (NULLIF(a_entero(p_datos->>'proyecto_id'), 0),
          NULLIF(a_entero(p_datos->>'presupuesto_id'), 0),
          COALESCE(NULLIF(trim(COALESCE(p_datos->>'titulo',
                                        p_datos->>'nombre', '')), ''),
                   'Optimización'),
          COALESCE(NULLIF(p_datos->>'piezas_json', ''), '[]'),
          COALESCE(NULLIF(p_datos->>'resultado_json', ''), '{}'),
          NULLIF(a_entero(p_datos->>'material_id'), 0),
          trim(COALESCE(p_datos->>'material_nombre', '')),
          a_decimal(p_datos->>'largo_tablero'),
          a_decimal(p_datos->>'ancho_tablero'),
          a_decimal(p_datos->>'espesor_hoja', 3),
          a_entero(p_datos->>'tableros_necesarios', 1))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_optimizaciones_get(p_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id integer := a_entero(p_id);
  v_r  jsonb;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;
  SELECT to_jsonb(o) INTO v_r FROM optimizaciones o WHERE o.id = v_id;
  IF v_r IS NULL THEN
    RETURN jsonb_build_object('__error', 'No encontrado', '__status', 404);
  END IF;
  RETURN v_r;
END;
$fn$;

-- Con presupuesto_id se excluyen las ya traspasadas a un proyecto: en la
-- ficha del presupuesto solo interesan las que siguen siendo suyas.
CREATE OR REPLACE FUNCTION api_optimizaciones_list(p_proyecto_id text DEFAULT NULL,
                                                   p_presupuesto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid  integer := a_entero(p_proyecto_id);
  v_psid integer := a_entero(p_presupuesto_id);
BEGIN
  RETURN (
    SELECT COALESCE(jsonb_agg(f ORDER BY f.created_at DESC), '[]'::jsonb)
    FROM (
      SELECT * FROM optimizaciones
      WHERE CASE
        WHEN v_pid  <> 0 THEN proyecto_id = v_pid
        WHEN v_psid <> 0 THEN presupuesto_id = v_psid
                              AND COALESCE(proyecto_id, 0) = 0
        ELSE true
      END
    ) f
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION api_optimizaciones_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_id integer := a_entero(p_datos->>'id');
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'id requerido', '__status', 400);
  END IF;
  DELETE FROM optimizaciones WHERE id = v_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Al aprobar un presupuesto, sus optimizaciones pasan al proyecto creado.
CREATE OR REPLACE FUNCTION api_optimizaciones_traspasar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_psid integer := a_entero(p_datos->>'presupuesto_id');
  v_pid  integer := a_entero(p_datos->>'proyecto_id');
BEGIN
  IF v_psid = 0 OR v_pid = 0 THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;
  UPDATE optimizaciones SET proyecto_id = v_pid
   WHERE presupuesto_id = v_psid AND COALESCE(proyecto_id, 0) = 0;
  RETURN jsonb_build_object('ok', true);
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
