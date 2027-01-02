-- ==============================================================================
-- MIGRATION 2027-01-02: temporary image for products 1, 2 and 5
-- After 20261022_watermarked_images_placeholder.sql, photos with another website's watermark were uploaded again.
-- They are replaced by the temporary image until the shops upload their own photos
-- (seller dashboard > สินค้า > แก้ไข). Only these three files are touched, so a new photo is never overwritten.
-- The files are NOT deleted; to restore, set image_url back to the value below.
--
--   product 1 กระเป๋าสะพายผักตบชวาถักลายลูกแก้ว   /uploads/products/prod-1792907942332-640373304.jpg  (watermark "maha_saan.cm")
--   product 2 ชุดจานรองแก้วและถาดจัดโต๊ะสานไม้ไผ่  /uploads/products/prod-1792908281208-453578978.jpg  (logo "มหาสาน")
--   product 5 ถาดไม้จามจุรีทรงรีแกะสลักมือ           /uploads/products/prod-1792908185078-248476018.jpg  (faint orange text watermark)
--
-- Safe to run more than once.
--   docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" inclusive_marketplace' < db/migrations/20270102_watermarked_images_placeholder.sql
-- ==============================================================================
SET NAMES utf8mb4;

UPDATE products SET image_url = '/images/placeholders/product-pending.svg'
WHERE (id = 1 AND image_url = '/uploads/products/prod-1792907942332-640373304.jpg')
   OR (id = 2 AND image_url = '/uploads/products/prod-1792908281208-453578978.jpg')
   OR (id = 5 AND image_url = '/uploads/products/prod-1792908185078-248476018.jpg');

UPDATE product_images
SET image_url = '/images/placeholders/product-pending.svg', alt_text = CONCAT('ภาพชั่วคราว: ', (SELECT p.name FROM products p WHERE p.id = product_images.product_id))
WHERE image_url IN ('/uploads/products/prod-1792907942332-640373304.jpg',
                    '/uploads/products/prod-1792908281208-453578978.jpg',
                    '/uploads/products/prod-1792908185078-248476018.jpg');
