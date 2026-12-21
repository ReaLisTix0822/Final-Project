-- ==============================================================================
-- ROLLBACK for 20261214_four_new_tables.sql
-- Removes the four tables and everything written in them. Other tables are not touched.
-- The app creates empty tables again on the next start unless db/schema.sql is put back too.
-- ==============================================================================
DROP TABLE IF EXISTS product_questions;
DROP TABLE IF EXISTS admin_actions;
DROP TABLE IF EXISTS stock_movements;
DROP TABLE IF EXISTS password_resets;
