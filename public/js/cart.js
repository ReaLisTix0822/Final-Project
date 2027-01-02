// ==============================================================================
// CART CONTROLLER (Step 1: Order Items Only)
// Handles rendering items in cart, quantity adjustments, and routing to shipping
// ==============================================================================

async function initCartPage() {
    renderCart();
    const merged = Number(sessionStorage.getItem('cart_merge_notice'));
    if (merged) {
        sessionStorage.removeItem('cart_merge_notice');
        window.showToast?.(`รวมสินค้าที่ค้างในบัญชีของคุณ ${merged} รายการไว้ในตะกร้าแล้ว กรุณาตรวจสอบก่อนชำระเงิน`, 'info', 8000);
    }
    try {
        const changed = await Cart.refreshStock();
        renderCart();
        changed.forEach(c => window.showToast?.(`"${c.name}" เหลือในสต็อก ${c.stock} ชิ้น ปรับจำนวนในตะกร้าจาก ${c.from} เป็น ${c.to} ชิ้นแล้ว`, 'warning'));
    } catch (err) {
        console.warn('[Cart] Stock check failed:', err.message);
    }
}

// The list is drawn again after every change, which would drop keyboard focus to the top of the page.
// Put it back on the same control, or on the nearest one that still works.
function renderCart() {
    const key = document.activeElement?.dataset?.cartFocus;
    drawCart();
    if (!key) return;
    const [action, id] = key.split(':');
    const usable = [`${action}:${id}`, `minus:${id}`]
        .map(k => document.querySelector(`[data-cart-focus="${k}"]:not(:disabled)`)).find(Boolean);
    const target = usable || document.querySelector('[data-cart-focus^="remove:"]') || document.querySelector('#cart-empty-view a');
    target?.focus();
}

function drawCart() {
    const items = Cart.getItems();
    const emptyView = document.getElementById('cart-empty-view');
    const contentView = document.getElementById('cart-content-view');
    const itemsList = document.getElementById('cart-items-list');
    const loadView = document.getElementById('cart-load-view');

    // Nothing in this browser yet, but the cart kept in the account has not been read: do not call it empty
    const waiting = items.length === 0 && window.Auth && Auth.isLoggedIn() && Cart.accountCart !== 'ready';
    if (loadView) loadView.style.display = waiting ? 'block' : 'none';
    if (waiting) {
        if (emptyView) emptyView.style.display = 'none';
        if (contentView) contentView.style.display = 'none';
        if (Cart.accountCart === 'failed') window.showLoadError(loadView, 'โหลดตะกร้าจากบัญชีของคุณไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต', () => { Cart.loadFromServer(); renderCart(); });
        else loadView.innerHTML = '<p role="status">กำลังโหลดตะกร้าจากบัญชีของคุณ...</p>';
        return;
    }

    if (!items || items.length === 0) {
        if (emptyView) emptyView.style.display = 'block';
        const loginNote = document.getElementById('cart-login-note');
        if (loginNote) loginNote.hidden = !!(window.Auth && Auth.isLoggedIn());
        if (contentView) contentView.style.display = 'none';
        const countText = document.getElementById('cart-item-count-text');
        if (countText) countText.innerText = '';
        return;
    }

    if (emptyView) emptyView.style.display = 'none';
    if (contentView) contentView.style.display = 'grid';

    const countText = document.getElementById('cart-item-count-text');
    const totalPieces = Cart.getCount();
    if (countText) countText.innerText = `(${items.length} รายการ | รวม ${totalPieces} ชิ้น)`;

    itemsList.innerHTML = items.map(item => {
        const itemTotal = (item.price || 0) * (item.quantity || 1);
        const hasStock = Number.isFinite(item.stock);
        const soldOut = hasStock && item.stock <= 0;
        const atMax = hasStock && item.quantity >= item.stock;
        return `
            <div class="cart-item-row">
                <a href="/product-detail.html?id=${item.id}" class="cart-item-thumb">
                    <img loading="lazy" decoding="async" src="${TJFormat.esc(item.image_url)}" alt="${TJFormat.esc(item.name)}" style="width:84px; height:84px; object-fit:cover; border-radius:var(--radius-md); border:1px solid var(--border-color);">
                </a>
                <div class="cart-item-info">
                    <div style="font-size: 1rem; color:var(--primary); font-weight:700; margin-bottom:2px;">
                        ${TJFormat.esc(item.store_name || 'ช่างฝีมือตลาดใจ')}
                    </div>
                    <h3 style="font-size:1.05rem; margin:0 0 4px; line-height:1.4;">
                        <a href="/product-detail.html?id=${item.id}" style="color:var(--brand-dark); text-decoration:none;">
                            ${TJFormat.esc(item.name)}
                        </a>
                    </h3>
                    <div style="font-size: 1rem; color:var(--text-muted);">
                        ราคา: ${TJFormat.money((item.price || 0))} / ชิ้น
                    </div>
                    ${soldOut ? '<div class="cart-stock-note cart-stock-note--out">สินค้าหมด กรุณานำออกจากตะกร้าก่อนสั่งซื้อ</div>'
                        : hasStock ? `<div class="cart-stock-note${atMax ? ' cart-stock-note--max' : ''}">${atMax ? `เลือกครบจำนวนคงเหลือแล้ว (${item.stock} ชิ้น)` : `คงเหลือ ${item.stock} ชิ้น`}</div>` : ''}
                </div>

                <!-- Quantity Control -->
                <div class="cart-item-qty">
                    <div style="display:flex; align-items:center; border:1px solid var(--border-color); border-radius:var(--radius-full); overflow:hidden; background:var(--color-surface);">
                        <button type="button" data-cart-focus="minus:${item.id}" onclick="changeQty(${item.id}, -1)" class="btn btn-sm" style="padding:4px 10px; min-height:32px; border-radius:0; border:none; background:var(--bg-secondary); color:var(--brand-dark);" aria-label="ลดจำนวน">
                            -
                        </button>
                        <span style="font-weight:700; min-width:32px; text-align:center; font-size: 1rem;" aria-live="polite">${item.quantity}</span>
                        <button type="button" data-cart-focus="plus:${item.id}" onclick="changeQty(${item.id}, 1)" class="btn btn-sm cart-qty-plus" style="padding:4px 10px; min-height:32px; border-radius:0; border:none; background:var(--bg-secondary); color:var(--brand-dark);" ${atMax || soldOut ? `disabled aria-disabled="true" title="มีในสต็อกเพียง ${hasStock ? item.stock : ''} ชิ้น"` : ''} aria-label="เพิ่มจำนวน ${TJFormat.esc(item.name)}${atMax ? ` (ครบจำนวนคงเหลือ ${item.stock} ชิ้นแล้ว)` : ''}">
                            +
                        </button>
                    </div>
                    <div style="font-size:1rem; font-weight:800; color:var(--brand-dark);">
                        ${TJFormat.money(itemTotal)}
                    </div>
                </div>

                <!-- Delete button -->
                <button type="button" data-cart-focus="remove:${item.id}" onclick="removeItem(${item.id})" class="btn btn-sm cart-item-delete" style="color:var(--color-error); background:transparent; border:none; padding:6px; cursor:pointer;" title="ลบสินค้านี้ออกจากตะกร้า" aria-label="ลบสินค้านี้">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
            </div>
        `;
    }).join('');

    updateTotals();
}

function changeQty(id, delta) {
    const items = Cart.getItems();
    const item = items.find(i => i.id === id);
    if (!item) return;
    const newQty = item.quantity + delta;
    if (delta > 0 && Number.isFinite(item.stock) && newQty > item.stock) {
        window.showToast?.(`"${item.name}" มีในสต็อกเพียง ${item.stock} ชิ้น`, 'warning');
        return;
    }
    if (newQty <= 0) {
        if (confirm(`คุณต้องการนำ "${item.name}" ออกจากตะกร้าหรือไม่?`)) {
            Cart.removeItem(id);
        }
    } else {
        Cart.updateQuantity(id, newQty);
    }
    renderCart();
}

function removeItem(id) {
    Cart.removeItem(id);
    renderCart();
    if (window.showToast) {
        window.showToast('นำสินค้าออกจากตะกร้าแล้ว', 'info');
    }
}

function clearCart() {
    if (confirm('คุณต้องการลบสินค้าทั้งหมดออกจากตะกร้าหรือไม่?')) {
        Cart.clear();
        renderCart();
        if (window.showToast) {
            window.showToast('ล้างตะกร้าสินค้าเรียบร้อยแล้ว', 'info');
        }
    }
}

function updateTotals() {
    const items = Cart.getItems();
    const subtotal = Cart.getSubtotal();
    const pieces = Cart.getCount();

    const subtotalEl = document.getElementById('summary-subtotal');
    const itemsCountEl = document.getElementById('summary-items-count');
    const piecesCountEl = document.getElementById('summary-pieces-count');

    if (subtotalEl) subtotalEl.innerText = `${TJFormat.money(subtotal)}`;
    if (itemsCountEl) itemsCountEl.innerText = `${items.length} รายการ`;
    if (piecesCountEl) piecesCountEl.innerText = `${pieces} ชิ้น`;
    Cart.renderStoreSplit(document.getElementById('store-split-note'));
}

function goToShipping() {
    const items = Cart.getItems();
    if (!items || items.length === 0) {
        if (window.showToast) window.showToast('ไม่มีรายการสินค้าในตะกร้า', 'warning');
        return;
    }
    const soldOut = items.filter(i => Number.isFinite(i.stock) && i.stock <= 0);
    if (soldOut.length) {
        window.showToast?.(`กรุณานำสินค้าที่หมดออกจากตะกร้าก่อน: ${soldOut.map(i => i.name).join(', ')}`, 'warning');
        return;
    }

    const isLoggedIn = (window.Auth && Auth.isLoggedIn && Auth.isLoggedIn()) || 
                       (typeof Auth !== 'undefined' && Auth.isLoggedIn && Auth.isLoggedIn()) || 
                       (!!localStorage.getItem('token') && !!localStorage.getItem('user'));

    if (!isLoggedIn) {
        return Auth.goToLogin('กรุณาเข้าสู่ระบบก่อนชำระเงิน สินค้าในตะกร้ายังอยู่ครบ', '/shipping.html');
    }

    window.location.href = '/shipping.html';
}

document.addEventListener('DOMContentLoaded', initCartPage);
document.addEventListener('cart:loaded', renderCart);
