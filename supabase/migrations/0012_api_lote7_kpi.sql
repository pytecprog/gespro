-- Lote 7: kpi.
--
-- KPIs financieros calculados contra las tablas reales de GESPRO
-- (proyectos/costos/abonos/deudas/trabajadores/compras_proyecto), no contra
-- las pyg_* transaccionales, que estan vacias.
--
-- Seis de los dieciocho KPIs devuelven "sin datos" a proposito: el sistema no
-- lleva patrimonio contable, activo fijo valorizado, inventario ni separacion
-- entre capital e interes en las cuotas. Se devuelven igual, con su motivo,
-- para que el panel muestre el hueco en vez de omitir la fila.

-- ------------------------------------------------- bloques de construccion

-- Ultimo dia del mes del periodo.
CREATE OR REPLACE FUNCTION kpi_fin_mes(p_anio integer, p_mes integer)
RETURNS date LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT (make_date(p_anio, p_mes, 1) + interval '1 month - 1 day')::date;
$$;

/*
 * Semaforo de un KPI contra sus umbrales.
 *
 * 'invertido' significa que menos es mejor (dias de cobro, deuda sobre
 * EBITDA, desviacion de presupuesto): ahi el verde es el techo, no el piso.
 */
CREATE OR REPLACE FUNCTION kpi_semaforo(p_key text, p_valor numeric)
RETURNS text LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER AS $fn$
DECLARE
  v_verde numeric;
  v_am    numeric;
  v_inv   boolean := false;
BEGIN
  IF p_valor IS NULL THEN RETURN 'sin_datos'; END IF;

  CASE p_key
    WHEN 'margen_ebitda'     THEN v_verde := 0.15; v_am := 0.05;
    WHEN 'margen_bruto'      THEN v_verde := 0.30; v_am := 0.15;
    WHEN 'margen_operativo'  THEN v_verde := 0.10; v_am := 0.03;
    WHEN 'margen_neto'       THEN v_verde := 0.08; v_am := 0.02;
    WHEN 'dso'               THEN v_verde := 30;   v_am := 60;  v_inv := true;
    WHEN 'deuda_neta_ebitda' THEN v_verde := 2.0;  v_am := 3.5; v_inv := true;
    WHEN 'liquidez'          THEN v_verde := 1.5;  v_am := 1.0;
    WHEN 'runway'            THEN v_verde := 6;    v_am := 3;
    WHEN 'desviacion'        THEN v_verde := 0.10; v_am := 0.25; v_inv := true;
    -- dpo, ing_empleado y fcl no tienen un "bueno" absoluto.
    ELSE RETURN 'neutro';
  END CASE;

  IF v_inv THEN
    RETURN CASE WHEN p_valor <= v_verde THEN 'verde'
                WHEN p_valor <= v_am    THEN 'amarillo'
                ELSE 'rojo' END;
  END IF;
  RETURN CASE WHEN p_valor >= v_verde THEN 'verde'
              WHEN p_valor >= v_am    THEN 'amarillo'
              ELSE 'rojo' END;
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_sin_datos(p_formato text, p_motivo text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT jsonb_build_object('valor', NULL, 'formato', p_formato,
                            'estado', 'sin_datos', 'motivo', p_motivo,
                            'componentes', '{}'::jsonb);
$$;

-- Ingresos en base caja: lo efectivamente recibido en el periodo.
CREATE OR REPLACE FUNCTION kpi_cobrado(p_ini date, p_fin date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(monto_recibido), 0) FROM abonos
   WHERE deleted_at IS NULL AND fecha_recep BETWEEN p_ini AND p_fin;
$$;

-- Costo directo en base devengada (fecha del costo) y neto de IVA.
CREATE OR REPLACE FUNCTION kpi_costo_directo(p_ini date, p_fin date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(monto_neto), 0) FROM costos
   WHERE deleted_at IS NULL AND fecha BETWEEN p_ini AND p_fin;
$$;

-- Gasto operativo: cuotas pagadas de deudas fijas y variables (arriendo,
-- cuentas). Las amortizables son financiamiento, no operacion.
CREATE OR REPLACE FUNCTION kpi_gastos_fijos(p_ini date, p_fin date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(dc.monto), 0)
    FROM deuda_cuotas dc JOIN deudas d ON dc.deuda_id = d.id
   WHERE d.naturaleza IN ('Fijo','Variable') AND dc.estado = 'Pagado'
     AND dc.fecha_pago BETWEEN p_ini AND p_fin;
$$;

CREATE OR REPLACE FUNCTION kpi_gastos_financieros(p_ini date, p_fin date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(dc.monto), 0)
    FROM deuda_cuotas dc JOIN deudas d ON dc.deuda_id = d.id
   WHERE d.naturaleza = 'Amortizable' AND dc.estado = 'Pagado'
     AND dc.fecha_pago BETWEEN p_ini AND p_fin;
$$;

-- Egreso de caja por costos: con IVA y por fecha de pago, para calzar con
-- los ingresos, que ya son caja.
CREATE OR REPLACE FUNCTION kpi_costos_caja(p_ini date, p_fin date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(monto_total), 0) FROM costos
   WHERE deleted_at IS NULL AND pagado = 'Sí'
     AND COALESCE(fecha_pago, fecha) BETWEEN p_ini AND p_fin;
$$;

CREATE OR REPLACE FUNCTION kpi_headcount()
RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT count(*)::int FROM trabajadores WHERE estado = 'Activo';
$$;

-- Cuentas por cobrar: por cada proyecto vivo, su valor menos el descuento
-- pactado menos lo ya cobrado. Nunca negativo.
CREATE OR REPLACE FUNCTION kpi_cxc()
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(
    CASE WHEN COALESCE(p.valor_total, 0) <= 0 THEN 0
    ELSE greatest(0, greatest(0, p.valor_total -
           CASE WHEN p.descuento_tipo = 'porcentaje' AND COALESCE(p.descuento_valor, 0) > 0
                  THEN round(p.valor_total * p.descuento_valor / 100)
                WHEN p.descuento_tipo = 'monto' AND COALESCE(p.descuento_valor, 0) > 0
                  THEN p.descuento_valor
                ELSE 0 END)
         - COALESCE(ab.cobrado, 0))
    END), 0)
  FROM proyectos p
  LEFT JOIN (SELECT proyecto_id, sum(monto_recibido) AS cobrado
               FROM abonos WHERE deleted_at IS NULL GROUP BY proyecto_id) ab
         ON ab.proyecto_id = p.id
  WHERE p.deleted_at IS NULL AND p.estado <> 'Cancelado';
$$;

-- Cuentas por pagar: costos no pagados mas el saldo con proveedores.
CREATE OR REPLACE FUNCTION kpi_cxp()
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT (SELECT COALESCE(sum(monto_total), 0) FROM costos
           WHERE deleted_at IS NULL AND pagado = 'No')
       + (SELECT COALESCE(sum(saldo_proveedor), 0) FROM deudas
           WHERE deleted_at IS NULL AND naturaleza = 'Proveedor'
             AND estado = 'Activo');
$$;

-- Deuda financiera viva: el saldo del proveedor, o lo que falte por pagar
-- del total de una amortizable.
CREATE OR REPLACE FUNCTION kpi_saldo_deudas()
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(sum(
    CASE WHEN d.naturaleza = 'Proveedor' THEN COALESCE(d.saldo_proveedor, 0)
    ELSE greatest(0, COALESCE(d.valor_cuota, 0) * COALESCE(d.cuotas_total, 0)
                     - COALESCE(pg.pagado, 0))
    END), 0)
  FROM deudas d
  LEFT JOIN (SELECT deuda_id, sum(monto) AS pagado FROM deuda_cuotas
              WHERE estado = 'Pagado' GROUP BY deuda_id) pg
         ON pg.deuda_id = d.id
  WHERE d.deleted_at IS NULL AND d.estado = 'Activo'
    AND d.naturaleza IN ('Amortizable','Proveedor');
$$;

CREATE OR REPLACE FUNCTION kpi_pasivo_corriente()
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT (SELECT COALESCE(sum(dc.monto), 0)
            FROM deuda_cuotas dc JOIN deudas d ON dc.deuda_id = d.id
           WHERE d.deleted_at IS NULL AND d.estado = 'Activo'
             AND dc.estado = 'Pendiente'
             AND dc.fecha_venc BETWEEN hoy_santiago()
                                   AND hoy_santiago() + 365)
       + kpi_cxp();
$$;

-- Caja aproximada: todo lo cobrado menos todo lo pagado desde siempre.
CREATE OR REPLACE FUNCTION kpi_caja()
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT (SELECT COALESCE(sum(monto_recibido), 0) FROM abonos WHERE deleted_at IS NULL)
       - (SELECT COALESCE(sum(monto_total), 0) FROM costos
           WHERE deleted_at IS NULL AND pagado = 'Sí')
       - (SELECT COALESCE(sum(monto), 0) FROM deuda_cuotas WHERE estado = 'Pagado')
       - (SELECT COALESCE(sum(monto), 0) FROM deuda_abonos);
$$;

CREATE OR REPLACE FUNCTION kpi_ebitda_monto(p_anio integer, p_mes integer)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT kpi_cobrado(make_date(p_anio, p_mes, 1), kpi_fin_mes(p_anio, p_mes))
       - kpi_costo_directo(make_date(p_anio, p_mes, 1), kpi_fin_mes(p_anio, p_mes))
       - kpi_gastos_fijos(make_date(p_anio, p_mes, 1), kpi_fin_mes(p_anio, p_mes));
$$;

-- ------------------------------------------------------------- los KPIs

CREATE OR REPLACE FUNCTION kpi_margen_ebitda(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_ini date := make_date(p_anio, p_mes, 1);
  v_fin date := kpi_fin_mes(p_anio, p_mes);
  v_cob numeric; v_cd numeric; v_gf numeric; v_v numeric;
BEGIN
  v_cob := kpi_cobrado(v_ini, v_fin);
  IF v_cob <= 0 THEN
    RETURN kpi_sin_datos('pct', 'Sin cobros (abonos) registrados en el período');
  END IF;
  v_cd := kpi_costo_directo(v_ini, v_fin);
  v_gf := kpi_gastos_fijos(v_ini, v_fin);
  v_v  := (v_cob - v_cd - v_gf) / v_cob;

  RETURN jsonb_build_object('valor', v_v, 'formato', 'pct',
    'estado', kpi_semaforo('margen_ebitda', v_v),
    'componentes', jsonb_build_object('cobrado', v_cob,
                     'costo_directo', v_cd, 'gastos_operativos', v_gf));
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_margen_bruto(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_ini date := make_date(p_anio, p_mes, 1);
  v_fin date := kpi_fin_mes(p_anio, p_mes);
  v_cob numeric; v_cd numeric; v_v numeric;
BEGIN
  v_cob := kpi_cobrado(v_ini, v_fin);
  IF v_cob <= 0 THEN
    RETURN kpi_sin_datos('pct', 'Sin cobros (abonos) registrados en el período');
  END IF;
  v_cd := kpi_costo_directo(v_ini, v_fin);
  v_v  := (v_cob - v_cd) / v_cob;

  RETURN jsonb_build_object('valor', v_v, 'formato', 'pct',
    'estado', kpi_semaforo('margen_bruto', v_v),
    'componentes', jsonb_build_object('cobrado', v_cob, 'costo_directo', v_cd));
END;
$fn$;

-- Mismo numero que el EBITDA, otro umbral: sin depreciacion registrada por
-- separado, el margen operativo coincide.
CREATE OR REPLACE FUNCTION kpi_margen_operativo(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_r jsonb := kpi_margen_ebitda(p_anio, p_mes);
BEGIN
  IF v_r->'valor' = 'null'::jsonb THEN RETURN v_r; END IF;
  RETURN v_r || jsonb_build_object(
    'estado', kpi_semaforo('margen_operativo', (v_r->>'valor')::numeric),
    'nota', 'GESPRO no registra depreciación/amortización por separado; coincide con el margen EBITDA.');
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_margen_neto(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_ini date := make_date(p_anio, p_mes, 1);
  v_fin date := kpi_fin_mes(p_anio, p_mes);
  v_cob numeric; v_cd numeric; v_gf numeric; v_gfin numeric; v_v numeric;
BEGIN
  v_cob := kpi_cobrado(v_ini, v_fin);
  IF v_cob <= 0 THEN
    RETURN kpi_sin_datos('pct', 'Sin cobros (abonos) registrados en el período');
  END IF;
  v_cd   := kpi_costo_directo(v_ini, v_fin);
  v_gf   := kpi_gastos_fijos(v_ini, v_fin);
  v_gfin := kpi_gastos_financieros(v_ini, v_fin);
  v_v    := (v_cob - v_cd - v_gf - v_gfin) / v_cob;

  RETURN jsonb_build_object('valor', v_v, 'formato', 'pct',
    'estado', kpi_semaforo('margen_neto', v_v),
    'nota', 'Gastos financieros aproximados con la cuota completa de deudas amortizables (incluye capital, no solo interés); sin dato de impuesto a la renta.',
    'componentes', jsonb_build_object('cobrado', v_cob, 'costo_directo', v_cd,
                     'gastos_operativos', v_gf, 'gastos_financieros_aprox', v_gfin));
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_ing_empleado(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_cob numeric := kpi_cobrado(make_date(p_anio, p_mes, 1), kpi_fin_mes(p_anio, p_mes));
  v_hc  integer := kpi_headcount();
BEGIN
  IF v_hc <= 0 THEN
    RETURN kpi_sin_datos('clp', 'Sin trabajadores activos registrados');
  END IF;
  RETURN jsonb_build_object('valor', v_cob / v_hc, 'formato', 'clp',
    'estado', 'neutro',
    'componentes', jsonb_build_object('cobrado', v_cob, 'headcount', v_hc));
END;
$fn$;

-- Dias de cobro: cuanto tarda en entrar la plata, anualizado sobre los
-- ultimos 90 dias.
CREATE OR REPLACE FUNCTION kpi_dso(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_fin date := kpi_fin_mes(p_anio, p_mes);
  v_90  numeric; v_cxc numeric; v_v numeric;
BEGIN
  v_90 := kpi_cobrado(v_fin - 89, v_fin);
  IF v_90 <= 0 THEN
    RETURN kpi_sin_datos('dias', 'Sin cobros en los últimos 90 días');
  END IF;
  v_cxc := kpi_cxc();
  v_v   := v_cxc / v_90 * 90;

  RETURN jsonb_build_object('valor', v_v, 'formato', 'dias',
    'estado', kpi_semaforo('dso', v_v),
    'componentes', jsonb_build_object('cxc_pendiente', v_cxc, 'cobrado_90d', v_90));
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_dpo(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_fin date := kpi_fin_mes(p_anio, p_mes);
  v_90  numeric; v_cxp numeric;
BEGIN
  SELECT COALESCE(sum(monto_total), 0) INTO v_90 FROM costos
   WHERE deleted_at IS NULL AND fecha BETWEEN v_fin - 89 AND v_fin;
  IF v_90 <= 0 THEN
    RETURN kpi_sin_datos('dias', 'Sin costos registrados en los últimos 90 días');
  END IF;
  v_cxp := kpi_cxp();

  RETURN jsonb_build_object('valor', v_cxp / v_90 * 90, 'formato', 'dias',
    'estado', 'neutro',
    'componentes', jsonb_build_object('cxp_pendiente', v_cxp, 'costos_90d', v_90));
END;
$fn$;

/*
 * Deuda neta sobre EBITDA de los ultimos 12 meses.
 *
 * Con EBITDA no positivo el ratio no significa nada, asi que se devuelve
 * rojo sin valor. Con deuda neta negativa (mas caja que deuda) se devuelve
 * verde con el valor negativo, que es informativo.
 */
CREATE OR REPLACE FUNCTION kpi_deuda_neta_ebitda(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_eb    numeric := 0;
  v_y     integer := p_anio;
  v_m     integer := p_mes;
  v_i     integer;
  v_caja  numeric;
  v_deuda numeric;
  v_neta  numeric;
  v_comp  jsonb;
BEGIN
  FOR v_i IN 1..12 LOOP
    v_eb := v_eb + kpi_ebitda_monto(v_y, v_m);
    v_m := v_m - 1;
    IF v_m < 1 THEN v_m := 12; v_y := v_y - 1; END IF;
  END LOOP;

  v_caja  := kpi_caja();
  v_deuda := kpi_saldo_deudas();
  v_neta  := v_deuda - v_caja;
  v_comp  := jsonb_build_object('deuda_neta', v_neta, 'ebitda_12m', v_eb,
                                'caja', v_caja, 'saldo_deuda', v_deuda);

  IF v_eb <= 0 THEN
    RETURN jsonb_build_object('valor', NULL, 'formato', 'veces',
      'estado', 'rojo',
      'motivo', 'EBITDA de los últimos 12 meses es negativo o cero',
      'componentes', jsonb_build_object('deuda_neta', v_neta, 'ebitda_12m', v_eb));
  END IF;

  IF v_neta < 0 THEN
    RETURN jsonb_build_object('valor', v_neta / v_eb, 'formato', 'veces',
      'estado', 'verde',
      'nota', 'La caja acumulada supera la deuda financiera activa',
      'componentes', v_comp);
  END IF;

  RETURN jsonb_build_object('valor', v_neta / v_eb, 'formato', 'veces',
    'estado', kpi_semaforo('deuda_neta_ebitda', v_neta / v_eb),
    'componentes', v_comp);
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_fcl(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_ini date := make_date(p_anio, p_mes, 1);
  v_fin date := kpi_fin_mes(p_anio, p_mes);
  v_ing numeric := kpi_cobrado(v_ini, v_fin);
  v_egr numeric := kpi_costos_caja(v_ini, v_fin) + kpi_gastos_fijos(v_ini, v_fin);
BEGIN
  RETURN jsonb_build_object('valor', v_ing - v_egr, 'formato', 'clp',
    'estado', 'neutro',
    'nota', 'No incluye CAPEX: GESPRO no registra compras de activos fijos con monto.',
    'componentes', jsonb_build_object('ingresos_caja', v_ing,
                     'egresos_caja_operativos', v_egr));
END;
$fn$;

-- Desviacion de presupuesto: acumulada sobre todos los items de compra con
-- presupuesto cargado, no por periodo.
CREATE OR REPLACE FUNCTION kpi_desviacion(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_ppto numeric; v_real numeric; v_n integer; v_v numeric;
BEGIN
  SELECT COALESCE(sum(subtotal_ppto), 0), COALESCE(sum(subtotal_real), 0),
         count(*)::int
    INTO v_ppto, v_real, v_n
    FROM compras_proyecto
   WHERE deleted_at IS NULL AND subtotal_ppto > 0;

  IF v_n = 0 THEN
    RETURN kpi_sin_datos('pct',
      'Sin ítems de compra con presupuesto cargado (compras_proyecto.subtotal_ppto)');
  END IF;

  v_v := (v_real - v_ppto) / v_ppto;
  RETURN jsonb_build_object('valor', v_v, 'formato', 'pct',
    'estado', kpi_semaforo('desviacion', v_v),
    'componentes', jsonb_build_object('presupuestado', v_ppto, 'real', v_real,
                                      'items', v_n));
END;
$fn$;

-- Meses de caja al ritmo de quema de los ultimos 6. Burn negativo (la
-- empresa genera caja) es verde sin valor: el runway seria infinito.
CREATE OR REPLACE FUNCTION kpi_runway(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_caja  numeric := kpi_caja();
  v_y     integer := p_anio;
  v_m     integer := p_mes;
  v_i     integer;
  v_ini   date;
  v_fin   date;
  v_suma  numeric := 0;
  v_burn  numeric;
BEGIN
  FOR v_i IN 1..6 LOOP
    v_ini := make_date(v_y, v_m, 1);
    v_fin := kpi_fin_mes(v_y, v_m);
    v_suma := v_suma
            + (kpi_costos_caja(v_ini, v_fin) + kpi_gastos_fijos(v_ini, v_fin))
            - kpi_cobrado(v_ini, v_fin);
    v_m := v_m - 1;
    IF v_m < 1 THEN v_m := 12; v_y := v_y - 1; END IF;
  END LOOP;
  v_burn := v_suma / 6;

  IF v_burn <= 0 THEN
    RETURN jsonb_build_object('valor', NULL, 'formato', 'meses',
      'estado', 'verde',
      'nota', 'La empresa genera caja en promedio (burn negativo)',
      'componentes', jsonb_build_object('caja', v_caja, 'burn_promedio', v_burn));
  END IF;
  IF v_caja <= 0 THEN
    RETURN kpi_sin_datos('meses', 'Caja acumulada aproximada es cero o negativa');
  END IF;

  RETURN jsonb_build_object('valor', v_caja / v_burn, 'formato', 'meses',
    'estado', kpi_semaforo('runway', v_caja / v_burn),
    'componentes', jsonb_build_object('caja', v_caja, 'burn_promedio', v_burn));
END;
$fn$;

CREATE OR REPLACE FUNCTION kpi_liquidez(p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_act numeric := kpi_caja() + kpi_cxc();
  v_pas numeric := kpi_pasivo_corriente();
BEGIN
  IF v_pas <= 0 THEN
    RETURN jsonb_build_object('valor', NULL, 'formato', 'ratio',
      'estado', 'verde', 'nota', 'Sin pasivo corriente estimado',
      'componentes', jsonb_build_object('activo_corriente_aprox', v_act));
  END IF;

  RETURN jsonb_build_object('valor', v_act / v_pas, 'formato', 'ratio',
    'estado', kpi_semaforo('liquidez', v_act / v_pas),
    'nota', 'Aproximado: activo corriente = caja + cuentas por cobrar de proyectos; no incluye inventario ni activo fijo (no valorizados en GESPRO).',
    'componentes', jsonb_build_object('activo_corriente_aprox', v_act,
                                      'pasivo_corriente_aprox', v_pas));
END;
$fn$;

-- Un KPI por nombre, para la serie historica.
CREATE OR REPLACE FUNCTION kpi_por_codigo(p_cod text, p_anio integer, p_mes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
BEGIN
  CASE p_cod
    WHEN 'margen_ebitda'     THEN RETURN kpi_margen_ebitda(p_anio, p_mes);
    WHEN 'margen_bruto'      THEN RETURN kpi_margen_bruto(p_anio, p_mes);
    WHEN 'margen_operativo'  THEN RETURN kpi_margen_operativo(p_anio, p_mes);
    WHEN 'margen_neto'       THEN RETURN kpi_margen_neto(p_anio, p_mes);
    WHEN 'ing_empleado'      THEN RETURN kpi_ing_empleado(p_anio, p_mes);
    WHEN 'dso'               THEN RETURN kpi_dso(p_anio, p_mes);
    WHEN 'dpo'               THEN RETURN kpi_dpo(p_anio, p_mes);
    WHEN 'deuda_neta_ebitda' THEN RETURN kpi_deuda_neta_ebitda(p_anio, p_mes);
    WHEN 'fcl'               THEN RETURN kpi_fcl(p_anio, p_mes);
    WHEN 'desviacion'        THEN RETURN kpi_desviacion(p_anio, p_mes);
    WHEN 'runway'            THEN RETURN kpi_runway(p_anio, p_mes);
    WHEN 'liquidez'          THEN RETURN kpi_liquidez(p_anio, p_mes);
    ELSE RETURN NULL;
  END CASE;
END;
$fn$;

-- ------------------------------------------------------------ endpoints

CREATE OR REPLACE FUNCTION api_kpi_resumen(p_anio text DEFAULT NULL,
                                           p_mes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_anio integer := a_entero(p_anio, extract(year  FROM hoy_santiago())::int);
  v_mes  integer := a_entero(p_mes,  extract(month FROM hoy_santiago())::int);
BEGIN
  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('anio', v_anio, 'mes', v_mes),
    'kpis', jsonb_build_object(
      'margen_ebitda',     kpi_margen_ebitda(v_anio, v_mes),
      'margen_bruto',      kpi_margen_bruto(v_anio, v_mes),
      'margen_operativo',  kpi_margen_operativo(v_anio, v_mes),
      'margen_neto',       kpi_margen_neto(v_anio, v_mes),
      -- Los seis que el sistema no puede calcular se devuelven con su motivo
      -- en vez de omitirse: el panel muestra el hueco explicito.
      'capex',             kpi_sin_datos('clp', 'GESPRO no registra el monto de compra de activos fijos (activos_herramientas/activos_vehiculos)'),
      'ing_empleado',      kpi_ing_empleado(v_anio, v_mes),
      'dso',               kpi_dso(v_anio, v_mes),
      'rotacion',          kpi_sin_datos('veces', 'No hay snapshots de inventario valorizado'),
      'dpo',               kpi_dpo(v_anio, v_mes),
      'cce',               kpi_sin_datos('dias', 'Depende de Rotación de Inventario, sin datos'),
      'deuda_patrimonio',  kpi_sin_datos('ratio', 'GESPRO no lleva patrimonio contable (activo fijo valorizado, capital)'),
      'endeudamiento',     kpi_sin_datos('pct', 'GESPRO no lleva activos totales valorizados'),
      'cobertura',         kpi_sin_datos('veces', 'Las cuotas de deudas no separan capital de interés'),
      'deuda_neta_ebitda', kpi_deuda_neta_ebitda(v_anio, v_mes),
      'liquidez',          kpi_liquidez(v_anio, v_mes),
      'fcl',               kpi_fcl(v_anio, v_mes),
      'desviacion',        kpi_desviacion(v_anio, v_mes),
      'runway',            kpi_runway(v_anio, v_mes)));
END;
$fn$;

-- Serie historica de un KPI, del mes mas antiguo al mas reciente.
CREATE OR REPLACE FUNCTION api_kpi_serie(p_kpi text DEFAULT NULL,
                                         p_anio text DEFAULT NULL,
                                         p_mes text DEFAULT NULL,
                                         p_meses text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_anio  integer := a_entero(p_anio, extract(year  FROM hoy_santiago())::int);
  v_mes   integer := a_entero(p_mes,  extract(month FROM hoy_santiago())::int);
  v_n     integer := least(24, greatest(1, a_entero(p_meses, 12)));
  v_serie jsonb := '[]'::jsonb;
  v_i     integer;
  v_y     integer;
  v_m     integer;
  v_r     jsonb;
BEGIN
  -- Se valida contra la lista, no llamando a la funcion: calcular
  -- deuda_neta_ebitda recorre 12 meses y seria un gasto inutil solo para
  -- comprobar que el codigo existe.
  IF COALESCE(p_kpi, '') <> ALL (ARRAY[
       'margen_ebitda','margen_bruto','margen_operativo','margen_neto',
       'ing_empleado','dso','dpo','deuda_neta_ebitda','fcl','desviacion',
       'runway','liquidez']) THEN
    RETURN jsonb_build_object('__error', 'KPI no calculable o desconocido',
                              '__status', 400);
  END IF;

  -- Se recorre hacia atras y se antepone, para entregar la serie en orden
  -- cronologico (el grafico la dibuja de izquierda a derecha).
  FOR v_i IN 0..(v_n - 1) LOOP
    v_m := v_mes - v_i;
    v_y := v_anio;
    WHILE v_m < 1 LOOP v_m := v_m + 12; v_y := v_y - 1; END LOOP;
    v_r := kpi_por_codigo(p_kpi, v_y, v_m);
    v_serie := jsonb_build_array(jsonb_build_object(
                 'anio', v_y, 'mes', v_m,
                 'valor', v_r->'valor', 'estado', v_r->>'estado')) || v_serie;
  END LOOP;

  RETURN jsonb_build_object('kpi', p_kpi, 'serie', v_serie);
END;
$fn$;

/*
 * Eje de analisis: Tipo de proyecto -> Proyecto -> Clase contable, con
 * ingresos y egresos del periodo.
 *
 * Los egresos van en base caja (fecha de pago) para calzar con los ingresos,
 * que son abonos y ya son caja. El PHP armaba el arbol en memoria con un
 * closure sobre tres niveles de arrays; aqui se agrega de abajo hacia arriba
 * en una sola consulta.
 */
CREATE OR REPLACE FUNCTION api_kpi_eje_analisis(p_anio text DEFAULT NULL,
                                                p_mes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_anio integer := a_entero(p_anio, extract(year  FROM hoy_santiago())::int);
  v_mes  integer := a_entero(p_mes,  extract(month FROM hoy_santiago())::int);
  v_ini  date := make_date(v_anio, v_mes, 1);
  v_fin  date := kpi_fin_mes(v_anio, v_mes);
  v_out  jsonb;
BEGIN
  WITH base AS (
    SELECT COALESCE(NULLIF(p.tipo, ''), 'Sin tipo') AS tipo,
           p.id AS pid, p.nombre AS pnombre,
           COALESCE(pc.clase, 0) AS clase,
           COALESCE(NULLIF(pc.nombre, ''), 'Sin cuenta asignada') AS clase_nombre,
           0::numeric AS ingresos,
           sum(c.monto_neto) AS egresos
      FROM costos c
      JOIN proyectos p ON c.proyecto_id = p.id
      LEFT JOIN pyg_cuentas pc ON c.cuenta_id = pc.id
     WHERE c.deleted_at IS NULL AND c.pagado = 'Sí'
       AND COALESCE(c.fecha_pago, c.fecha) BETWEEN v_ini AND v_fin
     GROUP BY 1, 2, 3, 4, 5
    UNION ALL
    SELECT COALESCE(NULLIF(p.tipo, ''), 'Sin tipo'),
           p.id, p.nombre,
           COALESCE(pc.clase, 0),
           COALESCE(NULLIF(pc.nombre, ''), 'Sin cuenta asignada'),
           sum(a.monto_recibido), 0::numeric
      FROM abonos a
      JOIN proyectos p ON a.proyecto_id = p.id
      LEFT JOIN pyg_cuentas pc ON a.cuenta_id = pc.id
     WHERE a.deleted_at IS NULL
       AND a.fecha_recep BETWEEN v_ini AND v_fin
     GROUP BY 1, 2, 3, 4, 5
  ),
  por_clase AS (
    SELECT tipo, pid, pnombre, clase, clase_nombre,
           sum(ingresos) AS i, sum(egresos) AS e
      FROM base GROUP BY 1, 2, 3, 4, 5
  ),
  por_proyecto AS (
    SELECT tipo, pid, pnombre,
           jsonb_agg(jsonb_build_object('clase', clase, 'nombre', clase_nombre,
                                        'ingresos', i, 'egresos', e)
                     ORDER BY clase) AS clases,
           sum(i) AS i, sum(e) AS e
      FROM por_clase GROUP BY 1, 2, 3
  ),
  por_tipo AS (
    SELECT tipo,
           jsonb_agg(jsonb_build_object('id', pid, 'nombre', pnombre,
                                        'clases', clases,
                                        'ingresos', i, 'egresos', e)
                     ORDER BY pid) AS proyectos,
           sum(i) AS i, sum(e) AS e
      FROM por_proyecto GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('tipo', tipo,
                                               'proyectos', proyectos,
                                               'ingresos', i, 'egresos', e)
                            ORDER BY tipo), '[]'::jsonb)
    INTO v_out FROM por_tipo;

  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('anio', v_anio, 'mes', v_mes),
    'datos', v_out);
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
