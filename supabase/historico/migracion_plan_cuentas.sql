-- Migración: Integración Plan de Cuentas PYTEC
-- Agrega cuenta_id a tablas operativas

-- Costos
ALTER TABLE `costos` ADD `cuenta_id` INT UNSIGNED NULL DEFAULT NULL AFTER `proyecto_id`;
ALTER TABLE `costos` ADD INDEX `idx_cuenta` (`cuenta_id`);

-- Abonos
ALTER TABLE `abonos` ADD `cuenta_id` INT UNSIGNED NULL DEFAULT NULL AFTER `proyecto_id`;
ALTER TABLE `abonos` ADD INDEX `idx_cuenta` (`cuenta_id`);

-- Compras del proyecto
ALTER TABLE `compras_proyecto` ADD `cuenta_id` INT UNSIGNED NULL DEFAULT NULL AFTER `proyecto_id`;
ALTER TABLE `compras_proyecto` ADD INDEX `idx_cuenta` (`cuenta_id`);

-- Presupuestos
ALTER TABLE `presupuestos` ADD `cuenta_id` INT UNSIGNED NULL DEFAULT NULL AFTER `proyecto_id`;
ALTER TABLE `presupuestos` ADD INDEX `idx_cuenta` (`cuenta_id`);

-- Items de presupuesto (cuenta contable por item)
ALTER TABLE `presupuesto_items` ADD `cuenta_id` INT UNSIGNED NULL DEFAULT NULL AFTER `presupuesto_id`;
ALTER TABLE `presupuesto_items` ADD INDEX `idx_cuenta` (`cuenta_id`);
