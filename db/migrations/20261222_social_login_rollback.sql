-- ==============================================================================
-- ROLLBACK of 20261222_social_login.sql
--   Removes user_social_accounts. Members who signed up with Google / Facebook / LINE keep their row in users
--   but can no longer sign in until they set a password.
--   users.email and users.password_hash can only go back to NOT NULL when no row has NULL there:
--   first check   SELECT id, full_name FROM users WHERE email IS NULL OR password_hash IS NULL
--   and fix or close those accounts, then run the two ALTER lines at the end by hand.
--   Remove the app code first, or the next start puts the table back (config/database.js).
-- ==============================================================================
SET NAMES utf8mb4;

DROP TABLE IF EXISTS user_social_accounts;

-- Run by hand only when the check above returns no rows:
-- ALTER TABLE users MODIFY email VARCHAR(191) NOT NULL
-- ALTER TABLE users MODIFY password_hash VARCHAR(255) NOT NULL
