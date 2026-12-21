// The average score is only shown on the homepage once there are enough reviews to mean something
const MIN_REVIEWS_FOR_AVERAGE = 5;

async function loadHomepageStats() {
    const stores = document.getElementById('home-verified-stores');
    const products = document.getElementById('home-product-count');
    const rating = document.getElementById('home-average-rating');
    try {
        const response = await API.get('/marketplace/stats');
        if (!response.success || !response.data) throw new Error('ไม่พบข้อมูลสถิติ');
        const data = response.data;
        stores.textContent = data.verified_stores.toLocaleString('th-TH');
        products.textContent = TJFormat.number(data.product_count);
        if (data.review_count >= MIN_REVIEWS_FOR_AVERAGE) {
            rating.textContent = TJFormat.rating(data.average_rating);
            document.getElementById('home-average-rating-label').textContent = `คะแนนเฉลี่ย (จาก ${TJFormat.number(data.review_count)} รีวิว)`;
            document.getElementById('home-average-rating-item').hidden = false;
        }
    } catch (error) {
        [stores, products].forEach(element => {
            element.textContent = '—';
            element.title = 'โหลดข้อมูลไม่สำเร็จ กรุณารีเฟรชหน้าอีกครั้ง';
        });
    }
}

loadHomepageStats();
