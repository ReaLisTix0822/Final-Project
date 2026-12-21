-- ==============================================================================
-- MIGRATION 2026-12-14: four new tables
--   password_resets    "forgot password" with a one-time code from an admin
--   stock_movements    why the stock of a product changed
--   admin_actions      what admins did, and when
--   product_questions  public questions and answers on the product page
-- Existing tables and rows are not changed. Safe to run more than once.
-- The app also creates these tables by itself when it starts (db/schema.sql).
--
-- Run (Docker): import this file in phpMyAdmin, or restart the app: npm run docker:restart
-- Run (XAMPP):
--   /Applications/XAMPP/xamppfiles/bin/mysql -uroot inclusive_marketplace < db/migrations/20261214_four_new_tables.sql
-- ==============================================================================
SET NAMES utf8mb4;

-- Password_Resets: "forgot password". The website cannot send e-mail, so an admin checks who is asking
-- and hands over a one-time code. Only the bcrypt hash of the code is stored
CREATE TABLE IF NOT EXISTS password_resets (
    reset_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    status ENUM('requested', 'issued', 'used', 'cancelled') NOT NULL DEFAULT 'requested',
    code_hash VARCHAR(255) NULL,
    attempts INT NOT NULL DEFAULT 0,
    issued_by INT NULL,
    requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NULL,
    used_at DATETIME NULL,
    KEY idx_password_resets_user (user_id, status),
    KEY idx_password_resets_issued_by (issued_by),
    CONSTRAINT fk_password_resets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_password_resets_issued_by FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stock_Movements: one row for every change of products.stock, and the stock after it
CREATE TABLE IF NOT EXISTS stock_movements (
    movement_id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    change_qty INT NOT NULL,
    stock_after INT NOT NULL,
    reason ENUM('initial', 'sale', 'cancel', 'adjust') NOT NULL,
    order_id INT NULL,
    changed_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_stock_movements_product (product_id, movement_id),
    KEY idx_stock_movements_order (order_id),
    KEY idx_stock_movements_user (changed_by),
    CONSTRAINT fk_stock_movements_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_stock_movements_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
    CONSTRAINT fk_stock_movements_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Admin_Actions: what admins did. target_id has no foreign key because the target may be deleted
CREATE TABLE IF NOT EXISTS admin_actions (
    action_id INT AUTO_INCREMENT PRIMARY KEY,
    admin_id INT NOT NULL,
    action VARCHAR(40) NOT NULL,
    target_type VARCHAR(30) NOT NULL,
    target_id INT NOT NULL,
    detail VARCHAR(500) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_admin_actions_admin (admin_id),
    KEY idx_admin_actions_target (target_type, target_id),
    CONSTRAINT fk_admin_actions_admin FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Product_Questions: public questions and answers on the product page
CREATE TABLE IF NOT EXISTS product_questions (
    question_id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    user_id INT NOT NULL,
    question VARCHAR(500) NOT NULL,
    answer VARCHAR(1000) NULL,
    answered_by INT NULL,
    answered_at DATETIME NULL,
    is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_product_questions_product (product_id, is_hidden),
    KEY idx_product_questions_user (user_id),
    KEY idx_product_questions_answered_by (answered_by),
    CONSTRAINT fk_product_questions_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_product_questions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_product_questions_answered_by FOREIGN KEY (answered_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Opening balance: one row per product that has no history yet, from its stock right now
INSERT INTO stock_movements (product_id, change_qty, stock_after, reason)
SELECT p.id, p.stock, p.stock, 'initial' FROM products p
WHERE NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.product_id = p.id);
