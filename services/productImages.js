// Description of a product's main image for people who cannot see it (product_images.alt_text).
// Needs the products table as "p" in the query.
const IMAGE_ALT_SQL = '(SELECT pi.alt_text FROM product_images pi WHERE pi.product_id = p.id AND pi.sort_order = 0 ORDER BY pi.id LIMIT 1)';

module.exports = { IMAGE_ALT_SQL };
