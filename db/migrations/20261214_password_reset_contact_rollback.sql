-- ROLLBACK for 20261214_password_reset_contact.sql (the app adds the column again on the next start unless its code is put back too)
ALTER TABLE password_resets DROP COLUMN IF EXISTS contact_by;
