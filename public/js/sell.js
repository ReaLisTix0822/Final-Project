// sell.html: real counts from the database, and sign-up buttons that follow the signed-in account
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

    // Sign-up buttons and the line under them, for the account that is signed in (`user` null = a visitor)
    function showSignupState(user, application) {
        const signup = '/login.html?tab=register&role=seller';   // opens the short form when a buyer is signed in (login.js startBecomeSeller)
        let [text, href, note] = ['สมัครเปิดร้าน', signup, ''];
        if (user?.role === 'seller') {
            // A signed-in seller already has a shop (sellers can only sign in after approval)
            [text, href] = ['ไปที่แดชบอร์ดร้านค้า', '/seller-dashboard.html'];
        } else if (user?.role === 'buyer') {
            text = 'เปิดร้านด้วยบัญชีนี้';
            if (application?.status === 'pending') {
                [text, href] = ['ดูสถานะคำขอในหน้าโปรไฟล์', '/profile.html'];
                note = `คำขอเปิดร้าน "${application.store_name}" กำลังรอผู้ดูแลตรวจสอบ ระหว่างนี้ยังซื้อสินค้าได้ตามปกติ`;
            } else if (application?.status === 'rejected') {
                text = 'แก้ไขและส่งคำขออีกครั้ง';
                note = `คำขอเปิดร้านไม่ผ่านการอนุมัติ${application.rejection_reason ? `: ${application.rejection_reason}` : ''}`;
            }
        }
        document.querySelectorAll('[data-sell-signup]').forEach(link => {
            link.href = href;
            link.textContent = text;
        });
        // Step 1: a link to sign in and come back; the same words without a link for a person who is signed in
        document.querySelectorAll('[data-sell-login]').forEach(link => { link.hidden = !!user; });
        document.querySelectorAll('[data-sell-signed-in]').forEach(words => { words.hidden = !user; });
        const status = document.getElementById('sell-application-status');
        if (status) status.textContent = note;
    }

    async function loadSignupState() {
        const savedUser = () => (window.Auth?.isLoggedIn() ? Auth.getUser() : null);
        const user = savedUser();
        // The saved user can hold an old store_application: only a fresh answer may show a status
        showSignupState(user, null);
        if (!user) return;
        const fresh = await Auth.checkCurrentUser();   // null = not loaded, or signed out because the session expired
        showSignupState(fresh || savedUser(), fresh?.store_application);
    }

    loadSignupState();
    loadSellStats();
})();
