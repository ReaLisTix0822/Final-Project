-- ==============================================================================
-- MIGRATION 2026-10-28: "ระยะห่างบรรทัด" (line height) in the accessibility menu
--   line_height  'normal' (the site's own) | 'loose' (2.0) | 'looser' (2.4)
-- Safe to run more than once. Does not delete or change any existing data.
--
-- Run (XAMPP):
--   /Applications/XAMPP/xamppfiles/bin/mysql -uroot inclusive_marketplace < db/migrations/20261028_accessibility_line_height.sql
-- ==============================================================================
SET NAMES utf8mb4;

ALTER TABLE accessibility_settings
    ADD COLUMN IF NOT EXISTS line_height VARCHAR(10) NOT NULL DEFAULT 'normal' COMMENT 'normal | loose (2.0) | looser (2.4)' AFTER font_size;
