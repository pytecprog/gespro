-- Lote 1 de endpoints portados: clientes (completo), trabajadores, usuarios,
-- valor_proyecto.
--
-- CONVENCIONES (aplican a todas las funciones api_*):
--
--  * SECURITY INVOKER siempre. Nunca DEFINER: seria un tunel para saltarse
--    RLS. Ver 0004 para el detalle.
--  * Las acciones POST reciben el cuerpo completo como p_datos jsonb, en vez
--    de declarar un parametro por campo.
--  * Para señalar un error con su codigo HTTP se devuelve
--    {"__error": "mensaje", "__status": N}; el dispatcher lo traduce.
--  * Las listas devuelven COALESCE(jsonb_agg(...), '[]') para que el
--    frontend reciba un array vacio y no null, igual que el PHP.
--  * Los COUNT van con ::int (Postgres los da como bigint y llegarian como
--    string; MariaDB daba entero y el frontend cuenta con eso).
--  * trim() replica el sanitize() del PHP.

-- ---------------------------------------------------------------
-- Helper compartido: port de sincronizarValor() de api/config.php
-- ---------------------------------------------------------------
-- valor_total del proyecto = valor_base del contrato + suma de adicionales
-- vigentes. El neto se deriva del total con IVA 19%.
CREATE OR REPLACE FUNCTION sincronizar_valor(p_pid int)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_base  bigint;
  v_adic  bigint;
  v_total bigint;
  v_neto  bigint;
BEGIN
  SELECT COALESCE(valor_base, 0) INTO v_base FROM valor_proyecto WHERE proyecto_id = p_pid;
  v_base := COALESCE(v_base, 0);

  SELECT COALESCE(SUM(valor_total), 0) INTO v_adic
    FROM adicionales WHERE proyecto_id = p_pid AND deleted_at IS NULL;

  v_total := v_base + v_adic;
  v_neto  := round(v_total / 1.19);

  UPDATE valor_proyecto
     SET valor_total = v_total, valor_neto = v_neto, iva = v_total - v_neto
   WHERE proyecto_id = p_pid;

  UPDATE proyectos SET valor_total = v_total WHERE id = p_pid;
END;
$$;
REVOKE ALL ON FUNCTION sincronizar_valor(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sincronizar_valor(int) TO service_role;

-- ---------------------------------------------------------------
-- clientes
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION api_clientes_get(p_id int)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_row jsonb;
BEGIN
  SELECT to_jsonb(c) INTO v_row FROM clientes c WHERE c.id = p_id AND c.deleted_at IS NULL;
  IF v_row IS NULL THEN
    RETURN jsonb_build_object('__error', 'No encontrado', '__status', 404);
  END IF;

  RETURN v_row || jsonb_build_object('proyectos', COALESCE((
    SELECT jsonb_agg(x ORDER BY x.fecha_termino ASC NULLS LAST) FROM (
      SELECT p.*, COALESCE(vp.valor_total, 0) AS valor_total
        FROM proyectos p
        LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
       WHERE p.cliente_id = p_id AND p.deleted_at IS NULL
    ) x
  ), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION api_clientes_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_id int;
BEGIN
  IF trim(COALESCE(p_datos->>'nombre', '')) = '' THEN
    RETURN jsonb_build_object('__error', 'El nombre es obligatorio', '__status', 400);
  END IF;

  INSERT INTO clientes (rut, nombre, tipo, contacto, telefono, email, ciudad, direccion, region, estado, notas)
  VALUES (
    NULLIF(trim(COALESCE(p_datos->>'rut','')), ''),
    trim(COALESCE(p_datos->>'nombre','')),
    COALESCE(NULLIF(trim(COALESCE(p_datos->>'tipo','')), ''), 'Empresa'),
    trim(COALESCE(p_datos->>'contacto','')),
    trim(COALESCE(p_datos->>'telefono','')),
    trim(COALESCE(p_datos->>'email','')),
    trim(COALESCE(p_datos->>'ciudad','')),
    trim(COALESCE(p_datos->>'direccion','')),
    trim(COALESCE(p_datos->>'region','')),
    COALESCE(NULLIF(trim(COALESCE(p_datos->>'estado','')), ''), 'Activo'),
    trim(COALESCE(p_datos->>'notas',''))
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
EXCEPTION WHEN unique_violation THEN
  -- clientes.rut es UNIQUE; el PHP devolvia 500 genérico, pero el mensaje
  -- concreto es mas util y no filtra nada.
  RETURN jsonb_build_object('__error', 'Ya existe un cliente con ese RUT', '__status', 409);
END;
$$;

CREATE OR REPLACE FUNCTION api_clientes_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  UPDATE clientes SET
    rut       = NULLIF(trim(COALESCE(p_datos->>'rut','')), ''),
    nombre    = trim(COALESCE(p_datos->>'nombre','')),
    tipo      = COALESCE(NULLIF(trim(COALESCE(p_datos->>'tipo','')), ''), 'Empresa'),
    contacto  = trim(COALESCE(p_datos->>'contacto','')),
    telefono  = trim(COALESCE(p_datos->>'telefono','')),
    email     = trim(COALESCE(p_datos->>'email','')),
    ciudad    = trim(COALESCE(p_datos->>'ciudad','')),
    direccion = trim(COALESCE(p_datos->>'direccion','')),
    region    = trim(COALESCE(p_datos->>'region','')),
    estado    = COALESCE(NULLIF(trim(COALESCE(p_datos->>'estado','')), ''), 'Activo'),
    notas     = trim(COALESCE(p_datos->>'notas',''))
  WHERE id = (p_datos->>'id')::int;

  RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('__error', 'Ya existe un cliente con ese RUT', '__status', 409);
END;
$$;

CREATE OR REPLACE FUNCTION api_clientes_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (UPDATE clientes SET deleted_at = now() WHERE id = (p_datos->>'id')::int RETURNING 1)
  SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_clientes_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (UPDATE clientes SET deleted_at = NULL WHERE id = (p_datos->>'id')::int RETURNING 1)
  SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_clientes_trash()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(c ORDER BY c.deleted_at DESC), '[]'::jsonb)
    FROM clientes c WHERE c.deleted_at IS NOT NULL;
$$;

-- Borrado duro en cascada. En plpgsql es atomico por construccion, lo que
-- reemplaza el beginTransaction/rollBack explicito del PHP.
-- Varias de estas FK si tienen ON DELETE CASCADE, pero se mantienen los
-- DELETE explicitos porque planos, fechas_hitos, abonos, costos y
-- valor_proyecto NO cascadean, y asi el comportamiento es identico al PHP.
CREATE OR REPLACE FUNCTION api_clientes_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_id  int := (p_datos->>'id')::int;
  v_pid int;
BEGIN
  IF v_id IS NULL OR v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'ID no válido', '__status', 400);
  END IF;

  FOR v_pid IN SELECT id FROM proyectos WHERE cliente_id = v_id LOOP
    DELETE FROM tareas         WHERE proyecto_id = v_pid;
    DELETE FROM planos         WHERE proyecto_id = v_pid;
    DELETE FROM fechas_hitos   WHERE proyecto_id = v_pid;
    DELETE FROM abonos         WHERE proyecto_id = v_pid;
    DELETE FROM costos         WHERE proyecto_id = v_pid;
    DELETE FROM adicionales    WHERE proyecto_id = v_pid;
    DELETE FROM valor_proyecto WHERE proyecto_id = v_pid;
    DELETE FROM optimizaciones WHERE proyecto_id = v_pid;
    DELETE FROM ficha_campos   WHERE proyecto_id = v_pid;
    DELETE FROM ficha_familias WHERE proyecto_id = v_pid;
    DELETE FROM compras_proyecto WHERE proyecto_id = v_pid;
    UPDATE presupuestos SET proyecto_id = NULL WHERE proyecto_id = v_pid;
  END LOOP;

  DELETE FROM proyectos WHERE cliente_id = v_id;
  UPDATE presupuestos SET cliente_id = NULL WHERE cliente_id = v_id;
  DELETE FROM clientes WHERE id = v_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ---------------------------------------------------------------
-- trabajadores
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION api_trabajadores_list()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(t ORDER BY t.nombre), '[]'::jsonb) FROM trabajadores t;
$$;

CREATE OR REPLACE FUNCTION api_trabajadores_get(p_id int)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_row jsonb;
BEGIN
  SELECT to_jsonb(t) INTO v_row FROM trabajadores t WHERE t.id = p_id;
  -- El PHP devolvia {'error':'No encontrado'} con HTTP 200; se unifica al 404.
  IF v_row IS NULL THEN
    RETURN jsonb_build_object('__error', 'No encontrado', '__status', 404);
  END IF;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION api_trabajadores_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_id int;
BEGIN
  INSERT INTO trabajadores (rut, nombre, cargo, telefono, email, estado, fecha_inicio,
                            afp, salud, seguro_cesantia, sueldo_base, comisiones)
  VALUES (
    trim(COALESCE(p_datos->>'rut','')),
    trim(COALESCE(p_datos->>'nombre','')),
    trim(COALESCE(p_datos->>'cargo','')),
    trim(COALESCE(p_datos->>'telefono','')),
    trim(COALESCE(p_datos->>'email','')),
    COALESCE(NULLIF(trim(COALESCE(p_datos->>'estado','')), ''), 'Activo'),
    NULLIF(trim(COALESCE(p_datos->>'fecha_inicio','')), '')::date,
    trim(COALESCE(p_datos->>'afp','')),
    COALESCE(NULLIF(trim(COALESCE(p_datos->>'salud','')), ''), 'Fonasa'),
    COALESCE(NULLIF(trim(COALESCE(p_datos->>'seguro_cesantia','')), ''), 'No'),
    COALESCE((p_datos->>'sueldo_base')::numeric, 0),
    COALESCE((p_datos->>'comisiones')::numeric, 0)
  ) RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('__error', 'Ya existe un trabajador con ese RUT', '__status', 409);
END;
$$;

CREATE OR REPLACE FUNCTION api_trabajadores_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  UPDATE trabajadores SET
    rut             = trim(COALESCE(p_datos->>'rut','')),
    nombre          = trim(COALESCE(p_datos->>'nombre','')),
    cargo           = trim(COALESCE(p_datos->>'cargo','')),
    telefono        = trim(COALESCE(p_datos->>'telefono','')),
    email           = trim(COALESCE(p_datos->>'email','')),
    estado          = COALESCE(NULLIF(trim(COALESCE(p_datos->>'estado','')), ''), 'Activo'),
    fecha_inicio    = NULLIF(trim(COALESCE(p_datos->>'fecha_inicio','')), '')::date,
    afp             = trim(COALESCE(p_datos->>'afp','')),
    salud           = COALESCE(NULLIF(trim(COALESCE(p_datos->>'salud','')), ''), 'Fonasa'),
    seguro_cesantia = COALESCE(NULLIF(trim(COALESCE(p_datos->>'seguro_cesantia','')), ''), 'No'),
    sueldo_base     = COALESCE((p_datos->>'sueldo_base')::numeric, 0),
    comisiones      = COALESCE((p_datos->>'comisiones')::numeric, 0)
  WHERE id = (p_datos->>'id')::int;
  RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('__error', 'Ya existe un trabajador con ese RUT', '__status', 409);
END;
$$;

-- ---------------------------------------------------------------
-- usuarios (todas las acciones exigen admin; se valida en el dispatcher)
-- ---------------------------------------------------------------
-- Nunca se devuelve clave_hash.
CREATE OR REPLACE FUNCTION api_usuarios_list()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(u ORDER BY u.nombre), '[]'::jsonb) FROM (
    SELECT id, rut, nombre, rol, estado, created_at FROM usuarios
  ) u;
$$;

-- gen_salt('bf', 10) produce un hash $2a$ con el mismo coste 10 que usaba
-- PHP, y es el prefijo que pgcrypto puede verificar (ver 0006).
CREATE OR REPLACE FUNCTION api_usuarios_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, extensions AS $$
DECLARE
  v_clave text := COALESCE(p_datos->>'clave', '');
  v_id    int;
BEGIN
  IF length(v_clave) < 6 THEN
    RETURN jsonb_build_object('__error', 'Clave mínimo 6 caracteres', '__status', 400);
  END IF;

  INSERT INTO usuarios (rut, nombre, clave_hash, rol, estado)
  VALUES (
    trim(COALESCE(p_datos->>'rut','')),
    trim(COALESCE(p_datos->>'nombre','')),
    crypt(v_clave, gen_salt('bf', 10)),
    CASE WHEN p_datos->>'rol' IN ('admin','operador') THEN p_datos->>'rol' ELSE 'operador' END,
    'activo'
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('__error', 'RUT ya registrado', '__status', 409);
END;
$$;

CREATE OR REPLACE FUNCTION api_usuarios_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, extensions AS $$
DECLARE
  v_id    int  := (p_datos->>'id')::int;
  v_clave text := COALESCE(p_datos->>'clave', '');
BEGIN
  UPDATE usuarios SET
    rut    = trim(COALESCE(p_datos->>'rut','')),
    nombre = trim(COALESCE(p_datos->>'nombre','')),
    rol    = CASE WHEN p_datos->>'rol' IN ('admin','operador') THEN p_datos->>'rol' ELSE 'operador' END,
    estado = CASE WHEN p_datos->>'estado' IN ('activo','inactivo') THEN p_datos->>'estado' ELSE 'activo' END
  WHERE id = v_id;

  -- La clave solo se cambia si viene y cumple el minimo, igual que el PHP.
  IF length(v_clave) >= 6 THEN
    UPDATE usuarios SET clave_hash = crypt(v_clave, gen_salt('bf', 10)) WHERE id = v_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('__error', 'RUT ya registrado', '__status', 409);
END;
$$;

-- ---------------------------------------------------------------
-- valor_proyecto
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION api_valor_proyecto_get(p_proyecto_id int)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_row jsonb;
BEGIN
  SELECT to_jsonb(v) INTO v_row FROM valor_proyecto v WHERE v.proyecto_id = p_proyecto_id;
  -- El PHP devolvia [] cuando no hay contrato; el frontend cuenta con eso.
  IF v_row IS NULL THEN RETURN '[]'::jsonb; END IF;

  RETURN v_row || jsonb_build_object('suma_adicionales', COALESCE((
    SELECT SUM(valor_total)::bigint FROM adicionales
     WHERE proyecto_id = p_proyecto_id AND deleted_at IS NULL), 0));
END;
$$;

-- El usuario ingresa el valor total y se guarda como valor_base; el total
-- efectivo lo recalcula sincronizar_valor() sumando los adicionales.
CREATE OR REPLACE FUNCTION api_valor_proyecto_save(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_pid   int := (p_datos->>'proyecto_id')::int;
  v_base  bigint := COALESCE((p_datos->>'valor_total')::bigint, 0);
  v_fecha date := NULLIF(trim(COALESCE(p_datos->>'fecha_contrato','')), '')::date;
BEGIN
  IF v_pid IS NULL OR v_pid = 0 THEN
    RETURN jsonb_build_object('__error', 'proyecto_id requerido', '__status', 400);
  END IF;

  IF EXISTS (SELECT 1 FROM valor_proyecto WHERE proyecto_id = v_pid) THEN
    UPDATE valor_proyecto SET valor_base = v_base, fecha_contrato = v_fecha
     WHERE proyecto_id = v_pid;
  ELSE
    INSERT INTO valor_proyecto (proyecto_id, valor_base, fecha_contrato)
    VALUES (v_pid, v_base, v_fecha);
  END IF;

  PERFORM sincronizar_valor(v_pid);
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Cierre de permisos. ALTER DEFAULT PRIVILEGES (0005) ya evita el GRANT a
-- PUBLIC en funciones nuevas, pero se deja explicito para no depender de que
-- la migracion corra con el mismo rol.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS firma
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname LIKE 'api\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.firma);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.firma);
  END LOOP;
END $$;
