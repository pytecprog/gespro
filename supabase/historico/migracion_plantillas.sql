-- Migración: Productos Estándar (plantillas de producto en presupuestos)
-- Idempotente (seguro de ejecutar más de una vez).

-- Catálogo maestro de plantillas de producto (solo lo administra rol admin).
CREATE TABLE IF NOT EXISTS `pyg_plantillas` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `nombre` varchar(200) NOT NULL,
  `marca` varchar(100) DEFAULT NULL,
  `modelo` varchar(100) DEFAULT NULL,
  `generacion` varchar(100) DEFAULT NULL,
  `categoria` varchar(100) DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_activo` (`activo`),
  KEY `idx_nombre` (`nombre`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- BOM de cada plantilla: los insumos necesarios para armar 1 unidad del producto.
CREATE TABLE IF NOT EXISTS `pyg_plantilla_items` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `plantilla_id` int(10) unsigned NOT NULL,
  `descripcion` varchar(250) NOT NULL,
  `cantidad_unitaria` decimal(10,2) NOT NULL DEFAULT 1.00,
  `unidad` varchar(20) DEFAULT NULL,
  `valor_unitario` decimal(12,2) NOT NULL DEFAULT 0.00,
  `cuenta_id` int(10) unsigned DEFAULT NULL,
  `orden` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_plantilla` (`plantilla_id`),
  KEY `idx_cuenta` (`cuenta_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bloques: una plantilla cargada dentro de un presupuesto concreto.
-- nombre_producto es un snapshot del nombre de la plantilla al momento de cargar.
CREATE TABLE IF NOT EXISTS `pyg_presupuesto_productos` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `presupuesto_id` int(11) NOT NULL,
  `plantilla_id` int(10) unsigned DEFAULT NULL,
  `nombre_producto` varchar(200) NOT NULL,
  `cantidad` decimal(10,2) NOT NULL DEFAULT 1.00,
  `subtotal` decimal(14,2) NOT NULL DEFAULT 0.00,
  `orden` int(11) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_presupuesto` (`presupuesto_id`),
  KEY `idx_plantilla` (`plantilla_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Vínculo de cada línea del presupuesto con su bloque.
-- presupuesto_producto_id NULL = línea libre de siempre (comportamiento sin cambios).
-- cantidad_unitaria es un snapshot de la plantilla: permite recalcular al cambiar
-- la cantidad del bloque sin depender de la plantilla original (aislamiento).
ALTER TABLE `presupuesto_items` ADD COLUMN IF NOT EXISTS `presupuesto_producto_id` INT UNSIGNED NULL DEFAULT NULL AFTER `presupuesto_id`;
ALTER TABLE `presupuesto_items` ADD INDEX IF NOT EXISTS `idx_presup_producto` (`presupuesto_producto_id`);
ALTER TABLE `presupuesto_items` ADD COLUMN IF NOT EXISTS `modificado` TINYINT(1) NOT NULL DEFAULT 0 AFTER `presupuesto_producto_id`;
ALTER TABLE `presupuesto_items` ADD COLUMN IF NOT EXISTS `cantidad_unitaria` DECIMAL(10,2) NULL DEFAULT NULL AFTER `cantidad`;
