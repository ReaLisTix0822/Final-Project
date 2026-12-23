-- ==============================================================================
-- MIGRATION 2026-12-23: 3D model requests (Tripo AI)
--   New table model_3d_requests (table 52): a seller asks for a 3D model of one of their products,
--   an admin generates it with Tripo AI, checks it and publishes it to the product page.
-- Safe to run more than once. Does not change any existing data.
-- The app makes the same change itself on the next start (db/schema.sql).
-- ==============================================================================
SET NAMES utf8mb4;
CREATE TABLE IF NOT EXISTS model_3d_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    requested_by INT NOT NULL,
    image_urls TEXT NOT NULL,
    view_labels TEXT NOT NULL,
    seller_note VARCHAR(300) NULL,
    status ENUM('pending', 'generating', 'ready', 'published', 'rejected', 'cancelled', 'failed') NOT NULL DEFAULT 'pending',
    tripo_task_id VARCHAR(100) NULL,
    progress INT NULL,
    model_url VARCHAR(255) NULL,
    reject_reason VARCHAR(300) NULL,
    handled_by INT NULL,
    generation_started_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_model3d_product_status (product_id, status),
    KEY idx_model3d_status (status),
    CONSTRAINT fk_model3d_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_model3d_requested_by FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_model3d_handled_by FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
