-- Cierra el acceso público vía PostgREST (claves anon / authenticated).
-- Sin políticas, a propósito: el único acceso válido es server-side con
-- service_role, que ignora RLS por diseño. Si algún día el frontend hablara
-- directo a Supabase, habría que añadir políticas explícitas por tabla.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
