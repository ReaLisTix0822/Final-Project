-- ==============================================================================
-- MIGRATION 2027-01-02: free sample photos for products 1, 2 and 5
-- Run after 20270102_watermarked_images_placeholder.sql. Each photo carries the label "ภาพตัวอย่าง" and is used until
-- the shop uploads its own (seller dashboard > สินค้า > แก้ไข). Only the temporary image is replaced, never an uploaded photo.
-- Photographers and licences: /help.html#photo-credits
--
-- Safe to run more than once. To undo, set image_url back to /images/placeholders/product-pending.svg
--   docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" inclusive_marketplace' < db/migrations/20270102_watermarked_images_sample_photos.sql
-- ==============================================================================
SET NAMES utf8mb4;

UPDATE product_images
SET alt_text = CONCAT('ภาพตัวอย่าง: ', (SELECT p.name FROM products p WHERE p.id = product_images.product_id)),
    image_url = CASE product_id WHEN 1 THEN '/images/products/sample-woven-bag.jpg'
                                WHEN 2 THEN '/images/products/sample-bamboo-coaster.jpg'
                                ELSE '/images/products/sample-wooden-tray.jpg' END
WHERE product_id IN (1, 2, 5) AND image_url = '/images/placeholders/product-pending.svg';

UPDATE products
SET image_url = CASE id WHEN 1 THEN '/images/products/sample-woven-bag.jpg'
                        WHEN 2 THEN '/images/products/sample-bamboo-coaster.jpg'
                        ELSE '/images/products/sample-wooden-tray.jpg' END
WHERE id IN (1, 2, 5) AND image_url = '/images/placeholders/product-pending.svg';
