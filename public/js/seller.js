// ==============================================================================
// SELLER DASHBOARD CONTROLLER
// Products CRUD, Support Goal setup, Order fulfillment & Sales metrics
// ==============================================================================

let currentSellerStore = null;
let currentProducts = [];
let currentOrders = [];
let latestOrderRequest = 0;
const dispatchStatuses = new Set(['paid', 'preparing', 'processing']);

let sellerTrend = null;
const isLowStock = product => Number(product.stock) > 0 && Number(product.stock) < 10;
const overviewTasks = { orders: undefined, messages: undefined, stock: undefined };

// One stop per summary, with the label first even when the number is above it.
function updateSellerCards(panel, state = '') {
    const root = document.getElementById('view-' + panel);
    root.querySelectorAll('.dash-profile-stat-item, .dash-followers-summary > div').forEach(card => {
        const label = card.querySelector('.dash-profile-stat-lbl, span').textContent.trim();
        const value = card.querySelector('.dash-profile-stat-val, strong');
        const unit = panel === 'followers' && value.id !== 'followers-spent' ? ' คน' : '';
        let spoken = state || value.textContent.trim() + unit;
        if (panel === 'profile') {
            const source = value.id === 'dash-stat-prod-count' ? overviewTasks.stock : overviewTasks.orders;
            if (source === undefined) spoken = 'กำลังโหลดข้อมูล';
            if (source === null) spoken = 'โหลดข้อมูลไม่สำเร็จ';
        }
        card.tabIndex = 0;
        card.setAttribute('role', 'group');
        card.setAttribute('aria-label', label + ' ' + spoken.replace(/฿([\d,.]+)/g, '$1 บาท').replace('%', ' เปอร์เซ็นต์'));
    });
}

// A failed check must never look like an empty work queue.
function updateOverviewTask(key, count) {
    overviewTasks[key] = count;
    document.getElementById('task-' + key).hidden = !(count > 0);
    document.getElementById('task-' + key + '-count').textContent = count?.toLocaleString('th-TH') ?? '';
    const status = document.getElementById('overview-work-status');
    const labels = { orders: 'คำสั่งซื้อ', messages: 'ข้อความลูกค้า', stock: 'สต็อกสินค้า' };
    const failures = Object.keys(labels).filter(name => overviewTasks[name] === null);
    const counts = Object.values(overviewTasks);
    if (counts.includes(undefined)) {
        status.textContent = 'กำลังตรวจสอบงานของร้าน…';
    } else if (failures.length) {
        status.textContent = 'โหลดข้อมูล' + failures.map(name => labels[name]).join(' และ ') + 'ไม่สำเร็จ กรุณากดอัปเดตข้อมูลอีกครั้ง';
    } else {
        const tasks = counts.filter(value => value > 0).length;
        status.textContent = tasks ? `มีงานที่ต้องตรวจสอบ ${tasks} ประเภท` : 'ขณะนี้ไม่มีงานที่ต้องดำเนินการ';
    }
}

async function loadOverviewMessages() {
    try {
        const storeId = currentSellerStore?.id;
        if (!storeId) throw new Error('ไม่พบข้อมูลร้านค้า');
        const result = await API.get('/chat/conversations');
        if (!result.success || !Array.isArray(result.data)) throw new Error('โหลดข้อความไม่สำเร็จ');
        const unread = result.data.filter(thread => String(thread.store_id) === String(storeId) && Number(thread.unread) > 0);
        const link = document.getElementById('overview-messages');
        link.href = unread.length === 1
            ? '/messages.html?' + new URLSearchParams({ store_id: storeId, receiver_id: unread[0].contact_user_id })
            : '/messages.html';
        updateOverviewTask('messages', unread.reduce((sum, thread) => sum + Number(thread.unread), 0));
    } catch {
        updateOverviewTask('messages', null);
    }
}

async function refreshOverview(button) {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    document.getElementById('overview-work-status').textContent = 'กำลังตรวจสอบงานของร้าน…';
    try {
        await Promise.all([loadSellerProducts(), loadSellerOrders(), loadOverviewMessages()]);
    } finally {
        button.removeAttribute('aria-disabled');
    }
}

// Overview cards, built from this store's orders with the site-wide revenue formula
// (paid orders, product subtotal + support money, no shipping: services/salesStats.js)
function renderSellerOverview() {
    const trendCard = document.getElementById('seller-trend');
    if (!trendCard || typeof TJDash === 'undefined') return;
    if (!sellerTrend) sellerTrend = TJDash.trend(trendCard, { period: 'month' });
    const set = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
    const daily = TJDash.dailyFromOrders(currentOrders);
    const [previous, current] = TJDash.monthBuckets(daily, 2);
    // The visible values are also part of each card's accessible name.
    TJDash.renderKpi('kpi-revenue', { value: TJFormat.number(current.revenue) + ' บาท', current: current.revenue, previous: previous.revenue });
    TJDash.renderKpi('kpi-orders', { value: TJDash.count(current.orders) + ' รายการ', current: current.orders, previous: previous.orders });
    TJDash.renderKpi('kpi-average', { value: TJDash.money(current.average), current: current.average, previous: previous.average });

    const paidCount = currentOrders.filter(order => TJDash.PAID_STATUSES.includes(order.status)).length;
    const shippedCount = currentOrders.filter(order => ['shipped', 'delivered', 'completed'].includes(order.status)).length;
    const totalRevenue = daily.reduce((sum, row) => sum + row.revenue, 0);
    set('seller-total-revenue', TJDash.money(totalRevenue));
    set('seller-total-orders', TJDash.count(currentOrders.length));
    set('seller-average-order', TJDash.money(paidCount ? totalRevenue / paidCount : 0));

    const statusCounts = {};
    currentOrders.forEach(order => { statusCounts[order.status] = (statusCounts[order.status] || 0) + 1; });
    const groups = TJDash.statusGroups(Object.entries(statusCounts).map(([status, count]) => ({ status, count })));
    const legend = document.getElementById('order-status-legend');
    legend.replaceChildren();
    for (const group of groups) {
        if (!group.count && group.label === 'อื่น ๆ') continue;
        const item = document.createElement('li');
        const total = document.createElement('strong');
        const percent = currentOrders.length ? Math.round(group.count * 100 / currentOrders.length) : 0;
        total.textContent = `${TJDash.count(group.count)} รายการ (${percent}%)`;
        item.append(group.label, total);
        legend.append(item);
    }
    TJDash.funnel(document.getElementById('order-funnel'), [
        { label: 'คำสั่งซื้อทั้งหมด', value: currentOrders.length, icon: 'cart' },
        { label: 'ชำระเงินแล้ว', value: paidCount, icon: 'card' },
        { label: 'จัดส่งแล้ว', value: shippedCount, icon: 'truck' }
    ]);
    sellerTrend.setDaily(daily);
}

// Topbar avatar: the photo, or the first letter of the store name when there is none
function setSellerTopAvatar(url, name) {
    const avatar = document.getElementById('seller-top-avatar');
    const initial = document.getElementById('seller-top-initial');
    if (initial) initial.textContent = Array.from(String(name || '?').trim())[0] || '?';
    if (!avatar || !initial || !url) return;
    avatar.onerror = () => { avatar.hidden = true; initial.hidden = false; };
    avatar.src = url;
    avatar.hidden = false;
    initial.hidden = true;
}

async function initSellerDashboard() {
    if (!Auth.isLoggedIn()) {
        window.location.href = '/login.html?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
        return;
    }

    let user = Auth.getUser();
    // A buyer whose store was just approved is still a buyer in this browser: ask the server first
    if (user.role === 'buyer') user = (await Auth.checkCurrentUser()) || user;
    if (user.role !== 'seller' && user.role !== 'admin') {
        alert('หน้านี้สำหรับบัญชีผู้ขาย/ผู้ผลิตเท่านั้น');
        window.location.href = '/index.html';
        return;
    }

    const initialParams = new URLSearchParams(window.location.search);
    const initialView = window.location.pathname === '/seller-orders.html'
        ? 'orders' : initialParams.get('tab') || initialParams.get('view') || 'overview';
    currentSellerStore = Auth.getStore();
    for (const panel of ['followers', 'profile', 'goal']) {
        updateSellerCards(panel, 'กำลังโหลดข้อมูล');
    }
    // Keep the assistant available without covering the bottom of a zoomed form.
    const assistant = document.getElementById('chatbot-trigger-btn');
    if (assistant) document.querySelector('.dash-topbar-tools').prepend(assistant);
    initSellerForms();
    populateUserProfileData(user);
    applyDashPasswordMode(user);
    switchDashView(initialView, { focusHeading: false });
    if (initialView === 'products') {
        const result = sessionStorage.getItem('seller-product-saved');
        if (result) {
            document.querySelector('#view-products .seller-product-feedback').textContent =
                result === 'edit' ? 'บันทึกการแก้ไขสินค้าแล้ว' : 'เพิ่มสินค้าในร้านแล้ว';
            sessionStorage.removeItem('seller-product-saved');
        }
    }
    if (initialView === 'profile' && initialParams.has('subtab')) {
        switchProfileSubTab(initialParams.get('subtab'), { focusHeading: false });
    }

    // If store is not cached in localStorage, fetch from /api/auth/me
    if (!currentSellerStore) {
        try {
            const meRes = await API.get('/auth/me');
            if (meRes.success && meRes.store) {
                currentSellerStore = meRes.store;
                localStorage.setItem('store', JSON.stringify(currentSellerStore));
                Auth.renderSidebarProfile();
            }
        } catch (e) {
            console.warn('Could not fetch store from /api/auth/me:', e);
        }
    }

    if (currentSellerStore) {
        const titleEl = document.getElementById('seller-store-title');
        if (titleEl) titleEl.innerText = currentSellerStore.store_name;
        // Same photo as the sidebar: the account photo the seller uploaded, the store image only as a fallback
        setSellerTopAvatar(user.avatar_url || currentSellerStore.avatar_image, currentSellerStore.store_name);
        populateStoreProfileForm(currentSellerStore);
    }

    // Period buttons and date controls work right away, the numbers follow when the orders load
    const trendCard = document.getElementById('seller-trend');
    if (trendCard && !sellerTrend) sellerTrend = TJDash.trend(trendCard, { period: 'month' });
    if (document.getElementById('view-overview').classList.contains('active')) {
        await refreshOverview(document.getElementById('overview-refresh'));
    } else {
        await Promise.all([loadSellerProducts(), loadSellerOrders()]);
    }

}

function switchDashView(viewName, { focusHeading = true } = {}) {
    if (viewName === 'settings') viewName = 'store';
    if (!document.getElementById(`view-${viewName}`)?.classList.contains('dash-panel')) viewName = 'overview';

    // 1. Hide all dash panels
    document.querySelectorAll('.dash-panel').forEach(p => p.classList.remove('active'));

    // 2. Remove active state from all sidebar items
    document.querySelectorAll('.dash-menu-link').forEach(link => { link.classList.remove('active'); link.removeAttribute('aria-current'); });

    // 3. Activate target panel
    const targetPanel = document.getElementById(`view-${viewName}`);
    if (targetPanel) {
        targetPanel.classList.add('active');
    }

    // 4. Activate sidebar item
    const navItem = document.getElementById(`nav-item-${viewName}`);
    if (navItem) {
        navItem.classList.add('active');
        navItem.setAttribute('aria-current', 'page');
    }

    // 5. Update topbar breadcrumb & title
    const titles = {
        overview: 'ภาพรวมร้านค้า',
        products: 'จัดการสินค้า',
        orders: 'จัดการคำสั่งซื้อ',
        goal: 'เป้าหมายการสนับสนุน',
        followers: 'ผู้ติดตามร้านค้า',
        profile: 'โปรไฟล์และบัญชีผู้ขาย',
        store: 'จัดการร้านค้า',
        settings: 'ตั้งค่าร้านค้า & เป้าหมาย'
    };
    const titleText = titles[viewName] || 'ภาพรวมร้านค้า';
    const titleEl = document.getElementById('page-current-title');
    const subBreadcrumb = document.getElementById('breadcrumb-sub');
    document.title = titleText + ' | ศูนย์ผู้ขายตลาดใจ';
    if (titleEl) titleEl.innerText = titleText;
    if (subBreadcrumb) subBreadcrumb.innerText = titleText;
    if (focusHeading && targetPanel) titleEl.focus();

    if (viewName === 'products' && focusHeading) {
        document.getElementById('product-search-input').value = '';
        selectProductStock('all');
    } else if (viewName === 'orders' && focusHeading) {
        document.getElementById('seller-order-search').value = '';
        document.getElementById('seller-order-status').value = 'all';
        filterSellerOrders();
    } else if (viewName === 'profile') {
        updateProfileHeroStats();
    } else if (viewName === 'goal' || viewName === 'overview') {
        renderSupportGoalMetrics();
        if (viewName === 'overview' && focusHeading && overviewTasks.messages === undefined) loadOverviewMessages();
    } else if (viewName === 'followers') {
        loadStoreFollowers();
    }

    // Update browser URL query params without reloading
    try {
        const url = new URL(window.location);
        url.pathname = '/seller-dashboard.html';
        url.searchParams.set('tab', viewName);
        if (viewName !== 'profile') url.searchParams.delete('subtab');
        window.history.replaceState({}, '', url);
    } catch (e) {}
}

// ==============================================================================
// FOLLOWERS (buyers who follow this store)
// ==============================================================================
let storeFollowers = [];
const escapeSellerHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function followerDate(value) {
    if (!value) return '';
    const raw = String(value);
    const date = new Date(/[TZ]/.test(raw) ? raw : raw.replace(' ', 'T') + 'Z');
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}

async function loadStoreFollowers() {
    const status = document.getElementById('followers-status');
    if (!status) return;
    status.textContent = 'กำลังโหลด...';
    try {
        const res = await API.get('/follows/followers');
        if (!res.success) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        storeFollowers = res.data || [];
        storeFollowers.storeId = res.store_id;
        const badge = document.getElementById('nav-followers-count');
        if (badge) { badge.textContent = storeFollowers.length; badge.hidden = !storeFollowers.length; }
        renderStoreFollowers();
    } catch (err) {
        status.textContent = 'โหลดผู้ติดตามไม่สำเร็จ กรุณากดรีเฟรชข้อมูลเพื่อลองอีกครั้ง';
        updateSellerCards('followers', 'โหลดข้อมูลไม่สำเร็จ');
    }
}

function renderStoreFollowers() {
    const list = document.getElementById('followers-list');
    const status = document.getElementById('followers-status');
    if (!list) return;
    const money = v => `${TJFormat.money((Number(v) || 0))}`;
    const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const followedAt = f => new Date(/[TZ]/.test(String(f.followed_at)) ? f.followed_at : String(f.followed_at).replace(' ', 'T') + 'Z').getTime();
    document.getElementById('followers-total').textContent = storeFollowers.length.toLocaleString('th-TH');
    document.getElementById('followers-buyers').textContent = storeFollowers.filter(f => f.order_count > 0).length.toLocaleString('th-TH');
    document.getElementById('followers-new').textContent = storeFollowers.filter(f => followedAt(f) >= monthAgo).length.toLocaleString('th-TH');
    document.getElementById('followers-spent').textContent = money(storeFollowers.reduce((s, f) => s + (Number(f.total_spent) || 0), 0));
    updateSellerCards('followers');

    const q = (document.getElementById('followers-search')?.value || '').trim().toLowerCase();
    const sort = document.getElementById('followers-sort')?.value || 'recent';
    const rows = storeFollowers.filter(f => !q || String(f.full_name).toLowerCase().includes(q));
    if (sort === 'spent') rows.sort((a, b) => b.total_spent - a.total_spent);
    else if (sort === 'orders') rows.sort((a, b) => b.order_count - a.order_count);
    else if (sort === 'name') rows.sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), 'th'));
    else rows.sort((a, b) => followedAt(b) - followedAt(a));

    status.textContent = storeFollowers.length
        ? (rows.length ? `แสดง ${rows.length} จาก ${storeFollowers.length} คน` : 'ไม่พบผู้ติดตามชื่อนี้ ลองเปลี่ยนคำค้นหา')
        : 'ยังไม่มีผู้ติดตาม ชวนลูกค้ากด "ติดตามร้าน" ที่หน้าร้านค้าของคุณ เพื่อรับข่าวสินค้าใหม่';
    list.innerHTML = rows.map(f => {
        const name = escapeSellerHtml(f.full_name);
        const initial = escapeSellerHtml(Array.from(String(f.full_name || '?').trim())[0] || '?');
        return `
            <li class="dash-follower" tabindex="0" aria-label="${name} ติดตามเมื่อ ${escapeSellerHtml(followerDate(f.followed_at))} สั่งซื้อ ${Number(f.order_count) || 0} ครั้ง ยอดซื้อ ${TJFormat.number(f.total_spent)} บาท สนับสนุน ${TJFormat.number(f.total_tips)} บาท">
            <span class="dash-follower-avatar" aria-hidden="true">${f.avatar_url ? `<img src="${escapeSellerHtml(f.avatar_url)}" alt="" loading="lazy">` : initial}</span>
            <div class="dash-follower-main">
                <strong>${name}</strong>
                <span>ติดตามเมื่อ ${escapeSellerHtml(followerDate(f.followed_at))}${f.last_order_at ? ` · สั่งซื้อล่าสุด ${escapeSellerHtml(followerDate(f.last_order_at))}` : ''}</span>
            </div>
            <dl class="dash-follower-stats">
                <div><dt>คำสั่งซื้อ</dt><dd>${(Number(f.order_count) || 0).toLocaleString('th-TH')}</dd></div>
                <div><dt>ยอดซื้อ</dt><dd>${money(f.total_spent)}</dd></div>
                <div><dt>สนับสนุน</dt><dd>${money(f.total_tips)}</dd></div>
            </dl>
            ${f.has_conversation
                ? `<a class="btn btn-sm btn-outline-dark dash-follower-chat" href="/messages.html?store_id=${Number(storeFollowers.storeId)}&receiver_id=${Number(f.id)}" aria-label="ตอบข้อความ ${name}">ตอบข้อความ</a>`
                : '<span class="dash-follower-chat">ยังไม่มีการสนทนา</span>'}
        </li>`;
    }).join('');
}

document.addEventListener('DOMContentLoaded', () => {
    const tabList = document.querySelector('#view-profile [role="tablist"]');
    tabList.addEventListener('keydown', event => {
        const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
        const index = tabs.indexOf(event.target);
        if (index < 0) return;
        let next;
        switch (event.key) {
            case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
            case 'ArrowRight': next = (index + 1) % tabs.length; break;
            case 'Home': next = 0; break;
            case 'End': next = tabs.length - 1; break;
            default: return;
        }
        event.preventDefault();
        tabs[next].click();
        tabs[next].focus();
    });
    document.getElementById('followers-search')?.addEventListener('input', renderStoreFollowers);
    document.getElementById('followers-sort')?.addEventListener('change', renderStoreFollowers);
    document.getElementById('followers-refresh')?.addEventListener('click', loadStoreFollowers);
    // Show the follower count on the menu right away
    if (window.Auth && Auth.getUser()?.role === 'seller' && !new URLSearchParams(location.search).get('tab')?.startsWith('followers')) loadStoreFollowers();
});

function switchTab(tabName) {
    switchDashView(tabName);
}

// ==============================================================================
// PROFILE & ACCOUNT MANAGEMENT CONTROLLER (TALADJAI THEME)
// ==============================================================================

function switchProfileSubTab(subTabName, options) {
    if (subTabName === 'store') { switchDashView('store', options); return; }
    const subTabs = ['info', 'security'];
    if (!subTabs.includes(subTabName)) subTabName = 'info';

    subTabs.forEach(st => {
        const btn = document.getElementById(`btn-subtab-${st}`);
        const content = document.getElementById(`subtab-content-${st}`);
        if (btn) {
            btn.classList.toggle('active', st === subTabName);
            btn.setAttribute('aria-selected', String(st === subTabName));
            btn.tabIndex = st === subTabName ? 0 : -1;
        }
        if (content) content.classList.toggle('active', st === subTabName);
    });

    try {
        const url = new URL(window.location);
        url.searchParams.set('subtab', subTabName);
        window.history.replaceState({}, '', url);
    } catch (e) {}
}

function setSellerProfileAvatar(image, url, name) {
    if (!image) return;
    const initial = image.parentElement.querySelector('.seller-profile-initial');
    if (initial) initial.textContent = Array.from((name || 'ช').trim())[0] || 'ช';
    image.onload = () => { image.hidden = false; if (initial) initial.hidden = true; };
    image.onerror = () => { image.hidden = true; if (initial) initial.hidden = false; };
    image.hidden = true;
    if (initial) initial.hidden = false;
    if (url) image.src = url;
    else image.removeAttribute('src');
}

function populateUserProfileData(user) {
    if (!user) user = Auth.getUser();
    if (!user) return;

    const defaultAvatar = '';
    const userAvatar = user.avatar_url || (currentSellerStore && currentSellerStore.avatar_image) || defaultAvatar;

    // Hero elements
    const heroAvatar = document.getElementById('dash-profile-hero-avatar');
    const heroName = document.getElementById('dash-profile-hero-name');
    const heroEmail = document.getElementById('dash-profile-hero-email');
    const heroBio = document.getElementById('dash-profile-hero-bio');
    const heroRole = document.getElementById('dash-profile-hero-role');

    setSellerProfileAvatar(heroAvatar, userAvatar, user.full_name);
    if (heroName) heroName.innerText = user.full_name || (currentSellerStore && currentSellerStore.store_name) || 'ช่างฝีมือตลาดใจ';
    if (heroEmail) heroEmail.innerText = user.email || '';
    if (heroBio) heroBio.innerText = user.bio || 'ร่วมสืบสานงานหัตถศิลป์ไทยและส่งต่อคุณค่าสู่สังคม';
    if (heroRole) {
        heroRole.innerText = user.role === 'admin' ? 'ผู้ดูแลระบบตลาดใจ' : 'ช่างฝีมือตลาดใจ';
    }

    // Form inputs
    const editFullName = document.getElementById('dash-edit-fullname');
    const editEmail = document.getElementById('dash-edit-email');
    const editPhone = document.getElementById('dash-edit-phone');
    const editBio = document.getElementById('dash-edit-bio');
    const avatarPreview = document.getElementById('dash-avatar-preview');
    const avatarUrl = document.getElementById('dash-avatar-url');

    if (editFullName) editFullName.value = user.full_name || '';
    if (editEmail) editEmail.value = user.email || '';
    if (editPhone) editPhone.value = user.phone || '';
    if (editBio) editBio.value = user.bio || '';
    setSellerProfileAvatar(avatarPreview, userAvatar, user.full_name);
    if (avatarUrl) avatarUrl.value = user.avatar_url || '';

    updateProfileHeroStats();
}

function updateProfileHeroStats() {
    const prodCountEl = document.getElementById('dash-stat-prod-count');
    const ordersCountEl = document.getElementById('dash-stat-orders-count');
    const tipsAmountEl = document.getElementById('dash-stat-tips-amount');

    if (prodCountEl) prodCountEl.innerText = `${currentProducts.length} ชิ้น`;
    if (ordersCountEl) ordersCountEl.innerText = `${currentOrders.length} ออเดอร์`;
    if (tipsAmountEl) {
        const totalTips = currentOrders.reduce((sum, o) => sum + (parseFloat(o.tip_amount) || 0), 0);
        tipsAmountEl.innerText = `${TJFormat.money(totalTips)}`;
    }
    updateSellerCards('profile');
}

// Keep instructions linked when a field also has an error. The native constraints
// remain a fallback until this page has installed its Thai feedback handlers.
function sellerFieldMessage(field) {
    const validity = field.validity;
    if (validity.badInput) return 'กรุณากรอกยอดเงินเป็นตัวเลข';
    if (field.required && (validity.valueMissing || (field.type === 'text' && !field.value.trim()))) {
        const label = field.labels[0].textContent.replace('*', '').trim();
        return 'กรุณากรอก' + label;
    }
    if (validity.patternMismatch) return 'กรุณากรอกเบอร์โทรศัพท์เป็นตัวเลขไม่เกิน 10 หลัก';
    if (validity.tooShort) return 'กรุณาใช้รหัสผ่านอย่างน้อย 6 ตัวอักษร';
    if (validity.rangeUnderflow || validity.stepMismatch) {
        // Registration accepts any positive amount. Editing the shop must not
        // require changing an existing target that predates the editor's steps.
        if (field.valueAsNumber > 0 && field.valueAsNumber === Number(currentSellerStore?.support_goal_target)) return '';
        return 'กรุณาระบุยอดตั้งแต่ 1,000 บาทขึ้นไป เช่น 1,500 บาท';
    }
    if (field.id === 'dash-pwd-confirm' && field.value !== document.getElementById('dash-pwd-new').value) {
        return 'รหัสผ่านไม่ตรงกัน กรุณากรอกให้ตรงกับรหัสผ่านใหม่';
    }
    return field.validationMessage;
}

function showSellerFieldError(field, message) {
    const id = field.id + '-error';
    let error = document.getElementById(id);
    if (!message && !error) return;
    if (!error) {
        error = document.createElement('p');
        error.className = 'seller-field-error';
        error.id = id;
        field.after(error);
        const help = field.getAttribute('aria-describedby') || '';
        field.setAttribute('aria-describedby', (help + ' ' + id).trim());
    }
    error.textContent = message;
    error.hidden = !message;
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
}

function sellerFeedback(form, message, failed = false) {
    const status = form.querySelector('.seller-feedback');
    status.classList.toggle('is-error', failed);
    status.textContent = message;
}

function initSellerForms() {
    document.querySelectorAll('.dash-panel form .seller-feedback').forEach(status => {
        const form = status.closest('form');
        form.noValidate = true;
        form.addEventListener('input', ({ target }) => {
            if (form.dataset.saving) form.dataset.editedWhileSaving = 'true';
            else sellerFeedback(form, '');
            if (target.matches('[required], [pattern]') && target.hasAttribute('aria-invalid')) {
                showSellerFieldError(target, sellerFieldMessage(target));
            }
            if (target.id === 'dash-pwd-new') {
                const confirm = document.getElementById('dash-pwd-confirm');
                if (confirm.hasAttribute('aria-invalid')) showSellerFieldError(confirm, sellerFieldMessage(confirm));
            }
            if (target.id === 'store-disability-type' || target.id === 'store-disability-consent') {
                document.getElementById('store-disability-consent-error').textContent = '';
                document.getElementById('store-disability-consent').removeAttribute('aria-invalid');
            }
        });
    });
}

function beginSellerSave(form) {
    if (form.dataset.saving) return false;
    const invalid = [];
    for (const field of form.querySelectorAll('[required], [pattern]')) {
        const message = sellerFieldMessage(field);
        showSellerFieldError(field, message);
        if (message) invalid.push(field);
    }
    if (form.id === 'store-profile-form') {
        const select = document.getElementById('store-disability-type');
        const consent = document.getElementById('store-disability-consent');
        if (!select.disabled && select.value && !consent.checked) {
            document.getElementById('store-disability-consent-error').textContent =
                'กรุณายืนยันความยินยอม หรือเลือกกลุ่มความพิการเป็น “ไม่ระบุ”';
            consent.setAttribute('aria-invalid', 'true');
            invalid.push(consent);
        }
        const videoError = validateStoreVideoInput();
        if (videoError) invalid.push(videoError);
        const goalTitle = document.getElementById('store-goal-title');
        const goalTarget = document.getElementById('store-goal-target');
        const goalMessage = (field) => field === goalTitle
            ? (!goalTitle.value.trim() && goalTarget.value ? 'กรอกยอดเงินแล้ว กรุณาบอกด้วยว่าจะนำเงินไปทำอะไร หรือลบยอดเงินออกถ้ายังไม่ตั้งเป้าหมาย' : '')
            : (goalTitle.value.trim() && !goalTarget.value ? 'กรอกชื่อเป้าหมายแล้ว กรุณากรอกยอดเงินด้วย หรือลบชื่อเป้าหมายออกถ้ายังไม่ตั้งเป้าหมาย'
                : goalTarget.value && !(goalTarget.valueAsNumber >= 1000) ? 'ยอดเงินเป้าหมายต้องไม่ต่ำกว่า 1,000 บาท' : '');
        for (const field of [goalTitle, goalTarget]) {
            const message = goalMessage(field);
            showSellerFieldError(field, message);
            if (message) invalid.push(field);
        }
    }
    if (invalid.length) {
        sellerFeedback(form, `ยังไม่ได้บันทึก กรุณาตรวจสอบข้อมูล ${invalid.length} ช่อง`, true);
        form.querySelector('[aria-invalid="true"]').focus();
        return false;
    }
    form.dataset.saving = 'true';
    form.querySelector('[type="submit"]').setAttribute('aria-disabled', 'true');
    sellerFeedback(form, 'กำลังบันทึกข้อมูล…');
    return true;
}

function endSellerSave(form) {
    if (form.dataset.editedWhileSaving && !form.querySelector('.seller-feedback').classList.contains('is-error')) {
        sellerFeedback(form, form.id === 'dash-password-form'
            ? 'เปลี่ยนรหัสผ่านแล้ว ข้อมูลที่พิมพ์ระหว่างรอไม่ได้ถูกส่ง'
            : 'บันทึกข้อมูลก่อนหน้าแล้ว กรุณากดบันทึกอีกครั้งเพื่อเก็บรายการที่เพิ่งแก้ไข');
    }
    delete form.dataset.editedWhileSaving;
    delete form.dataset.saving;
    form.querySelector('[type="submit"]').removeAttribute('aria-disabled');
}

function handleDashAvatarFileSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const nameLabel = document.getElementById('dash-selected-avatar-name');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        e.target.value = '';
        nameLabel.textContent = 'เลือกรูปไม่สำเร็จ กรุณาเลือกไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB';
        nameLabel.style.color = 'var(--color-error)';
        const user = Auth.getUser();
        const previous = user.avatar_url || currentSellerStore?.avatar_image;
        setSellerProfileAvatar(document.getElementById('dash-avatar-preview'), previous, user.full_name);
        setSellerProfileAvatar(document.getElementById('dash-profile-hero-avatar'), previous, user.full_name);
        return;
    }
    nameLabel.textContent = `เลือก ${file.name} แล้ว กดบันทึกข้อมูลส่วนตัวเพื่อยืนยัน`;
    nameLabel.style.color = 'var(--color-success)';

    const reader = new FileReader();
    reader.onload = function(evt) {
        if (e.target.files[0] !== file) return;
        const previewEl = document.getElementById('dash-avatar-preview');
        const heroEl = document.getElementById('dash-profile-hero-avatar');
        if (previewEl) previewEl.src = evt.target.result;
        if (heroEl) heroEl.src = evt.target.result;
    };
    reader.readAsDataURL(file);
}

async function handleDashUpdateProfile(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!beginSellerSave(form)) return;
    const full_name = document.getElementById('dash-edit-fullname').value.trim();
    const phone = document.getElementById('dash-edit-phone').value.trim();
    const bio = document.getElementById('dash-edit-bio').value.trim();
    const fileInput = document.getElementById('dash-avatar-file');
    let avatar_url = document.getElementById('dash-avatar-url').value.trim();

    try {
        if (fileInput && fileInput.files && fileInput.files.length > 0) {
            sellerFeedback(form, 'กำลังอัปโหลดรูปภาพ…');
            const formData = new FormData();
            formData.append('avatar', fileInput.files[0]);

            const uploadRes = await API.upload('/auth/upload-avatar', formData);
            if (uploadRes && uploadRes.success && uploadRes.avatar_url) {
                avatar_url = uploadRes.avatar_url;
            } else {
                throw new Error((uploadRes && uploadRes.message) || 'อัปโหลดรูปภาพไม่สำเร็จ');
            }
        }

        sellerFeedback(form, 'กำลังบันทึกข้อมูลส่วนตัว…');
        const res = await API.put('/auth/profile', {
            full_name,
            phone,
            avatar_url,
            bio
        });

        if (res.success && res.user) {
            Auth.saveSession(API.getToken(), res.user, res.store || currentSellerStore);
            if (!form.dataset.editedWhileSaving) populateUserProfileData(res.user);

            // Update topbar avatar
            if (res.user.avatar_url) setSellerTopAvatar(res.user.avatar_url, currentSellerStore?.store_name);

            if (form.dataset.editedWhileSaving) return;
            fileInput.value = '';
            const nameLabel = document.getElementById('dash-selected-avatar-name');
            if (nameLabel) {
                nameLabel.innerHTML = 'รองรับ JPG, PNG, WebP (ขนาดไฟล์ไม่เกิน 5MB)';
                nameLabel.style.color = 'var(--dash-text-muted)';
            }

            sellerFeedback(form, 'บันทึกข้อมูลส่วนตัวแล้ว');
        } else {
            throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        }
    } catch (err) {
        sellerFeedback(form, `บันทึกข้อมูลส่วนตัวไม่สำเร็จ ${err.message}`, true);
    } finally {
        endSellerSave(form);
    }
}

// Same rules as the profile page (js/profile.js applyPasswordMode): no password yet = set a first one,
// no e-mail = a password could never be used, so no form
let dashHasPassword = true;
async function applyDashPasswordMode(cached) {
    let user = cached;
    if (user.has_password === undefined) {
        try { user = (await API.get('/auth/me')).user; } catch { return; }   // keep the usual form
    }
    dashHasPassword = user.has_password !== false;
    const noEmail = !dashHasPassword && !user.email;
    const $ = id => document.getElementById(id);
    if (!$('dash-password-form')) return;
    $('dash-password-heading').textContent = dashHasPassword ? 'ความปลอดภัยและเปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่าน';
    const note = $('dash-password-first-note');
    note.hidden = dashHasPassword;
    note.textContent = noEmail
        ? 'บัญชีนี้ไม่มีอีเมล จึงเข้าสู่ระบบด้วยรหัสผ่านไม่ได้ เข้าสู่ระบบด้วยปุ่ม Google, Facebook หรือ LINE ที่เชื่อมไว้เท่านั้น'
        : 'บัญชีนี้สมัครด้วย Google, Facebook หรือ LINE จึงยังไม่มีรหัสผ่าน ตั้งรหัสผ่านไว้เพื่อเข้าสู่ระบบด้วยอีเมลได้ด้วย';
    $('dash-password-form').hidden = noEmail;
    $('dash-pwd-current-group').hidden = !dashHasPassword;
    $('dash-pwd-current').required = dashHasPassword;
    $('btn-save-dash-pwd').textContent = dashHasPassword ? 'ยืนยันเปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่าน';
}

async function handleDashChangePassword(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!beginSellerSave(form)) return;
    const first = !dashHasPassword;
    try {
        const res = await API.put('/auth/password', {
            ...(first ? {} : { current_password: document.getElementById('dash-pwd-current').value }),
            new_password: document.getElementById('dash-pwd-new').value
        });
        if (!res.success) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        if (res.token) API.setToken(res.token);     // the change ended every older sign-in, this one included
        if (!form.dataset.editedWhileSaving) form.reset();
        sellerFeedback(form, first ? 'ตั้งรหัสผ่านแล้ว เข้าสู่ระบบด้วยอีเมลและรหัสผ่านนี้ได้' : 'เปลี่ยนรหัสผ่านแล้ว อุปกรณ์อื่นที่เข้าสู่ระบบไว้จะต้องเข้าสู่ระบบใหม่');
        if (first) applyDashPasswordMode({ ...Auth.getUser(), has_password: true });
    } catch (err) {
        sellerFeedback(form, `${first ? 'ตั้งรหัสผ่าน' : 'เปลี่ยนรหัสผ่าน'}ไม่สำเร็จ ${err.message}`, true);
    } finally {
        endSellerSave(form);
    }
}

function renderInventorySummary(source) {
    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };
    const format = value => value.toLocaleString('th-TH');
    if (source === 'products') {
        const total = currentProducts.length;
        const normal = currentProducts.filter(product => Number(product.stock) >= 10).length;
        const low = currentProducts.filter(isLowStock).length;
        const out = currentProducts.filter(product => Number(product.stock) <= 0).length;
        for (const [key, count] of Object.entries({ total, low, out })) {
            setText(`inventory-${key}`, format(count));
        }
        setText('inventory-total-note', '');
        setText('metric-products', format(normal + low) + ' รายการ');
        updateOverviewTask('stock', low);
    }
    if (source === 'orders') {
        const picking = currentOrders.filter(order => dispatchStatuses.has(order.status));
        const units = picking.reduce((sum, order) => sum + (order.items || []).reduce((count, item) => count + (Number(item.quantity) || 0), 0), 0);
        setText('inventory-picking', format(picking.length));
        setText('inventory-picking-detail', units ? `(${format(units)} ชิ้น)` : '');
        updateOverviewTask('orders', picking.length);
        document.getElementById('inventory-dispatch-orders').hidden = picking.length === 0;
    }
}

function renderProductsTableHtml(products) {
    if (!products || products.length === 0) {
        return `
            <div style="padding:3rem 2rem; text-align:center; background:var(--color-surface); border:1.5px dashed var(--dash-border, var(--color-divider)); border-radius:12px;">
                <div style="font-size:1.1rem; font-weight:700; color:var(--brand-dark, var(--color-primary)); margin-bottom:8px;">ยังไม่มีสินค้าในร้านของคุณ</div>
                <p style="color:var(--color-text-muted); font-size: 1rem; margin-bottom:1.25rem;">เริ่มต้นสร้างรายได้ด้วยการลงชิ้นงานหัตถกรรม พร้อมสร้างโมเดล 3D ได้ทันที</p>
                <a href="/product-add.html" class="dash-btn-primary">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                    <span>เพิ่มสินค้าใหม่</span>
                </a>
            </div>
        `;
    }

    return `
        <div class="seller-product-list">
            <table class="dashboard-table seller-product-table" role="table" aria-label="สินค้าในร้าน">
                <thead role="rowgroup">
                    <tr role="row">
                        <th role="columnheader" scope="col">สินค้าและเรื่องราว</th>
                        <th role="columnheader" scope="col">หมวดหมู่</th>
                        <th role="columnheader" scope="col">ราคา</th>
                        <th role="columnheader" scope="col">สต็อก</th>
                        <th role="columnheader" scope="col">โมเดล 3D 360°</th>
                        <th role="columnheader" scope="col">จัดการ</th>
                    </tr>
                </thead>
                <tbody role="rowgroup">
                    ${products.map(p => `
                        <tr role="row" data-stock-level="${isLowStock(p) ? 'low' : Number(p.stock) <= 0 ? 'out' : 'normal'}">
                            <td role="cell">
                                <div style="display:flex; align-items:center; gap:14px;">
                                    <div class="prod-thumb-container">
                                        <img loading="lazy" decoding="async" data-image-store-id="${escapeSellerHtml(p.store_id)}" src="${escapeSellerHtml(p.image_url)}" alt="" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=200&auto=format&fit=crop&q=80';">
                                    </div>
                                    <div style="min-width:0;">
                                        <strong class="seller-product-name">${escapeSellerHtml(p.name)}</strong>
                                        <div class="seller-product-story">
                                            ${escapeSellerHtml((p.story || p.description || 'หัตถกรรมฝีมือประณีต').substring(0, 45))}...
                                        </div>
                                    </div>
                                </div>
                            </td>
                            <td role="cell">
                                <span class="seller-product-label" aria-hidden="true">หมวดหมู่</span>
                                <span style="background:var(--color-surface-alt); color:var(--color-primary); font-size: 1rem; font-weight:600; padding:4px 10px; border-radius:9999px; display:inline-block;">
                                    ${escapeSellerHtml(p.category_name || 'ทั่วไป')}
                                </span>
                            </td>
                            <td role="cell">
                                <span class="seller-product-label" aria-hidden="true">ราคา</span>
                                <span style="font-family:var(--font-heading); font-weight:800; color:var(--color-primary); font-size:1.05rem;">
                                    ${TJFormat.money((parseFloat(p.price) || 0))}
                                </span>
                            </td>
                            <td role="cell">
                                <span class="seller-product-label" aria-hidden="true">สต็อก</span>
                                <span style="font-weight:600; color:${p.stock > 0 ? 'var(--color-success)' : 'var(--color-error)'};">
                                    ${escapeSellerHtml(p.stock)} ชิ้น
                                </span>
                            </td>
                            <td role="cell">
                                <span class="seller-product-label" aria-hidden="true">โมเดล 3D</span>
                                ${p.model_3d_url ? `
                                    <span class="badge-3d-active" title="มีโมเดล 3D 360°">
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>
                                        โมเดล 3D 360°
                                    </span>
                                ` : '<span>ไม่มี</span>'}
                            </td>
                            <td role="cell">
                                <div class="table-action-group">
                                <a href="/product-add.html?id=${encodeURIComponent(p.id)}" class="btn-action-edit" aria-label="แก้ไข ${escapeSellerHtml(p.name)}" aria-describedby="product-info-${Number(p.id)}">
                                    <span hidden id="product-info-${Number(p.id)}">ราคา ${TJFormat.number(p.price)} บาท คงเหลือ ${Number(p.stock)} ชิ้น ${p.model_3d_url ? 'มี' : 'ไม่มี'}โมเดล 3 มิติ</span>
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                        แก้ไข
                                    </a>
                                    <button type="button" onclick="showStockHistory(${Number(p.id)})" class="btn-action-edit" aria-label="ประวัติสต็อก ${escapeSellerHtml(p.name)}">ประวัติสต็อก</button>
                                    <button type="button" onclick="deleteProduct(${Number(p.id)}, this)" class="btn-action-delete" aria-label="ลบ ${escapeSellerHtml(p.name)}">
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                        ลบ
                                    </button>
                                </div>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function openLowStockProducts() {
    switchDashView('products', { focusHeading: false });
    document.getElementById('product-search-input').value = '';
    selectProductStock('low');
    document.querySelector('#product-stock-filter [data-stock="low"]').focus();
}

function selectProductStock(level) {
    document.querySelectorAll('#product-stock-filter [data-stock]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.stock === level));
    });
    filterProductsTable();
}

function filterProductsTable() {
    const query = document.getElementById('product-search-input').value.trim().toLocaleLowerCase('th');
    const level = document.querySelector('#product-stock-filter [aria-pressed="true"]').dataset.stock;
    const names = document.querySelectorAll('#seller-products-full-table-container .seller-product-name');
    let matches = 0;
    names.forEach(name => {
        const row = name.closest('tr');
        const match = (level === 'all' || row.dataset.stockLevel === level) && name.textContent.toLocaleLowerCase('th').includes(query);
        row.hidden = !match;
        if (match) matches++;
    });
    const status = document.getElementById('seller-product-search-result');
    const label = { all: 'สินค้า', low: 'สินค้าใกล้หมด', out: 'สินค้าหมด' }[level];
    status.textContent = names.length
        ? (matches ? `พบ${label} ${matches.toLocaleString('th-TH')} รายการ` : 'ไม่พบสินค้าตามเงื่อนไขที่เลือก')
        : '';
}

async function loadSellerProducts() {
    const fullContainer = document.getElementById('seller-products-full-table-container');
    try {
        const storeId = currentSellerStore?.id;
        if (!storeId) throw new Error('ไม่พบข้อมูลร้าน กรุณาโหลดหน้าใหม่');
        const res = await API.get(`/stores/${storeId}`);
        if (!res.success || !res.data) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        currentProducts = res.data.products || [];
        syncSellerVideoDetails(res.data);
        if (res.data.support_goal_current != null) {
            currentSellerStore.support_goal_current = res.data.support_goal_current;
            renderSupportGoalMetrics();
        }
        renderInventorySummary('products');
        fullContainer.innerHTML = renderProductsTableHtml(currentProducts);
        filterProductsTable();
        updateProfileHeroStats();
    } catch (err) {
        document.getElementById('inventory-total-note').textContent = 'โหลดสินค้าไม่สำเร็จ ลองอีกครั้งที่รายการสินค้า';
        const errorHtml = `<div class="seller-load-error"><p role="alert">โหลดสินค้าไม่สำเร็จ ${escapeSellerHtml(err.message)}</p>
            <button class="btn btn-outline" type="button" onclick="retrySellerList(this, loadSellerProducts)">โหลดสินค้าอีกครั้ง</button></div>`;
        document.getElementById('metric-products').textContent = 'โหลดข้อมูลไม่สำเร็จ';
        updateOverviewTask('stock', null);
        document.querySelectorAll('#product-stock-filter strong').forEach(count => count.textContent = '—');
        updateSellerCards('profile');
        if (fullContainer) fullContainer.innerHTML = errorHtml;
        filterProductsTable();
    }
}

async function retrySellerList(button, load) {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'กำลังโหลด…';
    const container = button.closest('.seller-load-error').parentElement;
    await load();
    if (document.activeElement === document.body && container.closest('.dash-panel.active')) {
        const next = Array.from(container.querySelectorAll('button, a')).find(control => control.getClientRects().length);
        (next || container.closest('.dash-table-card').querySelector('input') || document.getElementById('page-current-title')).focus();
    }
}

function renderOrderSummary(orders) {
    const counts = { total: orders.length, waiting: 0, dispatch: 0, shipped: 0, completed: 0, cancelled: 0 };
    orders.forEach(order => {
        if (order.status === 'pending') counts.waiting++;
        else if (dispatchStatuses.has(order.status)) counts.dispatch++;
        else if (order.status === 'shipped') counts.shipped++;
        else if (['completed', 'delivered'].includes(order.status)) counts.completed++;
        else if (order.status === 'cancelled') counts.cancelled++;
    });
    Object.entries(counts).forEach(([key, value]) => {
        const element = document.getElementById(`order-summary-${key}`);
        if (element) element.textContent = value.toLocaleString('th-TH');
    });
    const status = document.getElementById('order-summary-status');
    if (status) status.textContent = '';
}

async function loadSellerOrders() {
    const request = ++latestOrderRequest;
    const refresh = document.getElementById('seller-trend-refresh');
    if (request > 1) refresh.textContent = 'กำลังอัปเดตยอดขายและคำสั่งซื้อ…';
    const container = document.getElementById('seller-orders-container');
    try {
        const res = await API.get('/orders/seller-orders');
        if (request !== latestOrderRequest) return;
        if (!res.success) throw new Error(res.message || 'โหลดคำสั่งซื้อไม่สำเร็จ');
        if (res.success) {
            currentOrders = res.data || [];
            renderInventorySummary('orders');
            renderOrderSummary(currentOrders);
            renderSellerOverview();
            refresh.textContent = request > 1 ? 'อัปเดตยอดขายและคำสั่งซื้อแล้ว' : '';
            updateProfileHeroStats();
            renderSupportGoalMetrics();
            const totalTips = currentOrders.reduce((total, order) => total + (parseFloat(order.tip_amount) || 0), 0);
            const tipsEl = document.getElementById('metric-tips');
            if (tipsEl) tipsEl.textContent = TJFormat.money(totalTips);

            const filterResult = document.getElementById('seller-order-filter-result');
            if (filterResult) filterResult.textContent = '';
            if (currentOrders.length === 0) {
                if (container) container.innerHTML = '<div style="padding:2rem; text-align:center; color:var(--color-text-muted); background:var(--color-surface); border-radius:12px; border:1px dashed var(--color-divider);">ยังไม่มีคำสั่งซื้อเข้ามาในร้าน</div>';
                filterSellerOrders();
                return;
            }

            if (container) {
                container.innerHTML = `
                    <div class="seller-order-list">
                        <table class="dashboard-table seller-order-table" role="table" aria-label="คำสั่งซื้อของร้าน">
                            <thead role="rowgroup">
                                <tr role="row">
                                    <th role="columnheader" scope="col">หมายเลขคำสั่งซื้อ</th>
                                    <th role="columnheader" scope="col">ผู้สั่งซื้อ & สถานที่จัดส่ง</th>
                                    <th role="columnheader" scope="col">ยอดรวมสินค้า</th>
                                    <th role="columnheader" scope="col">เงินสมทบทุน</th>
                                    <th role="columnheader" scope="col">การจัดส่งและการชำระเงิน</th>
                                    <th role="columnheader" scope="col">จัดการ</th>
                                </tr>
                            </thead>
                            <tbody role="rowgroup">
                                ${[...currentOrders].sort((a, b) => Number(dispatchStatuses.has(b.status)) - Number(dispatchStatuses.has(a.status))).map(o => {
                                    const statusKind = TJFormat.orderStatusKind(o.status);
                                    const statusTone = o.status === 'paid' ? 'warning' : statusKind;
                                    const statusBg = `var(--color-${statusTone}-bg)`;
                                    const statusColor = statusTone === 'warning' ? 'var(--color-accent)' : `var(--color-${statusTone})`;
                                    return `
                                        <tr role="row" data-seller-order-status="${['pending', 'paid', 'preparing', 'processing', 'shipped', 'completed', 'delivered', 'cancelled'].includes(o.status) ? o.status : 'unknown'}">
                                            <td role="cell">
                                                <div style="font-family:var(--font-heading); font-weight:800; color:var(--color-text);">
                                                    #ORD-${escapeSellerHtml(o.id)}
                                                </div>
                                                <div style="font-size: 1rem; color:var(--color-text-muted); margin-top:2px;">
                                                    ${new Date(o.created_at).toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' })}
                                                </div>
                                            </td>
                                            <td role="cell">
                                                <div style="font-weight:700; color:var(--color-text);">
                                                    <span class="seller-order-label" aria-hidden="true">ผู้รับ </span>${escapeSellerHtml(o.shipping_name || 'ผู้สนับสนุนใจดี')}
                                                    <span style="font-weight:400; color:var(--color-text-muted); font-size: 1rem;">(${escapeSellerHtml(o.shipping_phone || '-')})</span>
                                                </div>
                                                <div style="font-size: 1rem; color:var(--color-text-muted);">
                                                    ${escapeSellerHtml(o.shipping_address || '-')}
                                                </div>
                                            </td>
                                            <td role="cell">
                                                <span class="seller-order-label" aria-hidden="true">ยอดรวมสินค้า</span>
                                                <span style="font-family:var(--font-heading); font-weight:800; color:var(--color-text); font-size:1.05rem;">
                                                    ${TJFormat.money((parseFloat(o.subtotal) || 0))}
                                                </span>
                                            </td>
                                            <td role="cell">
                                                <span class="seller-order-label" aria-hidden="true">เงินสมทบทุน</span>
                                                <span style="font-family:var(--font-heading); font-weight:800; color:var(--color-primary); font-size:1.05rem;">
                                                    +${TJFormat.money((parseFloat(o.tip_amount) || 0))}
                                                </span>
                                            </td>
                                            <td role="cell">
                                                <span style="background:${statusBg}; color:${statusColor}; font-size: 1rem; font-weight:700; padding:4px 12px; border-radius:9999px; display:inline-block;">
                                                    ${TJFormat.statusIcon(statusKind)}การจัดส่ง · ${TJFormat.sellerShippingLabel(o.status)}
                                                </span>
                                                <div>การชำระเงิน · ${TJFormat.sellerPaymentLabel(o.recorded_payment_method || o.payment_method, o.payment_status)}</div>
                                                ${o.tracking_number ? `
                                                    <div style="font-size: 1rem; color:var(--color-text-muted); margin-top:4px; font-family:monospace;">
                                                        ${o.courier_name ? escapeSellerHtml(o.courier_name) + ': ' : ''}${escapeSellerHtml(o.tracking_number)}
                                                    </div>
                                                ` : ''}
                                            </td>
                                            <td role="cell">
                                                <span hidden id="order-info-${Number(o.id)}">การจัดส่ง ${escapeSellerHtml(TJFormat.sellerShippingLabel(o.status))} การชำระเงิน ${escapeSellerHtml(TJFormat.sellerPaymentLabel(o.recorded_payment_method || o.payment_method, o.payment_status))} ยอดสินค้า ${TJFormat.number(o.subtotal)} บาท เงินสมทบ ${TJFormat.number(o.tip_amount)} บาท</span>
                                                <a href="/seller-order.html?id=${encodeURIComponent(o.id)}" aria-describedby="order-info-${Number(o.id)}" class="btn-action-edit" style="background:var(--color-primary); color:var(--color-on-primary-muted); border-color:var(--color-primary);" title="ดูรายละเอียดและจัดการคำสั่งซื้อ">
                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="flex-shrink:0;"><rect x="1" y="3" width="15" height="13"></rect><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"></polygon><circle cx="5.5" cy="18.5" r="2.5"></circle><circle cx="18.5" cy="18.5" r="2.5"></circle></svg>
                                                    จัดการคำสั่งซื้อ<span class="sr-only"> #ORD-${escapeSellerHtml(o.id)}</span>
                                                </a>
                                            </td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                `;
            }
        }
        filterSellerOrders();
    } catch (err) {
        if (request !== latestOrderRequest) return;
        updateOverviewTask('orders', null);
        document.getElementById('metric-tips').textContent = '—';
        updateSellerCards('profile');
        document.getElementById('kpi-revenue-value').textContent = 'โหลดข้อมูลไม่สำเร็จ';
        document.getElementById('kpi-orders-value').textContent = 'โหลดข้อมูลไม่สำเร็จ';
        refresh.textContent = 'โหลดข้อมูลล่าสุดไม่สำเร็จ โปรดกดรีเฟรชข้อมูลเพื่อลองอีกครั้ง';
        const trendStatus = document.querySelector('#seller-trend [data-trend-status]');
        if (!trendStatus.hidden && !currentOrders.length) trendStatus.textContent = 'โหลดข้อมูลยอดขายไม่สำเร็จ';
        document.getElementById('inventory-dispatch-orders').hidden = true;
        document.getElementById('inventory-picking').textContent = '—';
        document.getElementById('inventory-picking-detail').textContent = '';
        document.querySelectorAll('[id^="order-summary-"]').forEach(element => {
            element.textContent = element.id === 'order-summary-status' ? 'โหลดสรุปคำสั่งซื้อไม่สำเร็จ กรุณาลองใหม่' : '—';
        });
        if (container) container.innerHTML = `<div class="seller-load-error"><p role="alert">โหลดคำสั่งซื้อไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง</p>
            <button class="btn btn-outline" type="button" onclick="retrySellerList(this, loadSellerOrders)">โหลดคำสั่งซื้ออีกครั้ง</button></div>`;
        filterSellerOrders();
    }
}

// Both editors show the same three saved fields. Preserve drafts in the other
// tab and never repopulate them during a chart or order refresh.
// The goal amount for a form field: empty when the store has no goal (never a made-up number)
function goalTargetValue(store) {
    const target = Number(store?.support_goal_target) || 0;
    return target > 0 ? target : '';
}

function syncSellerGoalFields(store, submittedForm) {
    const values = {
        'store-goal-title': store.support_goal_title || '',
        'store-goal-target': goalTargetValue(store),
        'store-story-input': store.story || ''
    };
    for (const [id, value] of Object.entries(values)) {
        for (const suffix of ['', '-dedicated']) {
            const field = document.getElementById(id + suffix);
            if (field.form !== submittedForm && field.value !== field.defaultValue) continue;
            field.defaultValue = value;
            field.value = value;
            if (field.hasAttribute('aria-invalid')) showSellerFieldError(field, sellerFieldMessage(field));
        }
    }
}

function populateStoreProfileForm(store) {
    setSellerProfileAvatar(document.getElementById('store-cover-preview'), store.cover_image, store.store_name);
    document.getElementById('store-name-input').value = store.store_name || '';
    syncSellerGoalFields(store, document.getElementById('store-profile-form'));
    document.getElementById('store-craft-input').value = store.craft_technique || '';
    setSellerVideoDetails(store);
    loadStoreDisabilityField(store);
}

// Disability type + explicit consent (PDPA s.26). The box shows the consent already given; it is never ticked by default.
async function loadStoreDisabilityField(store) {
    const select = document.getElementById('store-disability-type');
    const consent = document.getElementById('store-disability-consent');
    const status = document.getElementById('store-disability-status');
    select.disabled = consent.disabled = true;
    status.textContent = 'กำลังโหลดกลุ่มความพิการ…';
    try {
        const [types, privacy] = await Promise.all([API.get('/disability-types'), API.get('/auth/privacy')]);
        if (!Array.isArray(types.data) || !privacy.data || privacy.success === false) throw new Error();
        select.replaceChildren(new Option('ไม่ระบุ', ''), ...types.data.map(t => new Option(t.label, t.code)));
        const code = privacy.data.store_disability ? privacy.data.store_disability.code : store.disability_type;
        select.value = code || '';
        if (code && !select.value) throw new Error();
        consent.checked = Boolean(privacy.data.disability_consent);
        select.disabled = consent.disabled = false;
        status.textContent = '';
    } catch {
        status.textContent = 'โหลดข้อมูลความพิการไม่สำเร็จ คุณยังบันทึกส่วนอื่นได้โดยไม่เปลี่ยนข้อมูลนี้';
    }
}

// ---- Store story video (upload or YouTube link) ----
let storeVideoState = { url: '', removed: false };

function youtubeId(url) {
    const m = String(url || '').match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})(?:[?#&]|$)/);
    return m ? m[1] : null;
}

function setSellerVideoDetails(store) {
    storeVideoState = { url: store.story_video_url || '', removed: false, store };
    document.getElementById('store-video-url').value = youtubeId(storeVideoState.url) ? storeVideoState.url : '';
    document.getElementById('store-video-transcript').value = store.story_video_transcript || '';
    document.getElementById('store-video-file').value = '';
    document.getElementById('store-video-file-name').textContent = 'อัปโหลดไฟล์วิดีโอ';
    validateStoreVideoInput();
    renderStoreVideoPreview(storeVideoState.url);
}

// The cached profile may be missing video fields. Never replace a draft with a late response.
function syncSellerVideoDetails(store) {
    if (!currentSellerStore || String(store.id) !== String(currentSellerStore.id) ||
        store.story_video_url === undefined || storeVideoState.edited) return;
    const previous = storeVideoState.store;
    if (previous && ['story_video_url', 'story_video_transcript', 'story_video_captions_url', 'story_video_captions_status']
        .every(key => previous[key] === store[key])) return;
    setSellerVideoDetails(store);
}

function validateStoreVideoInput() {
    const file = document.getElementById('store-video-file');
    const link = document.getElementById('store-video-url');
    const picked = file.files[0];
    const error = document.getElementById('store-video-error');
    let message = '';
    if (picked && (!['video/mp4', 'video/webm'].includes(picked.type) || !/\.(mp4|webm|m4v)$/i.test(picked.name))) {
        message = 'กรุณาเลือกไฟล์วิดีโอ MP4 หรือ WebM หรือกดล้างไฟล์ที่เลือก';
    } else if (picked && (!picked.size || picked.size > 50 * 1024 * 1024)) {
        message = 'กรุณาเลือกไฟล์วิดีโอที่ไม่ว่างและมีขนาดไม่เกิน 50 MB หรือกดล้างไฟล์ที่เลือก';
    } else if (link.value.trim() && !youtubeId(link.value.trim())) {
        message = 'กรุณาวางลิงก์วิดีโอ YouTube ที่มี https:// เช่น https://youtu.be/abcdefghijk หรือล้างช่องลิงก์';
    }
    file.removeAttribute('aria-invalid');
    link.removeAttribute('aria-invalid');
    error.textContent = message;
    if (!message) return null;
    const invalid = picked ? file : link;
    invalid.setAttribute('aria-invalid', 'true');
    return invalid;
}

function renderStoreVideoCaptions(video, store) {
    const status = document.getElementById('store-video-status');
    const toggle = document.getElementById('store-video-captions');
    const check = document.getElementById('store-video-check');
    check.onclick = async () => {
        if (check.getAttribute('aria-disabled') === 'true' || video.querySelector('track')) return;
        check.setAttribute('aria-disabled', 'true');
        status.textContent = 'กำลังตรวจสถานะคำบรรยาย';
        try {
            const res = await API.get('/stores/' + currentSellerStore.id);
            if (!video.isConnected) return;
            if (!res.success || res.data?.story_video_url !== storeVideoState.url) {
                status.textContent = 'ไม่พบวิดีโอนี้ในข้อมูลร้านล่าสุด กรุณาตรวจสอบวิดีโอที่บันทึกไว้';
                return;
            }
            storeVideoState.store = res.data;
            const transcript = document.getElementById('store-video-transcript');
            if (!storeVideoState.transcriptEdited && !transcript.value) transcript.value = res.data.story_video_transcript || '';
            renderStoreVideoCaptions(video, res.data);
        } catch {
            if (video.isConnected) status.textContent = 'ตรวจสถานะไม่ได้ กรุณาลองอีกครั้ง';
        } finally {
            if (video.isConnected) check.removeAttribute('aria-disabled');
        }
    };
    if (!store.story_video_captions_url) {
        check.hidden = false;
        status.textContent = store.story_video_captions_status === 'failed'
            ? 'สร้างคำบรรยายไม่สำเร็จ กรุณาอัปโหลดวิดีโออีกครั้ง หรือเขียนสรุปคำพูดและภาพด้านล่าง'
            : store.story_video_captions_status === 'processing'
                ? 'กำลังสร้างคำบรรยายไทย กดตรวจสถานะอีกครั้งในอีกสักครู่'
                : 'ยังไม่มีคำบรรยายไทย กดตรวจสถานะอีกครั้งในอีกสักครู่';
        return;
    }
    const track = document.createElement('track');
    track.kind = 'captions';
    track.srclang = 'th';
    track.label = 'ภาษาไทย';
    track.default = true;
    track.src = store.story_video_captions_url;
    status.textContent = 'กำลังโหลดคำบรรยายไทย';
    const loadFailed = () => {
        if (!video.isConnected) return;
        track.remove();
        status.textContent = 'โหลดคำบรรยายไม่ได้ กดตรวจสถานะเพื่อลองอีกครั้ง';
        check.hidden = false;
    };
    track.onerror = loadFailed;
    track.onload = () => {
        if (!video.isConnected) return;
        if (!track.track.cues?.length) return loadFailed();
        const syncToggle = () => {
            if (!video.isConnected) return;
            const showing = track.track.mode === 'showing';
            toggle.setAttribute('aria-pressed', String(showing));
            toggle.querySelector('span').textContent = showing ? 'เปิดอยู่' : 'ปิดอยู่';
        };
        video.textTracks.onchange = syncToggle;
        toggle.onclick = () => {
            track.track.mode = track.track.mode === 'showing' ? 'disabled' : 'showing';
            syncToggle();
        };
        syncToggle();
        toggle.hidden = false;
        if (document.activeElement === check) toggle.focus();
        check.hidden = true;
        status.textContent = 'คำบรรยายไทยพร้อมแล้ว เล่นวิดีโอเพื่อตรวจความถูกต้อง';
    };
    video.append(track);
    track.track.mode = 'showing';
}

function renderStoreVideoPreview(url) {
    const box = document.getElementById('store-video-preview');
    const remove = document.getElementById('store-video-remove');
    const status = document.getElementById('store-video-status');
    const check = document.getElementById('store-video-check');
    const toggle = document.getElementById('store-video-captions');
    const previous = box.querySelector('video');
    if (previous?.src.startsWith('blob:')) URL.revokeObjectURL(previous.src);
    box.replaceChildren();
    status.textContent = '';
    check.hidden = toggle.hidden = true;
    check.onclick = toggle.onclick = null;
    check.removeAttribute('aria-disabled');
    box.hidden = remove.hidden = !url;
    remove.textContent = 'นำวิดีโอออก';
    if (!url) return;
    const id = youtubeId(url);
    if (id) {
        box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?cc_load_policy=1&amp;cc_lang_pref=th&amp;hl=th" title="ตัวอย่างวิดีโอเรื่องราวร้าน" allow="encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
        status.textContent = 'ตรวจคำบรรยายด้วยปุ่ม CC ในวิดีโอ YouTube หากไม่มีคำบรรยาย กรุณาเพิ่มที่ YouTube';
        return;
    }
    const video = document.createElement('video');
    video.controls = true;
    video.preload = 'metadata';
    video.setAttribute('aria-label', 'ตัวอย่างวิดีโอเรื่องราวร้าน');
    video.onerror = () => {
        if (video.isConnected) document.getElementById('store-video-error').textContent =
            'เล่นตัวอย่างไม่ได้ กรุณาตรวจสอบว่าเปิดไฟล์ได้ หรือเลือกวิดีโอ MP4 หรือ WebM อื่น';
    };
    video.src = url;
    box.append(video);
    if (url.startsWith('blob:')) {
        status.textContent = 'เลือกวิดีโอแล้ว กดบันทึกข้อมูลร้านค้าเพื่อเริ่มสร้างคำบรรยาย';
    } else {
        renderStoreVideoCaptions(video, storeVideoState.store);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const file = document.getElementById('store-video-file');
    if (!file) return;
    const link = document.getElementById('store-video-url');
    const fileName = document.getElementById('store-video-file-name');
    const remove = document.getElementById('store-video-remove');
    const transcript = document.getElementById('store-video-transcript');
    const savedUrl = () => storeVideoState.removed ? '' : storeVideoState.url;
    transcript.addEventListener('input', () => {
        storeVideoState.transcriptEdited = storeVideoState.edited = true;
    });
    file.addEventListener('change', () => {
        const picked = file.files[0];
        storeVideoState.edited = true;
        if (picked) link.value = '';
        fileName.textContent = picked ? 'เปลี่ยนไฟล์วิดีโอ ' + picked.name : 'อัปโหลดไฟล์วิดีโอ';
        if (validateStoreVideoInput()) {
            renderStoreVideoPreview('');
            remove.textContent = 'ล้างไฟล์ที่เลือก';
            remove.hidden = false;
            return;
        }
        renderStoreVideoPreview(picked ? URL.createObjectURL(picked) : savedUrl());
    });
    link.addEventListener('input', () => {
        storeVideoState.edited = true;
        if (link.value.trim()) {
            file.value = '';
            fileName.textContent = 'อัปโหลดไฟล์วิดีโอ';
        }
        if (link.hasAttribute('aria-invalid') && (!link.value.trim() || youtubeId(link.value.trim()))) validateStoreVideoInput();
    });
    link.addEventListener('change', () => {
        renderStoreVideoPreview(validateStoreVideoInput() ? '' : link.value.trim() || savedUrl());
    });
    remove.addEventListener('click', () => {
        file.dispatchEvent(new Event('input', { bubbles: true }));
        if (file.hasAttribute('aria-invalid')) {
            file.value = '';
            fileName.textContent = 'อัปโหลดไฟล์วิดีโอ';
            link.value = youtubeId(savedUrl()) ? savedUrl() : '';
            validateStoreVideoInput();
            renderStoreVideoPreview(savedUrl());
            file.focus();
            return;
        }
        storeVideoState.edited = storeVideoState.removed = true;
        file.value = '';
        link.value = '';
        fileName.textContent = 'อัปโหลดไฟล์วิดีโอ';
        validateStoreVideoInput();
        renderStoreVideoPreview('');
        file.focus();
        document.getElementById('store-video-status').textContent = 'กดบันทึกข้อมูลร้านค้าเพื่อยืนยันการนำวิดีโอและข้อความสรุปออก';
    });
});

async function handleSaveStoreProfile(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!beginSellerSave(form)) return;
    const fileInput = document.getElementById('store-cover-file');
    const cover = fileInput.files[0];
    try {
        const body = {
            store_name: document.getElementById('store-name-input').value.trim(),
            support_goal_title: document.getElementById('store-goal-title').value.trim(),
            support_goal_target: parseFloat(document.getElementById('store-goal-target').value) || 0,
            story: document.getElementById('store-story-input').value.trim(),
            craft_technique: document.getElementById('store-craft-input').value.trim()
        };

        const disabilitySelect = document.getElementById('store-disability-type');
        const consentBox = document.getElementById('store-disability-consent');
        if (!disabilitySelect.disabled) {
            body.disability_type = disabilitySelect.value;
            body.disability_consent = consentBox.checked;
        }

        // Story video: new upload > YouTube link > keep current (unless removed)
        const videoFile = document.getElementById('store-video-file').files[0];
        const videoLink = document.getElementById('store-video-url').value.trim();
        const transcript = document.getElementById('store-video-transcript').value.trim();
        if (videoFile) {
            sellerFeedback(form, 'กำลังอัปโหลดวิดีโอ…');
            const videoForm = new FormData();
            videoForm.append('video', videoFile);
            const up = await API.upload('/stores/upload-video', videoForm);
            if (!up.success || !up.video_url) throw new Error(up.message || 'อัปโหลดวิดีโอไม่สำเร็จ');
            body.story_video_url = up.video_url;
        } else if (videoLink) {
            body.story_video_url = videoLink;
        } else if (storeVideoState.removed || storeVideoState.url) {
            body.story_video_url = storeVideoState.removed ? '' : storeVideoState.url;
        }
        if (body.story_video_url !== undefined) body.story_video_transcript = transcript;

        if (cover) {
            sellerFeedback(form, 'กำลังอัปโหลดภาพปก…');
            const formData = new FormData();
            formData.append('image', cover);
            const uploaded = await API.upload('/stores/upload-image', formData);
            if (!uploaded.success || !uploaded.cover_image) throw new Error(uploaded.message || 'อัปโหลดรูปไม่สำเร็จ');
            body.cover_image = uploaded.cover_image;
        }
        const res = await API.put('/stores/my-store', body);
        if (!res.success || !res.data) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        Auth.saveSession(API.getToken(), Auth.getUser(), res.data);
        currentSellerStore = res.data;
        if (!form.dataset.editedWhileSaving) {
            fileInput.value = '';
            populateStoreProfileForm(res.data);
            document.getElementById('store-cover-hint').textContent = 'รองรับ JPG, PNG, WebP ขนาดไม่เกิน 5 MB';
        }
        document.getElementById('seller-store-title').textContent = res.data.store_name;
        renderSupportGoalMetrics();
        sellerFeedback(form, videoFile
            ? 'บันทึกแล้ว ระบบกำลังสร้างคำบรรยายวิดีโออัตโนมัติ กรุณาตรวจสอบคำบรรยายเมื่อพร้อม'
            : 'บันทึกข้อมูลร้านค้าและเป้าหมายแล้ว');
    } catch (err) {
        sellerFeedback(form, `บันทึกข้อมูลร้านค้าไม่สำเร็จ ${err.message}`, true);
    } finally {
        endSellerSave(form);
    }
}

function handleStoreImageSelect(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        document.getElementById('store-cover-hint').textContent = 'เลือกภาพปกไม่สำเร็จ กรุณาเลือก JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB';
        event.target.value = '';
        setSellerProfileAvatar(document.getElementById('store-cover-preview'), currentSellerStore?.cover_image, currentSellerStore?.store_name);
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        if (event.target.files[0] !== file) return;
        setSellerProfileAvatar(document.getElementById('store-cover-preview'), reader.result, currentSellerStore?.store_name);
    };
    reader.readAsDataURL(file);
    document.getElementById('store-cover-hint').textContent = `เลือก ${file.name} แล้ว กดบันทึกข้อมูลร้านค้าเพื่อยืนยัน`;
}

// ==============================================================================
// SUPPORT GOAL & CAMPAIGN CONTROLLER
// ==============================================================================

function renderSupportGoalMetrics() {
    if (!currentSellerStore) return;

    // Same source and formula as every other page: support_goal_current (all real tips) / support_goal_target
    const orderTips = currentOrders.reduce((sum, o) => sum + (parseFloat(o.tip_amount) || 0), 0);
    const totalTips = currentSellerStore.support_goal_current != null ? Number(currentSellerStore.support_goal_current) || 0 : orderTips;
    // No goal set: say so, and show "—" instead of an amount (no made-up 20,000)
    const target = parseFloat(currentSellerStore.support_goal_target) || 0;
    const hasGoal = target > 0 && Boolean(currentSellerStore.support_goal_title);
    const title = hasGoal ? currentSellerStore.support_goal_title : 'ยังไม่ได้ตั้งเป้าหมาย';
    const targetText = hasGoal ? TJFormat.money(target) : '—';
    // Keep small contributions visible and avoid marking a milestone complete early.
    const pct = hasGoal ? Math.min(100, Math.max(0, totalTips / target * 100)) : 0;
    const percentText = pct > 0 && pct < .01 ? 'น้อยกว่า 0.01%'
        : pct > 99.99 && pct < 100 ? 'มากกว่า 99.99%'
        : pct.toLocaleString('th-TH', { maximumFractionDigits: 2 }) + '%';
    const supporters = currentOrders.filter(o => (parseFloat(o.tip_amount) || 0) > 0);

    // 1. Overview Banner elements
    const ovTitle = document.getElementById('dash-overview-goal-title');
    const ovCurr = document.getElementById('dash-overview-goal-current');
    const ovTgt = document.getElementById('dash-overview-goal-target');
    const ovBar = document.getElementById('dash-overview-goal-bar');
    const ovPct = document.getElementById('dash-overview-goal-percent');
    const ovSupp = document.getElementById('dash-overview-goal-supporters');
    if (ovTitle) ovTitle.innerText = title;
    if (ovCurr) ovCurr.innerText = `${TJFormat.money(totalTips)}`;
    if (ovTgt) ovTgt.innerText = targetText;
    if (ovBar) ovBar.style.width = `${pct}%`;
    if (ovPct) ovPct.innerText = percentText;
    if (ovSupp) ovSupp.innerText = `คำสั่งซื้อที่มีเงินสมทบ ${supporters.length.toLocaleString('th-TH')} รายการ`;

    // 2. Dedicated Goal View elements
    const gTitle = document.getElementById('dash-goal-page-title');
    const gRaised = document.getElementById('dash-goal-stat-raised');
    const gTgt = document.getElementById('dash-goal-stat-target');
    const gPct = document.getElementById('dash-goal-stat-percent');
    if (gTitle) gTitle.innerText = title;
    if (gRaised) gRaised.innerText = `${TJFormat.money(totalTips)}`;
    if (gTgt) gTgt.innerText = targetText;
    if (gPct) gPct.innerText = percentText;
    updateSellerCards('goal');

    // 2.1 Dedicated Support Progress Tube (หลอดแสดงการสนับสนุน)
    const tubeTitle = document.getElementById('dash-tube-goal-title');
    const tubePctBadge = document.getElementById('dash-tube-percent-badge');
    const tubeStatusText = document.getElementById('dash-tube-status-text');
    const tubeFill = document.getElementById('dash-support-tube-fill');
    const tubePin = document.getElementById('dash-tube-bubble-pin');
    const tubePinAmount = document.getElementById('dash-tube-pin-amount');

    const remaining = Math.max(0, target - totalTips);

    if (tubeTitle) tubeTitle.innerText = title;
    if (tubePctBadge) tubePctBadge.innerText = percentText;
    if (tubeStatusText) {
        if (!hasGoal) {
            tubeStatusText.innerText = 'ตั้งชื่อเป้าหมายและยอดเงินในแบบฟอร์มด้านล่าง ผู้ซื้อจึงจะเห็นเป้าหมายของร้าน';
        } else if (remaining <= 0) {
            tubeStatusText.innerHTML = '<span style="color:var(--color-success); font-weight:800;">ยอดเยี่ยม! สำเร็จตามเป้าหมาย 100% แล้ว</span>';
        } else {
            tubeStatusText.innerText = `ขาดอีก ${TJFormat.money(remaining)} จะบรรลุเป้าหมาย`;
        }
    }
    if (tubeFill) tubeFill.style.width = `${pct}%`;
    if (tubePin) {
        const clampedPinPos = Math.max(3, Math.min(97, pct));
        tubePin.style.left = `${clampedPinPos}%`;
    }
    if (tubePinAmount) tubePinAmount.innerText = `${TJFormat.money(totalTips)}`;

    // Tube scale steps
    const step25 = document.getElementById('dash-tube-step-25');
    const step50 = document.getElementById('dash-tube-step-50');
    const step75 = document.getElementById('dash-tube-step-75');
    const step100 = document.getElementById('dash-tube-step-100');
    if (step25) step25.innerText = hasGoal ? TJFormat.money(Math.round(target * 0.25)) : '—';
    if (step50) step50.innerText = hasGoal ? TJFormat.money(Math.round(target * 0.50)) : '—';
    if (step75) step75.innerText = hasGoal ? TJFormat.money(Math.round(target * 0.75)) : '—';
    if (step100) step100.innerText = targetText;

    // Tube footer summary
    const tubeRaised = document.getElementById('dash-tube-raised-amount');
    const tubeTarget = document.getElementById('dash-tube-target-amount');
    const tubeSupporters = document.getElementById('dash-tube-supporters-count');
    const tubeRate = document.getElementById('dash-tube-completion-rate');
    if (tubeRaised) tubeRaised.innerText = `${TJFormat.money(totalTips)}`;
    if (tubeTarget) tubeTarget.innerText = targetText;
    if (tubeSupporters) tubeSupporters.innerText = `${supporters.length} คำสั่งซื้อ`;
    if (tubeRate) tubeRate.innerText = percentText;

    // 3. Milestones tracker
    [25, 50, 75, 100].forEach(m => {
        const card = document.getElementById(`milestone-${m}`);
        if (card) card.classList.toggle('achieved', pct >= m);
    });

    // 5. Public store links
    const storeUrl = `/store-detail.html?id=${currentSellerStore.id || 1}`;
    const ovLink = document.getElementById('dash-preview-store-link');
    const gLink = document.getElementById('dash-store-public-link');
    if (ovLink && currentSellerStore.id) {
        ovLink.href = storeUrl;
        ovLink.hidden = false;
    }
    if (gLink) gLink.href = storeUrl;

    // 6. Supporters list
    const listEl = document.getElementById('dash-goal-supporters-list');
    if (listEl) {
        if (supporters.length === 0) {
            listEl.innerHTML = '<div style="text-align:center; padding:2.5rem 1rem; color:var(--dash-text-muted); font-size: 1rem;">ยังไม่มีรายการสมทบทุนจากคำสั่งซื้อ เมื่อมีลูกค้าช่วยสมทบทุน รายการจะปรากฏที่นี่</div>';
        } else {
            listEl.innerHTML = supporters.map(s => {
                const tipVal = parseFloat(s.tip_amount) || 0;
                const dateStr = s.created_at ? new Date(s.created_at).toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' }) : '-';
                return `
                            <div class="dash-supporter-item" tabindex="0" role="group" aria-label="${escapeSellerHtml(s.shipping_name || 'ผู้สนับสนุนใจดี')} คำสั่งซื้อ ${Number(s.id)} วันที่ ${dateStr} สมทบ ${TJFormat.number(tipVal)} บาท">
                        <div>
                            <div style="font-weight:700; color:var(--brand-dark); font-size: 1rem;">${escapeSellerHtml(s.shipping_name || 'ผู้สนับสนุนใจดี')}</div>
                            <div style="font-size: 1rem; color:var(--dash-text-muted); margin-top:2px;">คำสั่งซื้อ #ORD-${s.id} • ${dateStr}</div>
                        </div>
                        <div style="font-weight:800; color:var(--primary); font-size:1.05rem; font-family:var(--font-heading);">
                            +${TJFormat.money(tipVal)}
                        </div>
                    </div>
                `;
            }).join('');
        }
    }
}

async function handleSaveGoalForm(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!beginSellerSave(form)) return;
    try {
        const titleVal = document.getElementById('store-goal-title-dedicated').value.trim();
        const targetVal = parseFloat(document.getElementById('store-goal-target-dedicated').value);
        const storyVal = document.getElementById('store-story-input-dedicated').value.trim();

        const body = {
            store_name: (currentSellerStore && currentSellerStore.store_name) || '',
            support_goal_title: titleVal,
            support_goal_target: targetVal,
            story: storyVal,
            craft_technique: (currentSellerStore && currentSellerStore.craft_technique) || ''
        };

        const res = await API.put('/stores/my-store', body);
        if (res.success && res.data) {
            currentSellerStore = res.data;
            Auth.saveSession(API.getToken(), Auth.getUser(), res.data);
            localStorage.setItem('store', JSON.stringify(res.data));

            if (!form.dataset.editedWhileSaving) syncSellerGoalFields(res.data, form);
            renderSupportGoalMetrics();
            sellerFeedback(form, 'บันทึกเป้าหมายการสนับสนุนแล้ว');
        } else {
            throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        }
    } catch (err) {
        sellerFeedback(form, `บันทึกเป้าหมายไม่สำเร็จ ${err.message}`, true);
    } finally {
        endSellerSave(form);
    }
}

function showAddProductModal() {
    window.location.href = '/product-add.html';
}

function editProduct(productId) {
    if (productId) {
        window.location.href = `/product-add.html?id=${productId}`;
    } else {
        window.location.href = '/product-add.html';
    }
}

function closeProductModal() {
    const modal = document.getElementById('product-modal');
    if (modal) modal.classList.remove('active');
    hide3DPreview();
    clearProductImage();
}


async function handleSaveProduct(e) {
    e.preventDefault();
    const editId = document.getElementById('edit-product-id').value;

    const payload = {
        name: document.getElementById('p-name').value.trim(),
        category_id: parseInt(document.getElementById('p-category').value, 10),
        price: parseFloat(document.getElementById('p-price').value),
        stock: parseInt(document.getElementById('p-stock').value, 10),
        dimensions: document.getElementById('p-dimensions').value.trim(),
        image_url: document.getElementById('p-image').value.trim(),
        model_3d_url: document.getElementById('p-3d').value.trim() || null,
        story: document.getElementById('p-story').value.trim(),
        description: document.getElementById('p-desc').value.trim()
    };

    try {
        let res;
        if (editId) {
            res = await API.put(`/products/${editId}`, payload);
        } else {
            res = await API.post('/products', payload);
        }

        if (res.success) {
            window.showToast(editId ? 'แก้ไขสินค้าเรียบร้อยแล้ว' : 'เพิ่มสินค้าใหม่เรียบร้อยแล้ว', 'success');
            closeProductModal();
            loadSellerProducts();
        }
    } catch (err) {
        window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error');
    }
}

// Why the stock of one product changed (sales, cancelled orders, edits)
async function showStockHistory(productId) {
    document.getElementById('stock-history-dialog')?.remove();
    const dialog = document.createElement('dialog');
    dialog.id = 'stock-history-dialog';
    dialog.className = 'report-dialog stock-history-dialog';
    dialog.setAttribute('aria-labelledby', 'stock-history-title');
    dialog.innerHTML = `
        <h2 id="stock-history-title" tabindex="-1">ประวัติสต็อก</h2>
        <p class="report-dialog-target" role="status">กำลังโหลด...</p>
        <div data-history></div>
        <div class="report-actions"><button type="button" class="btn btn-primary" data-close>ปิด</button></div>`;
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('h2').focus();
    const status = dialog.querySelector('[role="status"]');
    try {
        const { product, data } = await API.get(`/products/${productId}/stock-history`);
        status.textContent = `${product.name} · คงเหลือตอนนี้ ${product.stock.toLocaleString('th-TH')} ชิ้น${data.length === 100 ? ' (แสดง 100 รายการล่าสุด)' : ''}`;
        dialog.querySelector('[data-history]').innerHTML = !data.length ? '<p>ยังไม่มีประวัติ</p>' : `
            <div class="stock-history-scroll" role="region" aria-label="ตารางประวัติสต็อก" tabindex="0"><table class="dashboard-table">
                <thead><tr><th scope="col">เวลา</th><th scope="col">เหตุผล</th><th scope="col">เปลี่ยน</th><th scope="col">คงเหลือ</th></tr></thead>
                <tbody>${data.map(row => {
                    const change = Number(row.change_qty);
                    return `<tr><td>${new Date(row.created_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                        <td>${escapeSellerHtml(row.reason_label)}${row.order_id ? ` (คำสั่งซื้อ #${Number(row.order_id)})` : ''}</td>
                        <td>${change > 0 ? `+${change}` : change < 0 ? `−${-change}` : '0'}</td><td>${Number(row.stock_after)}</td></tr>`;
                }).join('')}</tbody></table></div>`;
    } catch (err) {
        status.textContent = `โหลดประวัติไม่สำเร็จ: ${err.message}`;
    }
}

async function deleteProduct(productId, button) {
    if (button.getAttribute('aria-disabled') === 'true') return;
    const product = currentProducts.find(item => String(item.id) === String(productId));
    const name = product?.name || 'สินค้านี้';
    if (!confirm(`ยืนยันการลบ “${name}” ออกจากร้านหรือไม่?`)) return;

    const card = button.closest('.dash-table-card');
    const status = card.querySelector('.seller-product-feedback');
    const links = () => Array.from(card.querySelectorAll('tr:not([hidden]) .btn-action-edit'));
    const index = links().indexOf(button.closest('tr').querySelector('.btn-action-edit'));
    button.setAttribute('aria-disabled', 'true');
    status.classList.remove('is-error');
    status.textContent = 'กำลังลบสินค้า…';
    try {
        const res = await API.delete(`/products/${productId}`);
        if (!res.success) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        status.textContent = `ลบ “${name}” แล้ว`;
        await loadSellerProducts();
        // Only restore focus if rebuilding the list removed the focused control.
        if (document.activeElement === document.body && card.closest('.dash-panel.active')) {
            const remaining = links();
            const next = remaining[index] || remaining.at(-1) || card.querySelector('input, button, a');
            next?.focus();
        }
    } catch (err) {
        status.classList.add('is-error');
        status.textContent = `ลบสินค้าไม่สำเร็จ ${err.message}`;
    } finally {
        button.removeAttribute('aria-disabled');
    }
}

async function aiGenerateStoreStory(button) {
    if (button.getAttribute('aria-disabled') === 'true') return;
    const form = button.form;
    const goalEditor = form.id === 'dash-dedicated-goal-form';
    const suffix = goalEditor ? '-dedicated' : '';
    const field = document.getElementById('store-story-input' + suffix);
    const previous = field.value;
    const craft = document.getElementById('store-craft-input');
    const status = form.querySelector('.seller-story-status');
    const store = currentSellerStore || {};
    const storeName = goalEditor ? store.store_name : document.getElementById('store-name-input').value.trim();
    button.setAttribute('aria-disabled', 'true');
    status.textContent = 'น้องใจดีกำลังร่างเรื่องราวร้านค้า…';
    try {
        const res = await API.post('/ai/generate-story', {
            artisanName: storeName || 'ช่างฝีมือตลาดใจ',
            disabilityType: store.disability_type || 'ผู้สร้างสรรค์งานฝีมือ',
            craftName: store.craft_technique || 'งานหัตถกรรมคนพิการ',
            rawNotes: previous.trim(),
            goalTitle: document.getElementById('store-goal-title' + suffix).value.trim() || store.support_goal_title
        });
        const data = res.data;
        if (!res.success || !data) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        const draft = [data.quote, data.story_paragraph_1, data.story_paragraph_2].filter(Boolean).join('\n\n').trim();
        if (!draft) throw new Error('ยังไม่ได้รับข้อความ กรุณาลองอีกครั้ง');
        if (field.value !== previous) {
            status.textContent = 'คุณแก้ข้อความระหว่างรอ ระบบจึงเก็บข้อความที่คุณพิมพ์ไว้';
            return;
        }
        field.value = draft;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        if (!goalEditor && !craft.value && data.recommended_craft_technique) craft.value = data.recommended_craft_technique;
        status.textContent = 'สร้างร่างแล้ว กรุณาตรวจและแก้ไขข้อความก่อนกดบันทึก';
    } catch (err) {
        status.textContent = `สร้างเรื่องราวไม่สำเร็จ ${err.message} คุณพิมพ์เรื่องราวด้วยตัวเองได้`;
    } finally {
        button.removeAttribute('aria-disabled');
    }
}

async function aiGenerateProductStory() {
    const prodName = document.getElementById('p-name').value.trim();
    if (!prodName) {
        alert('กรุณากรอกชื่อสินค้าก่อนให้ AI แต่งเรื่องราวครับ');
        document.getElementById('p-name').focus();
        return;
    }

    const catSelect = document.getElementById('p-category');
    const catName = catSelect.options[catSelect.selectedIndex]?.text || '';
    const currentNotes = document.getElementById('p-story').value.trim();

    if (window.showToast) window.showToast('น้องใจดีกำลังเขียนเรื่องราวชิ้นงาน...', 'info');

    try {
        const res = await API.post('/ai/generate-story', {
            artisanName: currentSellerStore ? currentSellerStore.store_name : 'ช่างฝีมือ',
            disabilityType: currentSellerStore ? currentSellerStore.disability_type : 'ช่างฝีมือ',
            craftName: `${prodName} (${catName})`,
            rawNotes: currentNotes || `ผลิตด้วยมือทุกขั้นตอน ประณีต แข็งแรง ทนทาน`,
            goalTitle: currentSellerStore ? currentSellerStore.support_goal_title : 'สนับสนุนอาชีพ'
        });

        if (res.success && res.data) {
            const d = res.data;
            document.getElementById('p-story').value = `${d.quote ? d.quote + ' ' : ''}${d.story_paragraph_1 || ''}`.trim();
            if (d.story_paragraph_2 && !document.getElementById('p-desc').value) {
                document.getElementById('p-desc').value = d.story_paragraph_2;
            }
            if (window.showToast) window.showToast('สร้างเรื่องราวสินค้าด้วยน้องใจดีเรียบร้อยแล้ว', 'success');
        }
    } catch (err) {
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error');
    }
}

// ==============================================================================
// MICROSOFT TRELLIS.2 3D GENERATOR & LIVE PREVIEW
// ==============================================================================

async function aiGenerate3DModelTrellis() {
    const imageUrl = document.getElementById('p-image').value.trim();
    if (!imageUrl) {
        alert('กรุณากรอกหรือวาง URL รูปภาพสินค้าก่อนเริ่มสร้างโมเดล 3 มิติครับ');
        document.getElementById('p-image').focus();
        return;
    }

    const prodName = document.getElementById('p-name').value.trim() || 'ชิ้นงานหัตถศิลป์';
    const catSelect = document.getElementById('p-category');
    const catName = catSelect.options[catSelect.selectedIndex]?.text || '';
    const btn = document.getElementById('btn-trellis-generate');
    const statusMsg = document.getElementById('trellis-status-msg');

    const originalBtnHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span style="display:inline-block; width:14px; height:14px; border:2px solid currentColor; border-right-color:transparent; border-radius:50%; animation:spin 1s linear infinite; vertical-align:middle; margin-right:4px;"></span> กำลังประมวลผล 3D...`;

    if (statusMsg) {
        statusMsg.style.display = 'block';
        statusMsg.innerHTML = `กำลังสร้างโมเดล 3 มิติจากรูป...`;
    }

    if (window.showToast) window.showToast('กำลังสร้างโมเดล 3 มิติจากรูป...', 'info');

    try {
        const res = await API.post('/ai/generate-3d', {
            imageUrl,
            prompt: prodName,
            artisanName: currentSellerStore ? currentSellerStore.store_name : '',
            craftCategory: catName
        });

        if (res.success && res.data && res.data.modelUrl) {
            const modelUrl = res.data.modelUrl;
            document.getElementById('p-3d').value = modelUrl;

            if (statusMsg) {
                statusMsg.innerHTML = `<strong>สร้างโมเดลสำเร็จ!</strong> ผลิตไฟล์ GLB พร้อมพื้นผิว (Texture & PBR) เรียบร้อยแล้ว`;
            }

            // Render live preview in modal
            show3DPreview(modelUrl, imageUrl);

            if (window.showToast) {
                window.showToast('สร้างโมเดล 3 มิติสำเร็จแล้ว! หมุนดูรอบทิศทางได้ทันที', 'success');
            }
        } else {
            throw new Error(res.message || 'ไม่สามารถสร้างโมเดลได้');
        }
    } catch (err) {
        console.error('TRELLIS.2 Error:', err);
        if (statusMsg) {
            statusMsg.innerHTML = `ขออภัย ไม่สามารถสร้างโมเดลได้: ${err.message}`;
        }
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
    }
}

// ==============================================================================
// PRODUCT IMAGE UPLOAD & PREVIEW HANDLER
// ==============================================================================

async function handleProductImageUpload(inputElement) {
    if (!inputElement || !inputElement.files || !inputElement.files[0]) {
        return;
    }

    const file = inputElement.files[0];
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
        alert('กรุณาเลือกไฟล์รูปภาพที่รองรับ (JPG, PNG, WebP, GIF)');
        inputElement.value = '';
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        alert('ขนาดไฟล์ต้องไม่เกิน 10MB');
        inputElement.value = '';
        return;
    }

    const uploadText = document.getElementById('btn-upload-text');
    const statusMsg = document.getElementById('p-upload-status');
    const prevText = uploadText ? uploadText.innerText : 'อัปโหลดรูป';

    try {
        if (uploadText) uploadText.innerText = 'กำลังอัปโหลด...';
        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.style.background = 'var(--color-info-soft)';
            statusMsg.style.color = 'var(--color-info)';
            statusMsg.innerHTML = `กำลังอัปโหลดรูปภาพ <strong>${TJFormat.esc(file.name)}</strong> เข้าสู่ระบบ...`;
        }

        const formData = new FormData();
        formData.append('image', file);

        const res = await API.request('/products/upload', {
            method: 'POST',
            body: formData
        });

        if (res.success && res.imageUrl) {
            const imageUrl = res.imageUrl;
            document.getElementById('p-image').value = imageUrl;
            syncProductImagePreview(imageUrl, file.name);

            if (statusMsg) {
                statusMsg.style.background = 'var(--color-success-soft)';
                statusMsg.style.color = 'var(--color-success)';
                statusMsg.innerHTML = `<strong>อัปโหลดสำเร็จ!</strong> รูปภาพพร้อมใช้งาน`;
            }

            if (window.showToast) {
                window.showToast('อัปโหลดรูปภาพสินค้าเรียบร้อยแล้ว', 'success');
            }

            // If 3D preview is active, update poster
            const glb = document.getElementById('p-3d').value.trim();
            if (glb) show3DPreview(glb, imageUrl);
        } else {
            throw new Error(res.message || 'ไม่สามารถอัปโหลดรูปภาพได้');
        }
    } catch (err) {
        console.error('Image Upload Error:', err);
        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.style.background = 'var(--color-error-soft)';
            statusMsg.style.color = 'var(--color-error)';
            statusMsg.innerHTML = `อัปโหลดไม่สำเร็จ: ${err.message}`;
        }
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาดในการอัปโหลด: ${err.message}`, 'error');
    } finally {
        if (uploadText) uploadText.innerText = prevText;
        inputElement.value = '';
    }
}

function handleProductImageInputChanged() {
    const url = document.getElementById('p-image').value.trim();
    if (url) {
        syncProductImagePreview(url);
    } else {
        clearProductImage();
    }
}

function syncProductImagePreview(url, customTitle = '') {
    const wrapper = document.getElementById('p-image-preview-wrapper');
    const img = document.getElementById('p-image-preview-img');
    const titleEl = document.getElementById('p-image-preview-title');
    const subEl = document.getElementById('p-image-preview-sub');
    if (!wrapper || !img) return;

    if (url) {
        img.src = url;
        img.onerror = () => {
            img.src = 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=200&auto=format&fit=crop&q=80';
        };
        if (titleEl) titleEl.innerText = customTitle || (url.startsWith('/uploads/') ? 'รูปภาพอัปโหลดจากเครื่อง' : 'รูปภาพจาก URL');
        if (subEl) subEl.innerText = 'พร้อมนำไปสร้างโมเดล 3 มิติ';
        wrapper.style.display = 'flex';
    } else {
        wrapper.style.display = 'none';
    }
}

function clearProductImage() {
    const input = document.getElementById('p-image');
    const fileInput = document.getElementById('p-image-file');
    const wrapper = document.getElementById('p-image-preview-wrapper');
    const statusMsg = document.getElementById('p-upload-status');

    if (input) input.value = '';
    if (fileInput) fileInput.value = '';
    if (wrapper) wrapper.style.display = 'none';
    if (statusMsg) statusMsg.style.display = 'none';
}

function update3DPreviewFromInput() {
    const url = document.getElementById('p-3d').value.trim();
    const poster = document.getElementById('p-image').value.trim();
    if (url && (url.endsWith('.glb') || url.endsWith('.gltf') || url.includes('modelviewer.dev'))) {
        show3DPreview(url, poster);
    } else if (!url) {
        hide3DPreview();
    }
}


function show3DPreview(glbUrl, posterUrl = '') {
    const container = document.getElementById('modal-3d-preview-container');
    const wrapper = document.getElementById('modal-model-viewer-wrapper');
    if (!container || !wrapper) return;

    container.style.display = 'block';
    wrapper.innerHTML = `
        <model-viewer loading="lazy"
            src="${glbUrl}"
            ${posterUrl ? `poster="${posterUrl}"` : ''}
            alt="พรีวิวโมเดล 3 มิติ"
            auto-rotate
            camera-controls
            shadow-intensity="1"
            style="width:100%; height:100%; background:var(--color-surface-alt);">
        </model-viewer>
    `;
}

function hide3DPreview() {
    const container = document.getElementById('modal-3d-preview-container');
    const wrapper = document.getElementById('modal-model-viewer-wrapper');
    const statusMsg = document.getElementById('trellis-status-msg');
    if (container) container.style.display = 'none';
    if (wrapper) wrapper.innerHTML = '';
    if (statusMsg) statusMsg.style.display = 'none';
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSellerDashboard);
} else {
    initSellerDashboard();
}

function openSellerOrderList(status) {
    switchDashView('orders', { focusHeading: false });
    document.getElementById('seller-order-search').value = '';
    document.getElementById('seller-order-status').value = status;
    filterSellerOrders();
    document.getElementById('seller-orders-heading').focus();
}

function filterSellerOrders() {
    const query = (document.getElementById('seller-order-search')?.value || '').trim().toLocaleLowerCase();
    const status = document.getElementById('seller-order-status')?.value || 'all';
    const rows = document.querySelectorAll('#seller-orders-container tr[data-seller-order-status]');
    let visible = 0;
    rows.forEach(row => {
        const actual = row.dataset.sellerOrderStatus;
        const matches = status === 'all' || actual === status || (status === 'dispatch' && dispatchStatuses.has(actual)) || (status === 'preparing' && actual === 'processing') || (status === 'completed' && actual === 'delivered');
        row.hidden = !matches || !row.textContent.toLocaleLowerCase().includes(query);
        if (!row.hidden) visible++;
    });
    const result = document.getElementById('seller-order-filter-result');
    const heading = document.getElementById('seller-orders-heading');
    heading.textContent = status === 'dispatch' ? 'คำสั่งซื้อที่ต้องเตรียมจัดส่ง' : 'รายการคำสั่งซื้อ';
    if (!rows.length) {
        result.textContent = '';
        return;
    }
    if (status === 'dispatch' && !query) {
        heading.textContent += ` ${visible.toLocaleString('th-TH')} รายการ`;
    }
    result.textContent = visible ? `แสดง ${visible} จาก ${rows.length} คำสั่งซื้อ` : 'ไม่พบคำสั่งซื้อที่ตรงกับการค้นหา';
}
