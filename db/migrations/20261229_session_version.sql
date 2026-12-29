-- ==============================================================================
-- MIGRATION 2026-12-29: users.session_version
--   Goes up by one when the member changes their password. A sign-in token carries the number it was
--   made with, so every token from before the change is refused (middleware/auth.js).
-- Safe to run more than once. Does not change any existing data and signs nobody out.
-- The app makes the same change itself on the next start (config/database.js ensureColumn).
-- ==============================================================================
SET NAMES utf8mb4;
SET @tj_sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'session_version') = 0, 'ALTER TABLE `users` ADD COLUMN `session_version` INT NOT NULL DEFAULT 0 AFTER `deleted_at`', 'DO 0');
PREPARE tj_stmt FROM @tj_sql; EXECUTE tj_stmt; DEALLOCATE PREPARE tj_stmt;
