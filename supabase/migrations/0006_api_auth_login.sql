-- Normaliza el prefijo bcrypt de $2y$ (lo que genera password_hash de PHP) a
-- $2a$, el único que entiende pgcrypto. Es el mismo algoritmo: el 2y fue un
-- marcador de versión de PHP y el digest es idéntico.
--
-- Verificado antes de aplicarlo: pgcrypto da false con $2y$ y true con $2a$
-- para la MISMA clave. Sin esta normalización el login habría fallado con la
-- contraseña correcta.
--
-- Solo se toca Postgres; MariaDB local queda intacta como respaldo.
UPDATE usuarios
   SET clave_hash = overlay(clave_hash placing '2a' from 2 for 2)
 WHERE clave_hash LIKE '$2y$%';

-- Login. Devuelve {ok:true, user:{...}} o {ok:false, status:N, error:"..."}.
-- Vive en Postgres y no en TypeScript para poder probarlo sin despliegue, y
-- porque deja el límite de intentos y la verificación del hash en una sola
-- operación atómica.
CREATE OR REPLACE FUNCTION api_auth_login(p_rut text, p_clave text, p_ip text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions
AS $fn$
DECLARE
  v_fallidos int;
  v_usuario  usuarios;
  v_hash     text;
  v_valido   boolean;
BEGIN
  IF coalesce(p_rut,'') = '' OR coalesce(p_clave,'') = '' THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'RUT y clave requeridos');
  END IF;

  SELECT COUNT(*) INTO v_fallidos
    FROM login_intentos
   WHERE rut = p_rut AND exitoso = false
     AND creado_en > now() - interval '15 minutes';

  IF v_fallidos >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'status', 429,
      'error', 'Demasiados intentos fallidos. Espera 15 minutos.');
  END IF;

  SELECT * INTO v_usuario FROM usuarios WHERE rut = p_rut LIMIT 1;

  -- Se compara SIEMPRE, incluso sin usuario, contra un hash ficticio válido.
  -- Si solo se comparara cuando el RUT existe, el tiempo de respuesta
  -- revelaría qué RUT están registrados.
  -- El guard v_usuario.id IS NOT NULL es lo que impide que la clave de ese
  -- hash ficticio sirva para entrar (probado).
  v_hash := coalesce(v_usuario.clave_hash,
                     '$2a$10$8MWJwBWdE1pNs03BjZnCquKFpnLRJN8UkUJEojNcHyKCUvLtZbwGK');
  v_valido := (crypt(p_clave, v_hash) = v_hash)
              AND v_usuario.id IS NOT NULL
              AND v_usuario.estado = 'activo';

  INSERT INTO login_intentos (rut, exitoso, ip) VALUES (p_rut, v_valido, p_ip);

  IF NOT v_valido THEN
    -- Mismo mensaje para RUT inexistente y clave mala: no se revela qué RUT existen.
    RETURN jsonb_build_object('ok', false, 'status', 401, 'error', 'RUT o clave incorrectos');
  END IF;

  RETURN jsonb_build_object('ok', true, 'user', jsonb_build_object(
    'id', v_usuario.id, 'rut', v_usuario.rut,
    'nombre', v_usuario.nombre, 'rol', v_usuario.rol));
END;
$fn$;

REVOKE ALL ON FUNCTION api_auth_login(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api_auth_login(text, text, text) TO service_role;
