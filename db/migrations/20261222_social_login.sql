-- ==============================================================================
-- MIGRATION 2026-12-22: Sign-in with Google / Facebook / LINE
--   1. users.email and users.password_hash may be NULL: a member who signs up with LINE may have no e-mail,
--      and a member who signs up with any of the three has no password until they set one.
--      UNIQUE on email stays (MariaDB allows many NULL values).
--   2. New table user_social_accounts (table 51): one row per outside account linked to a member.
-- Safe to run more than once. Does not change any existing data.
-- The app makes the same change itself on the next start (config/database.js and db/schema.sql).
-- ==============================================================================
SET NAMES utf8mb4;

ALTER TABLE users MODIFY email VARCHAR(191) NULL;
ALTER TABLE users MODIFY password_hash VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS user_social_accounts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    provider ENUM('google', 'facebook', 'line') NOT NULL,
    provider_user_id VARCHAR(191) NOT NULL,
    email VARCHAR(191) NULL,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    display_name VARCHAR(150) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_used_at DATETIME NULL,
    UNIQUE KEY uk_social_provider_user (provider, provider_user_id),
    KEY idx_social_user (user_id),
    CONSTRAINT fk_social_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
