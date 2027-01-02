const confirmationField = id => document.getElementById(`confirmation-${id}`);
const confirmationMoney = value => new Intl.NumberFormat('th-TH', {style:'currency', currency:'THB'}).format(Number(value) || 0);
let confirmationSpeech = '';
async function loadConfirmation() {
    if (!Auth.isLoggedIn()) {
        window.location.replace(`/login.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
    }
    confirmationField('status').textContent = 'กำลังตรวจสอบข้อมูลคำสั่งซื้อ…';
    confirmationField('result').hidden = true;
    confirmationField('error').hidden = true;
    try {
        // ?id=10 or ?id=10,11 (a cart with two stores makes two orders)
        const ids = [...new Set((new URLSearchParams(window.location.search).get('id') || '').split(','))];
        if (ids.length > 50 || !ids.every(id => /^\d+$/.test(id))) throw new Error('ไม่พบหมายเลขคำสั่งซื้อ กรุณาเลือกจากหน้าคำสั่งซื้อของฉัน');
        const orders = (await Promise.all(ids.map(id => API.get(`/orders/${id}`)))).map(response => {
            if (!response.success || !response.data) throw new Error('ไม่พบข้อมูลคำสั่งซื้อ');
            return response.data;
        });
        const open = orders.filter(order => order.status !== 'cancelled');
        const order = open[0] || orders[0];
        const cod = order.payment_method === 'cod';
        const paid = !cod && ['paid','preparing','processing','shipped','delivered','completed'].includes(order.status);
        const cancelled = !open.length;
        const title = cancelled ? 'คำสั่งซื้อนี้ถูกยกเลิกแล้ว' : paid ? 'ชำระเงินสำเร็จแล้ว' : cod ? 'สั่งซื้อสำเร็จแล้ว' : 'รอยืนยันการชำระเงิน';
        const message = cancelled ? 'ดูรายละเอียดเพิ่มเติมได้ในหน้าคำสั่งซื้อของฉัน' : paid ? 'นี่คือการชำระเงินจำลอง ไม่มีการตัดเงินจริง สามารถติดตามสถานะคำสั่งซื้อได้ด้านล่าง' : cod ? 'นี่คือการสั่งซื้อจำลอง ไม่มีการจัดส่งพัสดุหรือเก็บเงินจริง สามารถติดตามสถานะคำสั่งซื้อได้ด้านล่าง' : 'ระบบยังไม่ยืนยันว่าชำระเงินสำเร็จ กรุณาตรวจสอบสถานะในหน้าคำสั่งซื้อ';
        confirmationField('title').textContent = title;
        document.title = `${title} | ตลาดใจ`;
        confirmationField('message').textContent = message;
        document.querySelector('.confirmation-icon').hidden = cancelled || (!paid && !cod);
        confirmationField('id').textContent = orders.map(o => `#${o.id}`).join(', ');
        const counted = cancelled ? orders : open;
        const sum = field => counted.reduce((total, o) => total + (Number(o[field]) || 0), 0);
        for (const [field,column] of Object.entries({subtotal:'subtotal', shipping:'shipping_cost', tip:'tip_amount', total:'grand_total'})) confirmationField(field).textContent = confirmationMoney(sum(column));
        for (const [field,value] of Object.entries({name:order.shipping_name,phone:order.shipping_phone,address:order.shipping_address,carrier:order.courier_name || 'รอร้านค้าเลือกขนส่ง'})) confirmationField(field).textContent = value || '—';
        const method = {promptpay:'พร้อมเพย์ (PromptPay)',credit_card:'บัตรเครดิต / บัตรเดบิต',cod:'เก็บเงินปลายทาง'}[order.payment_method] || 'ไม่ระบุ';
        confirmationField('method').textContent = method;
        confirmationField('next').textContent = cancelled ? 'ตรวจสอบรายการอื่นได้จากหน้าคำสั่งซื้อของฉัน'
            : `${orders.length > 1 ? 'แต่ละร้านจัดส่งพัสดุของตัวเอง ' : ''}ติดตามการเตรียมสินค้า การจัดส่ง และหมายเลขพัสดุได้ที่ “ติดตามคำสั่งซื้อ”`;
        confirmationField('track').href = `/profile.html?tab=${cancelled ? 'history' : 'tracking'}&id=${encodeURIComponent(order.id)}`;
        const list = confirmationField('items'); list.replaceChildren();
        orders.forEach(o => {
            const heading = document.createElement('h3');
            heading.className = 'confirmation-store';
            heading.textContent = `${orders.length > 1 ? `คำสั่งซื้อ #${o.id} · ` : ''}${o.store_name}${o.status === 'cancelled' && !cancelled ? ' (ยกเลิกแล้ว)' : ''}`;
            list.append(heading);
            (o.items || []).forEach(item => {
                const row = document.createElement('div'); row.className = 'confirmation-item';
                const name = document.createElement('strong'); name.textContent = item.product_name;
                const detail = document.createElement('span'); detail.textContent = `${item.quantity} ชิ้น × ${confirmationMoney(item.unit_price)}`;
                const amount = document.createElement('span'); amount.textContent = confirmationMoney(item.subtotal);
                row.append(name, detail, amount); list.append(row);
            });
            if (orders.length > 1) {
                const total = document.createElement('p'); total.className = 'confirmation-store-total';
                total.textContent = `รวมร้านนี้ ${confirmationMoney(o.grand_total)} (ค่าจัดส่ง ${confirmationMoney(o.shipping_cost)}${Number(o.tip_amount) > 0 ? `, เงินสมทบ ${confirmationMoney(o.tip_amount)}` : ''})`;
                list.append(total);
            }
        });
        const perOrder = orders.length > 1 ? orders.map(o => `คำสั่งซื้อ ${o.id} ${o.store_name} ${confirmationMoney(o.grand_total)}`).join(' ') : `หมายเลขคำสั่งซื้อ ${order.id}`;
        confirmationSpeech = `${title} ${perOrder} ยอดรวม ${confirmationMoney(sum('grand_total'))} ${method} ${message} จัดส่งถึง ${order.shipping_name} ${order.shipping_address}`;
        confirmationField('result').hidden = false;
        confirmationField('status').textContent = '';
        confirmationField('title').focus();
    } catch (error) {
        confirmationField('status').textContent = '';
        confirmationField('error').hidden = false;
        confirmationField('error-message').textContent = error.message || 'โหลดข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง';
    }
}
confirmationField('retry').addEventListener('click', loadConfirmation);
confirmationField('read').addEventListener('click', () => window.A11y?.speak(confirmationSpeech));
document.addEventListener('DOMContentLoaded', loadConfirmation);
