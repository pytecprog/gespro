-- IMPORTANTE: revocar EXECUTE a anon/authenticated NO basta. Postgres concede
-- EXECUTE a PUBLIC al crear una función, y anon lo hereda de ahí. Detectado
-- probando: la llamada con clave anon devolvía HTTP 200 en vez de ser
-- rechazada (los datos sí estaban a salvo, porque SECURITY INVOKER hacía que
-- RLS bloqueara el SELECT interno, pero la función figuraba invocable).
REVOKE ALL ON FUNCTION api_clientes_list() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_clientes_list() TO service_role;

-- Que las funciones api_* futuras nazcan cerradas, en vez de depender de que
-- cada migración se acuerde de revocar.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

REVOKE ALL ON FUNCTION purgar_login_intentos() FROM PUBLIC;
