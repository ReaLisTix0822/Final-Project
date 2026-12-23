-- ==============================================================================
-- ROLLBACK of 20261223_model_3d_requests.sql
--   Removes model_3d_requests (the request history). Models that were already published stay on their
--   products (products.model_3d_url and product_3d_models are not touched), and their .glb files stay
--   in public/uploads/models.
--   Remove the app code first, or the next start puts the table back (db/schema.sql).
-- ==============================================================================
SET NAMES utf8mb4;

DROP TABLE IF EXISTS model_3d_requests;
