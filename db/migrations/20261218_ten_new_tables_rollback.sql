-- ROLLBACK for 20261218_ten_new_tables.sql: DROPS the ten tables WITH THEIR DATA. Use only to undo the migration.
-- The app creates them again on the next start unless db/schema.sql is put back too.
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS product_tag_map;
DROP TABLE IF EXISTS product_tags;
DROP TABLE IF EXISTS review_votes;
DROP TABLE IF EXISTS support_goal_updates;
DROP TABLE IF EXISTS store_announcements;
DROP TABLE IF EXISTS accessibility_feedback;
DROP TABLE IF EXISTS notification_preferences;
DROP TABLE IF EXISTS push_subscriptions;
DROP TABLE IF EXISTS faqs;
DROP TABLE IF EXISTS site_announcements;
SET FOREIGN_KEY_CHECKS = 1;
