// ==============================================================================
// MAIN APP SCRIPTS
// Toast Notifications, Cart Helpers, Layout Initializations
// ==============================================================================

// The live region has to be on the page before the first message, or screen readers may miss that message
function getToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        // One live region only (role="status" = polite). role="alert" + aria-live made screen readers read twice.
        container.setAttribute('role', 'status');
        container.setAttribute('aria-live', 'polite');
        container.setAttribute('aria-atomic', 'false');
        document.body.appendChild(container);
    }
    return container;
}

// Global Toast Notification Manager
// Long messages stay longer (about 10 letters a second, never under 6 seconds) and wait while the pointer is on them
// link (optional): { href, label }, a place to go next, e.g. the cart after something was added to it
window.showToast = function(message, type = 'info', duration = Math.max(6000, String(message).length * 100), link = null) {
    const container = getToastContainer();
    while (container.children.length > 2) container.firstElementChild.remove();      // never more than three at once

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    // Icon + text for every type, in the palette's status colors (never color alone)
    const ICONS = {
        info: '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line>',
        success: '<polyline points="20 6 9 17 4 12"></polyline>',
        error: '<circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line>',
        warning: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>'
    };
    const COLORS = { info: 'var(--color-info)', success: 'var(--color-success)', error: 'var(--color-error)', warning: 'var(--color-accent)' };
    const kind = ICONS[type] ? type : 'info';
    const iconSvg = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[kind]}</svg>`;

    toast.innerHTML = `
        <span class="toast-icon" style="color:${COLORS[kind]};">${iconSvg}</span>
        <div style="flex-grow:1; line-height:1.4;"></div>
    `;
    toast.lastElementChild.textContent = message;    // plain text: messages can hold names typed by other people
    if (link) {
        const a = document.createElement('a');
        a.className = 'toast-link';
        a.href = link.href;
        a.textContent = link.label;
        toast.append(a);
    }

    container.appendChild(toast);

    const hide = () => {
        toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        setTimeout(() => toast.remove(), 300);
    };
    let timer = setTimeout(hide, duration);
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', () => { timer = setTimeout(hide, 2000); });
    toast.addEventListener('focusin', () => clearTimeout(timer));
    toast.addEventListener('focusout', () => { timer = setTimeout(hide, 2000); });
};

// Phones: shows the bar at the bottom of the screen while the real buttons are out of sight (css/buy-bar.css)
window.initBuyBar = function (bar, buttons) {
    if (!bar || !buttons || !('IntersectionObserver' in window)) return;
    const root = document.documentElement;
    // The chat button, the messages and the end of the page move up by the height of the bar
    new ResizeObserver(() => { if (bar.offsetHeight) root.style.setProperty('--buy-bar-height', `${bar.offsetHeight}px`); }).observe(bar);
    new IntersectionObserver(entries => root.classList.toggle('has-buy-bar', !entries[entries.length - 1].isIntersecting), { rootMargin: '-64px 0px 0px 0px' }).observe(buttons);
};

// Something could not be loaded: say why, and offer to try again in the same place
window.showLoadError = function (box, message, retry) {
    box.innerHTML = `<div class="load-error" role="alert">
        <p></p>
        <button type="button" class="btn btn-outline-dark">ลองใหม่อีกครั้ง</button>
    </div>`;
    box.querySelector('p').textContent = message;
    box.querySelector('button').addEventListener('click', () => {
        box.tabIndex = -1;                       // the button goes away: keep the focus here, not at the top of the page
        box.focus({ preventScroll: true });
        retry();
    });
};

// Cart State Manager (Stored in LocalStorage)
// Adding to the cart needs a signed-in account: a visitor who presses "ใส่ตะกร้า" goes to the sign-in page,
// and the product they chose is added once they are back (CART_PENDING_KEY, applied after loadFromServer).
// A cart filled before this rule is still merged into the account's cart after sign-in (mergeAfterLogin).
const CART_MERGE_KEY = 'marketplace_cart_merge_pending';   // set by Auth.saveSession on a new login
const CART_PENDING_KEY = 'cart_pending_add';                  // { item, quantity, at } chosen before signing in (this tab only)
const CART_PENDING_MAX_AGE = 30 * 60 * 1000;                  // older choices are dropped, not added by surprise later
const Cart = {
    // The cart kept in the account: 'waiting' (not read yet) | 'failed' | 'ready'. Until it is 'ready', an empty cart here may not be empty.
    accountCart: 'waiting',
    setAccountCart(state) {
        this.accountCart = state;
        document.dispatchEvent(new CustomEvent('cart:loaded'));
    },

    getItems() {
        try {
            return JSON.parse(localStorage.getItem('marketplace_cart') || '[]');
        } catch (e) {
            return [];
        }
    },

    saveItems(items) {
        localStorage.setItem('marketplace_cart', JSON.stringify(items));
        this.updateBadge();
        this.syncToServer(items);
    },

    // Mirror the local cart into the cart_items table (keepalive survives page navigation)
    syncToServer(items = this.getItems()) {
        const token = localStorage.getItem('token');
        // Until the merge is done the server copy still holds items this browser has not seen: do not overwrite it
        if (!token || localStorage.getItem(CART_MERGE_KEY)) return;
        fetch('/api/cart', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ items: items.map(i => ({ product_id: i.id, qty: i.quantity })) }),
            keepalive: true
        }).catch(err => console.warn('[Cart] Sync failed:', err.message));
    },

    // Local cart wins; when it is empty (e.g. after login) restore it from the server
    async loadFromServer() {
        if (!localStorage.getItem('token') || !window.API) return;
        if (localStorage.getItem(CART_MERGE_KEY)) {
            const added = await this.mergeAfterLogin();
            // The merge finished late, on a checkout page: let the person review the cart before paying
            if (added > 0 && /\/(shipping|payment)\.html$/.test(window.location.pathname)) {
                sessionStorage.setItem('cart_merge_notice', String(added));
                window.location.replace('/cart.html');
            }
            return;
        }
        if (this.getItems().length > 0) {
            this.accountCart = 'ready';
            this.syncToServer();
            return;
        }
        this.accountCart = 'waiting';
        try {
            const res = await API.get('/cart');
            if (res.success && res.data.length > 0) {
                localStorage.setItem('marketplace_cart', JSON.stringify(res.data));
                this.updateBadge();
            }
            this.setAccountCart('ready');
        } catch (e) {
            console.warn('[Cart] Load failed:', e.message);
            this.setAccountCart('failed');
        }
    },

    // Join this browser's cart with the account's cart. For a product that is in both, the larger quantity is kept:
    // running it twice (page closed half-way, expired session) can then never double an order.
    // Returns how many products came from the account.
    mergeAfterLogin() {
        this.merging = this.merging || this.runMerge().finally(() => { this.merging = null; });
        return this.merging;
    },

    async runMerge() {
        if (!localStorage.getItem(CART_MERGE_KEY)) return 0;
        try {
            const res = await API.get('/cart');
            const items = this.getItems();   // read after the request: the cart may have changed meanwhile
            let added = 0;
            res.data.forEach(saved => {
                const local = items.find(i => Number(i.id) === Number(saved.id));
                if (local) local.quantity = Math.max(local.quantity, saved.quantity);
                else { items.push(saved); added++; }
            });
            localStorage.removeItem(CART_MERGE_KEY);
            this.saveItems(items);
            this.setAccountCart('ready');
            return added;
        } catch (e) {
            console.warn('[Cart] Merge failed, will retry on the next page:', e.message);
            this.setAccountCart('failed');
            return 0;
        }
    },

    // Visitors: remember the choice, then go and sign in. Returns false when nothing was added.
    // options.goToCart: "สั่งซื้อทันที" was pressed, so the cart page opens once the product is added
    requireLogin(product, quantity = 1, options = {}) {
        if (window.Auth && Auth.isLoggedIn()) return true;
        if (product) {
            const item = { id: product.id, name: product.name, price: product.price, image_url: product.image_url, store_id: product.store_id,
                store_name: product.store_name, disability_type: product.disability_type, stock: product.stock };
            sessionStorage.setItem(CART_PENDING_KEY, JSON.stringify({ item, quantity, goToCart: !!options.goToCart, at: Date.now() }));
        }
        let name = String(product?.name || '').trim();
        if (name.length > 40) name = name.slice(0, 40).trim() + '…';   // a long name made the message 5 lines on a phone
        const message = !product
            ? 'กรุณาเข้าสู่ระบบหรือสมัครสมาชิกก่อนใส่สินค้าลงตะกร้า'
            : `กรุณาเข้าสู่ระบบหรือสมัครสมาชิกก่อนใส่สินค้าลงตะกร้า เสร็จแล้วระบบจะเพิ่ม "${name}" ลงตะกร้า${options.goToCart ? 'และพาไปหน้าตะกร้า' : ''}ให้`;
        if (window.Auth) Auth.goToLogin(message);
        else window.location.href = '/login.html?redirect=' + encodeURIComponent(location.pathname + location.search);
        return false;
    },

    // Back from the sign-in page: add the product chosen before (once, and only if it is recent)
    applyPending() {
        const raw = sessionStorage.getItem(CART_PENDING_KEY);
        if (!raw || !(window.Auth && Auth.isLoggedIn())) return;
        sessionStorage.removeItem(CART_PENDING_KEY);
        try {
            const { item, quantity, goToCart, at } = JSON.parse(raw);
            if (!item || !item.id || Date.now() - Number(at) >= CART_PENDING_MAX_AGE) return;
            const added = this.addItem(item, Math.max(1, Number(quantity) || 1));
            if (added && goToCart && !/\/cart\.html$/.test(location.pathname)) setTimeout(() => { location.href = '/cart.html'; }, 900);   // let the message be seen first
        } catch (e) { /* broken entry: drop it */ }
    },

    // Visitors only: every card "ใส่ตะกร้า" button says, for screen readers, that it leads to the sign-in page first
    describeForVisitors(root = document) {
        if (window.Auth && Auth.isLoggedIn()) return;
        let hint = document.getElementById('cart-login-hint');
        if (!hint) {
            hint = document.createElement('span');
            hint.id = 'cart-login-hint';
            hint.hidden = true;   // still read through aria-describedby
            hint.textContent = 'ต้องเข้าสู่ระบบก่อน กดแล้วจะไปหน้าเข้าสู่ระบบ';
            document.body.append(hint);
        }
        root.querySelectorAll?.('.product-purchase-btn, [data-featured-cart], [data-match-cart]').forEach(button => {
            const ids = (button.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
            if (!ids.includes('cart-login-hint')) button.setAttribute('aria-describedby', [...ids, 'cart-login-hint'].join(' '));
        });
    },

    addItem(product, quantity = 1, options = {}) {
        if (!this.requireLogin(product, quantity, options)) return false;
        const name = String(product.name || '');
        const items = this.getItems();
        const existing = items.find(i => i.id === product.id);
        const stock = Number.isFinite(Number(product.stock)) && product.stock !== null && product.stock !== undefined ? Number(product.stock) : null;
        if (stock !== null) {
            const inCart = existing ? existing.quantity : 0;
            if (stock <= 0 || inCart >= stock) {
                window.showToast?.(stock <= 0 ? `"${name}" หมดสต็อกแล้ว` : `ในตะกร้ามี "${name}" ครบจำนวนคงเหลือ ${stock} ชิ้นแล้ว`, 'warning');
                return false;
            }
            if (inCart + quantity > stock) {
                quantity = stock - inCart;
                window.showToast?.(`เพิ่มได้อีกเพียง ${quantity} ชิ้น (คงเหลือ ${stock} ชิ้น)`, 'warning');
            }
        }
        if (existing) {
            existing.quantity += quantity;
            if (stock !== null) existing.stock = stock;
        } else {
            items.push({
                id: product.id,
                name: product.name,
                price: product.price,
                image_url: product.image_url,
                store_id: product.store_id,
                store_name: product.store_name,
                disability_type: product.disability_type,
                stock: stock,
                quantity: quantity
            });
        }
        this.saveItems(items);
        if (window.showToast) {
            window.showToast(`เพิ่ม ${name} ลงตะกร้าแล้ว`, 'success', undefined, /\/cart(\.html)?$/.test(window.location.pathname) ? null : { href: '/cart.html', label: 'ดูตะกร้า' });
        }
        return true;
    },

    removeItem(productId) {
        let items = this.getItems();
        items = items.filter(i => i.id !== productId);
        this.saveItems(items);
    },

    updateQuantity(productId, qty) {
        const items = this.getItems();
        const item = items.find(i => i.id === productId);
        if (item) {
            const max = Number.isFinite(item.stock) ? Math.max(1, item.stock) : Infinity;
            item.quantity = Math.min(max, Math.max(1, qty));
            this.saveItems(items);
        }
    },

    // Pull live stock for every cart line and clamp quantities to it.
    // Returns the lines that had to change: [{ name, from, to, stock }]
    async refreshStock() {
        const items = this.getItems();
        if (!items.length) return [];
        const res = await fetch(`/api/products/stock?ids=${items.map(i => i.id).join(',')}`).then(r => r.json());
        if (!res.success) return [];
        const changed = [];
        items.forEach(item => {
            const stock = Number(res.data[item.id] ?? 0);
            item.stock = stock;
            if (stock > 0 && item.quantity > stock) {
                changed.push({ name: item.name, from: item.quantity, to: stock, stock });
                item.quantity = stock;
            }
        });
        this.saveItems(items);
        return changed;
    },

    clear() {
        localStorage.removeItem('marketplace_cart');
        localStorage.removeItem(CART_MERGE_KEY);
        this.updateBadge();
        this.syncToServer([]);
    },

    getCount() {
        return this.getItems().reduce((acc, item) => acc + item.quantity, 0);
    },

    getSubtotal() {
        return this.getItems().reduce((acc, item) => acc + (item.price * item.quantity), 0);
    },

    // ---- Several stores in one cart: every store gets its own order and sends its own parcel ----
    SHIPPING_PER_STORE: 50,   // same number as SHIPPING_COST in routes/orders.js, the server decides the real price

    // [{ id, name }] in the order of the cart
    getStores() {
        const stores = new Map();
        this.getItems().forEach(item => {
            const id = Number(item.store_id) || 0;
            if (!stores.has(id)) stores.set(id, { id, name: item.store_name || 'ร้านค้า' });
        });
        return [...stores.values()];
    },

    getShippingCost() {
        return this.getStores().length * this.SHIPPING_PER_STORE;
    },

    // "ค่าจัดส่งพัสดุ (KERRY):" or "ค่าจัดส่งพัสดุ (KERRY) 2 ร้าน × ฿50:"
    shippingLabel(carrier) {
        const count = this.getStores().length;
        return `ค่าจัดส่งพัสดุ (${carrier})${count > 1 ? ` ${count} ร้าน × ${TJFormat.money(this.SHIPPING_PER_STORE)}` : ''}:`;
    },

    // Explains the split before the buyer pays. Nothing is shown for a cart with one store.
    renderStoreSplit(element, tip = 0) {
        if (!element) return;
        const stores = this.getStores();
        element.hidden = stores.length < 2;
        if (element.hidden) return;
        // Same sharing as routes/orders.js: equal whole baht, the first store gets what is left over
        const share = Math.floor(tip / stores.length);
        const extra = tip - share * stores.length;
        const tipText = !tip ? ''
            : extra ? ` เงินสมทบแบ่งให้ ${stores.map((store, i) => `${store.name} ${TJFormat.money(share + (i ? 0 : extra))}`).join(', ')}`
            : ` เงินสมทบแบ่งให้ร้านละ ${TJFormat.money(share)}`;
        element.textContent = `สินค้ามาจาก ${stores.length} ร้าน จะแยกเป็น ${stores.length} คำสั่งซื้อ แต่ละร้านส่งพัสดุเอง ค่าจัดส่งร้านละ ${TJFormat.money(this.SHIPPING_PER_STORE)}${tipText}`;
    },

    updateBadge() {
        const badges = document.querySelectorAll('.cart-count-badge');
        const count = this.getCount();
        badges.forEach(b => {
            b.innerText = count;
            b.style.display = count > 0 ? 'inline-flex' : 'none';
            b.closest('a')?.setAttribute('aria-label', count > 0 ? `ตะกร้าสินค้า ${count} ชิ้น` : 'ตะกร้าสินค้า');
        });
    }
};

// Top strip above the storefront header: tagline + quick text-size controls (DTH style)
function renderSiteTopbar() {
    const header = document.querySelector('.site-header');
    if (!header || document.querySelector('.site-topbar')) return;
    const bar = document.createElement('div');
    bar.className = 'site-topbar';
    // A landmark, so screen reader users can jump to the accessibility tools
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'เครื่องมือช่วยการเข้าถึง');
    bar.innerHTML = `
        <div class="container">
            <p class="site-topbar-tagline">ตลาดกลางออนไลน์เพื่อผู้ที่มีความพิการ</p>
            <div class="site-topbar-tools" role="group" aria-label="ขนาดตัวอักษร">
                <span aria-hidden="true">ขนาดตัวอักษร</span>
                <button type="button" data-size="font-size-md" aria-label="ขนาดตัวอักษรปกติ">ก</button>
                <button type="button" data-size="font-size-lg" aria-label="ขนาดตัวอักษรใหญ่">ก</button>
                <button type="button" data-size="font-size-xl" aria-label="ขนาดตัวอักษรใหญ่มาก">ก</button>
                <button type="button" class="site-topbar-a11y" data-a11y-open aria-expanded="false" aria-controls="a11y-panel" aria-label="เปิด เมนูช่วยการเข้าถึง (Alt+A)">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="4" r="2"/><path d="M5 8h14M12 8v6M9 21l3-7 3 7"/></svg>
                    <span>เมนูช่วยการเข้าถึง</span>
                </button>
            </div>
        </div>`;
    header.before(bar);
    const sync = () => {
        const current = (window.A11y && A11y.settings && A11y.settings.fontSize) || 'font-size-md';
        bar.querySelectorAll('[data-size]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.size === current)));
    };
    bar.querySelectorAll('[data-size]').forEach(btn => btn.addEventListener('click', () => {
        if (window.A11y) A11y.setFontSize(btn.dataset.size);
        sync();
    }));
    sync();
    document.addEventListener('a11y:change', sync);
}

// Search history: send a search once the user stops typing (one row per finished search)
const SearchLog = {
    timers: {},
    last: {},
    sessionId() {
        try {
            let id = sessionStorage.getItem('taladjai_session');
            if (!id) {
                id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
                sessionStorage.setItem('taladjai_session', id);
            }
            return id;
        } catch {
            return null;
        }
    },
    // A search that came from the microphone: the next record() of the same words is saved as 'voice'
    markVoice(text) {
        try { sessionStorage.setItem('taladjai_voice_query', String(text || '').trim().toLowerCase()); } catch {}
    },
    takeInputType(text) {
        try {
            if (sessionStorage.getItem('taladjai_voice_query') === text.toLowerCase()) {
                sessionStorage.removeItem('taladjai_voice_query');
                return 'voice';
            }
        } catch {}
        return 'text';
    },
    record(query, source, resultsCount, delay = 1200, filters = null) {
        const text = String(query || '').trim();
        clearTimeout(this.timers[source]);
        if (text.length < 2) return;
        this.timers[source] = setTimeout(() => {
            const key = text.toLowerCase();
            if (this.last[source] === key) return;
            this.last[source] = key;
            const headers = { 'Content-Type': 'application/json' };
            const token = localStorage.getItem('token');
            if (token) headers.Authorization = `Bearer ${token}`;
            fetch('/api/search-history', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    query: text, source, results_count: Number.isInteger(resultsCount) ? resultsCount : null, session_id: this.sessionId(),
                    input_type: this.takeInputType(text), filters
                }),
                keepalive: true
            }).catch(() => {});
        }, delay);
    }
};
window.SearchLog = SearchLog;

// Global Page Initializer
// Phone fields: digits only, at most 10 (Thai numbers such as 0812345678)
document.addEventListener('input', e => {
    const field = e.target;
    if (!(field instanceof HTMLInputElement) || field.type !== 'tel') return;
    const digits = field.value.replace(/\D/g, '').slice(0, 10);
    if (field.value !== digits) field.value = digits;
});

// Mobile header (< 768px): one sticky row with the logo, a search button and a menu button.
// The main menu and the account area move into a drawer (on wider screens the drawer wrapper
// is display: contents, so the desktop layout does not change).
const MOBILE_HEADER_QUERY = window.matchMedia('(max-width: 767.98px)');
function initMobileHeader() {
    const header = document.querySelector('.site-header--search');
    const inner = header?.querySelector('.header-inner');
    const brand = inner?.querySelector('.brand-logo');
    const nav = inner?.querySelector('.nav-menu');
    const actions = inner?.querySelector('.nav-actions');
    const search = inner?.querySelector('.home-search');
    if (!inner || !brand || !nav || inner.querySelector('.site-drawer')) return;

    const drawer = document.createElement('div');
    drawer.className = 'site-drawer';
    drawer.id = 'site-drawer';
    nav.before(drawer);
    drawer.append(nav);
    if (actions) drawer.append(actions);

    const icon = path => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
    const tools = document.createElement('div');
    tools.className = 'mobile-header-tools';
    if (search) {
        if (!search.id) search.id = 'site-search-form';
        tools.innerHTML += `<button type="button" class="mobile-header-btn mobile-search-toggle" aria-expanded="false" aria-controls="${search.id}" aria-label="เปิดช่องค้นหา">${icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>')}</button>`;
    }
    // The cart stays in sight on phones (the one in the account area is inside the closed menu); Cart.updateBadge fills in the number
    tools.innerHTML += `<a href="/cart.html" class="mobile-header-btn mobile-cart-link" aria-label="ตะกร้าสินค้า">${icon('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>')}<span class="icon-badge cart-count-badge" style="display:none;">0</span></a>`;
    tools.innerHTML += `<button type="button" class="mobile-header-btn mobile-menu-toggle" aria-expanded="false" aria-controls="site-drawer" aria-label="เปิดเมนูหลัก">${icon('<path d="M4 6h16M4 12h16M4 18h16"/>')}</button>`;
    brand.after(tools);
    const menuBtn = tools.querySelector('.mobile-menu-toggle');
    const searchBtn = tools.querySelector('.mobile-search-toggle');

    const focusables = () => [...drawer.querySelectorAll('a[href], button, input, select, summary, [tabindex]:not([tabindex="-1"])')]
        .filter(el => !el.hidden && !el.disabled && el.getClientRects().length);
    function setMenu(open, { restoreFocus = true } = {}) {
        header.classList.toggle('is-menu-open', open);
        menuBtn.setAttribute('aria-expanded', String(open));
        menuBtn.setAttribute('aria-label', open ? 'ปิดเมนูหลัก' : 'เปิดเมนูหลัก');
        menuBtn.innerHTML = icon(open ? '<path d="M18 6 6 18M6 6l12 12"/>' : '<path d="M4 6h16M4 12h16M4 18h16"/>');
        document.body.classList.toggle('mobile-menu-open', open);
        if (open) {
            setSearch(false, { restoreFocus: false });
            header.style.setProperty('--mobile-header-bottom', `${Math.round(header.getBoundingClientRect().bottom)}px`);
            focusables()[0]?.focus();
        }
        else if (restoreFocus) menuBtn.focus();
    }
    function setSearch(open, { restoreFocus = true } = {}) {
        if (!searchBtn) return;
        header.classList.toggle('is-search-open', open);
        searchBtn.setAttribute('aria-expanded', String(open));
        searchBtn.setAttribute('aria-label', open ? 'ปิดช่องค้นหา' : 'เปิดช่องค้นหา');
        if (open) { setMenu(false, { restoreFocus: false }); search.querySelector('input')?.focus(); }
        else if (restoreFocus) searchBtn.focus();
    }
    menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
    searchBtn?.addEventListener('click', () => setSearch(searchBtn.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && header.classList.contains('is-menu-open')) { event.preventDefault(); setMenu(false); }
        else if (event.key === 'Escape' && header.classList.contains('is-search-open') && MOBILE_HEADER_QUERY.matches) { event.preventDefault(); setSearch(false); }
        // Keep Tab inside the open drawer (it covers the page)
        if (event.key === 'Tab' && header.classList.contains('is-menu-open')) {
            const items = [menuBtn, ...focusables()];
            const first = items[0], last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    });
    // composedPath, not header.contains(target): opening the menu swaps the ☰ icon, so a tapped icon is no longer in the header here
    document.addEventListener('click', event => {
        if (header.classList.contains('is-menu-open') && !event.composedPath().includes(header)) setMenu(false, { restoreFocus: false });
    });
    drawer.addEventListener('click', event => { if (event.target.closest('.nav-link')) setMenu(false, { restoreFocus: false }); });
    MOBILE_HEADER_QUERY.addEventListener('change', () => { setMenu(false, { restoreFocus: false }); setSearch(false, { restoreFocus: false }); });
}

document.addEventListener('DOMContentLoaded', () => {
    getToastContainer();
    renderSiteTopbar();
    initMobileHeader();

    // 1. Initialize Accessibility Engine
    if (window.A11y) {
        A11y.init();
    }

    // 2. Render Navbar user menu & cart badge
    if (window.Auth) {
        Auth.renderNavbarUserMenu();
        Auth.checkCurrentUser();
        Auth.updateAuthUI();
    }
    Cart.updateBadge();
    Promise.resolve(Cart.loadFromServer()).finally(() => Cart.applyPending());   // after the account's cart is in, so nothing is overwritten
    // Card buttons are drawn after data loads: describe them as they appear
    Cart.describeForVisitors();
    if (!(window.Auth && Auth.isLoggedIn()) && 'MutationObserver' in window) {
        new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && Cart.describeForVisitors(n.parentNode || n))))
            .observe(document.body, { childList: true, subtree: true });
    }

    // 3. Initialize AI Chatbot Widget
    if (window.ChatbotWidget) {
        ChatbotWidget.init();
    }

    // 4. Highlight active nav link
    const currentPath = window.location.pathname;
    document.querySelectorAll('.nav-link').forEach(link => {
        const href = link.getAttribute('href');
        if (href && currentPath.endsWith(href)) {
            link.classList.add('active');
        }
    });
});

if (typeof window !== 'undefined') {
    window.Cart = Cart;
}
