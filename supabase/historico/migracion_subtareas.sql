-- Migración: Subtareas + % de avance por tarea
-- Idempotente (seguro de ejecutar más de una vez).

ALTER TABLE `tareas` ADD COLUMN IF NOT EXISTS `tarea_padre_id` INT NULL DEFAULT NULL AFTER `proyecto_id`;
ALTER TABLE `tareas` ADD INDEX IF NOT EXISTS `idx_tarea_padre` (`tarea_padre_id`);

ALTER TABLE `tareas` ADD COLUMN IF NOT EXISTS `avance` TINYINT UNSIGNED NULL DEFAULT 0 AFTER `estado`;
