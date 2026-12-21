-- ==============================================================================
-- MIGRATION 2026-12-18: "Forgot password" by e-mail without an admin
--   password_resets.contact_by gains 'auto_email': a 6-digit code mailed at once (services/mailer.js),
--   valid 15 minutes, at most 5 wrong tries. Admin-issued codes ('call' | 'sms' | 'email') stay as the fallback.
-- Run after 20261218_password_reset_email.sql. Safe to run more than once. Does not change any existing data.
-- The app makes the same change itself on the next start (config/database.js).
-- ==============================================================================
SET NAMES utf8mb4;

ALTER TABLE password_resets
    MODIFY contact_by ENUM('call', 'sms', 'email', 'auto_email') NOT NULL DEFAULT 'call';
