-- ==============================================================================
-- MIGRATION 2026-12-18: e-mail as a way of contact for a member who forgot the password
--   password_resets.contact_by  'call' | 'sms' | 'email' (for members without a phone number,
--   an admin answers from their own mailbox to the e-mail of the account only)
-- Run after 20261214_password_reset_contact.sql. Safe to run more than once. Does not change any existing data.
-- The app makes the same change itself on the next start (config/database.js).
-- ==============================================================================
SET NAMES utf8mb4;

ALTER TABLE password_resets
    MODIFY contact_by ENUM('call', 'sms', 'email') NOT NULL DEFAULT 'call';
