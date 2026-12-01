-- 0015 — Endpoint de resumen del dashboard.
--
-- POR QUE EXISTE
--
-- La seccion 8.1 dice que el dashboard "debe pasar a un unico endpoint de
-- resumen en el servidor". La version anterior traia todos los proyectos,
-- costos, abonos y tareas completos y calculaba los saldos en el navegador;
-- eso esta en la lista de la seccion 17 y crece sin techo con la antiguedad
-- del taller.
--
-- Esta funcion devuelve, en UNA consulta, todo lo que el dashboard pinta:
--
--   cobrar_terminados   proyectos Finalizados con saldo por cobrar
--   cobrar_en_curso     En ejecucion o Pausados con saldo
--   proyectable         presupuestos en Borrador/Enviado mas proyectos
--                       en Planificacion
--   abiertos            los abiertos por fecha de termino mas cercana
--   mas_largo           el abierto de mayor duracion en dias habiles
--   carga               los tres encargados con mas proyectos abiertos
--   compromisos         deudas con cuota en los proximos 16 dias, y las
--                       ya vencidas
--   ultimo_presupuesto  el ultimo emitido
--
-- EL SALDO se calcula como en la seccion 9.2 y en el cxc de la 11:
--   max(0, max(0, valor_total - descuento) - cobrado)
-- El doble max no sobra: el interior evita que un descuento mayor que el
-- valor de negativo, y el exterior que un cliente que pago de mas reste
-- del saldo por cobrar del resto.
--
-- valor_total sale de valor_proyecto y cae a proyectos.valor_total si no
-- hay fila: hay proyectos antiguos sin registro de valor (seccion 12).

CREATE OR REPLACE FUNCTION public.api_dashboard_resumen()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoy date := hoy_santiago();
  v_res jsonb;
BEGIN
  WITH base AS (
    SELECT p.id, p.nombre, p.estado, p.tipo, p.avance,
           p.fecha_inicio, p.fecha_termino, p.fecha_cierre,
           c.nombre AS cliente_nombre,
           t.nombre AS encargado_nombre,
           t.id     AS encargado_id,
           GREATEST(0,
             GREATEST(0, COALESCE(vp.valor_total, p.valor_total, 0)
                         - CASE
                             WHEN p.descuento_tipo = 'porcentaje'
                              AND COALESCE(p.descuento_valor, 0) > 0
                               THEN round(COALESCE(vp.valor_total, p.valor_total, 0)
                                          * p.descuento_valor / 100)
                             WHEN p.descuento_tipo = 'monto'
                              AND COALESCE(p.descuento_valor, 0) > 0
                               THEN p.descuento_valor
                             ELSE 0 END)
             - COALESCE((SELECT sum(a.monto_recibido) FROM abonos a
                          WHERE a.proyecto_id = p.id AND a.deleted_at IS NULL), 0)
           ) AS saldo
      FROM proyectos p
      LEFT JOIN clientes c        ON c.id = p.cliente_id
      LEFT JOIN trabajadores t    ON t.id = p.encargado_id
      LEFT JOIN valor_proyecto vp ON vp.proyecto_id = p.id
     WHERE p.deleted_at IS NULL
  ),
  abiertos AS (
    SELECT * FROM base WHERE estado IN ('Planificación', 'En ejecución', 'Pausado')
  )
  SELECT jsonb_build_object(

    'cobrar_terminados', jsonb_build_object(
      'total', COALESCE((SELECT sum(saldo) FROM base
                          WHERE estado = 'Finalizado' AND saldo > 0), 0),
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                             'id', b.id, 'nombre', b.nombre,
                             'cliente_nombre', b.cliente_nombre, 'saldo', b.saldo)
                           ORDER BY b.saldo DESC)
                         FROM base b WHERE b.estado = 'Finalizado' AND b.saldo > 0),
                        '[]'::jsonb)),

    'cobrar_en_curso', jsonb_build_object(
      'total', COALESCE((SELECT sum(saldo) FROM base
                          WHERE estado IN ('En ejecución', 'Pausado') AND saldo > 0), 0),
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                             'id', b.id, 'nombre', b.nombre,
                             'cliente_nombre', b.cliente_nombre, 'saldo', b.saldo)
                           ORDER BY b.saldo DESC)
                         FROM base b
                        WHERE b.estado IN ('En ejecución', 'Pausado') AND b.saldo > 0),
                        '[]'::jsonb)),

    -- Proyectable: lo que todavia no es trabajo comprometido pero podria
    -- serlo. Presupuestos sin aprobar mas proyectos en Planificacion.
    'proyectable', jsonb_build_object(
      'total', COALESCE((SELECT sum(COALESCE(NULLIF(ps.total_venta, 0), ps.total, 0))
                           FROM presupuestos ps
                          WHERE ps.deleted_at IS NULL
                            AND ps.estado IN ('Borrador', 'Enviado')), 0)
             + COALESCE((SELECT sum(saldo) FROM base
                          WHERE estado = 'Planificación' AND saldo > 0), 0),
      'presupuestos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                    'id', ps.id, 'titulo', ps.titulo,
                                    'estado', ps.estado,
                                    'total', COALESCE(NULLIF(ps.total_venta, 0), ps.total, 0))
                                  ORDER BY ps.fecha DESC NULLS LAST)
                                FROM presupuestos ps
                               WHERE ps.deleted_at IS NULL
                                 AND ps.estado IN ('Borrador', 'Enviado')),
                               '[]'::jsonb),
      'en_planificacion', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                        'id', b.id, 'nombre', b.nombre, 'saldo', b.saldo)
                                      ORDER BY b.saldo DESC)
                                    FROM base b
                                   WHERE b.estado = 'Planificación' AND b.saldo > 0),
                                   '[]'::jsonb)),

    'abiertos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                              'id', a.id, 'nombre', a.nombre, 'estado', a.estado,
                              'avance', a.avance, 'tipo', a.tipo,
                              'cliente_nombre', a.cliente_nombre,
                              'encargado_nombre', a.encargado_nombre,
                              'fecha_termino', a.fecha_termino, 'saldo', a.saldo)
                            ORDER BY a.fecha_termino ASC NULLS LAST)
                          FROM abiertos a), '[]'::jsonb),

    -- El abierto que lleva mas dias habiles en marcha. Usa la fecha de
    -- inicio efectiva de la seccion 9.3: el hito 'Inicio' con fecha_real
    -- manda sobre proyectos.fecha_inicio.
    'mas_largo', (SELECT jsonb_build_object(
                      'id', a.id, 'nombre', a.nombre,
                      'dias', dias_habiles(COALESCE(
                          (SELECT f.fecha_real FROM fechas_hitos f
                            WHERE f.proyecto_id = a.id AND f.tipo_hito = 'Inicio'
                              AND f.fecha_real IS NOT NULL AND f.deleted_at IS NULL
                            LIMIT 1), a.fecha_inicio), NULL))
                    FROM abiertos a
                   WHERE a.fecha_inicio IS NOT NULL
                   ORDER BY dias_habiles(COALESCE(
                       (SELECT f.fecha_real FROM fechas_hitos f
                         WHERE f.proyecto_id = a.id AND f.tipo_hito = 'Inicio'
                           AND f.fecha_real IS NOT NULL AND f.deleted_at IS NULL
                         LIMIT 1), a.fecha_inicio), NULL) DESC
                   LIMIT 1),

    'carga', COALESCE((SELECT jsonb_agg(x) FROM (
                        SELECT COALESCE(a.encargado_nombre, 'Sin asignar') AS encargado,
                               count(*)::int AS proyectos
                          FROM abiertos a
                         GROUP BY 1 ORDER BY 2 DESC LIMIT 3) x), '[]'::jsonb),

    -- Compromisos: cuotas pendientes vencidas o que vencen en 16 dias.
    'compromisos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                 'deuda_id', d.id, 'acreedor', d.acreedor,
                                 'naturaleza', d.naturaleza, 'monto', cu.monto,
                                 'fecha_venc', cu.fecha_venc,
                                 'dias', (cu.fecha_venc - v_hoy))
                               ORDER BY cu.fecha_venc ASC)
                             FROM deuda_cuotas cu
                             JOIN deudas d ON d.id = cu.deuda_id
                            WHERE d.deleted_at IS NULL
                              AND cu.estado = 'Pendiente'
                              AND cu.fecha_venc <= v_hoy + 16), '[]'::jsonb),

    'ultimo_presupuesto', (SELECT jsonb_build_object(
                               'id', ps.id, 'titulo', ps.titulo, 'estado', ps.estado,
                               'fecha', ps.fecha,
                               'total', COALESCE(NULLIF(ps.total_venta, 0), ps.total, 0),
                               'cliente_nombre', cl.nombre)
                             FROM presupuestos ps
                             LEFT JOIN clientes cl ON cl.id = ps.cliente_id
                            WHERE ps.deleted_at IS NULL
                            ORDER BY ps.fecha DESC NULLS LAST, ps.id DESC
                            LIMIT 1)
  ) INTO v_res;

  RETURN v_res;
END;
$function$;

-- Invariante de la seccion 6: Postgres concede EXECUTE a PUBLIC al crear
-- una funcion. Sin este revoke, queda expuesta a cualquier rol.
REVOKE ALL ON FUNCTION public.api_dashboard_resumen() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.api_dashboard_resumen() TO service_role;
