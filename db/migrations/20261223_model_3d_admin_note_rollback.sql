-- ==============================================================================
-- ROLLBACK 2026-12-23: removes model_3d_requests.admin_note (admin-only failure notes are lost)
-- Safe to run more than once.
-- ==============================================================================
SET NAMES utf8mb4;
SET @tj_sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'model_3d_requests' AND column_name = 'admin_note') > 0, 'ALTER TABLE `model_3d_requests` DROP COLUMN `admin_note`', 'DO 0');
PREPARE tj_stmt FROM @tj_sql; EXECUTE tj_stmt; DEALLOCATE PREPARE tj_stmt;
