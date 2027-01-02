// ==============================================================================
// PAYMENT CONTROLLER (Step 3: Standout Payment Methods & Order Confirmation)
// ==============================================================================

let currentShippingData = null;
let selectedPaymentMethod = 'promptpay';

function initPaymentPage() {
    // 1. Verify Cart
    const items = Cart.getItems();
    if (!items || items.length === 0) {
        if (window.showToast) window.showToast('ไม่มีรายการสินค้าในตะกร้า กำลังนำท่านกลับ...', 'warning');
        setTimeout(() => window.location.href = '/cart.html', 1000);
        return;
    }

    // 2. Verify Auth
    const isLoggedIn = (window.Auth && Auth.isLoggedIn && Auth.isLoggedIn()) || 
                       (typeof Auth !== 'undefined' && Auth.isLoggedIn && Auth.isLoggedIn()) || 
                       (!!localStorage.getItem('token') && !!localStorage.getItem('user'));
    if (!isLoggedIn) {
        if (window.showToast) window.showToast('กรุณาเข้าสู่ระบบก่อนชำระเงิน', 'warning');
        setTimeout(() => window.location.href = `/login.html?redirect=${encodeURIComponent('/payment.html')}`, 800);
        return;
    }

    // 3. Load Shipping Data from Session
    try {
        currentShippingData = JSON.parse(sessionStorage.getItem('taladjai_shipping_data') || 'null');
    } catch (e) {
        currentShippingData = null;
    }

    if (!currentShippingData || !currentShippingData.shipping_name || !currentShippingData.shipping_address) {
        if (window.showToast) window.showToast('กรุณาระบุข้อมูลการจัดส่งก่อนดำเนินการชำระเงิน', 'warning');
        setTimeout(() => window.location.href = '/shipping.html', 800);
        return;
    }

    // 4. Populate Shipping Details Recap
    const courier = currentShippingData.courier_name || 'ไปรษณีย์ไทย (EMS)';
    document.getElementById('shipping-recap-carrier').textContent = courier;
    document.getElementById('payment-shipping-label').textContent = Cart.shippingLabel(courier);
    const nameEl = document.getElementById('display-shipping-name');
    const phoneEl = document.getElementById('display-shipping-phone');
    const addressEl = document.getElementById('display-shipping-address');

    if (nameEl) nameEl.innerText = currentShippingData.shipping_name;
    if (phoneEl) phoneEl.innerText = `(${currentShippingData.shipping_phone})`;
    if (addressEl) addressEl.innerText = currentShippingData.shipping_address;

    if (currentShippingData.shipping_coords) {
        const coordsBadge = document.getElementById('coords-row');
        if (coordsBadge) {
            coordsBadge.style.display = 'inline-flex';
            coordsBadge.innerText = `พิกัดตำแหน่ง (${currentShippingData.shipping_coords.lat.toFixed(4)}, ${currentShippingData.shipping_coords.lng.toFixed(4)})`;
        }
    }

    if (currentShippingData.shipping_notes) {
        const notesRow = document.getElementById('notes-row');
        if (notesRow) {
            notesRow.style.display = 'block';
            document.getElementById('display-shipping-notes').innerText = currentShippingData.shipping_notes;
        }
    }

    // 5. Render Mini Preview & Totals
    renderItemsPreview(items);
    updateTotals();

    // Set initial payment selection
    selectPaymentMethod('promptpay');
    window.initBuyBar?.(document.getElementById('pay-bar'), document.getElementById('confirm-order-btn'));
}

function renderItemsPreview(items) {
    const previewContainer = document.getElementById('payment-items-preview');
    if (!previewContainer) return;

    previewContainer.innerHTML = items.map(item => `
        <div class="payment-item">
            <img loading="lazy" decoding="async" src="${TJFormat.esc(item.image_url)}" alt="">
            <div>
                <div class="payment-item-name">${TJFormat.esc(item.name)}</div>
                <div class="payment-item-count">${item.quantity} ชิ้น × ฿${(item.price || 0).toLocaleString()}</div>
            </div>
            <div class="payment-item-price">฿${((item.price || 0) * (item.quantity || 1)).toLocaleString()}</div>
        </div>
    `).join('');
}

function updateTotals() {
    const subtotal = Cart.getSubtotal();
    const tip = (currentShippingData && typeof currentShippingData.tip_amount === 'number') ? currentShippingData.tip_amount : 0;
    const shippingCost = Cart.getShippingCost();
    const grandTotal = subtotal + tip + shippingCost;

    const subtotalEl = document.getElementById('summary-subtotal');
    const tipEl = document.getElementById('summary-tip');
    const grandTotalEl = document.getElementById('summary-grand-total');
    const qrAmountEl = document.getElementById('qr-amount-text');

    if (subtotalEl) subtotalEl.innerText = `฿${subtotal.toLocaleString()}`;
    if (tipEl) tipEl.innerText = `฿${tip.toLocaleString()}`;
    if (grandTotalEl) grandTotalEl.innerText = `฿${grandTotal.toLocaleString()}`;
    if (qrAmountEl) qrAmountEl.innerText = `฿${grandTotal.toLocaleString()}`;
    ['summary-shipping', 'shipping-recap-cost'].forEach(id => {
        const element = document.getElementById(id);
        if (element) element.textContent = `฿${shippingCost.toLocaleString()}`;
    });

    Cart.renderStoreSplit(document.getElementById('store-split-note'), tip);

    // Update dynamic button text
    updateConfirmButtonText(grandTotal);
}

function selectPaymentMethod(method) {
    if (!['promptpay', 'credit_card', 'cod'].includes(method)) return;
    selectedPaymentMethod = method;

    // 1. Radio check
    const radio = document.querySelector(`input[name="payment_method"][value="${method}"]`);
    if (radio) radio.checked = true;

    // 2. Toggle Cards Visual State
    const methods = ['promptpay', 'credit_card', 'cod'];
    methods.forEach(m => {
        const card = document.getElementById(`pay-card-${m}`);
        if (!card) return;
        card.classList.toggle('active', m === method);
        const checkIcon = card.querySelector('.check-icon');

        if (m === method) {
            card.style.border = '2.5px solid var(--primary)';
            card.style.background = '#fff9f6';
            card.style.boxShadow = '0 4px 14px rgba(185, 116, 63, 0.14)';
            if (checkIcon) checkIcon.style.display = 'block';
        } else {
            card.style.border = '1.5px solid var(--border-color)';
            card.style.background = 'var(--bg-main)';
            card.style.boxShadow = 'none';
            if (checkIcon) checkIcon.style.display = 'none';
        }
    });

    // 3. Toggle Details Panels
    const panelPromptpay = document.getElementById('panel-promptpay');
    const panelCard = document.getElementById('panel-credit_card');
    const panelCod = document.getElementById('panel-cod');

    if (panelPromptpay) panelPromptpay.style.display = (method === 'promptpay') ? 'block' : 'none';
    if (panelCard) panelCard.style.display = (method === 'credit_card') ? 'block' : 'none';
    if (panelCod) panelCod.style.display = (method === 'cod') ? 'block' : 'none';

    // 4. Update Button text
    const subtotal = Cart.getSubtotal();
    const tip = (currentShippingData && typeof currentShippingData.tip_amount === 'number') ? currentShippingData.tip_amount : 0;
    const shippingCost = Cart.getShippingCost();
    const grandTotal = subtotal + tip + shippingCost;
    updateConfirmButtonText(grandTotal);
}

function updateConfirmButtonText(grandTotal) {
    const btn = document.getElementById('confirm-order-btn');
    if (!btn) return;

    if (selectedPaymentMethod === 'promptpay') {
        btn.innerHTML = `ยืนยันการชำระเงิน (พร้อมเพย์) • ฿${grandTotal.toLocaleString()}`;
    } else if (selectedPaymentMethod === 'credit_card') {
        btn.innerHTML = `ยืนยันการชำระเงิน (บัตร) • ฿${grandTotal.toLocaleString()}`;
    } else if (selectedPaymentMethod === 'cod') {
        btn.innerHTML = `ยืนยันการสั่งซื้อ (เก็บเงินปลายทาง) • ฿${grandTotal.toLocaleString()}`;
    }

    // The bar on phones says the same in fewer words
    document.getElementById('pay-bar-total').textContent = `฿${grandTotal.toLocaleString()}`;
    document.getElementById('pay-bar-method').textContent = { promptpay: 'พร้อมเพย์ (จำลอง)', credit_card: 'บัตรเครดิต / เดบิต (จำลอง)', cod: 'เก็บเงินปลายทาง (จำลอง)' }[selectedPaymentMethod];
    document.getElementById('pay-bar-btn').textContent = selectedPaymentMethod === 'cod' ? 'ยืนยันการสั่งซื้อ' : 'ยืนยันการชำระเงิน';
}

// Phones: the chat button sits next to the heading, where it does not cover the address (the sign-in page does the same)
function placeChatButton() {
    const chat = document.getElementById('chatbot-trigger-btn'), heading = document.querySelector('.payment-heading'), float = document.getElementById('chatbot-widget-container');
    if (!chat || !heading || !float) return;
    const phone = matchMedia('(max-width: 767.98px)').matches;
    if (phone && !heading.contains(chat)) heading.append(chat);
    else if (!phone && heading.contains(chat)) float.prepend(chat);
}

// Submit final order to API
async function submitFinalOrder() {
    if (document.getElementById('confirm-order-btn')?.disabled) return;
    const items = Cart.getItems();
    if (!items || items.length === 0) {
        if (window.showToast) window.showToast('ไม่มีรายการสินค้าในตะกร้า', 'error');
        return;
    }

    if (!currentShippingData) {
        if (window.showToast) window.showToast('ไม่พบข้อมูลการจัดส่ง กรุณากรอกใหม่อีกครั้ง', 'error');
        setTimeout(() => window.location.href = '/shipping.html', 800);
        return;
    }

    const confirmBtn = document.getElementById('confirm-order-btn');
    const barBtn = document.getElementById('pay-bar-btn');
    confirmBtn.innerText = 'กำลังประมวลผลคำสั่งซื้อ...';
    barBtn.textContent = 'กำลังประมวลผล...';
    confirmBtn.disabled = barBtn.disabled = true;

    try {
        const payload = {
            items: items.map(i => ({ product_id: i.id, quantity: i.quantity })),
            tip_amount: currentShippingData.tip_amount || 0,
            shipping_name: currentShippingData.shipping_name,
            shipping_phone: currentShippingData.shipping_phone,
            shipping_address: currentShippingData.shipping_address,
            payment_method: selectedPaymentMethod,
            shipping_carrier: currentShippingData.shipping_carrier || 'ems',
            notes: currentShippingData.shipping_notes || ''
        };

        const res = await API.post('/orders', payload);

        if (res.success) {
            // Clean up cart & session
            Cart.clear();
            sessionStorage.removeItem('taladjai_shipping_data');

            window.location.replace(`/payment-success.html?id=${(res.order_ids || [res.order_id]).map(encodeURIComponent).join(',')}`);
        } else {
            throw new Error(res.message || 'ไม่สามารถสร้างคำสั่งซื้อได้');
        }
    } catch (err) {
        confirmBtn.disabled = barBtn.disabled = false;
        const subtotal = Cart.getSubtotal();
        const tip = (currentShippingData && typeof currentShippingData.tip_amount === 'number') ? currentShippingData.tip_amount : 0;
        const shippingCost = Cart.getShippingCost();
        updateConfirmButtonText(subtotal + tip + shippingCost);

        if (window.showToast) {
            // The cart page corrects the number of pieces to what is left
            const fixInCart = /คงเหลือไม่พอ|ไม่พร้อมจำหน่าย/.test(err.message) ? { href: '/cart.html', label: 'กลับไปแก้ตะกร้า' } : null;
            window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error', undefined, fixInCart);
        } else {
            alert(`เกิดข้อผิดพลาด: ${err.message}`);
        }
    }
}

document.addEventListener('DOMContentLoaded', initPaymentPage);
document.addEventListener('DOMContentLoaded', () => {
    placeChatButton();
    matchMedia('(max-width: 767.98px)').addEventListener('change', placeChatButton);
});
