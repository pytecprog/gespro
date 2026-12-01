-- Primera función de la API. Patrón para las demás.
--
-- SEGURIDAD, dos capas:
--
-- 1. SECURITY INVOKER (el valor por defecto, se deja explícito a propósito).
--    La función corre con los permisos de QUIEN la llama. Si alguien la
--    invoca con la clave anon, el SELECT de adentro choca con RLS y no
--    devuelve nada. Con SECURITY DEFINER pasaría lo contrario: sería un túnel
--    para saltarse RLS, anulando lo que 0002 acaba de cerrar.
--    REGLA: ninguna función api_* debe ser SECURITY DEFINER.
--
-- 2. REVOKE a PUBLIC (ver 0005), para que ni figure como invocable.
--
-- Los COUNT van con ::int porque Postgres los devuelve como bigint y el
-- cliente los recibiría como string; MariaDB daba un entero y el frontend
-- cuenta con eso.
CREATE OR REPLACE FUNCTION api_clientes_list()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(t ORDER BY t.nombre), '[]'::jsonb)
    FROM (
      SELECT c.*, COUNT(DISTINCT p.id)::int AS total_proyectos
        FROM clientes c
        LEFT JOIN proyectos p ON p.cliente_id = c.id AND p.deleted_at IS NULL
       WHERE c.deleted_at IS NULL
       GROUP BY c.id
    ) t;
$$;

REVOKE ALL ON FUNCTION api_clientes_list() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION api_clientes_list() TO service_role;
