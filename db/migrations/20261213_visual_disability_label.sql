-- ==============================================================================
-- MIGRATION 2026-12-13: one wording for the visual group on the whole website
--   disability_types.label (code 'visual')  'ผู้บกพร่องทางสายตา' -> 'ผู้บกพร่องทางการมองเห็น'
-- Safe to run more than once. Only this label changes (codes and stores stay the same).
--
-- Run (Docker): import this file in phpMyAdmin, database inclusive_marketplace
-- ==============================================================================
SET NAMES utf8mb4;

UPDATE disability_types SET label = 'ผู้บกพร่องทางการมองเห็น'
WHERE code = 'visual' AND label = 'ผู้บกพร่องทางสายตา';
