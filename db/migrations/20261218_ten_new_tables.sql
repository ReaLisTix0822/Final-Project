-- ==============================================================================
-- MIGRATION 2026-12-18: ten new tables (40 -> 50)
--   support_goal_updates      progress notes under a store's support goal
--   store_announcements       news from a store, followers are notified
--   review_votes              "this review was helpful"
--   product_tags              tag names
--   product_tag_map           which tags a product has
--   accessibility_feedback    accessibility problems reported from the accessibility menu
--   notification_preferences  which notifications a member wants (website and push)
--   push_subscriptions        browsers that receive push notifications
--   faqs                      questions and answers on the help page
--   site_announcements        a short notice on the home page
-- Existing tables and rows are not changed. Safe to run more than once.
-- The app also creates these tables by itself when it starts (db/schema.sql).
--
-- Run (Docker): import this file in phpMyAdmin, or restart the app: npm run docker:restart
-- Run (XAMPP):
--   /Applications/XAMPP/xamppfiles/bin/mysql -uroot inclusive_marketplace < db/migrations/20261218_ten_new_tables.sql
-- ==============================================================================
SET NAMES utf8mb4;

-- Support_Goal_Updates: short progress notes a store posts under its support goal
CREATE TABLE IF NOT EXISTS support_goal_updates (
    update_id INT AUTO_INCREMENT PRIMARY KEY,
    store_id INT NOT NULL,
    goal_id INT NULL,
    message VARCHAR(300) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_support_goal_updates_store (store_id, update_id),
    KEY idx_support_goal_updates_goal (goal_id),
    CONSTRAINT fk_support_goal_updates_store FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
    CONSTRAINT fk_support_goal_updates_goal FOREIGN KEY (goal_id) REFERENCES support_goals(goal_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Store_Announcements: news from a store, followers are notified
CREATE TABLE IF NOT EXISTS store_announcements (
    announcement_id INT AUTO_INCREMENT PRIMARY KEY,
    store_id INT NOT NULL,
    title VARCHAR(100) NOT NULL,
    body VARCHAR(500) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_store_announcements_store (store_id, announcement_id),
    CONSTRAINT fk_store_announcements_store FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Review_Votes: "this review was helpful", one vote per member and review
CREATE TABLE IF NOT EXISTS review_votes (
    vote_id INT AUTO_INCREMENT PRIMARY KEY,
    review_id INT NOT NULL,
    user_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_review_votes (review_id, user_id),
    KEY idx_review_votes_user (user_id),
    CONSTRAINT fk_review_votes_review FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE,
    CONSTRAINT fk_review_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Product_Tags: words a seller puts on products, each name once
CREATE TABLE IF NOT EXISTS product_tags (
    tag_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(30) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_product_tags_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Product_Tag_Map: which tags a product has (many-to-many)
CREATE TABLE IF NOT EXISTS product_tag_map (
    product_id INT NOT NULL,
    tag_id INT NOT NULL,
    PRIMARY KEY (product_id, tag_id),
    KEY idx_product_tag_map_tag (tag_id),
    CONSTRAINT fk_product_tag_map_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_product_tag_map_tag FOREIGN KEY (tag_id) REFERENCES product_tags(tag_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Accessibility_Feedback: accessibility problems reported from the accessibility menu
CREATE TABLE IF NOT EXISTS accessibility_feedback (
    feedback_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    category ENUM('visual', 'hearing', 'motor', 'cognitive', 'other') NOT NULL,
    page_url VARCHAR(255) NOT NULL DEFAULT '/',
    description VARCHAR(1000) NOT NULL,
    status ENUM('new', 'in_progress', 'resolved') NOT NULL DEFAULT 'new',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_accessibility_feedback_status (status, feedback_id),
    KEY idx_accessibility_feedback_user (user_id),
    CONSTRAINT fk_accessibility_feedback_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Notification_Preferences: which kinds of notification a member wants, in the website and as push
CREATE TABLE IF NOT EXISTS notification_preferences (
    pref_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    category ENUM('orders', 'messages', 'stores', 'reviews') NOT NULL,
    in_app BOOLEAN NOT NULL DEFAULT TRUE,
    push BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_notification_preferences (user_id, category),
    CONSTRAINT fk_notification_preferences_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Push_Subscriptions: browsers that receive push notifications (Web Push), one row per device
CREATE TABLE IF NOT EXISTS push_subscriptions (
    subscription_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    p256dh VARCHAR(255) NOT NULL,
    auth VARCHAR(100) NOT NULL,
    user_agent VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_push_subscriptions_endpoint (endpoint),
    KEY idx_push_subscriptions_user (user_id),
    CONSTRAINT fk_push_subscriptions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- FAQs: questions and answers on the help page, written by admins
CREATE TABLE IF NOT EXISTS faqs (
    faq_id INT AUTO_INCREMENT PRIMARY KEY,
    category VARCHAR(50) NOT NULL,
    question VARCHAR(200) NOT NULL,
    answer TEXT NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_faqs_published (is_published, category, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Site_Announcements: one short notice on the home page, set by admins for a date range
CREATE TABLE IF NOT EXISTS site_announcements (
    announcement_id INT AUTO_INCREMENT PRIMARY KEY,
    message VARCHAR(200) NOT NULL,
    link_url VARCHAR(255) NULL,
    starts_on DATE NOT NULL,
    ends_on DATE NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_site_announcements_active (is_active, starts_on),
    KEY idx_site_announcements_created_by (created_by),
    CONSTRAINT fk_site_announcements_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
