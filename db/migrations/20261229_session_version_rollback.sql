-- ==============================================================================
-- ROLLBACK 2026-12-29: removes users.session_version
-- Put the code back to the version before this feature first: the app adds the column again on start.
-- Devices signed out by a password change can use their old token again until it expires (7 days).
-- Safe to run more than once.
-- ==============================================================================
SET NAMES utf8mb4;
SET @tj_sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'session_version') > 0, 'ALTER TABLE `users` DROP COLUMN `session_version`', 'DO 0');
PREPARE tj_stmt FROM @tj_sql; EXECUTE tj_stmt; DEALLOCATE PREPARE tj_stmt;
