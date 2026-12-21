-- ROLLBACK for 20261218_password_reset_email.sql (the app widens the column again on the next start unless its code is put back too)
-- Requests that asked for e-mail fall back to a phone call.
UPDATE password_resets SET contact_by = 'call' WHERE contact_by = 'email';
ALTER TABLE password_resets
    MODIFY contact_by ENUM('call', 'sms') NOT NULL DEFAULT 'call';
