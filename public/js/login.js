// ==============================================================================
// LOGIN & REGISTRATION CONTROLLER (MODERN AUTH & WCAG AA COMPLIANT)
// ==============================================================================

// ?redirect=… is only followed inside this site (a link could otherwise send people elsewhere after signing in)
function getSafeRedirect() {
    const value = new URLSearchParams(window.location.search).get('redirect');
    if (!value) return '';
    try {
        const url = new URL(value, window.location.origin);
        return url.origin === window.location.origin ? url.pathname + url.search + url.hash : '';
    } catch {
        return '';
    }
}

// Signed in: join the visitor cart with the account's cart, then go back to the page the person came from.
// A slow network never blocks the sign-in: the merge is retried on the next page.
async function leaveLoginPage(fallbackUrl, delay) {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const [added] = await Promise.all([
        Promise.race([window.Cart ? Cart.mergeAfterLogin() : 0, wait(4000).then(() => 0)]),
        wait(delay)
    ]);
    let target = getSafeRedirect() || fallbackUrl;
    // Older items from the account joined the order: show the cart first so nobody pays for something unexpected
    if (added > 0 && target.startsWith('/shipping.html')) {
        sessionStorage.setItem('cart_merge_notice', String(added));
        target = '/cart.html';
    }
    window.location.href = target;
}

// Real number of verified stores (same endpoint as the homepage); the sentence also works without it
async function showStoreCount() {
    const el = document.getElementById('login-store-count');
    if (!el) return;
    try {
        const { data } = await API.get('/marketplace/stats');
        if (data.verified_stores > 0) el.textContent = ` จาก ${TJFormat.number(data.verified_stores)} ร้านที่ยืนยันตัวตนแล้ว`;
    } catch { /* keep the sentence without a number */ }
}

function initLoginPage() {
    showStoreCount();
    const isLoggedIn = Auth.isLoggedIn();
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get('tab');
    const roleParam = urlParams.get('role');

    // A signed-in buyer who came to open a store: the seller form, without the account fields
    if (isLoggedIn && Auth.getUser().role === 'buyer' && tabParam === 'register' && roleParam === 'seller') {
        startBecomeSeller(Auth.getUser());
        return;
    }

    if (tabParam === 'register') {
        setAuthTab('register');
        if (roleParam === 'seller') {
            if (document.getElementById('reg-role-seller')) onRoleChange('seller');
        }
    }
    if (isLoggedIn) showSignedInBox();
    if (!isLoggedIn || window.location.hash.startsWith('#social=')) initSocialLogin();
}

// Signed in already: only a box that says so is shown. The saved session may be refused (password changed on
// another device), so the server is asked first; when it is refused the forms come back, as for a visitor.
async function showSignedInBox() {
    const card = document.querySelector('.auth-form-card');
    // The notice stays: it is where Auth.checkCurrentUser writes why the session was refused
    const hidden = Array.from(card.children).filter(child => !child.hidden && child.id !== 'login-notice');
    hidden.forEach(child => { child.hidden = true; });
    const box = document.createElement('div');
    box.id = 'already-logged-in-box';
    box.setAttribute('role', 'status');
    box.style.cssText = 'background:var(--color-success-soft); border:1.5px solid var(--color-divider); border-radius:16px; padding:1.25rem; margin-bottom:1.5rem; text-align:center;';
    box.innerHTML = '<p style="font-size:1rem; color:var(--color-success); margin:0;">กำลังตรวจสอบการเข้าสู่ระบบ…</p>';
    card.prepend(box);

    const check = Auth.checkCurrentUser();
    await Promise.race([check, new Promise(resolve => setTimeout(resolve, 4000))]);   // a slow network does not hold the page
    if (Auth.isLoggedIn()) {
        const user = Auth.getUser();
        const roleLabel = user.role === 'seller' ? 'ช่างฝีมือ/ผู้ขาย' : user.role === 'admin' ? 'ผู้ดูแลระบบ' : 'ผู้สนับสนุน/ผู้ซื้อ';
        const destUrl = user.role === 'seller' ? '/seller-dashboard.html' : user.role === 'admin' ? '/admin-dashboard.html' : '/index.html';
        box.innerHTML = `
            <h1 style="font-size:1.05rem; line-height:inherit; font-weight:700; color:var(--color-success); margin:0 0 4px;">
                คุณเข้าสู่ระบบแล้ว ในชื่อ <b>${String(user.full_name || user.email).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}</b> (${roleLabel})
            </h1>
            <p style="font-size: 1rem; color:var(--color-success); margin-bottom:12px;">
                คุณไม่จำเป็นต้องเข้าสู่ระบบซ้ำ สามารถไปยังแดชบอร์ด หรือออกจากระบบเพื่อเปลี่ยนบัญชีได้
            </p>
            <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap;">
                <a href="${destUrl}" class="btn btn-primary" style="padding:0.45rem 1.25rem; font-size: 1rem; font-weight:700; border-radius:var(--radius-full);">ไปยังแดชบอร์ด / ร้านค้า</a>
                <button type="button" onclick="Auth.logout()" class="btn btn-outline-dark" style="padding:0.45rem 1.1rem; font-size: 1rem; border-radius:var(--radius-full);">ออกจากระบบ</button>
            </div>
        `;
        await check;
        if (Auth.isLoggedIn()) return;
    }
    box.remove();
    hidden.forEach(child => { child.hidden = false; });
    if (socialTicket) setSocialSignupShown(true);   // back from Google / Facebook / LINE meanwhile: keep that step
    showDemoAccounts();
    if (!window.location.hash.startsWith('#social=')) initSocialLogin();
}

// ---------- Sign-in with Google / Facebook / LINE (js/social-login.js, routes/socialAuth.js) ----------
let socialTicket = null;

async function initSocialLogin() {
    if (typeof SocialLogin === 'undefined') return;
    const code = SocialLogin.readFragment('social');
    const startError = SocialLogin.readFragment('social-error');      // a fixed key from /start, never text
    const list = await SocialLogin.renderButtons(document.getElementById('social-login-box'), { purpose: 'login' });
    const reg = document.getElementById('social-register-box');
    await SocialLogin.renderButtons(reg, { purpose: 'register' });
    if (reg) reg.dataset.available = String(list.length > 0);
    syncRegisterSocial();
    // The trip to the provider drops ?redirect=…, so it waits in this tab until the person is back
    document.querySelectorAll('.social-btn').forEach(link => link.addEventListener('click', () => {
        const target = getSafeRedirect();
        if (target) sessionStorage.setItem('social_redirect', target); else sessionStorage.removeItem('social_redirect');
    }));
    if (code) await finishSocial(code);
    else if (startError) showLoginNotice('ไม่รองรับการเข้าสู่ระบบด้วยช่องทางนี้ กรุณาเลือกปุ่มที่มีในหน้านี้ หรือเข้าสู่ระบบด้วยอีเมล');
}

// Sign-up tab: the buttons make buyer accounts only (sellers need the store form)
function syncRegisterSocial() {
    const reg = document.getElementById('social-register-box');
    if (reg) reg.hidden = reg.dataset.available !== 'true' || isSeller() || !!becomeSeller;
}

function socialRedirect(fallback) {
    const target = sessionStorage.getItem('social_redirect');
    sessionStorage.removeItem('social_redirect');
    return target && target.startsWith('/') && !target.startsWith('//') ? target : fallback;
}

function showLoginNotice(message) {
    const notice = document.getElementById('login-notice');
    notice.textContent = message;
    notice.setAttribute('tabindex', '-1');
    notice.focus();
}

async function finishSocial(code) {
    const notice = document.getElementById('login-notice');
    notice.textContent = 'กำลังเข้าสู่ระบบ…';
    const { ok, data } = await SocialLogin.exchange(code);
    if (ok && data.needs_signup) {
        notice.textContent = '';
        showSocialSignup(data);
        return;
    }
    if (ok && data.token) {
        Auth.saveSession(data.token, data.user, data.store);
        notice.textContent = 'เข้าสู่ระบบสำเร็จ กำลังพาไปยังหน้าถัดไป';
        if (window.showToast) window.showToast('เข้าสู่ระบบสำเร็จ ยินดีต้อนรับสู่ระบบตลาดใจ', 'success');
        const home = data.user.role === 'seller' ? '/seller-dashboard.html' : data.user.role === 'admin' ? '/admin-dashboard.html' : '/index.html';
        await leaveLoginPage(socialRedirect(home), 800);
        return;
    }
    setAuthTab('login');
    if (data.email) document.getElementById('login-email').value = data.email;
    showLoginNotice(data.message || 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    // The e-mail has an account: someone who only remembers the button may not know its password
    if (data.email) {
        const forgot = document.createElement('button');
        forgot.type = 'button';
        forgot.className = 'forgot-password-link login-notice-action';
        forgot.textContent = 'จำรหัสผ่านไม่ได้? ตั้งรหัสผ่านใหม่ทางอีเมล';
        forgot.addEventListener('click', openForgotFlow);
        document.getElementById('login-notice').append(' ', forgot);
    }
}

function setSocialSignupShown(shown) {
    // The step's own heading ("ยืนยันการสมัครด้วย …") is the page heading meanwhile
    document.querySelector('.auth-card-header').hidden = shown;
    document.querySelector('.auth-segmented-tabs').hidden = shown;
    document.getElementById('login-panel').hidden = shown || document.getElementById('tab-login-btn').getAttribute('aria-selected') !== 'true';
    document.getElementById('register-panel').hidden = shown || document.getElementById('tab-register-btn').getAttribute('aria-selected') !== 'true';
    const demo = document.getElementById('quick-demo-container');
    if (demo && shown) demo.hidden = true;
    document.getElementById('social-signup').hidden = !shown;
    updateSellerRegistrationHeader();
}

function showSocialSignup(data) {
    socialTicket = data.ticket;
    document.getElementById('social-signup-title').textContent = `ยืนยันการสมัครด้วย ${data.provider_label}`;
    document.getElementById('social-name').value = data.name || '';
    // Only an e-mail the account will really get (the mock page never saves one)
    document.getElementById('social-email').textContent = data.email
        || `ไม่มีอีเมล (${data.mock ? 'โหมดจำลองไม่บันทึกอีเมล ' : ''}เข้าสู่ระบบด้วยปุ่ม ${data.provider_label} ได้เสมอ)`;
    setSocialSignupShown(true);
    document.getElementById('social-signup-title').focus();
}

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('social-signup-form');
    if (!form) return;
    const nameField = document.getElementById('social-name');
    const terms = document.getElementById('social-terms');
    form.addEventListener('submit', async e => {
        e.preventDefault();
        const valid = FormErrors.validate('social-error-summary', [
            { field: nameField, label: 'ชื่อ - นามสกุล', check: v => !v.trim() ? 'กรุณากรอกชื่อ-นามสกุล' : '' },
            { field: terms, label: 'นโยบายความเป็นส่วนตัว', check: (v, el) => !el.checked ? 'กรุณาติ๊กว่ารับทราบนโยบายความเป็นส่วนตัวแล้ว' : '' }
        ]);
        if (!valid) return;
        const button = document.getElementById('social-submit-btn');
        setSubmitBusy(button, 'กำลังสร้างบัญชี…');
        try {
            const res = await API.post('/auth/social/complete', { ticket: socialTicket, full_name: nameField.value.trim(), accept_terms: true });
            Auth.saveSession(res.token, res.user, res.store);
            document.getElementById('social-status').textContent = 'สร้างบัญชีสำเร็จ ยินดีต้อนรับสู่ตลาดใจ กำลังพาไปยังหน้าถัดไป';
            if (window.showToast) window.showToast('สร้างบัญชีสำเร็จ ยินดีต้อนรับสู่ตลาดใจ', 'success');
            await leaveLoginPage(socialRedirect('/index.html'), 1200);
        } catch (err) {
            setSubmitBusy(button, null);
            FormErrors.showMessage('social-error-summary', err.message || 'สร้างบัญชีไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
        }
    });
    document.getElementById('social-signup-cancel').addEventListener('click', () => {
        socialTicket = null;
        setSocialSignupShown(false);
        setAuthTab('login');
        document.getElementById('tab-login-btn').focus();
    });
});

// ---------- A signed-in buyer opens a store (POST /api/auth/become-seller) ----------
// Same seller form and checks as signing up, without the account fields. The account stays a buyer until approved.
let becomeSeller = null;

async function startBecomeSeller(user) {
    becomeSeller = { user };
    setAuthTab('register');
    onRoleChange('seller');
    document.querySelector('.auth-segmented-tabs').hidden = true;
    document.querySelector('#register-form .role-fieldset').hidden = true;
    document.getElementById('seller-account-title').hidden = true;
    ['reg-fullname', 'reg-email', 'reg-password'].forEach(id => {
        const field = document.getElementById(id);
        field.required = false;
        field.closest('.modern-form-group').hidden = true;
    });
    const terms = document.getElementById('reg-accept-terms');
    terms.required = false;
    terms.closest('.consent-check').hidden = true;
    document.getElementById('reg-accept-terms-error').hidden = true;
    document.getElementById('reg-phone').closest('.modern-form-group').hidden = true;
    // Without the account section the store sections are steps 1 and 2, and the only name field is the store's
    document.querySelector('#seller-fields-title span').textContent = '1. ข้อมูลร้านค้า';
    document.querySelector('#register-form .reg-docs-title').textContent = '2. เอกสารยืนยันตัวตน';
    document.querySelector('#voice-input-note span').textContent = 'กดปุ่มไมค์ท้ายช่องชื่อร้านเพื่อพูดแทนการพิมพ์ ตลาดใจไม่เก็บเสียงของคุณ';
    setBreadcrumb();
    syncRegisterSocial();
    updateSellerRegistrationHeader();
    try {
        const me = await API.get('/auth/me');
        becomeSeller.user = me.user;
        // Asked only when the account has no phone yet (admins call back about the application)
        document.getElementById('reg-phone').closest('.modern-form-group').hidden = !!me.user.phone;
        const application = me.user.store_application;
        if (application && application.status === 'pending') {
            showBecomeSellerDone('คุณส่งคำขอเปิดร้านไว้แล้ว กำลังรอผู้ดูแลตรวจสอบ ระหว่างนี้ยังซื้อสินค้าได้ตามปกติ', application.store_name, 'คำขอเปิดร้านรอตรวจสอบ');
        } else if (application && application.status === 'rejected') {
            document.getElementById('login-notice').textContent = `คำขอครั้งก่อนไม่ผ่านการอนุมัติ${application.rejection_reason ? `: ${application.rejection_reason}` : ''} แก้ไขข้อมูลแล้วส่งใหม่ได้`;
        }
    } catch (err) {
        // The session is no longer accepted: ask to sign in now, not after the form and the ID document are filled in
        if (err.status === 401) {
            Auth.clearSession();
            Auth.goToLogin(err.message);   // comes back to this form after signing in
            return;
        }
        document.getElementById('reg-phone').closest('.modern-form-group').hidden = false;
    }
}

function showBecomeSellerDone(message, storeName, heading = 'ส่งคำขอเปิดร้านเรียบร้อย') {
    const form = document.getElementById('register-form');
    const panel = document.createElement('div');
    panel.className = 'seller-pending-panel become-seller-done';
    panel.setAttribute('role', 'status');
    const esc = SocialLogin.esc;
    panel.innerHTML = `
        <h2 tabindex="-1">${esc(heading)}</h2>
        <p>${esc(message)}</p>
        <dl>
            <div><dt>ร้านค้า</dt><dd>${esc(storeName)}</dd></div>
            <div><dt>สถานะ</dt><dd><span class="seller-pending-badge">รอผู้ดูแลระบบอนุมัติ</span></dd></div>
        </dl>
        <p>เมื่ออนุมัติแล้ว บัญชีนี้จะเปิดแดชบอร์ดร้านค้าได้ทันที และจะมีการแจ้งเตือนส่งถึงคุณ</p>
        <a class="btn btn-primary" href="/profile.html">ดูสถานะในหน้าโปรไฟล์</a>
        <a class="btn btn-outline-dark" href="/products.html">เลือกซื้อสินค้าต่อ</a>`;
    form.hidden = true;
    form.insertAdjacentElement('afterend', panel);
    panel.querySelector('h2').focus();
}

function setBreadcrumb(tab) {
    const breadcrumb = document.getElementById('breadcrumb-auth');
    if (breadcrumb) breadcrumb.textContent = becomeSeller ? 'เปิดร้าน' : tab === 'login' ? 'เข้าสู่ระบบ' : 'สมัครสมาชิก';
}

function setAuthTab(tab) {
    setBreadcrumb(tab);
    const loginForm = document.getElementById('login-form');
    const regForm = document.getElementById('register-form');
    const tabLogin = document.getElementById('tab-login-btn');
    const tabReg = document.getElementById('tab-register-btn');
    document.querySelector('.seller-pending-panel')?.remove();
    const isLogin = tab === 'login';
    const loginPanel = document.getElementById('login-panel');
    const regPanel = document.getElementById('register-panel');
    if (loginPanel) loginPanel.hidden = !isLogin;
    if (regPanel) regPanel.hidden = isLogin;
    updateSellerRegistrationHeader();
    if (loginForm) loginForm.hidden = false;
    if (regForm) regForm.hidden = false;
    tabLogin?.classList.toggle('active', isLogin);
    tabLogin?.setAttribute('aria-selected', String(isLogin));
    tabReg?.classList.toggle('active', !isLogin);
    tabReg?.setAttribute('aria-selected', String(!isLogin));
    // Both tabs stay in the Tab order: people who do not know the arrow keys can still reach
    // "สมัครสมาชิก" with Tab (the arrow keys below work too)
    tabLogin?.setAttribute('tabindex', '0');
    tabReg?.setAttribute('tabindex', '0');
    // Demo accounts belong to signing in only
    const demo = document.getElementById('quick-demo-container');
    if (demo) demo.hidden = !isLogin || demo.dataset.enabled !== 'true';
    const title = document.querySelector('.auth-card-title');
    if (title) title.textContent = isLogin ? 'ยินดีต้อนรับสู่ตลาดใจ' : 'สมัครสมาชิกตลาดใจ';
    updateShowcaseSteps();
}

// Left panel: the steps after applying are shown only while a seller is signing up
function updateShowcaseSteps() {
    const steps = document.getElementById('showcase-seller-steps');
    if (steps) steps.hidden = document.getElementById('register-panel')?.hidden !== false || !isSeller();
}

// Arrow keys move between the two account-type cards and choose the one they land on
document.addEventListener('DOMContentLoaded', () => {
    const radios = [document.getElementById('reg-role-buyer'), document.getElementById('reg-role-seller')].filter(Boolean);
    radios.forEach((radio, i) => radio.addEventListener('keydown', e => {
        // Enter chooses the card like Space (on a radio the browser would send the form instead)
        if (e.key === 'Enter') {
            e.preventDefault();
            onRoleChange(radio.value);
            return;
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const next = radios[(i + 1) % radios.length];
        onRoleChange(next.value);
        next.focus();
    }));
});

// Arrow keys move between the two tabs (WAI-ARIA tabs pattern)
document.addEventListener('DOMContentLoaded', () => {
    const tabs = [document.getElementById('tab-login-btn'), document.getElementById('tab-register-btn')].filter(Boolean);
    tabs.forEach((tab, i) => tab.addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        next.click();
    }));
});

// Error messages under fields + summary box: FormErrors in /js/form-errors.js (shared by every form)

const PHONE_PATTERN = /^0\d{9}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REG_DOC_MAX = 5 * 1024 * 1024;
const REG_DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const isSeller = () => document.getElementById('reg-role-seller')?.checked === true;

function checkDocumentFiles(files, max) {
    if (files.length > max) return `เลือกได้สูงสุด ${max} ไฟล์ กรุณาลบไฟล์ที่เกิน`;
    if (files.some(f => !REG_DOC_TYPES.includes(f.type))) return 'รองรับเฉพาะไฟล์ PDF, JPG, PNG หรือ WebP กรุณาเลือกไฟล์ใหม่';
    if (files.some(f => f.size > REG_DOC_MAX)) return 'ไฟล์ต้องมีขนาดไม่เกิน 5 MB ต่อไฟล์ กรุณาย่อขนาดหรือเลือกไฟล์อื่น';
    return '';
}

// Each check returns '' when the value is fine, otherwise a message that says how to fix it
const FIELD_RULES = {
    'login-email': { label: 'อีเมล', check: v => !v.trim() ? 'กรุณากรอกอีเมล' : !EMAIL_PATTERN.test(v.trim()) ? 'รูปแบบอีเมลไม่ถูกต้อง เช่น name@example.com' : '' },
    'login-password': { label: 'รหัสผ่าน', check: v => !v ? 'กรุณากรอกรหัสผ่าน' : '' },
    'forgot-email': { label: 'อีเมล', check: v => FIELD_RULES['login-email'].check(v) },
    'reset-email': { label: 'อีเมล', check: v => FIELD_RULES['login-email'].check(v) },
    'fp-email': { label: 'อีเมล', check: v => FIELD_RULES['login-email'].check(v) },
    'fp-code': { label: 'รหัส 6 หลัก', check: v => !/^\d{6}$/.test(v.replace(/\s/g, '')) ? 'กรุณากรอกรหัสตัวเลข 6 หลักจากอีเมล' : '' },
    'fp-password': { label: 'รหัสผ่านใหม่', check: v => !v ? 'กรุณากรอกรหัสผ่านใหม่' : v.length < 8 ? 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร' : '' },
    'reset-code': { label: 'รหัส', check: v => v.replace(/[^A-Za-z0-9]/g, '').length !== 8 ? 'กรุณากรอกรหัส 8 ตัวที่ได้จากผู้ดูแลระบบ' : '' },
    'reset-password': { label: 'รหัสผ่านใหม่', check: v => v.length < 8 ? 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร' : '' },
    'reg-fullname': { label: 'ชื่อ - นามสกุล', when: () => !becomeSeller, check: v => !v.trim() ? 'กรุณากรอกชื่อ-นามสกุล' : '' },
    'reg-email': { label: 'อีเมล', when: () => !becomeSeller, check: v => !v.trim() ? 'กรุณากรอกอีเมล เช่น name@example.com' : !EMAIL_PATTERN.test(v.trim()) ? 'รูปแบบอีเมลไม่ถูกต้อง เช่น name@example.com' : '' },
    'reg-phone': { label: 'เบอร์โทรศัพท์', check: v => v.trim() && !PHONE_PATTERN.test(v.replace(/[\s-]/g, '')) ? 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0' : '' },
    'reg-password': { label: 'รหัสผ่าน', when: () => !becomeSeller, check: v => !v ? 'กรุณากรอกรหัสผ่าน อย่างน้อย 8 ตัวอักษร' : v.length < 8 ? 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' : '' },
    'reg-store-name': { label: 'ชื่อร้านค้า', when: isSeller, check: v => !v.trim() ? 'กรุณากรอกชื่อร้านค้าหรือแบรนด์งานคราฟต์' : '' },
    'reg-disability-consent': {
        label: 'ความยินยอมข้อมูลความพิการ', when: isSeller,
        check: (v, el) => document.getElementById('reg-disability-type')?.value && !el.checked ? 'เลือกกลุ่มความพิการแล้ว กรุณาติ๊กยินยอมให้เก็บข้อมูล หรือเลือก "ไม่ระบุ"' : ''
    },
    // Optional, but a goal needs both a name and an amount (1,000 baht or more, same as the seller dashboard)
    'reg-goal-title': { label: 'เป้าหมาย', when: isSeller, check: v => !v.trim() && document.getElementById('reg-goal-target').value ? 'กรอกยอดเงินแล้ว กรุณาบอกด้วยว่าจะนำเงินไปทำอะไร หรือลบยอดเงินออก' : '' },
    'reg-goal-target': {
        label: 'ยอดเงินเป้าหมาย', when: isSeller,
        check: v => !v ? (document.getElementById('reg-goal-title').value.trim() ? 'กรุณากรอกยอดเงิน หรือลบชื่อเป้าหมายออกถ้ายังไม่แน่ใจ' : '')
            : Number(v) < 1000 ? 'ยอดเงินเป้าหมายต้องไม่ต่ำกว่า 1,000 บาท' : ''
    },
    'reg-id-document': {
        label: 'เอกสารยืนยันตัวตน', when: isSeller,
        check: (v, el) => !el.files.length
            ? 'กรุณาแนบ' + document.getElementById('reg-id-document-label').textContent + ' (PDF, JPG, PNG หรือ WebP ไม่เกิน 5 MB)'
            : checkDocumentFiles(Array.from(el.files), 1)
    },
    'reg-extra-documents': { label: 'เอกสารเพิ่มเติม', when: isSeller, check: (v, el) => checkDocumentFiles(Array.from(el.files), 2) },
    'reg-accept-terms': { label: 'นโยบายความเป็นส่วนตัว', when: () => !becomeSeller, check: (v, el) => !el.checked ? 'กรุณาติ๊กว่ารับทราบนโยบายความเป็นส่วนตัวแล้ว' : '' }
};

// Check one field: show or clear its message. Returns { field, label, message } or null.
function validateField(field) {
    const rule = FIELD_RULES[field.id];
    if (!rule) return null;
    const message = rule.when && !rule.when() ? '' : rule.check(field.value || '', field);
    if (message) { FormErrors.set(field, message); return { field, label: rule.label, message }; }
    FormErrors.clear(field);
    return null;
}

function validateForm(form) {
    return Object.keys(FIELD_RULES)
        .map(id => form.querySelector(`#${id}`))
        .filter(Boolean)
        .map(validateField)
        .filter(Boolean);
}

// Check again when leaving a field; clear the message as soon as the value becomes right
document.addEventListener('DOMContentLoaded', () => {
    Object.keys(FIELD_RULES).forEach(id => {
        const field = document.getElementById(id);
        if (!field) return;
        const isChoice = field.type === 'checkbox' || field.type === 'file';
        field.addEventListener('blur', () => { if (!isChoice && (field.value || field.hasAttribute('aria-invalid'))) validateField(field); });
        field.addEventListener(isChoice ? 'change' : 'input', () => { if (field.hasAttribute('aria-invalid')) validateField(field); });
    });
});

// Password strength: a 4-step bar and words ("อ่อน", "ปานกลาง", ...), not colour alone
function updatePasswordStrength() {
    const input = document.getElementById('reg-password');
    const bar = document.querySelector('.password-strength');
    const text = document.getElementById('reg-password-strength-text');
    if (!input || !bar || !text) return;
    const v = input.value;
    let level = 0;
    if (v.length) {
        level = v.length >= 8 ? 1 : 0;
        if (v.length >= 8 && /[a-z]/.test(v) && /[A-Z]/.test(v)) level++;
        if (v.length >= 8 && /\d/.test(v)) level++;
        if (v.length >= 12 || (v.length >= 8 && /[^A-Za-z0-9]/.test(v))) level++;
        level = Math.max(level, 1);
        level = Math.min(level, v.length >= 8 ? 4 : 1);
    }
    const words = ['ยังไม่ได้กรอก', v.length < 8 ? 'สั้นเกินไป (ต้องมีอย่างน้อย 8 ตัวอักษร)' : 'อ่อน', 'ปานกลาง', 'แข็งแรง', 'แข็งแรงมาก'];
    bar.dataset.level = String(level);
    text.innerHTML = `ความแข็งแรงของรหัสผ่าน: <b>${words[level]}</b>`;
}
document.addEventListener('DOMContentLoaded', () => document.getElementById('reg-password')?.addEventListener('input', updatePasswordStrength));

// The two account-type cards are separate radios (not one group), so Tab reaches both;
// this keeps exactly one of them checked
function onRoleChange(role) {
    const buyer = document.getElementById('reg-role-buyer');
    const seller = document.getElementById('reg-role-seller');
    if (buyer) buyer.checked = role !== 'seller';
    if (seller) seller.checked = role === 'seller';
    document.getElementById('role-card-seller')?.classList.toggle('selected', role === 'seller');
    document.getElementById('role-card-buyer')?.classList.toggle('selected', role !== 'seller');
    toggleSellerFields(role === 'seller');
    syncRegisterSocial();
    updateShowcaseSteps();
}

// Keep the floating assistant clear of inputs: in the heading while completing the long seller form, and always on phones
// (it covered "แสดงรหัสผ่าน" there). It floats while the heading is hidden (forgot password, social sign-up).
function updateSellerRegistrationHeader() {
    const header = document.querySelector('.auth-card-header');
    const panel = document.getElementById('register-panel');
    if (!header || !panel) return;
    const registering = !panel.hidden && isSeller();
    const title = header.querySelector('h1');
    title.dataset.originalTitle ??= title.textContent;
    title.textContent = becomeSeller ? `เปิดร้านด้วยบัญชี ${becomeSeller.user.full_name || ''}`.trim()
        : registering ? 'สมัครเป็นผู้ขาย' : title.dataset.originalTitle;
    header.querySelector('.auth-card-subtitle').hidden = registering;
    const assistant = document.getElementById('chatbot-trigger-btn');
    const headingShown = !header.hidden && !document.querySelector('.auth-form-card').classList.contains('is-forgot');
    if (assistant && headingShown && (registering || window.matchMedia('(max-width: 767.98px)').matches)) header.append(assistant);
    else if (assistant && header.contains(assistant)) document.getElementById('chatbot-widget-container').prepend(assistant);
}

function toggleSellerFields(show) {
    const fields = document.getElementById('seller-fields');
    if (!fields) return;
    const wasShown = !fields.hidden;
    fields.hidden = !show;
    updateSellerRegistrationHeader();
    document.querySelector('#register-submit-btn span').textContent = show ? 'ส่งคำขอเปิดร้าน' : 'สมัครสมาชิก';
    ['reg-store-name', 'reg-id-document'].forEach(id => {
        const field = document.getElementById(id);
        if (field) field.required = show;
    });
    updateSellerRequirements();
    if (!show) fields.querySelectorAll('[aria-invalid]').forEach(field => FormErrors.clear(field));
    const live = document.getElementById('reg-live');
    if (live && show !== wasShown) {
        live.textContent = '';
        setTimeout(() => {
            live.textContent = show ? 'แสดงช่องข้อมูลร้านค้าและเอกสารยืนยันตัวตนเพิ่มเติมแล้ว' : 'ซ่อนช่องข้อมูลร้านค้าแล้ว';
        }, 50);
    }
}

// Verification documents: label follows the chosen group; picked files are listed with a "ลบไฟล์" button
// The consent box shows only once a group is chosen (it is only needed then)
function updateSellerRequirements() {
    const type = document.getElementById('reg-disability-type').value;
    const consent = document.getElementById('reg-disability-consent');
    consent.required = isSeller() && Boolean(type);
    document.getElementById('seller-consent-row').hidden = !consent.required;
    if (!type) {
        consent.checked = false;
        FormErrors.clear(consent);
    }
    const label = document.getElementById('reg-id-document-label');
    label.textContent = type === 'organization' ? 'หนังสือรับรองการจดทะเบียนองค์กร' : 'บัตรประจำตัวคนพิการ';
    const orgHint = document.getElementById('reg-org-hint');
    if (orgHint) orgHint.hidden = type === 'organization';
    const primary = document.getElementById('reg-id-document');
    if (primary.hasAttribute('aria-invalid')) validateField(primary);
}

function showPickedDocuments(input, emptyText) {
    const files = Array.from(input.files || []);
    const name = document.getElementById(`${input.id}-name`);
    const picked = document.getElementById(`${input.id}-picked`);
    const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    if (name) name.textContent = files.length ? `เลือกแล้ว ${files.length} ไฟล์ (กดเพื่อเปลี่ยน)` : emptyText;
    name?.closest('.reg-doc-drop')?.classList.toggle('has-file', files.length > 0);
    if (picked) {
        picked.hidden = !files.length;
        picked.innerHTML = files.map((f, i) => `
            <span class="reg-doc-chip"><span>${esc(f.name)}</span>
                <button type="button" class="reg-doc-remove" data-remove-file="${i}" aria-label="ลบไฟล์ ${esc(f.name)}">ลบไฟล์</button>
            </span>`).join('');
    }
    const error = validateField(input);
    const title = input.id === 'reg-id-document' ? document.getElementById('reg-id-document-label').textContent : 'เอกสารเพิ่มเติม';
    const selection = files.length ? 'เลือกแล้ว ' + files.length + ' ไฟล์' : 'ลบไฟล์แล้ว';
    document.getElementById('seller-doc-status').textContent = [title, selection, error?.message].filter(Boolean).join(' ');
}

function removePickedDocument(input, index, emptyText) {
    const keep = new DataTransfer();
    Array.from(input.files).forEach((file, i) => { if (i !== index) keep.items.add(file); });
    input.files = keep.files;
    showPickedDocuments(input, emptyText);
    // Focus goes back to the file picker so the keyboard user is not lost
    input.focus();
}

document.addEventListener('DOMContentLoaded', () => {
    updateSellerRegistrationHeader();   // the chat button exists now
    document.getElementById('reg-disability-type')?.addEventListener('change', () => {
        updateSellerRequirements();
        const consent = document.getElementById('reg-disability-consent');
        const doc = document.getElementById('reg-id-document-label').textContent;
        document.getElementById('seller-doc-status').textContent =
            (consent.required ? 'กรุณาตรวจสอบความยินยอมและแนบ' : 'ไม่ต้องให้ความยินยอมเรื่องกลุ่มความพิการ กรุณาแนบ') + doc;
    });
    const docs = { 'reg-id-document': 'เลือกไฟล์ (สำเนาหรือรูปถ่าย)', 'reg-extra-documents': 'เช่น สำเนาบัตรประชาชน ใบรับรองแพทย์' };
    Object.entries(docs).forEach(([id, emptyText]) => {
        const input = document.getElementById(id);
        if (!input) return;
        input.addEventListener('change', () => showPickedDocuments(input, emptyText));
        document.getElementById(`${id}-picked`)?.addEventListener('click', e => {
            const btn = e.target.closest('[data-remove-file]');
            if (btn) removePickedDocument(input, Number(btn.dataset.removeFile), emptyText);
        });
    });
});

const EYE_OPEN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
const EYE_OFF = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';
document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.btn-password-toggle').forEach(btn => { btn.innerHTML = EYE_OPEN; }));

function togglePasswordVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btnEl.innerHTML = show ? EYE_OFF : EYE_OPEN;
    btnEl.setAttribute('aria-pressed', String(show));
    btnEl.setAttribute('aria-label', show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
}

// Busy state of a submit button: aria-busy, disabled, a visible "working" label
function setSubmitBusy(button, busyText) {
    if (busyText) {
        button.dataset.idleHtml = button.innerHTML;
        button.innerHTML = `<span class="auth-spinner" aria-hidden="true" style="width:16px; height:16px; border:2px solid var(--color-on-primary); border-top-color:transparent; border-radius:50%; display:inline-block; animation:spin 0.6s linear infinite; margin-right:6px;"></span><span>${busyText}</span>`;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
    } else {
        if (button.dataset.idleHtml) button.innerHTML = button.dataset.idleHtml;
        button.disabled = false;
        button.removeAttribute('aria-busy');
    }
}

// A server message goes under the field it is about (and into the summary)
function serverErrorField(form, message) {
    const has = (...words) => words.some(w => message.includes(w));
    const id = form.id === 'login-form'
        ? (has('รหัสผ่าน') ? 'login-password' : has('อีเมล') ? 'login-email' : null)
        : has('อีเมล') ? 'reg-email'
        : has('เบอร์', 'โทรศัพท์') ? 'reg-phone'
        : has('รหัสผ่าน') ? 'reg-password'
        : has('ชื่อร้าน') ? 'reg-store-name'
        : has('ยินยอม', 'กลุ่มความพิการ') ? 'reg-disability-consent'
        : has('แนบ', 'เอกสาร', 'ไฟล์') ? 'reg-id-document'
        : has('นโยบาย') ? 'reg-accept-terms'
        : has('ชื่อ') ? 'reg-fullname' : null;
    return id ? form.querySelector(`#${id}`) : null;
}

function showServerError(form, summaryId, message, isConnection = false) {
    const field = isConnection ? null : serverErrorField(form, message);   // lost connection: no field is wrong
    if (field) FormErrors.set(field, message);
    FormErrors.showSummary(summaryId, [{ field, label: field ? FIELD_RULES[field.id]?.label || '' : '', message }]);
}

// Why the person was sent here (Auth.goToLogin). Filled after loading, so a screen reader reads it as news
document.addEventListener('DOMContentLoaded', () => {
    const message = sessionStorage.getItem('login_notice');
    if (!message) return;
    sessionStorage.removeItem('login_notice');
    setTimeout(() => { document.getElementById('login-notice').textContent = message; }, 300);
});

async function handleLogin(e) {
    e.preventDefault();
    const form = document.getElementById('login-form');
    const errors = validateForm(form);
    if (errors.length) { FormErrors.showSummary('login-error-summary', errors); return; }
    FormErrors.hideSummary('login-error-summary');

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const submitBtn = document.getElementById('login-submit-btn');
    setSubmitBusy(submitBtn, 'กำลังเข้าสู่ระบบ…');

    try {
        const res = await API.post('/auth/login', { email, password });
        if (res.success) {
            Auth.saveSession(res.token, res.user, res.store);
            const status = document.getElementById('login-status');
            if (status) status.textContent = 'เข้าสู่ระบบสำเร็จ กำลังพาไปยังหน้าถัดไป';
            if (window.showToast) window.showToast('เข้าสู่ระบบสำเร็จ ยินดีต้อนรับสู่ระบบตลาดใจ', 'success');
            await leaveLoginPage((res.user.role === 'seller' ? '/seller-dashboard.html' : res.user.role === 'admin' ? '/admin-dashboard.html' : '/index.html'), 1200);
        }
    } catch (err) {
        setSubmitBusy(submitBtn, null);
        showServerError(form, 'login-error-summary', err.message || 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', err.isConnection);
    }
}

// ---------- Forgot password by e-mail, step by step (the usual way) ----------
// 1 e-mail -> a 6-digit code is mailed -> 2 the code is checked -> 3 new password -> back to sign in.
// The admin way (#forgot-dialog below) stays as the fallback: "ขอให้ผู้ดูแลระบบช่วย".
const FP_STEPS = {
    email: { section: 'fp-step-email', title: 'fp-email-title', back: 'กลับไปหน้าเข้าสู่ระบบ', progress: 'ขั้นที่ 1 จาก 3' },
    code: { section: 'fp-step-code', title: 'fp-code-title', back: 'กลับไปแก้อีเมล', progress: 'ขั้นที่ 2 จาก 3' },
    password: { section: 'fp-step-password', title: 'fp-password-title', back: 'กลับไปกรอกรหัส', progress: 'ขั้นที่ 3 จาก 3' }
};
const fp = { step: 'email', email: '', code: '', timer: null, pageTitle: '' };

function openForgotFlow() {
    const card = document.querySelector('.auth-form-card');
    fp.pageTitle = document.title;
    card.classList.add('is-forgot');
    updateSellerRegistrationHeader();
    document.getElementById('fp-flow').hidden = false;
    document.title = 'ลืมรหัสผ่าน | ตลาดใจ';
    document.getElementById('fp-email').value = document.getElementById('login-email').value.trim();
    showFpStep('email');
}

function closeForgotFlow(focusId = 'forgot-open') {
    clearInterval(fp.timer);
    document.querySelector('.auth-form-card').classList.remove('is-forgot');
    updateSellerRegistrationHeader();
    document.getElementById('fp-flow').hidden = true;
    if (fp.pageTitle) document.title = fp.pageTitle;
    document.getElementById(focusId)?.focus();
}

function showFpStep(step) {
    fp.step = step;
    for (const [name, info] of Object.entries(FP_STEPS)) document.getElementById(info.section).hidden = name !== step;
    document.getElementById('fp-back-label').textContent = FP_STEPS[step].back;
    document.getElementById('fp-progress').textContent = FP_STEPS[step].progress;
    document.querySelectorAll('#fp-flow .report-error').forEach(box => { box.textContent = ''; });
    document.getElementById(FP_STEPS[step].title).focus();
}

function fpBack() {
    if (fp.step === 'password') showFpStep('code');
    else if (fp.step === 'code') { clearInterval(fp.timer); showFpStep('email'); }
    else closeForgotFlow();
}

// "ส่งรหัสใหม่ได้ใน N วินาที" -> "ส่งรหัสใหม่". The countdown is not read aloud every second (no live region)
function startResendCountdown(seconds) {
    const button = document.getElementById('fp-resend');
    clearInterval(fp.timer);
    let left = Math.max(0, Number(seconds) || 0);
    const draw = () => {
        button.setAttribute('aria-disabled', String(left > 0));
        button.textContent = left > 0 ? `ส่งรหัสใหม่ได้ใน ${left} วินาที` : 'ส่งรหัสใหม่';
    };
    draw();
    if (left > 0) fp.timer = setInterval(() => { left -= 1; draw(); if (left <= 0) clearInterval(fp.timer); }, 1000);
}

function drawCodeCells() {
    const input = document.getElementById('fp-code');
    const digits = input.value;
    document.querySelectorAll('.otp-cells span').forEach((cell, i) => {
        cell.textContent = digits[i] || '';
        cell.classList.toggle('is-active', i === Math.min(digits.length, 5));
    });
}

function resetCodeField() {
    const input = document.getElementById('fp-code');
    input.value = '';
    FormErrors.clear(input);
    document.getElementById('fp-code-status').textContent = '';
    drawCodeCells();
}

async function fpSend(button, url, body, errorBoxId) {
    const errorBox = errorBoxId && document.getElementById(errorBoxId);
    if (errorBox) errorBox.textContent = '';
    setSubmitBusy(button, 'กำลังส่ง…');
    try {
        return await API.post(url, body);
    } finally {
        setSubmitBusy(button, null);
    }
}

async function fpRequestCode(e) {
    e.preventDefault();
    const form = e.target;
    const errors = validateForm(form);
    if (errors.length) { errors[0].field.focus(); return; }
    fp.email = document.getElementById('fp-email').value.trim();
    try {
        const res = await fpSend(form.querySelector('[type="submit"]'), '/auth/forgot-password/email', { email: fp.email }, 'fp-email-form-error');
        document.getElementById('fp-code-email').textContent = fp.email;
        document.getElementById('fp-code-sent').firstChild.textContent = 'เราส่งรหัส 6 หลักไปที่ ';
        resetCodeField();
        startResendCountdown(res.resend_after);
        showFpStep('code');
    } catch (err) {
        document.getElementById('fp-email-form-error').textContent = err.message || 'ส่งรหัสไม่สำเร็จ กรุณาลองอีกครั้ง';
    }
}

// Came back later with a code from the e-mail: skip sending a new one
function fpHaveCode() {
    const field = document.getElementById('fp-email');
    if (validateField(field)) { field.focus(); return; }
    fp.email = field.value.trim();
    document.getElementById('fp-code-email').textContent = fp.email;
    document.getElementById('fp-code-sent').firstChild.textContent = 'กรอกรหัส 6 หลักที่ส่งไปที่ ';
    resetCodeField();
    startResendCountdown(0);
    showFpStep('code');
}

async function fpResend() {
    const button = document.getElementById('fp-resend');
    if (button.getAttribute('aria-disabled') === 'true') return;
    const status = document.getElementById('fp-code-status');
    try {
        const res = await API.post('/auth/forgot-password/email', { email: fp.email });
        resetCodeField();
        status.textContent = 'ส่งรหัสใหม่แล้ว รหัสเดิมใช้ไม่ได้อีก กรุณาดูอีเมลล่าสุด';
        startResendCountdown(res.resend_after);
        document.getElementById('fp-code').focus();
    } catch (err) {
        status.textContent = err.message || 'ส่งรหัสใหม่ไม่สำเร็จ กรุณาลองอีกครั้ง';
    }
}

async function fpCheckCode(e) {
    e.preventDefault();
    const form = e.target;
    const input = document.getElementById('fp-code');
    const errors = validateForm(form);
    if (errors.length) { input.focus(); return; }
    const code = input.value.replace(/\s/g, '');
    try {
        await fpSend(form.querySelector('[type="submit"]'), '/auth/verify-reset-code', { email: fp.email, code });
        fp.code = code;
        document.getElementById('fp-username').value = fp.email;
        document.getElementById('fp-password').value = '';
        FormErrors.clear(document.getElementById('fp-password'));
        showFpStep('password');
    } catch (err) {
        FormErrors.set(input, err.message || 'รหัสไม่ถูกต้อง');
        input.focus();
    }
}

async function fpSavePassword(e) {
    e.preventDefault();
    const form = e.target;
    const errors = validateForm(form);
    if (errors.length) { errors[0].field.focus(); return; }
    const password = document.getElementById('fp-password').value;
    try {
        await fpSend(form.querySelector('[type="submit"]'), '/auth/reset-password', { email: fp.email, code: fp.code, new_password: password }, 'fp-password-form-error');
        fp.code = '';
        if (typeof setAuthTab === 'function') setAuthTab('login');
        document.getElementById('login-email').value = fp.email;
        document.getElementById('login-password').value = '';
        closeForgotFlow('login-password');
        // Said in the notice above the tabs only: a toast at the bottom would cover the password field on a phone
        document.getElementById('login-notice').textContent = 'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลย';
    } catch (err) {
        document.getElementById('fp-password-form-error').textContent = err.message || 'บันทึกรหัสผ่านไม่สำเร็จ กรุณาลองอีกครั้ง';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    if (!document.getElementById('fp-flow')) return;
    document.getElementById('fp-back').addEventListener('click', fpBack);
    document.getElementById('fp-email-form').addEventListener('submit', fpRequestCode);
    document.getElementById('fp-have-code').addEventListener('click', fpHaveCode);
    document.getElementById('fp-code-form').addEventListener('submit', fpCheckCode);
    document.getElementById('fp-resend').addEventListener('click', fpResend);
    document.getElementById('fp-password-form').addEventListener('submit', fpSavePassword);
    const code = document.getElementById('fp-code');
    code.addEventListener('input', () => { const digits = code.value.replace(/\D/g, '').slice(0, 6); if (digits !== code.value) code.value = digits; drawCodeCells(); });
    code.addEventListener('focus', drawCodeCells);
    code.addEventListener('blur', drawCodeCells);
    // The admin way, with the e-mail typed so far
    document.querySelectorAll('[data-fp-admin]').forEach(button => button.addEventListener('click', () => {
        const email = document.getElementById('fp-email').value.trim();
        openForgotDialog();
        if (email) document.getElementById('forgot-email').value = email;
    }));
});

// ---------- Forgot password, the admin way (fallback) ----------
function openForgotDialog() {
    const dialog = document.getElementById('forgot-dialog');
    for (const form of dialog.querySelectorAll('form')) {
        form.reset();
        form.querySelectorAll('.modern-input').forEach(field => FormErrors.clear(field));
    }
    document.getElementById('forgot-email').value = document.getElementById('login-email').value.trim();
    dialog.showModal();
    showForgotStep('forgot-form');
}

function showForgotStep(formId) {
    for (const id of ['forgot-form', 'reset-form']) document.getElementById(id).hidden = id !== formId;
    document.getElementById('forgot-title').textContent = formId === 'reset-form' ? 'ตั้งรหัสผ่านใหม่' : 'ลืมรหัสผ่าน';
    document.getElementById('forgot-form-status').textContent = '';
    for (const id of ['forgot-form-error', 'reset-form-error']) document.getElementById(id).textContent = '';
    const [from, to] = formId === 'reset-form' ? ['forgot-email', 'reset-email'] : ['reset-email', 'forgot-email'];
    const email = document.getElementById(to);
    email.value ||= document.getElementById(from).value;
    (formId === 'reset-form' && email.value ? document.getElementById('reset-code') : email).focus();
}

// Both steps: check the fields, send, and show a server error above the buttons
async function sendForgotForm(form, url, body, onDone) {
    const errorBox = document.getElementById(`${form.id}-error`);
    errorBox.textContent = '';
    const errors = validateForm(form);
    if (errors.length) { errors[0].field.focus(); return; }
    const button = form.querySelector('[type="submit"]');
    setSubmitBusy(button, 'กำลังส่ง…');
    try {
        onDone(await API.post(url, body()));
    } catch (err) {
        errorBox.textContent = err.message || 'ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง';
    } finally {
        setSubmitBusy(button, null);
    }
}

function handleForgotRequest(e) {
    e.preventDefault();
    const status = document.getElementById('forgot-form-status');
    status.textContent = '';
    return sendForgotForm(e.target, '/auth/forgot-password', () => ({ email: document.getElementById('forgot-email').value.trim(), contact_by: e.target.elements.contact_by.value }),
        res => { status.textContent = res.message; });
}

function handleResetPassword(e) {
    e.preventDefault();
    const value = id => document.getElementById(id).value;
    return sendForgotForm(e.target, '/auth/reset-password',
        () => ({ email: value('reset-email').trim(), code: value('reset-code'), new_password: value('reset-password') }),
        res => {
            document.getElementById('login-email').value = value('reset-email').trim();
            document.getElementById('login-password').value = '';
            document.getElementById('forgot-dialog').close();
            if (document.querySelector('.auth-form-card.is-forgot')) closeForgotFlow('login-password');   // opened from the step-by-step page
            window.showToast?.(res.message, 'success');
            document.getElementById('login-status').textContent = res.message;
            document.getElementById('login-password').focus();
        });
}

async function handleRegister(e) {
    e.preventDefault();
    const form = document.getElementById('register-form');
    const errors = validateForm(form);
    if (errors.length) { FormErrors.showSummary('reg-error-summary', errors); return; }
    FormErrors.hideSummary('reg-error-summary');
    if (becomeSeller) return sendBecomeSeller(form);

    const role = isSeller() ? 'seller' : 'buyer';
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const full_name = document.getElementById('reg-fullname').value.trim();
    const phone = (document.getElementById('reg-phone')?.value || '').replace(/[\s-]/g, '');
    const payload = { role, email, password, full_name, phone, accept_terms: true };

    if (role === 'seller') {
        payload.store_name = document.getElementById('reg-store-name').value.trim();
        payload.disability_type = document.getElementById('reg-disability-type')?.value || '';
        // Terms and the disability-data consent are two separate choices (PDPA s.26)
        payload.disability_consent = Boolean(payload.disability_type && document.getElementById('reg-disability-consent')?.checked);
        // Left blank = no goal yet; the seller can set one later in the dashboard
        payload.support_goal_title = document.getElementById('reg-goal-title').value.trim();
        payload.support_goal_target = document.getElementById('reg-goal-target').value;
    }

    const submitBtn = document.getElementById('register-submit-btn');
    setSubmitBusy(submitBtn, 'กำลังสมัครสมาชิก…');

    try {
        let body = payload;
        if (role === 'seller') {
            body = new FormData();
            Object.entries(payload).forEach(([key, value]) => body.append(key, value));
            body.append('id_document', document.getElementById('reg-id-document').files[0]);
            Array.from(document.getElementById('reg-extra-documents')?.files || []).slice(0, 2)
                .forEach(file => body.append('extra_documents', file));
        }
        const res = await API.post('/auth/register', body);
        if (res.success && res.pending) {
            setSubmitBusy(submitBtn, null);
            showSellerPending(res.message, payload.store_name, email);
        } else if (res.success) {
            Auth.saveSession(res.token, res.user, res.store);
            // Announced before leaving the page
            const status = document.getElementById('reg-status');
            if (status) status.textContent = 'สมัครสมาชิกสำเร็จ ยินดีต้อนรับสู่ตลาดใจ กำลังพาไปยังหน้าถัดไป';
            if (window.showToast) window.showToast('สมัครสมาชิกสำเร็จ ยินดีต้อนรับสู่ระบบตลาดใจ', 'success');
            await leaveLoginPage('/index.html', 1500);
        }
    } catch (err) {
        setSubmitBusy(submitBtn, null);
        showServerError(form, 'reg-error-summary', err.message || 'การลงทะเบียนไม่สำเร็จ กรุณาตรวจสอบข้อมูล', err.isConnection);
    }
}

async function sendBecomeSeller(form) {
    const body = new FormData();
    const storeName = document.getElementById('reg-store-name').value.trim();
    const type = document.getElementById('reg-disability-type')?.value || '';
    body.append('store_name', storeName);
    body.append('disability_type', type);
    body.append('disability_consent', String(Boolean(type && document.getElementById('reg-disability-consent')?.checked)));
    body.append('support_goal_title', document.getElementById('reg-goal-title').value.trim());
    body.append('support_goal_target', document.getElementById('reg-goal-target').value);
    const phoneGroup = document.getElementById('reg-phone').closest('.modern-form-group');
    if (!phoneGroup.hidden) body.append('phone', document.getElementById('reg-phone').value.replace(/[\s-]/g, ''));
    body.append('id_document', document.getElementById('reg-id-document').files[0]);
    Array.from(document.getElementById('reg-extra-documents')?.files || []).slice(0, 2).forEach(file => body.append('extra_documents', file));
    const submitBtn = document.getElementById('register-submit-btn');
    setSubmitBusy(submitBtn, 'กำลังส่งคำขอ…');
    try {
        const res = await API.post('/auth/become-seller', body);
        setSubmitBusy(submitBtn, null);
        document.getElementById('login-notice').textContent = '';
        showBecomeSellerDone(res.message, storeName);
    } catch (err) {
        setSubmitBusy(submitBtn, null);
        showServerError(form, 'reg-error-summary', err.message || 'ส่งคำขอไม่สำเร็จ กรุณาตรวจสอบข้อมูล', err.isConnection);
    }
}

// Seller application sent: the account waits for admin approval before it can sign in
function showSellerPending(message, storeName, email) {
    const form = document.getElementById('register-form');
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const panel = document.createElement('div');
    panel.className = 'seller-pending-panel';
    panel.setAttribute('role', 'status');
    panel.innerHTML = `
        <span class="seller-pending-icon" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
        </span>
        <h3>ส่งคำขอสมัครเรียบร้อย รอการอนุมัติ</h3>
        <p tabindex="0">${esc(message)}</p>
        <dl tabindex="0" aria-label="ร้านค้า ${esc(storeName)} อีเมล ${esc(email)} สถานะ รอผู้ดูแลระบบอนุมัติ">
            <div><dt>ร้านค้า</dt><dd>${esc(storeName)}</dd></div>
            <div><dt>อีเมล</dt><dd>${esc(email)}</dd></div>
            <div><dt>สถานะ</dt><dd><span class="seller-pending-badge">รอผู้ดูแลระบบอนุมัติ</span></dd></div>
        </dl>
        <ol tabindex="0">
            <li>ผู้ดูแลระบบตรวจสอบข้อมูลร้านค้าของคุณ</li>
            <li>เมื่ออนุมัติแล้ว เข้าสู่ระบบด้วยอีเมลและรหัสผ่านที่สมัครไว้</li>
            <li>เริ่มลงสินค้าและเปิดร้านได้ทันที</li>
        </ol>
        <button type="button" class="btn-auth-submit" id="seller-pending-back"><span>กลับไปหน้าเข้าสู่ระบบ</span></button>`;
    form.reset();
    onRoleChange('buyer');
    form.querySelectorAll('.reg-doc-input').forEach(input => input.dispatchEvent(new Event('change')));
    form.querySelectorAll('[aria-invalid]').forEach(field => FormErrors.clear(field));
    updatePasswordStrength();
    form.hidden = true;
    form.insertAdjacentElement('afterend', panel);
    panel.querySelector('#seller-pending-back').addEventListener('click', () => {
        panel.remove();
        setAuthTab('login');
        const loginEmail = document.getElementById('login-email');
        if (loginEmail) loginEmail.value = email;
    });
    panel.querySelector('h3').setAttribute('tabindex', '-1');
    panel.querySelector('h3').focus();
}

// 1-click demo login: only the account key goes to the server (no passwords in the page).
// The buttons are shown only when the server has DEMO_MODE=true.
async function quickLogin(account) {
    try {
        const res = await API.post('/auth/demo-login', { account });
        if (!res.success) return;
        Auth.saveSession(res.token, res.user, res.store);
        if (window.showToast) window.showToast('เข้าสู่ระบบสำเร็จ ยินดีต้อนรับสู่ระบบตลาดใจ', 'success');
        await leaveLoginPage((res.user.role === 'seller' ? '/seller-dashboard.html' : res.user.role === 'admin' ? '/admin-dashboard.html' : '/index.html'), 500);
    } catch (err) {
        if (window.showToast) window.showToast(err.message || 'เข้าสู่ระบบด่วนไม่สำเร็จ', 'error');
    }
}

async function showDemoAccounts() {
    const box = document.getElementById('quick-demo-container');
    if (!box) return;
    try {
        const res = await API.get('/auth/demo-accounts');
        // Signed-in users see only the "already signed in" box
        box.dataset.enabled = String(Boolean(res.enabled) && !document.getElementById('already-logged-in-box'));
        box.hidden = box.dataset.enabled !== 'true' || document.getElementById('login-panel')?.hidden;
    } catch (err) {
        box.hidden = true;
    }
}
document.addEventListener('DOMContentLoaded', showDemoAccounts);

// Fill the registration disability select from the disability_types table
async function loadDisabilityTypeOptions() {
    const select = document.getElementById('reg-disability-type');
    if (!select) return;
    try {
        const res = await API.get('/disability-types');
        if (!res.success || res.data.length === 0) return;
        const current = select.value;
        select.replaceChildren(new Option('ไม่ระบุ', ''), ...res.data.map(t => new Option(t.label, t.code)));
        if (res.data.some(t => t.code === current)) select.value = current;
        if (isSeller()) updateSellerRequirements();
    } catch (err) {
        console.warn('Unable to load disability types:', err.message);
    }
}

document.addEventListener('DOMContentLoaded', initLoginPage);
document.addEventListener('DOMContentLoaded', loadDisabilityTypeOptions);
