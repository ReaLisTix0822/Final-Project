let managedOrder = null;
const shippingForm = document.getElementById('ship-form');
const shippingStatus = document.getElementById('ship-status-select');
const shippingCourier = document.getElementById('ship-courier');
const shippingCourierOther = document.getElementById('ship-courier-other');
const shippingTracking = document.getElementById('ship-tracking');
const saveButton = shippingForm.querySelector('button[type="submit"]');
const saveStatus = document.getElementById('order-save-status');
const saveError = document.getElementById('order-save-error');

async function initSellerOrder() {
    if (!Auth.isLoggedIn()) {
        window.location.replace('/login.html?redirect=' + encodeURIComponent(window.location.pathname + window.location.search));
        return;
    }
    const status = document.getElementById('order-page-status');
    if (!['seller', 'admin'].includes(Auth.getUser().role)) {
        status.textContent = 'หน้านี้สำหรับผู้ขายและผู้ดูแลระบบเท่านั้น';
        return;
    }
    const id = new URLSearchParams(window.location.search).get('id');
    const actions = document.getElementById('order-load-actions');
    if (!id || !/^\d+$/.test(id)) {
        status.textContent = 'ไม่พบหมายเลขคำสั่งซื้อที่ถูกต้อง กรุณาเลือกคำสั่งซื้อจากรายการอีกครั้ง';
        status.tabIndex = 0;
        actions.hidden = false;
        return;
    }
    try {
        const result = await API.get('/orders/' + encodeURIComponent(id));
        if (!result.success || !result.data) throw new Error(result.message || 'ไม่พบคำสั่งซื้อ');
        managedOrder = result.data;
        renderOrderDetails(managedOrder);
        document.getElementById('order-page-content').hidden = false;
        status.textContent = 'โหลดคำสั่งซื้อ #ORD-' + managedOrder.id + ' แล้ว';
        status.classList.add('sr-only');
    } catch (error) {
        status.textContent = 'โหลดคำสั่งซื้อไม่สำเร็จ: ' + error.message;
        status.tabIndex = 0;
        actions.hidden = false;
        document.getElementById('order-retry').hidden = false;
    }
}
document.getElementById('order-retry').addEventListener('click', () => window.location.reload());

function updateShippingHint() {
    const saved = managedOrder.status;
    const selected = shippingStatus.value;
    document.getElementById('ship-status-hint').textContent = 'สถานะที่บันทึกไว้ ' + TJFormat.sellerShippingLabel(saved) +
        (selected && selected !== saved ? ' เปลี่ยนเป็น ' + TJFormat.sellerShippingLabel(selected) : '');
}
shippingStatus.addEventListener('change', updateShippingHint);

// The store picks the shipping company. 'other' opens a field for a name that is not in the list.
let courierPicked = false;   // false: the list shows the company of the latest parcel, nothing is saved yet
const isSent = status => ['shipped', 'completed', 'delivered'].includes(status);
const courierName = () => (shippingCourier.value === 'other' ? shippingCourierOther.value : shippingCourier.value).trim();

function renderCourier(order) {
    const name = order.courier_name || (order.status === 'cancelled' ? '' : order.last_courier) || '';
    const listed = [...shippingCourier.options].some(option => option.value === name && name !== 'other');
    shippingCourier.value = listed ? name : 'other';
    shippingCourierOther.value = listed ? '' : name;
    courierPicked = Boolean(order.courier_name);
    updateCourierField();
}

function updateCourierField() {
    document.getElementById('ship-courier-other-field').hidden = shippingCourier.value !== 'other';
    document.getElementById('ship-courier-hint').textContent = shippingCourier.disabled ? '' : !courierPicked && courierName()
        ? 'เลือกเจ้าที่ร้านใช้ล่าสุดไว้ให้แล้ว เปลี่ยนได้' : 'เลือกเจ้าที่ร้านสะดวกไปส่ง ผู้ซื้อจะเห็นชื่อนี้';
}
shippingCourier.addEventListener('change', () => { courierPicked = true; updateCourierField(); });
shippingCourierOther.addEventListener('input', () => { courierPicked = true; });

function renderSavedOrderStatus(order) {
    const status = TJFormat.sellerShippingLabel(order.status);
    document.getElementById('order-shipping-state').textContent = status;
    updateShippingHint();
    document.getElementById('order-courier-state').textContent = order.courier_name || 'ยังไม่ระบุ';
    document.getElementById('order-tracking-state').textContent = order.tracking_number || 'ยังไม่ระบุ';
    document.getElementById('order-payment-state').textContent = TJFormat.sellerPaymentLabel(
        order.payment?.method || order.payment_method, order.payment?.status
    );
    const summary = document.getElementById('order-status-summary');
    summary.setAttribute('aria-label', 'คำสั่งซื้อ ' + order.id + ' ' +
        Array.from(summary.querySelectorAll('dt'), term => term.textContent + ' ' + term.nextElementSibling.textContent).join(', '));
}

// An order only moves forward: steps that are over are hidden, a finished order cannot be changed
// (the server refuses the same, order.next_statuses comes from it)
function renderStatusForm(order) {
    const next = order.next_statuses || [order.status];
    [...shippingStatus.options].forEach(option => {
        option.hidden = option.disabled = !next.includes(option.value);
    });
    shippingStatus.value = order.status;
    if (shippingStatus.selectedIndex < 0) shippingStatus.value = '';
    const closed = order.status === 'cancelled' || order.status === 'delivered';
    [shippingStatus, shippingCourier, shippingCourierOther, shippingTracking].forEach(control => { control.disabled = closed; });
    if (closed) saveButton.setAttribute('aria-disabled', 'true');
    saveButton.hidden = closed;
    document.getElementById('ship-status-note').textContent = order.status === 'cancelled' ? 'คำสั่งซื้อนี้ถูกยกเลิกแล้ว จึงแก้ไขไม่ได้ สินค้าถูกคืนเข้าสต็อกแล้ว'
        : order.status === 'delivered' ? 'ผู้ซื้อได้รับสินค้าแล้ว คำสั่งซื้อนี้เสร็จสมบูรณ์'
        : 'เปลี่ยนไปขั้นถัดไปได้เท่านั้น ย้อนกลับไม่ได้ และยกเลิกได้ก่อนส่งพัสดุ';
}

function renderOrderDetails(order) {
    const setText = (id, value) => { document.getElementById(id).textContent = value || '—'; };
    const money = value => TJFormat.money(value);
    document.getElementById('seller-order-title').textContent = 'รายละเอียดคำสั่งซื้อ #ORD-' + order.id;
    renderStatusForm(order);
    renderSavedOrderStatus(order);
    setText('order-recipient-name', order.shipping_name || order.buyer_name);
    setText('order-recipient-phone', order.shipping_phone);
    setText('order-recipient-address', order.shipping_address);
    const items = document.getElementById('order-items');
    items.replaceChildren();
    (order.items || []).forEach(item => {
        const row = document.createElement('li');
        row.className = 'order-item';
        const name = document.createElement('div');
        name.className = 'order-item-name';
        const product = document.createElement('div');
        product.className = 'order-item-product';
        if (item.product_image) {
            const image = document.createElement('img');
            image.className = 'order-item-thumbnail';
            image.alt = '';
            image.width = 48;
            image.height = 48;
            image.loading = 'lazy';
            image.onerror = () => image.remove();
            image.src = item.product_image;
            product.append(image);
        }
        product.append(name);
        const title = document.createElement('strong');
        const parts = String(item.product_name || 'สินค้า').match(/^(.*?)\s*\(([^)]+)\)\s*$/);
        title.textContent = parts ? parts[1] : item.product_name || 'สินค้า';
        name.append(title);
        if (parts) {
            const subtitle = document.createElement('span');
            subtitle.textContent = parts[2];
            name.append(subtitle);
        }
        const quantity = document.createElement('span');
        quantity.className = 'order-item-quantity';
        quantity.textContent = `${Number(item.quantity) || 0} ชิ้น × ${money(item.unit_price)}`;
        const amount = document.createElement('strong');
        amount.className = 'order-item-amount';
        amount.textContent = money(item.subtotal);
        row.tabIndex = 0;
        row.setAttribute('aria-label', `${item.product_name || 'สินค้า'} จำนวน ${Number(item.quantity) || 0} ชิ้น ราคาชิ้นละ ${TJFormat.number(item.unit_price)} บาท รวม ${TJFormat.number(item.subtotal)} บาท`);
        row.append(product, quantity, amount);
        items.append(row);
    });
    if (!items.children.length) {
        const empty = document.createElement('li');
        empty.tabIndex = 0;
        empty.textContent = 'ไม่มีรายการสินค้า';
        items.append(empty);
    }
    setText('order-subtotal', money(order.subtotal));
    setText('order-shipping-cost', money(order.shipping_cost));
    setText('order-tip', money(order.tip_amount));
    setText('order-grand-total', money(order.grand_total));
    const totals = document.querySelector('.order-totals');
    totals.setAttribute('aria-label', Array.from(totals.querySelectorAll('dt'), term =>
        term.textContent + ' ' + term.nextElementSibling.textContent.replace('฿', '') + ' บาท').join(', '));
    document.getElementById('order-notes-section').hidden = !order.notes;
    setText('order-notes', order.notes);
    document.getElementById('order-breadcrumb').textContent = 'รายละเอียด #ORD-' + order.id;
    document.title = 'รายละเอียดคำสั่งซื้อ #ORD-' + order.id + ' | ตลาดใจ';
    document.getElementById('ship-order-id').value = order.id;
    shippingTracking.value = order.tracking_number || '';
    renderCourier(order);
}

function validateShippingField(field) {
    let error = '';
    if (field === shippingStatus) {
        if (!field.value) error = 'กรุณาเลือกสถานะการจัดส่งก่อนบันทึก';
    } else if (field === shippingCourier) {
        if (!field.value && isSent(shippingStatus.value)) error = 'กรุณาเลือกบริษัทขนส่งก่อนบันทึกว่าส่งพัสดุแล้ว';
    } else if (field === shippingCourierOther && shippingCourier.value !== 'other') {
        error = '';   // hidden field
    } else if (field === shippingCourierOther && !field.value.trim() && isSent(shippingStatus.value)) {
        error = 'กรุณาพิมพ์ชื่อบริษัทขนส่ง';
    } else if (Array.from(field.value.trim()).length > 100) {
        error = field === shippingTracking
            ? 'กรุณาตรวจสอบหมายเลขพัสดุให้ยาวไม่เกิน 100 ตัวอักษร'
            : 'กรุณาย่อชื่อบริษัทขนส่งให้เหลือไม่เกิน 100 ตัวอักษร';
    }
    document.getElementById(field.id + '-error').textContent = error;
    if (error) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
    return !error;
}

const shippingFields = [shippingStatus, shippingCourier, shippingCourierOther, shippingTracking];
let shippingEdited = false;
shippingFields.forEach(field => field.addEventListener('input', () => {
    shippingEdited = true;
    if (field.hasAttribute('aria-invalid')) validateShippingField(field);
    if (!saveButton.hasAttribute('aria-disabled')) {
        saveStatus.textContent = '';
        saveError.textContent = '';
    }
}));

function confirmShippingChange(order, status) {
    if (status === order.status) return true;
    const delivered = value => ['delivered', 'completed'].includes(value);
    const cancelled = status === 'cancelled' || order.status === 'cancelled';
    const cod = (order.payment?.method || order.payment_method) === 'cod';
    if (!cancelled && !(cod && delivered(status) !== delivered(order.status))) return true;
    const payment = status === 'cancelled' ? 'ยกเลิก' : cod && !delivered(status) ? 'รอชำระเงิน' : 'ชำระแล้ว';
    const paymentNotice = order.payment
        ? `ระบบจะบันทึกสถานะการชำระเงินเป็น “${payment}”`
        : 'คำสั่งซื้อนี้ยังไม่มีข้อมูลยืนยันการชำระเงิน';
    return window.confirm(
        `ยืนยันเปลี่ยนสถานะคำสั่งซื้อ #ORD-${order.id} จาก “${TJFormat.sellerShippingLabel(order.status)}” เป็น “${TJFormat.sellerShippingLabel(status)}” และแจ้งผู้ซื้อหรือไม่?\n${paymentNotice}`
    );
}

async function handleSaveShipping(event) {
    event.preventDefault();
    if (!managedOrder || saveButton.hasAttribute('aria-disabled')) return;
    saveError.textContent = '';
    saveStatus.textContent = '';
    const invalid = shippingFields.filter(field => !validateShippingField(field));
    if (invalid.length) {
        invalid[0].focus();
        saveError.textContent = `กรุณาแก้ไขข้อมูล ${invalid.length} ช่องก่อนบันทึก ` +
            document.getElementById(invalid[0].id + '-error').textContent;
        return;
    }
    const payload = {
        status: shippingStatus.value,
        tracking_number: shippingTracking.value.trim()
    };
    // Before the parcel is sent, a company that the store did not pick itself is not saved
    if (courierPicked || isSent(payload.status)) payload.courier_name = courierName();
    if (!confirmShippingChange(managedOrder, payload.status)) {
        saveStatus.textContent = 'ยังไม่ได้บันทึกการเปลี่ยนแปลง';
        shippingStatus.focus();
        return;
    }
    // Keep keyboard focus on the button while preventing duplicate submissions.
    saveButton.setAttribute('aria-disabled', 'true');
    shippingEdited = false;
    saveStatus.textContent = 'กำลังบันทึก...';
    try {
        const result = await API.put('/orders/' + encodeURIComponent(managedOrder.id) + '/status', payload);
        if (!result.success || !result.data) throw new Error(result.message || 'ไม่พบข้อมูลยืนยันจากระบบ');
        managedOrder = { ...managedOrder, ...result.data };
        renderSavedOrderStatus(managedOrder);
        if (!shippingEdited) renderCourier(managedOrder);
        saveStatus.textContent = `บันทึกคำสั่งซื้อ #ORD-${managedOrder.id} แล้ว สถานะการจัดส่ง · ${TJFormat.sellerShippingLabel(managedOrder.status)} การชำระเงิน · ${document.getElementById('order-payment-state').textContent}` +
            (shippingEdited ? ' ข้อมูลที่แก้ไขระหว่างรอบันทึกยังไม่ได้ส่ง กรุณาตรวจสอบและบันทึกอีกครั้ง' : '');
    } catch (error) {
        saveStatus.textContent = '';
        saveError.textContent = 'บันทึกไม่สำเร็จ: ' + error.message + ' ข้อมูลยังอยู่ในแบบฟอร์ม กรุณาลองบันทึกอีกครั้ง';
    } finally {
        saveButton.removeAttribute('aria-disabled');
        if (!saveError.textContent) renderStatusForm(managedOrder);   // after an error the choices of the seller stay
        if (document.activeElement === saveButton) {
            (saveError.textContent ? saveError : saveStatus).scrollIntoView({ block: 'nearest' });
        }
    }
}
initSellerOrder();
