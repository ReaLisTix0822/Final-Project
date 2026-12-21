-- ==============================================================================
-- MIGRATION 2026-12-14: how a member who forgot the password wants to be contacted
--   password_resets.contact_by  'call' (phone call) | 'sms' (for members who cannot use a phone call)
-- Run after 20261214_four_new_tables.sql. Safe to run more than once. Does not change any existing data.
-- The app adds the same column itself on the next start (config/database.js).
-- ==============================================================================
SET NAMES utf8mb4;

ALTER TABLE password_resets
    ADD COLUMN IF NOT EXISTS contact_by ENUM('call', 'sms') NOT NULL DEFAULT 'call' AFTER status;
