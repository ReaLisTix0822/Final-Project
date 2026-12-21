// sell.html: real counts from the database, and a dashboard link for a seller who is already signed in
(function () {
    async function loadSellStats() {
        const stores = document.getElementById('sell-verified-stores');
        const products = document.getElementById('sell-product-count');
        if (!stores || !products) return;
        try {
            const response = await API.get('/marketplace/stats');
            if (!response.success || !response.data) throw new Error('ไม่พบข้อมูลสถิติ');
            stores.textContent = TJFormat.number(response.data.verified_stores);
            products.textContent = TJFormat.number(response.data.product_count);
        } catch (error) {
            // Never show a made-up number: a dash and the reason
            [stores, products].forEach(element => {
                element.textContent = '—';
                element.title = 'โหลดข้อมูลไม่สำเร็จ กรุณารีเฟรชหน้าอีกครั้ง';
            });
        }
    }

    // A signed-in seller already has a shop (sellers can only sign in after approval)
    function showSellerShortcut() {
        const user = window.Auth?.getUser?.();
        if (user?.role !== 'seller') return;
        document.querySelectorAll('[data-sell-signup]').forEach(link => {
            link.href = '/seller-dashboard.html';
            link.textContent = 'ไปที่แดชบอร์ดร้านค้า';
        });
    }

    showSellerShortcut();
    loadSellStats();
})();
