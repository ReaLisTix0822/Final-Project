-- ==============================================================================
-- MIGRATION 2026-12-23: model_3d_requests.admin_note
--   The full cause of a failed (or failed re-) generation, shown to admins only.
--   reject_reason keeps the text the seller sees.
-- Safe to run more than once. Does not change any existing data.
-- The app makes the same change itself on the next start (config/database.js ensureColumn).
-- ==============================================================================
SET NAMES utf8mb4;
SET @tj_sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'model_3d_requests' AND column_name = 'admin_note') = 0, 'ALTER TABLE `model_3d_requests` ADD COLUMN `admin_note` VARCHAR(300) NULL AFTER `reject_reason`', 'DO 0');
PREPARE tj_stmt FROM @tj_sql; EXECUTE tj_stmt; DEALLOCATE PREPARE tj_stmt;
