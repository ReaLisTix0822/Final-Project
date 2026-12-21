-- Rollback of 20261218_password_reset_auto_email.sql
-- E-mailed code rows are removed first (they are short-lived, an admin never saw them), then the value is dropped.
SET NAMES utf8mb4;

DELETE FROM password_resets WHERE contact_by = 'auto_email';
ALTER TABLE password_resets
    MODIFY contact_by ENUM('call', 'sms', 'email') NOT NULL DEFAULT 'call';
