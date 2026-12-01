-- Lote 4: task_manager, ficha_tecnica, planos y referencias.
--
-- task_manager es el endpoint con mas logica de todo el sistema: las tareas
-- forman un arbol de dos niveles y el avance se propaga hacia arriba
-- (hoja -> tarea padre -> proyecto). Ese calculo vive aqui para que no pueda
-- desincronizarse segun por donde se entre.

-- ---------------------------------------------------------------- helpers

-- Valida contra una lista cerrada, con caida a un default. Replica el
-- in_array(...) ? ... : default del PHP y evita reventar contra los CHECK.
CREATE OR REPLACE FUNCTION uno_de(p_valor text, p_validos text[], p_defecto text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $$
  SELECT CASE WHEN p_valor = ANY(p_validos) THEN p_valor ELSE p_defecto END;
$$;

-- ----------------------------------------------------- arbol de tareas

-- Avance del proyecto: solo cuentan las tareas de primer nivel. Las
-- subtareas afectan el avance de su tarea padre, no el del proyecto; si
-- contaran, un proyecto con una tarea muy subdividida pesaria mas que otra.
CREATE OR REPLACE FUNCTION recalc_avance_proyecto(p_pid integer)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_total integer;
  v_comp  integer;
  v_av    integer;
BEGIN
  SELECT count(*) FILTER (WHERE true),
         count(*) FILTER (WHERE estado = 'Completada')
    INTO v_total, v_comp
    FROM tareas
   WHERE proyecto_id = p_pid AND tarea_padre_id IS NULL AND deleted_at IS NULL;

  v_av := CASE WHEN v_total > 0 THEN round((v_comp::numeric / v_total) * 100)
               ELSE 0 END;
  UPDATE proyectos SET avance = v_av WHERE id = p_pid;
  RETURN v_av;
END;
$fn$;

CREATE OR REPLACE FUNCTION hijos_info(p_padre_id integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'total',           count(*)::int,
    'completadas',     count(*) FILTER (WHERE estado = 'Completada')::int,
    'avance_promedio', COALESCE(round(avg(COALESCE(avance, 0)))::int, 0))
  FROM tareas
  WHERE tarea_padre_id = p_padre_id AND deleted_at IS NULL;
$$;

-- Estado y avance de una tarea padre derivados de sus hijas. Sin hijas no se
-- toca: queda como estaba (es el caso de una tarea que perdio sus subtareas).
CREATE OR REPLACE FUNCTION recalc_padre(p_padre_id integer)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_info jsonb := hijos_info(p_padre_id);
  v_tot  integer := (v_info->>'total')::int;
  v_comp integer := (v_info->>'completadas')::int;
  v_prom integer := (v_info->>'avance_promedio')::int;
BEGIN
  IF v_tot = 0 THEN RETURN; END IF;

  UPDATE tareas SET
    estado = CASE WHEN v_comp = v_tot THEN 'Completada'
                  WHEN v_comp > 0 OR v_prom > 0 THEN 'En curso'
                  ELSE 'Pendiente' END,
    avance = v_prom
  WHERE id = p_padre_id;
END;
$fn$;

-- Estado y avance finales de una tarea hoja, con los dos campos coherentes:
-- 100 implica Completada y Completada implica 100. Sin esto la UI puede
-- mostrar "Completada 60%".
CREATE OR REPLACE FUNCTION sincronizar_hoja(p_estado text, p_avance integer)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER AS $fn$
DECLARE
  v_av integer := greatest(0, least(100, COALESCE(p_avance, 0)));
BEGIN
  IF v_av >= 100 OR p_estado = 'Completada' THEN
    RETURN jsonb_build_object('estado', 'Completada', 'avance', 100);
  END IF;
  RETURN jsonb_build_object(
    'estado', CASE WHEN p_estado IN ('Pendiente','En curso') THEN p_estado
                   ELSE 'Pendiente' END,
    'avance', v_av);
END;
$fn$;

-- Aplica las reglas padre/hoja sobre una tarea, cascadea a su padre y
-- recalcula el proyecto. Devuelve el avance del proyecto.
CREATE OR REPLACE FUNCTION aplicar_reglas_y_guardar(
  p_id integer, p_pid integer, p_padre_id integer,
  p_estado text, p_avance integer)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_hijos jsonb := hijos_info(p_id);
  v_r     jsonb;
BEGIN
  IF (v_hijos->>'total')::int > 0 THEN
    -- Es tarea padre: su estado y avance se derivan de las hijas, no de lo
    -- que pidio el cliente.
    PERFORM recalc_padre(p_id);
  ELSE
    v_r := sincronizar_hoja(p_estado, p_avance);
    UPDATE tareas SET estado = v_r->>'estado',
                      avance = (v_r->>'avance')::int
     WHERE id = p_id;
  END IF;

  IF p_padre_id IS NOT NULL THEN PERFORM recalc_padre(p_padre_id); END IF;
  IF p_pid IS NULL OR p_pid = 0 THEN RETURN NULL; END IF;
  RETURN recalc_avance_proyecto(p_pid);
END;
$fn$;

-- ----------------------------------------------------------- task_manager

CREATE OR REPLACE FUNCTION api_task_manager_list(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY
           -- Con proyecto manda el orden manual; sin proyecto, la fecha.
           CASE WHEN p_proyecto_id IS NULL THEN f.fecha_inicio END NULLS LAST,
           CASE WHEN p_proyecto_id IS NULL THEN f.proyecto_id END,
           f.orden,
           CASE WHEN p_proyecto_id IS NOT NULL THEN f.fecha_inicio END NULLS LAST,
           f.id), '[]'::jsonb)
  FROM (
    SELECT t.*, tr.nombre AS responsable_nombre
    FROM tareas t
    LEFT JOIN trabajadores tr ON t.responsable_id = tr.id
    WHERE t.deleted_at IS NULL
      AND (p_proyecto_id IS NULL OR t.proyecto_id = a_entero(p_proyecto_id))
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_task_manager_create(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_desc   text := trim(COALESCE(p_datos->>'descripcion', ''));
  v_pid    integer := a_entero(p_datos->>'proyecto_id');
  v_padre  integer := NULLIF(a_entero(p_datos->>'tarea_padre_id'), 0);
  v_pp     integer;
  v_ppadre integer;
  v_r      jsonb;
  v_id     integer;
  v_av     integer;
BEGIN
  IF v_desc = '' THEN
    RETURN jsonb_build_object('__error', 'Descripción requerida', '__status', 400);
  END IF;

  IF v_padre IS NOT NULL THEN
    SELECT proyecto_id, tarea_padre_id INTO v_pp, v_ppadre
      FROM tareas WHERE id = v_padre;
    IF v_pp IS NULL OR v_pp <> v_pid THEN
      RETURN jsonb_build_object('__error', 'Tarea padre no válida', '__status', 400);
    END IF;
    -- Solo dos niveles: una subtarea no puede tener subtareas.
    IF v_ppadre IS NOT NULL THEN
      RETURN jsonb_build_object('__error', 'No se pueden anidar subtareas de subtareas',
                                '__status', 400);
    END IF;
  END IF;

  v_r := sincronizar_hoja(
    uno_de(p_datos->>'estado', ARRAY['Pendiente','En curso','Completada'], 'Pendiente'),
    a_entero(p_datos->>'avance'));

  INSERT INTO tareas (proyecto_id, tarea_padre_id, descripcion, responsable_id,
                      fecha_inicio, fecha_limite, duracion_dias, prioridad,
                      estado, avance, orden)
  VALUES (v_pid, v_padre, v_desc,
          NULLIF(a_entero(p_datos->>'responsable_id'), 0),
          a_fecha(p_datos->>'fecha_inicio'),
          a_fecha(p_datos->>'fecha_limite'),
          NULLIF(a_entero(p_datos->>'duracion_dias'), 0),
          uno_de(p_datos->>'prioridad', ARRAY['Normal','Alta','Urgente'], 'Normal'),
          v_r->>'estado', (v_r->>'avance')::int,
          a_entero(p_datos->>'orden'))
  RETURNING id INTO v_id;

  IF v_padre IS NOT NULL THEN PERFORM recalc_padre(v_padre); END IF;
  IF v_pid <> 0 THEN v_av := recalc_avance_proyecto(v_pid); END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'avance', v_av);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_task_manager_update(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_actual tareas;
  v_av     integer;
BEGIN
  SELECT * INTO v_actual FROM tareas WHERE id = v_id;
  IF v_actual.id IS NULL THEN
    RETURN jsonb_build_object('__error', 'Tarea no encontrada', '__status', 404);
  END IF;

  UPDATE tareas SET
    descripcion    = trim(COALESCE(p_datos->>'descripcion', '')),
    responsable_id = NULLIF(a_entero(p_datos->>'responsable_id'), 0),
    fecha_inicio   = a_fecha(p_datos->>'fecha_inicio'),
    fecha_limite   = a_fecha(p_datos->>'fecha_limite'),
    duracion_dias  = NULLIF(a_entero(p_datos->>'duracion_dias'), 0),
    prioridad      = uno_de(p_datos->>'prioridad',
                            ARRAY['Normal','Alta','Urgente'], 'Normal'),
    orden          = a_entero(p_datos->>'orden', v_actual.orden)
  WHERE id = v_id;

  v_av := aplicar_reglas_y_guardar(
    v_id, v_actual.proyecto_id, v_actual.tarea_padre_id,
    uno_de(p_datos->>'estado', ARRAY['Pendiente','En curso','Completada'], 'Pendiente'),
    a_entero(p_datos->>'avance', COALESCE(v_actual.avance, 0)));

  RETURN jsonb_build_object('ok', true, 'avance', v_av);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_task_manager_completar(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_actual tareas;
  v_pid    integer;
  v_hijos  jsonb;
  v_falta  integer;
  v_av     integer;
BEGIN
  SELECT * INTO v_actual FROM tareas WHERE id = v_id;
  IF v_actual.id IS NULL THEN
    RETURN jsonb_build_object('__error', 'Tarea no encontrada', '__status', 404);
  END IF;

  v_pid := COALESCE(NULLIF(a_entero(p_datos->>'proyecto_id'), 0), v_actual.proyecto_id);

  -- Una tarea padre no se puede cerrar con subtareas abiertas: el avance del
  -- proyecto quedaria contando como hecho trabajo que no esta hecho.
  v_hijos := hijos_info(v_id);
  v_falta := (v_hijos->>'total')::int - (v_hijos->>'completadas')::int;
  IF (v_hijos->>'total')::int > 0 AND v_falta > 0 THEN
    RETURN jsonb_build_object(
      '__error', 'No se puede completar: aún hay ' || v_falta || ' subtarea(s) pendiente(s)',
      '__status', 400);
  END IF;

  v_av := aplicar_reglas_y_guardar(v_id, v_pid, v_actual.tarea_padre_id,
                                   'Completada', 100);
  RETURN jsonb_build_object('ok', true, 'avance', v_av);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_task_manager_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_actual tareas;
  v_av     integer;
BEGIN
  IF v_id = 0 THEN
    RETURN jsonb_build_object('__error', 'ID no válido', '__status', 400);
  END IF;
  SELECT * INTO v_actual FROM tareas WHERE id = v_id;
  IF v_actual.id IS NULL THEN
    RETURN jsonb_build_object('__error', 'Tarea no encontrada', '__status', 404);
  END IF;

  -- Archivar una tarea padre arrastra sus subtareas: dejarlas sueltas las
  -- volveria invisibles pero seguirian contando en hijos_info.
  UPDATE tareas SET deleted_at = now() WHERE id = v_id;
  UPDATE tareas SET deleted_at = now()
   WHERE tarea_padre_id = v_id AND deleted_at IS NULL;

  IF v_actual.tarea_padre_id IS NOT NULL THEN
    PERFORM recalc_padre(v_actual.tarea_padre_id);
  END IF;
  IF v_actual.proyecto_id <> 0 THEN
    v_av := recalc_avance_proyecto(v_actual.proyecto_id);
  END IF;

  RETURN jsonb_build_object('ok', true, 'avance', v_av);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_task_manager_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id     integer := a_entero(p_datos->>'id');
  v_actual tareas;
  v_av     integer;
BEGIN
  SELECT * INTO v_actual FROM tareas WHERE id = v_id;
  IF v_actual.id IS NULL THEN
    RETURN jsonb_build_object('__error', 'Tarea no encontrada', '__status', 404);
  END IF;

  DELETE FROM tareas WHERE tarea_padre_id = v_id;
  DELETE FROM tareas WHERE id = v_id;

  IF v_actual.tarea_padre_id IS NOT NULL THEN
    PERFORM recalc_padre(v_actual.tarea_padre_id);
  END IF;
  IF v_actual.proyecto_id <> 0 THEN
    v_av := recalc_avance_proyecto(v_actual.proyecto_id);
  END IF;

  RETURN jsonb_build_object('ok', true, 'avance', v_av);
END;
$fn$;

-- Carga masiva desde la plantilla: lista de tareas, cada una con sus
-- subtareas. En Postgres toda la funcion es una sola transaccion, asi que el
-- beginTransaction/rollBack del PHP sobra: cualquier error aborta todo.
CREATE OR REPLACE FUNCTION api_task_manager_create_bulk(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid     integer := a_entero(p_datos->>'proyecto_id');
  v_tareas  jsonb := COALESCE(p_datos->'tareas', '[]'::jsonb);
  v_t       jsonb;
  v_sub     jsonb;
  v_desc    text;
  v_sd      text;
  v_orden   integer := 0;
  v_sorden  integer;
  v_padre   integer;
  v_creadas integer := 0;
  v_subs    integer := 0;
  v_av      integer;
BEGIN
  IF v_pid = 0 THEN
    RETURN jsonb_build_object('__error', 'Proyecto no válido', '__status', 400);
  END IF;
  IF jsonb_typeof(v_tareas) <> 'array' OR jsonb_array_length(v_tareas) = 0 THEN
    RETURN jsonb_build_object('__error', 'No hay tareas para cargar', '__status', 400);
  END IF;
  IF jsonb_array_length(v_tareas) > 200 THEN
    RETURN jsonb_build_object('__error', 'Máximo 200 tareas de primer nivel por carga',
                              '__status', 400);
  END IF;

  FOR v_t IN SELECT * FROM jsonb_array_elements(v_tareas) LOOP
    v_desc := trim(COALESCE(v_t->>'descripcion', ''));
    CONTINUE WHEN v_desc = '';

    INSERT INTO tareas (proyecto_id, descripcion, prioridad, estado, avance, orden)
    VALUES (v_pid, v_desc, 'Normal', 'Pendiente', 0, v_orden)
    RETURNING id INTO v_padre;
    v_orden := v_orden + 1;
    v_creadas := v_creadas + 1;

    v_sorden := 0;
    IF jsonb_typeof(v_t->'subtareas') = 'array' THEN
      FOR v_sub IN SELECT * FROM jsonb_array_elements(v_t->'subtareas') LOOP
        v_sd := trim(COALESCE(
          CASE WHEN jsonb_typeof(v_sub) = 'string' THEN v_sub #>> '{}'
               ELSE v_sub->>'descripcion' END, ''));
        CONTINUE WHEN v_sd = '';
        INSERT INTO tareas (proyecto_id, tarea_padre_id, descripcion, prioridad,
                            estado, avance, orden)
        VALUES (v_pid, v_padre, v_sd, 'Normal', 'Pendiente', 0, v_sorden);
        v_sorden := v_sorden + 1;
        v_subs := v_subs + 1;
      END LOOP;
    END IF;

    IF v_sorden > 0 THEN PERFORM recalc_padre(v_padre); END IF;
  END LOOP;

  IF v_creadas = 0 THEN
    RETURN jsonb_build_object('__error', 'No hay descripciones válidas para cargar',
                              '__status', 400);
  END IF;

  v_av := recalc_avance_proyecto(v_pid);
  RETURN jsonb_build_object('ok', true, 'creadas', v_creadas,
                            'subtareas', v_subs, 'avance', v_av);
END;
$fn$;

-- ---------------------------------------------------------- ficha_tecnica

-- La ficha se devuelve anidada (familias con sus campos) en una sola
-- consulta, en vez del N+1 que hacia el PHP (un SELECT por familia).
CREATE OR REPLACE FUNCTION api_ficha_tecnica_get(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid integer := a_entero(p_proyecto_id);
BEGIN
  IF v_pid = 0 THEN
    RETURN jsonb_build_object('__error', 'proyecto_id requerido', '__status', 400);
  END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(fam ORDER BY fam.orden, fam.id), '[]'::jsonb)
    FROM (
      SELECT f.*,
             COALESCE((
               SELECT jsonb_agg(c ORDER BY c.orden, c.id)
               FROM (SELECT * FROM ficha_campos WHERE familia_id = f.id) c
             ), '[]'::jsonb) AS campos
      FROM ficha_familias f
      WHERE f.proyecto_id = v_pid
    ) fam
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION api_ficha_tecnica_crear_familia(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid    integer := a_entero(p_datos->>'proyecto_id');
  v_nombre text := trim(COALESCE(p_datos->>'nombre', ''));
  v_id     integer;
BEGIN
  IF v_pid = 0 OR v_nombre = '' THEN
    RETURN jsonb_build_object('__error', 'Datos requeridos', '__status', 400);
  END IF;

  INSERT INTO ficha_familias (proyecto_id, nombre, orden)
  VALUES (v_pid, v_nombre,
          (SELECT COALESCE(max(orden), 0) + 1 FROM ficha_familias
            WHERE proyecto_id = v_pid))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_ficha_tecnica_update_familia(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE ficha_familias SET nombre = trim(COALESCE(p_datos->>'nombre', ''))
     WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

-- El ON DELETE CASCADE del esquema se lleva los campos de la familia.
CREATE OR REPLACE FUNCTION api_ficha_tecnica_delete_familia(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (
    DELETE FROM ficha_familias WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_ficha_tecnica_crear_campo(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_fid   integer := a_entero(p_datos->>'familia_id');
  v_pid   integer := a_entero(p_datos->>'proyecto_id');
  v_campo text := trim(COALESCE(p_datos->>'campo', ''));
  v_id    integer;
BEGIN
  IF v_fid = 0 OR v_pid = 0 OR v_campo = '' THEN
    RETURN jsonb_build_object('__error', 'Datos requeridos', '__status', 400);
  END IF;

  INSERT INTO ficha_campos (familia_id, proyecto_id, campo, valor, orden)
  VALUES (v_fid, v_pid, v_campo, trim(COALESCE(p_datos->>'valor', '')),
          (SELECT COALESCE(max(orden), 0) + 1 FROM ficha_campos
            WHERE familia_id = v_fid))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_ficha_tecnica_update_campo(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE ficha_campos SET campo = trim(COALESCE(p_datos->>'campo', '')),
                            valor = trim(COALESCE(p_datos->>'valor', ''))
     WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_ficha_tecnica_delete_campo(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (
    DELETE FROM ficha_campos WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

-- ----------------------------------------------------------------- planos

CREATE OR REPLACE FUNCTION api_planos_list(p_proyecto_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.created_at DESC), '[]'::jsonb)
  FROM (SELECT * FROM planos WHERE proyecto_id = a_entero(p_proyecto_id)) f;
$$;

-- Registra un plano ya subido a Storage. La subida en si la hace el cliente
-- contra Storage (una Vercel Function tiene un limite de 4,5 MB de cuerpo y
-- pasar el archivo por ahi no aporta nada); aqui solo queda el metadato.
CREATE OR REPLACE FUNCTION api_planos_registrar(p_datos jsonb, p_usuario_id integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_pid    integer := a_entero(p_datos->>'proyecto_id');
  v_nombre text := trim(COALESCE(p_datos->>'nombre_personalizado',
                                 p_datos->>'nombre_orig', ''));
  v_disco  text := trim(COALESCE(p_datos->>'nombre_disco', ''));
  v_id     integer;
BEGIN
  IF v_pid = 0 OR v_disco = '' THEN
    RETURN jsonb_build_object('__error', 'Datos incompletos', '__status', 400);
  END IF;
  IF v_nombre = '' THEN
    RETURN jsonb_build_object('__error', 'El nombre es obligatorio', '__status', 400);
  END IF;

  INSERT INTO planos (proyecto_id, nombre_orig, nombre_disco, tipo_archivo,
                      tamano_kb, subido_por)
  VALUES (v_pid, v_nombre, v_disco,
          left(trim(COALESCE(p_datos->>'tipo_archivo', '')), 10),
          a_entero(p_datos->>'tamano_kb'),
          NULLIF(p_usuario_id, 0))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'nombre_disco', v_disco);
END;
$fn$;

-- Devuelve nombre_disco para que el dispatcher borre tambien el objeto de
-- Storage: sin eso el archivo quedaria huerfano ocupando espacio.
CREATE OR REPLACE FUNCTION api_planos_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_disco text;
BEGIN
  DELETE FROM planos WHERE id = a_entero(p_datos->>'id')
  RETURNING nombre_disco INTO v_disco;
  RETURN jsonb_build_object('ok', true, 'nombre_disco', v_disco);
END;
$fn$;

-- ------------------------------------------------------------ referencias

-- LIKE en MySQL es insensible a mayusculas por el collation por defecto; en
-- Postgres no. Se usa ILIKE para que la busqueda siga comportandose igual.
CREATE OR REPLACE FUNCTION api_referencias_list(p_tipo text DEFAULT NULL,
                                                p_familia text DEFAULT NULL,
                                                p_q text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.created_at DESC), '[]'::jsonb)
  FROM (
    SELECT r.*, u.nombre AS creado_nombre
    FROM referencias r
    LEFT JOIN usuarios u ON r.creado_por = u.id
    WHERE r.deleted_at IS NULL
      AND (COALESCE(p_tipo, '') = ''    OR r.tipo = p_tipo)
      AND (COALESCE(p_familia, '') = '' OR r.familia = p_familia)
      AND (COALESCE(p_q, '') = '' OR
           r.titulo ILIKE '%' || p_q || '%' OR
           COALESCE(r.tags, '')  ILIKE '%' || p_q || '%' OR
           COALESCE(r.notas, '') ILIKE '%' || p_q || '%')
  ) f;
$$;

CREATE OR REPLACE FUNCTION api_referencias_get(p_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_r jsonb;
BEGIN
  SELECT to_jsonb(r) INTO v_r FROM referencias r
   WHERE r.id = a_entero(p_id) AND r.deleted_at IS NULL;
  IF v_r IS NULL THEN
    RETURN jsonb_build_object('__error', 'No encontrado', '__status', 404);
  END IF;
  RETURN v_r;
END;
$fn$;

CREATE OR REPLACE FUNCTION api_referencias_create(p_datos jsonb, p_usuario_id integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_titulo text := trim(COALESCE(p_datos->>'titulo', ''));
  v_url    text := trim(COALESCE(p_datos->>'url', ''));
  v_id     integer;
BEGIN
  IF v_titulo = '' THEN
    RETURN jsonb_build_object('__error', 'El título es obligatorio', '__status', 400);
  END IF;
  IF v_url = '' THEN
    RETURN jsonb_build_object('__error', 'La URL es obligatoria', '__status', 400);
  END IF;

  INSERT INTO referencias (titulo, url, tipo, familia, tags, notas, resumen_ia,
                           creado_por)
  VALUES (v_titulo, v_url,
          uno_de(p_datos->>'tipo',
                 ARRAY['Link','Proveedor','Tutorial','Ejemplo','Otros'], 'Link'),
          uno_de(p_datos->>'familia',
                 ARRAY['Overland','Camper','Muebles','Proyectos Especiales','Otros'],
                 'Otros'),
          trim(COALESCE(p_datos->>'tags', '')),
          trim(COALESCE(p_datos->>'notas', '')),
          trim(COALESCE(p_datos->>'resumen_ia', '')),
          NULLIF(p_usuario_id, 0))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION api_referencias_update(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE referencias SET
      titulo     = trim(COALESCE(p_datos->>'titulo', '')),
      url        = trim(COALESCE(p_datos->>'url', '')),
      tipo       = uno_de(p_datos->>'tipo',
                     ARRAY['Link','Proveedor','Tutorial','Ejemplo','Otros'], 'Link'),
      familia    = uno_de(p_datos->>'familia',
                     ARRAY['Overland','Camper','Muebles','Proyectos Especiales','Otros'],
                     'Otros'),
      tags       = trim(COALESCE(p_datos->>'tags', '')),
      notas      = trim(COALESCE(p_datos->>'notas', '')),
      resumen_ia = trim(COALESCE(p_datos->>'resumen_ia', ''))
    WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_referencias_archive(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE referencias SET deleted_at = now()
     WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_referencias_restore(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE referencias SET deleted_at = NULL
     WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_referencias_delete(p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  WITH d AS (
    DELETE FROM referencias WHERE id = a_entero(p_datos->>'id') RETURNING 1
  ) SELECT jsonb_build_object('ok', true) FROM (SELECT 1) z;
$$;

CREATE OR REPLACE FUNCTION api_referencias_trash()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(f ORDER BY f.deleted_at DESC), '[]'::jsonb)
  FROM (SELECT * FROM referencias WHERE deleted_at IS NOT NULL) f;
$$;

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
