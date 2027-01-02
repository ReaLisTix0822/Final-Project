// ==============================================================================
// USER PROFILE CONTROLLER
// Dedicated user profile: Active Tracking, Order History & Account Settings
// ==============================================================================

let userOrders = [];
let currentHistoryFilter = 'all';

async function initProfilePage() {
    if (!Auth.isLoggedIn()) {
        window.location.href = `/login.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
    }

    const user = Auth.getUser();
    const adminAccount = !!document.getElementById('admin-profile-account');
    if (adminAccount && user.role !== 'admin') {
        window.location.href = '/index.html';
        return;
    }
    // Keep account links opened from the storefront inside the admin workspace.
    if (!adminAccount && user.role === 'admin' && (!new URLSearchParams(window.location.search).get('tab') || new URLSearchParams(window.location.search).get('tab') === 'account')) {
        window.location.replace('/admin-profile.html');
        return;
    }
    populateUserData(user);
    if (adminAccount) return;
    loadAccountExtras();

    // Read tab from URL query params
    const urlParams = new URLSearchParams(window.location.search);
    const activeTab = urlParams.get('tab') || 'account';
    switchProfileTab(activeTab);
    // On a phone the menu is above the page, so a tapped item has to bring its content into view.
    // Only for a real tap (detail > 0): the arrow keys also click the tabs, and the focus stays on them.
    document.querySelector('.profile-nav-tabs')?.addEventListener('click', event => {
        if (!event.detail || !event.target.closest('[role="tab"]') || !window.matchMedia('(max-width: 760px)').matches) return;
        initProfileMenu.close();
        document.querySelector('[id^="tab-content-"]:not([style*="none"])')?.focus({ preventScroll: true });   // the tapped item is hidden now
        document.getElementById('profile-content').scrollIntoView({ block: 'start' });
    });
    initProfileMenu();

    // Load orders data
    await loadProfileOrders();

    // Update favorites stat from API
    try {
        const favRes = await API.get('/favorites/ids');
        if (favRes.success && Array.isArray(favRes.data)) {
            const favEl = document.getElementById('stat-favorites');
            if (favEl) favEl.innerText = favRes.data.length;
            localStorage.setItem('taladjai_favorites', JSON.stringify(favRes.data));
        } else {
            const favs = JSON.parse(localStorage.getItem('taladjai_favorites') || '[]');
            const favEl = document.getElementById('stat-favorites');
            if (favEl) favEl.innerText = favs.length;
        }
    } catch (e) {
        const favs = JSON.parse(localStorage.getItem('taladjai_favorites') || '[]');
        const favEl = document.getElementById('stat-favorites');
        if (favEl) favEl.innerText = favs.length;
    }
}


function populateUserData(user) {
    if (!user) return;

    const sidebarName = document.getElementById('profile-sidebar-name');
    const sidebarMembership = document.getElementById('profile-sidebar-membership');
    if (sidebarName) sidebarName.textContent = user.full_name || 'ผู้ใช้งาน';
    if (sidebarMembership) sidebarMembership.textContent = user.role === 'seller'
        ? 'สมาชิกผู้ขาย / ช่างฝีมือ' : user.role === 'admin' ? 'ผู้ดูแลระบบ' : 'สมาชิกตลาดใจ';
    const initials = document.getElementById('profile-sidebar-initials');
    if (initials) initials.textContent = (user.full_name || 'ผู้ใช้งาน').trim().split(/\s+/)
        .slice(0, 2).map(part => Array.from(part)[0] || '').join('').toUpperCase();
    updateSidebarAvatar(user.avatar_url);

    const adminName = document.getElementById('admin-topbar-name');
    const adminAvatar = document.getElementById('admin-topbar-avatar');
    const adminInitials = document.getElementById('admin-topbar-initials');
    if (adminName) adminName.textContent = user.full_name || 'ผู้ดูแลระบบ';
    if (adminInitials) adminInitials.textContent = Array.from((user.full_name || 'Admin').trim())[0] || 'A';
    if (adminAvatar && adminInitials) {
        adminAvatar.hidden = !user.avatar_url;
        adminInitials.hidden = !!user.avatar_url;
        adminAvatar.onerror = () => { adminAvatar.hidden = true; adminInitials.hidden = false; };
        if (user.avatar_url) adminAvatar.src = user.avatar_url;
    }

    // Header Hero elements
    const avatarEl = document.getElementById('profile-hero-avatar');
    const nameEl = document.getElementById('profile-hero-name');
    const roleBadgeEl = document.getElementById('profile-hero-role-badge');
    const emailEl = document.getElementById('profile-hero-email');
    const bioEl = document.getElementById('profile-hero-bio');
    const sellerWrap = document.getElementById('profile-seller-link-wrap');

    if (avatarEl) avatarEl.src = user.avatar_url || '/images/default-avatar.svg';
    if (nameEl) nameEl.innerText = user.full_name || 'ผู้ใช้งาน';
    if (emailEl) emailEl.innerText = user.email || 'ไม่มีอีเมล';
    if (bioEl) bioEl.innerText = user.bio || 'ร่วมสนับสนุนผลงานช่างฝีมือผู้ที่มีความพิการบนแพลตฟอร์มตลาดใจ';

    if (roleBadgeEl) {
        if (user.role === 'seller') {
            roleBadgeEl.innerText = 'ช่างฝีมือ / ร้านค้า';
            roleBadgeEl.style.background = 'var(--color-primary)';
            roleBadgeEl.style.color = 'var(--color-on-primary-muted)';
            if (sellerWrap) sellerWrap.style.display = 'inline-block';
        } else if (user.role === 'admin') {
            roleBadgeEl.innerText = 'ผู้ดูแลระบบ';
            roleBadgeEl.style.background = '#7c3aed';
            roleBadgeEl.style.color = 'var(--color-on-primary)';
        } else {
            roleBadgeEl.innerText = 'ผู้สนับสนุน';
            roleBadgeEl.style.background = 'var(--color-info)';
            roleBadgeEl.style.color = 'var(--color-on-primary-muted)';
        }
    }

    // Form inputs
    const editFullName = document.getElementById('edit-fullname');
    const editEmail = document.getElementById('edit-email');
    const editPhone = document.getElementById('edit-phone');
    const editAvatar = document.getElementById('edit-avatar');
    const editAvatarPreview = document.getElementById('edit-avatar-preview');
    const editBio = document.getElementById('edit-bio');

    if (editFullName) editFullName.value = user.full_name || '';
    if (editEmail) editEmail.value = user.email || 'ไม่มีอีเมล';
    if (editPhone) editPhone.value = user.phone || '';
    const phoneNote = document.getElementById('profile-phone-note');
    if (phoneNote) phoneNote.hidden = !!user.phone;      // without a phone, a forgotten password can only be answered by e-mail
    if (editAvatar) editAvatar.value = user.avatar_url || '';
    if (editAvatarPreview && user.avatar_url) editAvatarPreview.src = user.avatar_url;
    if (editBio) editBio.value = user.bio || '';
}

// "เมนูบัญชี" (phones): opens and folds the menu; Esc folds it and gives the focus back
function initProfileMenu() {
    const sidebar = document.querySelector('.profile-sidebar'), toggle = document.querySelector('.profile-menu-toggle');
    if (!sidebar || !toggle) return;
    const setOpen = open => {
        sidebar.classList.toggle('is-menu-open', open);
        toggle.setAttribute('aria-expanded', String(open));
    };
    initProfileMenu.close = () => setOpen(false);
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    sidebar.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !sidebar.classList.contains('is-menu-open')) return;
        setOpen(false);
        toggle.focus();
    });
}

function switchProfileTab(tabName) {
    const tabs = ['tracking', 'history', 'account', 'addresses'];
    if (!tabs.includes(tabName)) tabName = 'account';
    const breadcrumb = document.getElementById('breadcrumb-profile');
    if (breadcrumb) breadcrumb.textContent = { tracking: 'คำสั่งซื้อของฉัน', history: 'ประวัติการสั่งซื้อ', account: 'บัญชีของฉัน', addresses: 'ที่อยู่จัดส่ง' }[tabName];

    tabs.forEach(t => {
        const btn = document.getElementById(`tab-btn-${t}`);
        const panel = document.getElementById(`tab-content-${t}`);
        if (btn) {
            btn.classList.toggle('active', t === tabName);
            btn.setAttribute('aria-selected', t === tabName ? 'true' : 'false');
            btn.setAttribute('tabindex', '0');   // every tab is reachable with Tab, not only the chosen one
        }
        if (panel) {
            panel.style.display = t === tabName ? 'block' : 'none';
        }
    });

    // Update URL query param without reload
    const url = new URL(window.location);
    url.searchParams.set('tab', tabName);
    window.history.replaceState({}, '', url);
}

async function loadProfileOrders() {
    const activeContainer = document.getElementById('active-orders-container');
    const historyContainer = document.getElementById('history-orders-container');

    try {
        const res = await API.get('/orders/my-orders');
        if (res.success && res.data) {
            userOrders = res.data;

            // Calculate metrics
            const totalOrders = userOrders.length;
            let activeCount = 0;
            let totalTips = 0;

            const activeStatuses = ['pending', 'paid', 'preparing', 'processing', 'shipped'];
            const activeOrders = [];
            const historyOrders = [];

            userOrders.forEach(o => {
                totalTips += parseFloat(o.tip_amount) || 0;
                if (activeStatuses.includes(o.status)) {
                    activeCount++;
                    activeOrders.push(o);
                } else {
                    historyOrders.push(o);
                }
            });

            // Update stats
            const totalOrdersEl = document.getElementById('stat-total-orders');
            const activeOrdersEl = document.getElementById('stat-active-orders');
            const totalTipsEl = document.getElementById('stat-total-tips');
            const trackingBadge = document.getElementById('badge-tracking-count');

            if (totalOrdersEl) totalOrdersEl.innerText = totalOrders;
            if (activeOrdersEl) activeOrdersEl.innerText = activeCount;
            if (totalTipsEl) totalTipsEl.innerText = `${TJFormat.money(totalTips)}`;

            if (trackingBadge) {
                if (activeCount > 0) {
                    trackingBadge.innerText = activeCount;
                    trackingBadge.style.display = 'inline-block';
                } else {
                    trackingBadge.style.display = 'none';
                }
            }

            renderActiveTrackingOrders(activeOrders);
            renderHistoryOrders(historyOrders);
        }
    } catch (err) {
        console.error('Failed to load orders:', err);
        if (activeContainer) {
            activeContainer.innerHTML = `<div style="text-align:center; padding:3rem; color:var(--danger);">เกิดข้อผิดพลาดในการโหลดคำสั่งซื้อ: ${TJFormat.esc(err.message)}</div>`;
        }
    }
}

function renderActiveTrackingOrders(orders) {
    const container = document.getElementById('active-orders-container');
    if (!container) return;

    if (orders.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:3.5rem 1.5rem; background:var(--bg-card); border-radius:var(--radius-xl); border:1.5px dashed var(--border-color);">
                
                <h2 style="font-size:1.3rem; margin:0 0 0.5rem; color:var(--brand-dark);">ไม่มีพัสดุที่อยู่ระหว่างจัดส่งในขณะนี้</h2>
                <p style="color:var(--text-muted); max-width:420px; margin:0 auto 1.5rem;">
                    ทุกคำสั่งซื้อของคุณช่วยสร้างรายได้ที่มั่นคงและสนับสนุนเป้าหมายของช่างฝีมือคนพิการ
                </p>
                <a href="/products.html" class="btn btn-primary" style="padding:0.55rem 1.6rem; font-weight:700;">เลือกชมสินค้าและงานฝีมือ</a>
            </div>
        `;
        return;
    }

    container.innerHTML = orders.map(o => {
        const stepNum = getOrderStepIndex(o.status);
        const statusDetails = getOrderStatusDetails(o.status, o.payment_method);

        return `
            <article class="support-goal-card" style="margin-bottom:2rem; border:2px solid var(--border-color); background:var(--bg-card); border-radius:var(--radius-xl); overflow:hidden; overflow-wrap:anywhere;" aria-label="ติดตามพัสดุคำสั่งซื้อ ${o.id}">
                <!-- Order Header -->
                <div style="padding:1.25rem 1.5rem; background:linear-gradient(90deg, var(--color-surface-alt), var(--color-surface-alt)); border-bottom:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div>
                        <span style="font-size: 1rem; color:var(--text-muted);">หมายเลขคำสั่งซื้อ:</span>
                        <b style="font-size:1.15rem; color:var(--brand-dark); margin-left:4px;">#ORD-${o.id}</b>
                        <span style="font-size: 1rem; color:var(--text-muted); margin-left:8px;">
                            • สั่งเมื่อ: ${new Date(o.created_at).toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                    </div>
                    <div>
                        <span class="disability-badge" style="background:${statusDetails.bg}; color:${statusDetails.color}; padding:5px 14px; font-size: 1rem; font-weight:700;">
                            ${TJFormat.statusIcon(TJFormat.orderStatusKind(o.status))}${statusDetails.label}
                        </span>
                    </div>
                </div>

                <div style="padding:1.5rem clamp(0px, 3vw - 12px, 1.5rem);">
                    <!-- 4-Step Progress Stepper -->
                    <div class="order-stepper" aria-label="สถานะขั้นตอนการจัดส่ง">
                        <div class="stepper-fill-line" style="position:absolute; top:20px; left:12.5%; width:${Math.min(75, Math.max(0, (stepNum - 1) * 25))}%; height:4px; background:linear-gradient(90deg, var(--color-success), var(--primary)); z-index:1; border-radius:4px; transition:width 0.4s ease;"></div>
                        <div class="step-item ${stepNum >= 1 ? (stepNum > 1 ? 'completed' : 'active') : ''}">
                            <div class="step-icon">${stepNum > 1 ? '✓' : '1'}</div>
                            <div class="step-title">${getOrderFirstStepTitle(o.status, o.payment_method)}</div>
                        </div>
                        <div class="step-item ${stepNum >= 2 ? (stepNum > 2 ? 'completed' : 'active') : ''}">
                            <div class="step-icon">${stepNum > 2 ? '✓' : '2'}</div>
                            <div class="step-title">กำลังเตรียมพัสดุ</div>
                        </div>
                        <div class="step-item ${stepNum >= 3 ? (stepNum > 3 ? 'completed' : 'active') : ''}">
                            <div class="step-icon">${stepNum > 3 ? '✓' : '3'}</div>
                            <div class="step-title">บริษัทขนส่งรับแล้ว</div>
                        </div>
                        <div class="step-item ${stepNum >= 4 ? 'completed' : ''}">
                            <div class="step-icon">${stepNum >= 4 ? '✓' : '4'}</div>
                            <div class="step-title">จัดส่งสำเร็จ</div>
                        </div>
                    </div>

                    <!-- Courier & Tracking Alert Box -->
                    <div style="background:var(--color-surface-alt); border:1.5px solid var(--color-divider); border-radius:var(--radius-lg); padding:1rem 1.25rem; margin-bottom:1.5rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
                        <div style="display:flex; align-items:center; gap:12px;">
                            
                            <div>
                                <div style="font-weight:700; font-size: 1rem; color:var(--brand-dark);">
                                    ผู้ให้บริการขนส่ง: <span>${TJFormat.esc(o.courier_name || 'รอร้านค้าเลือกขนส่ง')}</span>
                                </div>
                                <div style="font-size: 1rem; color:var(--text-muted); margin-top:2px;">
                                    ${o.tracking_number ? `เลขติดตามพัสดุ: <code style="background:var(--color-surface-alt); padding:2px 8px; border-radius:4px; font-weight:700; font-size: 1rem; color:var(--color-text); overflow-wrap:anywhere;">${TJFormat.esc(o.tracking_number)}</code>` : 'กำลังรอร้านค้าอัปเดตหมายเลขพัสดุ'}
                                </div>
                            </div>
                        </div>
                        ${o.tracking_number ? `
                        <button data-code="${TJFormat.esc(o.tracking_number)}" onclick="copyTrackingNumber(this.dataset.code)" class="btn btn-sm btn-outline-dark" style="display:inline-flex; align-items:center; gap:4px;">
                            คัดลอกเลขพัสดุ
                        </button>
                        ` : ''}
                    </div>

                    <!-- Store & Destination Info -->
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr)); gap:1.25rem; margin-bottom:1.5rem; font-size: 1rem; background:var(--color-surface); padding:1rem; border-radius:var(--radius-md); border:1px solid var(--border-color);">
                        <div>
                            <div style="color:var(--text-muted); font-size: 1rem; margin-bottom:2px;">ร้านค้าผู้ผลิต:</div>
                            <div style="font-weight:700; color:var(--brand-dark);">${TJFormat.esc(o.store_name)}</div>
                        </div>
                        <div>
                            <div style="color:var(--text-muted); font-size: 1rem; margin-bottom:2px;">จัดส่งถึง:</div>
                            <div style="font-weight:600;">${TJFormat.esc(o.shipping_name)} (${TJFormat.esc(o.shipping_phone)})</div>
                            <div style="color:var(--text-muted); font-size: 1rem;">${TJFormat.esc(o.shipping_address)}</div>
                        </div>
                    </div>

                    <!-- Items Summary -->
                    <div style="border-top:1px solid var(--border-color); padding-top:1rem;">
                        <div style="font-weight:700; font-size: 1rem; margin-bottom:10px; color:var(--text-muted);">รายการสินค้าในกล่องพัสดุ:</div>
                        <div style="display:flex; flex-direction:column; gap:8px;">
                            ${(o.items || []).map(it => `
                                <div style="display:flex; justify-content:space-between; align-items:center;">
                                    <div style="display:flex; align-items:center; gap:10px;">
                                        <img loading="lazy" decoding="async" src="${TJFormat.esc(it.product_image)}" alt="" style="width:44px; height:44px; border-radius:6px; object-fit:cover; border:1px solid var(--border-color);">
                                        <div>
                                            <div style="font-weight:600; font-size: 1rem;">${TJFormat.esc(it.product_name)}</div>
                                            <div style="font-size: 1rem; color:var(--text-muted);">${it.quantity} ชิ้น × ${TJFormat.money(it.unit_price)}</div>
                                        </div>
                                    </div>
                                    <div class="nowrap" style="font-weight:700; font-size: 1rem; margin-left:12px;">${TJFormat.money(it.subtotal)}</div>
                                </div>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Footer Totals -->
                    <div style="border-top:1px solid var(--border-color); margin-top:1.25rem; padding-top:0.85rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                        <div style="font-size: 1rem; color:var(--color-success); font-weight:600;">
                            ${o.tip_amount > 0 ? `รวมเงินสมทบทุนสนับสนุนช่าง: ${TJFormat.money(o.tip_amount)}` : ''}
                        </div>
                        <div style="font-size:1.15rem; font-weight:800; color:var(--primary-dark);">
                            ยอดรวมทั้งสิ้น: ${TJFormat.money(o.grand_total)}
                        </div>
                    </div>
                    ${orderActionButton(o)}
                </div>
            </article>
        `;
    }).join('');
}

function renderHistoryOrders(orders) {
    const container = document.getElementById('history-orders-container');
    if (!container) return;

    const counts = {
        all: orders.length,
        delivered: orders.filter(order => ['delivered', 'completed'].includes(order.status)).length,
        cancelled: orders.filter(order => order.status === 'cancelled').length
    };
    Object.entries(counts).forEach(([key, count]) => {
        const element = document.getElementById(`history-count-${key}`);
        if (element) element.textContent = count.toLocaleString('th-TH');
    });
    let filtered = orders;
    if (currentHistoryFilter === 'delivered') {
        filtered = orders.filter(o => o.status === 'delivered' || o.status === 'completed');
    } else if (currentHistoryFilter === 'cancelled') {
        filtered = orders.filter(o => o.status === 'cancelled');
    }

    if (filtered.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:3.5rem 1.5rem; background:var(--bg-card); border-radius:var(--radius-xl); border:1.5px dashed var(--border-color);">
                
                <h2 style="font-size:1.3rem; margin:0 0 0.5rem; color:var(--brand-dark);">ไม่พบประวัติคำสั่งซื้อในหมวดนี้</h2>
                <p style="color:var(--text-muted); margin:0 auto 1.5rem;">เมื่อคำสั่งซื้อจัดส่งเสร็จสิ้นจะถูกบันทึกรวบรวมไว้ที่นี่</p>
                <a href="/products.html" class="btn btn-primary">เลือกซื้อสินค้า</a>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(o => {
        const statusDetails = getOrderStatusDetails(o.status, o.payment_method);

        return `
            <article class="support-goal-card" style="margin-bottom:1.5rem; border:1.5px solid var(--border-color); background:var(--bg-card); border-radius:var(--radius-lg); padding:1.25rem 1.5rem;" aria-label="ประวัติคำสั่งซื้อ ${o.id}" id="history-order-${Number(o.id)}" tabindex="-1">
                <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding-bottom:0.85rem; margin-bottom:1rem; flex-wrap:wrap; gap:8px;">
                    <div>
                        <b style="font-size:1.1rem; color:var(--brand-dark);">#ORD-${o.id}</b>
                        <span style="font-size: 1rem; color:var(--text-muted); margin-left:8px;">
                            • สั่งเมื่อ: ${new Date(o.created_at).toLocaleDateString('th-TH')}
                        </span>
                    </div>
                    <div>
                        <span class="disability-badge" style="background:${statusDetails.bg}; color:${statusDetails.color}; font-size: 1rem; padding:3px 10px;">
                            ${TJFormat.statusIcon(TJFormat.orderStatusKind(o.status))}${statusDetails.label}
                        </span>
                    </div>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem; flex-wrap:wrap; gap:10px;">
                    <div>
                        <span style="font-size: 1rem; color:var(--text-muted);">ร้านค้า:</span>
                        <b style="font-size: 1rem; margin-left:4px;">${TJFormat.esc(o.store_name)}</b>
                    </div>
                    ${o.tracking_number ? `
                    <div style="font-size: 1rem; color:var(--text-muted);">
                        พัสดุ: <code>${TJFormat.esc(o.tracking_number)}</code> (${TJFormat.esc(o.courier_name || 'ขนส่ง')})
                    </div>
                    ` : ''}
                </div>

                <!-- Items list -->
                <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:1rem;">
                    ${(o.items || []).map(it => `
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div style="display:flex; align-items:center; gap:10px;">
                                <img loading="lazy" decoding="async" src="${TJFormat.esc(it.product_image)}" alt="" style="width:40px; height:40px; border-radius:4px; object-fit:cover;">
                                <div>
                                    <div style="font-weight:600; font-size: 1rem;">${TJFormat.esc(it.product_name)}</div>
                                    <div style="font-size: 1rem; color:var(--text-muted);">${it.quantity} ชิ้น × ${TJFormat.money(it.unit_price)}</div>
                                    ${['delivered', 'completed'].includes(o.status) ? (Number(it.reviewed)
                                        ? '<div style="font-size: 1rem; color:var(--text-muted);">รีวิวแล้ว</div>'
                                        : `<a href="/product-detail.html?id=${Number(it.product_id)}#write-review" class="order-review-link" aria-label="เขียนรีวิว ${TJFormat.esc(it.product_name)}">เขียนรีวิว</a>`) : ''}
                                </div>
                            </div>
                            <div class="nowrap" style="font-weight:700; font-size: 1rem; margin-left:12px;">${TJFormat.money(it.subtotal)}</div>
                        </div>
                    `).join('')}
                </div>

                <div style="border-top:1px solid var(--border-color); padding-top:0.85rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div style="font-size: 1rem; color:var(--text-muted);">
                        ${o.tip_amount > 0 ? `<span style="color:var(--color-success); font-weight:600;">สมทบทุนสนับสนุนช่าง: ${TJFormat.money(o.tip_amount)}</span> • ` : ''}
                        ยอดชำระ: <b style="font-size:1.05rem; color:var(--primary-dark);">${TJFormat.money(o.grand_total)}</b>
                    </div>
                    <div style="display:flex; gap:8px;">
                        <a href="/products.html?store_id=${o.store_id}" class="btn btn-sm btn-outline-dark">ดูหน้าร้านนี้</a>
                        <button onclick="reorderItems(${JSON.stringify((o.items || []).map(it => ({ ...it, store_id: o.store_id, store_name: o.store_name }))).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')})" class="btn btn-sm btn-primary">สั่งซื้ออีกครั้ง</button>
                    </div>
                </div>
            </article>
        `;
    }).join('');
}

function filterHistory(type) {
    currentHistoryFilter = type;
    ['all', 'delivered', 'cancelled'].forEach(f => {
        const btn = document.getElementById(`btn-filter-${f}`);
        if (btn) {
            btn.classList.toggle('active', f === type);
            btn.setAttribute('aria-pressed', String(f === type));
        }
    });

    const activeStatuses = ['pending', 'paid', 'preparing', 'processing', 'shipped'];
    const historyOrders = userOrders.filter(o => !activeStatuses.includes(o.status));
    renderHistoryOrders(historyOrders);
}

// The one thing a buyer can do with an order at its current step
function orderActionButton(o) {
    const id = Number(o.id);
    if (['pending', 'paid'].includes(o.status)) {
        return `<div class="order-buyer-action"><p>ยกเลิกได้จนกว่าร้านค้าจะเริ่มเตรียมสินค้า</p>
            <button type="button" class="btn btn-outline-dark" onclick="cancelMyOrder(${id})" aria-label="ยกเลิกคำสั่งซื้อ ${id}">ยกเลิกคำสั่งซื้อ</button></div>`;
    }
    if (o.status === 'shipped') {
        return `<div class="order-buyer-action"><p>ได้รับพัสดุแล้วใช่ไหม กดยืนยันเพื่อปิดคำสั่งซื้อและเขียนรีวิว</p>
            <button type="button" class="btn btn-primary" onclick="confirmOrderReceived(${id})" aria-label="ได้รับสินค้าแล้ว คำสั่งซื้อ ${id}">ได้รับสินค้าแล้ว</button></div>`;
    }
    return '';
}

function cancelMyOrder(id) {
    const order = userOrders.find(o => Number(o.id) === id);
    openOrderDialog({
        id, path: 'cancel',
        title: `ยกเลิกคำสั่งซื้อ #ORD-${id}?`,
        text: `ร้าน ${order.store_name} ยอดรวม ${TJFormat.money(order.grand_total)} เมื่อยกเลิกแล้วจะเปลี่ยนกลับไม่ได้`,
        confirm: 'ยืนยันยกเลิก', back: 'ไม่ยกเลิก'
    });
}

function confirmOrderReceived(id) {
    const order = userOrders.find(o => Number(o.id) === id);
    openOrderDialog({
        id, path: 'received',
        title: `ได้รับสินค้าจากคำสั่งซื้อ #ORD-${id} แล้ว?`,
        text: `กรุณาตรวจสินค้าจากร้าน ${order.store_name} ให้ครบก่อนยืนยัน เมื่อยืนยันแล้วจะเปลี่ยนกลับไม่ได้`,
        confirm: 'ยืนยันว่าได้รับแล้ว', back: 'ยังไม่ได้รับ'
    });
}

// Asks once more, then saves. The order moves to the history tab, so the focus goes to it there.
function openOrderDialog({ id, path, title, text, confirm, back }) {
    document.getElementById('order-action-dialog')?.remove();
    const dialog = document.createElement('dialog');
    dialog.id = 'order-action-dialog';
    dialog.className = 'report-dialog';
    dialog.setAttribute('aria-labelledby', 'order-action-title');
    dialog.setAttribute('aria-describedby', 'order-action-text');
    dialog.innerHTML = `
        <h2 id="order-action-title"></h2>
        <p id="order-action-text" class="report-dialog-target"></p>
        <p class="report-error" role="alert"></p>
        <div class="report-actions">
            <button type="button" class="btn btn-outline" data-back></button>
            <button type="button" class="btn btn-primary" data-confirm></button>
        </div>`;
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('#order-action-text').textContent = text;
    const backButton = dialog.querySelector('[data-back]');
    const confirmButton = dialog.querySelector('[data-confirm]');
    backButton.textContent = back;
    confirmButton.textContent = confirm;
    backButton.addEventListener('click', () => dialog.close());
    confirmButton.addEventListener('click', async () => {
        confirmButton.disabled = true;
        try {
            const res = await API.post(`/orders/${id}/${path}`, {});
            dialog.close();
            window.showToast(res.message, 'success');
            filterHistory('all');
            await loadProfileOrders();
            switchProfileTab('history');
            document.getElementById(`history-order-${id}`)?.focus();
        } catch (err) {
            dialog.querySelector('.report-error').textContent = err.message || 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง';
            confirmButton.disabled = false;
        }
    });
    document.body.append(dialog);
    dialog.showModal();
    backButton.focus();          // the safe answer first
}

function getOrderStepIndex(status) {
    switch (status) {
        case 'pending':
        case 'paid':
            return 1;
        case 'processing':
        case 'preparing':
            return 2;
        case 'shipped':
            return 3;
        case 'delivered':
        case 'completed':
            return 4;
        default:
            return 1;
    }
}

// Step 1 must not say "paid" while the order still waits for the payment
function getOrderFirstStepTitle(status, paymentMethod) {
    if (paymentMethod === 'cod') return 'สั่งซื้อแล้ว';
    return status === 'pending' ? 'รอชำระเงิน' : 'ชำระเงินแล้ว';
}

function getOrderStatusDetails(status, paymentMethod) {
    // Cash on delivery: nothing has been paid yet
    if (paymentMethod === 'cod' && status === 'paid') {
        return { label: 'สั่งซื้อแล้ว / เก็บเงินปลายทาง', bg: 'var(--color-info-soft)', color: 'var(--color-info)', icon: '' };
    }
    switch (status) {
        case 'pending':
            return { label: 'รอการชำระเงิน', bg: 'var(--color-warning-bg)', color: 'var(--color-accent)', icon: '' };
        case 'paid':
            return { label: 'ชำระเงินแล้ว / รอดำเนินการ', bg: 'var(--color-info-soft)', color: 'var(--color-info)', icon: '' };
        case 'processing':
        case 'preparing':
            return { label: 'ร้านค้ากำลังเตรียมสินค้า', bg: 'var(--color-warning-bg)', color: 'var(--color-accent)', icon: '' };
        case 'shipped':
            return { label: 'กำลังจัดส่งโดยบริษัทขนส่ง', bg: 'var(--color-info-soft)', color: 'var(--color-info)', icon: '' };
        case 'delivered':
        case 'completed':
            return { label: 'จัดส่งสำเร็จเรียบร้อย', bg: 'var(--color-success-soft)', color: 'var(--color-success)', icon: '' };
        case 'cancelled':
            return { label: 'ยกเลิกคำสั่งซื้อ', bg: 'var(--color-error-soft)', color: 'var(--color-error)', icon: '' };
        default:
            return { label: status, bg: 'var(--color-surface-alt)', color: 'var(--color-text-muted)', icon: '' };
    }
}

function copyTrackingNumber(code) {
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
        if (window.showToast) window.showToast(`คัดลอกเลขพัสดุ "${code}" เรียบร้อยแล้ว`, 'success');
    }).catch(() => {
        if (window.showToast) window.showToast(`เลขพัสดุ: ${code}`, 'info');
    });
}

function updateSidebarAvatar(url) {
    const image = document.getElementById('profile-sidebar-avatar');
    const initials = document.getElementById('profile-sidebar-initials');
    if (!image || !initials) return;
    image.hidden = !url;
    initials.hidden = !!url;
    image.onerror = () => { image.hidden = true; initials.hidden = false; };
    if (url) image.src = url;
    else image.removeAttribute('src');
}

function previewAvatar(url) {
    updateSidebarAvatar(url);
    const avatarEl = document.getElementById('profile-hero-avatar');
    if (avatarEl && url) {
        avatarEl.src = url;
    }
}

function handleAvatarFileSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
        if (window.showToast) window.showToast('กรุณาเลือกไฟล์รูปภาพ JPG, PNG, WebP หรือ GIF', 'warning');
        e.target.value = '';
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        if (window.showToast) window.showToast('ขนาดไฟล์รูปภาพต้องไม่เกิน 5MB', 'warning');
        e.target.value = '';
        return;
    }

    const nameLabel = document.getElementById('selected-file-name');
    if (nameLabel) {
        nameLabel.innerHTML = `✓ เลือก: <b>${TJFormat.esc(file.name)}</b> (${(file.size / 1024).toFixed(0)} KB)`;
        nameLabel.style.color = 'var(--color-success)';
    }

    const reader = new FileReader();
    reader.onload = function(evt) {
        const previewEl = document.getElementById('edit-avatar-preview');
        const heroEl = document.getElementById('profile-hero-avatar');
        if (previewEl) previewEl.src = evt.target.result;
        if (heroEl) heroEl.src = evt.target.result;
        updateSidebarAvatar(evt.target.result);
    };
    reader.readAsDataURL(file);
}

async function handleUpdateProfile(e) {
    e.preventDefault();
    const btn = document.getElementById('btn-save-profile');
    btn.innerText = 'กำลังบันทึก...';
    btn.disabled = true;

    const full_name = document.getElementById('edit-fullname').value.trim();
    const phone = document.getElementById('edit-phone').value.trim();
    const bio = document.getElementById('edit-bio').value.trim();
    const fileInput = document.getElementById('edit-avatar-file');
    let avatar_url = document.getElementById('edit-avatar').value.trim();

    try {
        // If a new avatar file was chosen, upload it first
        if (fileInput && fileInput.files && fileInput.files.length > 0) {
            btn.innerText = 'กำลังอัปโหลดรูปภาพ...';
            const formData = new FormData();
            formData.append('avatar', fileInput.files[0]);

            const uploadRes = await API.upload('/auth/upload-avatar', formData);
            if (uploadRes && uploadRes.success && uploadRes.avatar_url) {
                avatar_url = uploadRes.avatar_url;
            } else {
                throw new Error((uploadRes && uploadRes.message) || 'อัปโหลดรูปภาพไม่สำเร็จ');
            }
        }

        btn.innerText = 'กำลังบันทึกข้อมูลส่วนตัว...';
        const res = await API.put('/auth/profile', {
            full_name,
            phone,
            avatar_url,
            bio
        });

        if (res.success && res.user) {
            Auth.saveSession(API.getToken(), res.user, res.store);
            populateUserData(res.user);

            // Update user avatar in navbar if present
            const navAvatars = document.querySelectorAll('.nav-user-pill img, #nav-avatar-img, .user-avatar');
            navAvatars.forEach(img => {
                if (res.user.avatar_url) img.src = res.user.avatar_url;
            });

            // Reset file input label
            const nameLabel = document.getElementById('selected-file-name');
            if (nameLabel) {
                nameLabel.innerHTML = 'รองรับ JPG, PNG, WebP (ไม่เกิน 5MB)';
                nameLabel.style.color = 'var(--text-muted)';
            }
            if (fileInput) fileInput.value = '';

            if (window.showToast) {
                window.showToast('บันทึกข้อมูลส่วนตัวและรูปภาพสำเร็จเรียบร้อยแล้ว', 'success');
            }
        }
    } catch (err) {
        if (window.showToast) {
            window.showToast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
        }
    } finally {
        btn.innerText = 'บันทึกข้อมูลส่วนตัว';
        btn.disabled = false;
    }
}

// Accounts made with Google / Facebook / LINE have no password: the card sets the first one (no current password)
let accountHasPassword = true;

function applyPasswordMode(hasPassword, hasEmail = true) {
    accountHasPassword = hasPassword;
    document.body.dataset.hasPassword = String(hasPassword);       // read by privacy-settings.js (delete account)
    const heading = document.getElementById('password-heading');
    if (!heading) return;
    heading.textContent = hasPassword ? 'เปลี่ยนรหัสผ่านเพื่อความปลอดภัย' : 'ตั้งรหัสผ่าน';
    const note = document.getElementById('password-first-note');
    // No e-mail (signed up with LINE or a mock button): a password could never be used, so there is no form
    const noEmail = !hasPassword && !hasEmail;
    note.hidden = hasPassword;
    note.textContent = noEmail
        ? 'บัญชีนี้ไม่มีอีเมล จึงเข้าสู่ระบบด้วยรหัสผ่านไม่ได้ เข้าสู่ระบบด้วยปุ่มที่เชื่อมไว้ด้านล่างเท่านั้น'
        : 'บัญชีนี้สมัครด้วย Google, Facebook หรือ LINE จึงยังไม่มีรหัสผ่าน ตั้งรหัสผ่านไว้เพื่อเข้าสู่ระบบด้วยอีเมลได้ด้วย หรือเพื่อยกเลิกการเชื่อมบัญชีภายหลัง';
    document.getElementById('password-form').hidden = noEmail;
    document.getElementById('pwd-current-group').hidden = !hasPassword;
    document.getElementById('pwd-current').required = hasPassword;
    document.getElementById('btn-save-pwd').innerText = hasPassword ? 'ยืนยันเปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่าน';
}

async function handleChangePassword(e) {
    e.preventDefault();
    const btn = document.getElementById('btn-save-pwd');
    const current_password = document.getElementById('pwd-current').value;
    const new_password = document.getElementById('pwd-new').value;
    const firstPassword = !accountHasPassword;

    const $ = id => document.getElementById(id);
    if (!FormErrors.checkPasswordChange('password-error-summary', firstPassword ? null : $('pwd-current'), $('pwd-new'), $('pwd-confirm'))) return;

    btn.innerText = firstPassword ? 'กำลังตั้งรหัสผ่าน...' : 'กำลังเปลี่ยนรหัสผ่าน...';
    btn.disabled = true;

    try {
        const res = await API.put('/auth/password', firstPassword ? { new_password } : { current_password, new_password });

        if (res.success) {
            if (res.token) API.setToken(res.token);     // the change ended every older sign-in, this one included
            document.getElementById('password-form').reset();
            FormErrors.hideSummary('password-error-summary');
            if (firstPassword) {
                applyPasswordMode(true);
                document.getElementById('password-heading').setAttribute('tabindex', '-1');
                document.getElementById('password-heading').focus();
                loadSocialAccounts();
            }
            if (window.showToast) {
                window.showToast(res.message || 'เปลี่ยนรหัสผ่านใหม่สำเร็จเรียบร้อยแล้ว', 'success');
            }
        }
    } catch (err) {
        FormErrors.showPasswordServerError('password-error-summary', document.getElementById('pwd-current'), err.message);
    } finally {
        btn.innerText = accountHasPassword ? 'ยืนยันเปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่าน';
        btn.disabled = false;
    }
}

// ---------- Fresh account facts: password or not, store application, linked accounts ----------
async function loadAccountExtras() {
    const linkCode = typeof SocialLogin !== 'undefined' ? SocialLogin.readFragment('social-link') : null;
    // The start link refused (routes/socialAuth.js /start): a fixed key, never text from the address
    const linkError = typeof SocialLogin !== 'undefined' ? SocialLogin.readFragment('social-error') : null;
    try {
        const me = await API.get('/auth/me');
        applyPasswordMode(me.user.has_password !== false, !!me.user.email);
        populateUserData({ ...Auth.getUser(), ...me.user });
        renderOpenStore(me.user);
    } catch { /* the rest of the page still works */ }
    await loadSocialAccounts();
    if (linkCode) await finishSocialLink(linkCode);
    else if (linkError) showSocialSection('ลิงก์เชื่อมบัญชีหมดอายุแล้ว หรือถูกเปิดในเบราว์เซอร์อื่น กรุณากดปุ่มเชื่อมบัญชีอีกครั้ง', false);
}

function renderOpenStore(user) {
    const card = document.getElementById('open-store-card');
    if (!card) return;
    card.hidden = user.role !== 'buyer';
    if (card.hidden) return;
    const text = document.getElementById('open-store-text');
    const link = document.getElementById('open-store-link');
    const app = user.store_application;
    if (app && app.status === 'pending') {
        text.textContent = `คำขอเปิดร้านรอตรวจสอบ: ร้าน "${app.store_name}" ผู้ดูแลจะแจ้งผลผ่านการแจ้งเตือน ระหว่างนี้ยังซื้อสินค้าได้ตามปกติ`;
        link.hidden = true;
    } else if (app && app.status === 'rejected') {
        text.textContent = `คำขอเปิดร้านไม่ผ่านการอนุมัติ${app.rejection_reason ? `: ${app.rejection_reason}` : ''} แก้ไขข้อมูลแล้วส่งใหม่ได้`;
        link.textContent = 'แก้ไขและส่งคำขอเปิดร้านอีกครั้ง';
    }
}

// `ok` false = something was refused: shown in the error colours, not the green of a success
function setSocialStatus(message, ok = true) {
    const status = document.getElementById('social-accounts-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', !ok);
}

const CHECK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"/></svg>';

async function loadSocialAccounts() {
    const card = document.getElementById('social-accounts');
    if (!card || typeof SocialLogin === 'undefined') return;
    let data;
    try {
        data = (await API.get('/auth/social/linked')).data;
    } catch {
        card.hidden = true;
        return;
    }
    card.hidden = data.providers.length === 0;
    const esc = SocialLogin.esc;
    // Mock mode signs in anyone who types the same name, so a real account cannot link it:
    // say so once for the card instead of on every row
    const waiting = data.providers.filter(p => !p.linked && !p.can_link).map(p => p.label);
    const note = document.getElementById('social-accounts-note');
    note.hidden = !waiting.length;
    note.textContent = waiting.length
        ? `${SocialLogin.listThai(waiting)} ยังเป็นโหมดจำลอง จึงเชื่อมกับบัญชีนี้ไม่ได้ เชื่อมได้เมื่อผู้ดูแลเปิดใช้งานจริง`
        : '';
    document.getElementById('social-accounts-list').innerHTML = data.providers.map(p => {
        const name = p.label + (p.mode === 'mock' ? ' (จำลอง)' : '');
        const icon = SocialLogin.ICONS[p.provider] || '';
        if (!p.linked) {
            const action = p.can_link
                ? `<div class="social-account-actions"><button type="button" class="btn btn-outline-dark" data-social-link="${esc(p.provider)}">เชื่อมบัญชี ${esc(p.label)}</button></div>`
                : '';
            return `<li class="social-account-row">${icon}
                <div class="social-account-info"><strong>${esc(name)}</strong><span>ยังไม่ได้เชื่อม</span></div>${action}</li>`;
        }
        const who = p.linked.display_name || p.linked.email || '';
        const unusable = p.linked.usable === false ? ' · ตอนนี้ใช้เข้าสู่ระบบไม่ได้' : '';
        // The only way into the account: no button that could only end in "cannot", say why instead
        const action = p.linked.can_unlink === false
            ? `<p class="social-account-note">${esc(p.linked.unlink_note)}</p>`
            : `<div class="social-account-actions"><button type="button" class="btn btn-outline-dark" data-social-unlink="${esc(p.provider)}" data-label="${esc(p.label)}">ยกเลิกการเชื่อม ${esc(p.label)}</button></div>`;
        return `<li class="social-account-row" data-row="${esc(p.provider)}">${icon}
            <div class="social-account-info"><strong>${esc(name)}</strong><span><span class="social-account-linked">${CHECK_ICON}เชื่อมแล้ว</span>${who ? ` · ${esc(who)}` : ''}${unusable}</span></div>
            ${action}</li>`;
    }).join('');
}

async function finishSocialLink(code) {
    const { ok, data } = await SocialLogin.exchange(code);
    if (ok) await loadSocialAccounts();
    showSocialSection(ok ? data.message : (data.message || 'เชื่อมบัญชีไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'), ok);
}

// Back on the profile after a link attempt: the message, with the section in view and focused
function showSocialSection(message, ok) {
    setSocialStatus(message, ok);
    const title = document.getElementById('social-accounts-title');
    title?.scrollIntoView({ block: 'start' });
    title?.focus();
}

document.addEventListener('click', async e => {
    const linkBtn = e.target.closest('[data-social-link]');
    if (linkBtn) {
        linkBtn.disabled = true;
        try {
            const res = await API.post(`/auth/social/${encodeURIComponent(linkBtn.dataset.socialLink)}/link`, {});
            window.location.href = res.url;
        } catch (err) {
            linkBtn.disabled = false;
            setSocialStatus(err.message, false);
        }
        return;
    }
    const unlinkBtn = e.target.closest('[data-social-unlink]');
    if (unlinkBtn) {
        // Ask once, in the row itself: remove it, or keep it
        const actions = unlinkBtn.parentElement;
        const provider = unlinkBtn.dataset.socialUnlink, label = SocialLogin.esc(unlinkBtn.dataset.label);
        actions.innerHTML = `<span class="social-account-confirm">ยกเลิกการเชื่อม ${label} ใช่ไหม หลังยกเลิกจะเข้าสู่ระบบด้วย ${label} ไม่ได้</span>
            <button type="button" class="btn social-unlink-yes" data-social-unlink-yes="${SocialLogin.esc(provider)}">ยกเลิกการเชื่อม ${label}</button>
            <button type="button" class="btn btn-outline-dark" data-social-unlink-no>เก็บไว้</button>`;
        actions.querySelector('[data-social-unlink-yes]').focus();
        return;
    }
    if (e.target.closest('[data-social-unlink-no]')) {
        await loadSocialAccounts();
        document.getElementById('social-accounts-title')?.focus();
        return;
    }
    const yes = e.target.closest('[data-social-unlink-yes]');
    if (yes) {
        yes.disabled = true;
        try {
            const res = await API.request(`/auth/social/linked/${encodeURIComponent(yes.dataset.socialUnlinkYes)}`, { method: 'DELETE' });
            setSocialStatus(res.message);
        } catch (err) {
            setSocialStatus(err.message, false);
        }
        await loadSocialAccounts();
        document.getElementById('social-accounts-title')?.focus();
    }
});

function reorderItems(items) {
    if (!items || !Array.isArray(items) || items.length === 0) return;
    if (window.Cart) {
        items.forEach(it => {
            Cart.addItem({
                id: it.product_id,
                name: it.product_name,
                price: it.unit_price,
                image_url: it.product_image,
                store_id: it.store_id,
                store_name: it.store_name
            }, it.quantity);
        });
        if (window.showToast) {
            window.showToast('เพิ่มรายการเดิมลงในตะกร้าสินค้าเรียบร้อยแล้ว', 'success');
        }
        setTimeout(() => window.location.href = '/cart.html', 700);
    }
}

document.addEventListener('DOMContentLoaded', initProfilePage);

// "เพิ่มเบอร์โทรศัพท์" in the no-phone note: go to the phone field and put the cursor there
document.addEventListener('click', (event) => {
    if (!event.target.closest('#profile-phone-add')) return;
    event.preventDefault();
    const phone = document.getElementById('edit-phone');
    phone?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    phone?.focus({ preventScroll: true });
});

// Keep the tab interface usable with a keyboard (WCAG 2.1, 2.1.1).
document.addEventListener('keydown', (event) => {
    const tab = event.target.closest('.profile-tab-btn');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;

    const tabs = [...document.querySelectorAll('.profile-tab-btn')];
    const currentIndex = tabs.indexOf(tab);
    if (currentIndex < 0) return;
    event.preventDefault();

    let nextIndex = currentIndex;
    if (['ArrowRight', 'ArrowDown'].includes(event.key)) nextIndex = (currentIndex + 1) % tabs.length;
    if (['ArrowLeft', 'ArrowUp'].includes(event.key)) nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabs.length - 1;

    const nextTab = tabs[nextIndex];
    nextTab.focus();
    nextTab.click();
});
