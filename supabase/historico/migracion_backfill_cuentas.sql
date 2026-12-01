-- Backfill: asigna cuenta_id por defecto (según categoría) a los costos y
-- abonos existentes que aún no tienen una cuenta contable asignada.
-- Idempotente: solo toca filas con cuenta_id IS NULL, así que no pisa
-- ninguna reclasificación manual ya hecha. Seguro de re-ejecutar.

UPDATE costos c
JOIN pyg_cuentas pc ON pc.codigo='5.1.01'
SET c.cuenta_id=pc.id
WHERE c.cuenta_id IS NULL AND c.categoria='Materiales';

UPDATE costos c
JOIN pyg_cuentas pc ON pc.codigo='5.1.02'
SET c.cuenta_id=pc.id
WHERE c.cuenta_id IS NULL AND c.categoria='Mano de Obra';

UPDATE costos c
JOIN pyg_cuentas pc ON pc.codigo='5.1.03'
SET c.cuenta_id=pc.id
WHERE c.cuenta_id IS NULL AND c.categoria='Subcontratos';

-- Cajón por defecto para cualquier costo sin categoría reconocida.
UPDATE costos c
JOIN pyg_cuentas pc ON pc.codigo='5.1.04'
SET c.cuenta_id=pc.id
WHERE c.cuenta_id IS NULL;

-- Todos los abonos son cobros por servicio de fabricación.
UPDATE abonos a
JOIN pyg_cuentas pc ON pc.codigo='4.1.01'
SET a.cuenta_id=pc.id
WHERE a.cuenta_id IS NULL;
