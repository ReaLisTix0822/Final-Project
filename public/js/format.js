// ==============================================================================
// SHARED FORMATTING (one format for the whole site)
// TJFormat.money(20000)        -> "฿20,000"      (no decimals for whole numbers)
// TJFormat.money(1351.25)      -> "฿1,351.25"
// TJFormat.number(20000)       -> "20,000"
// TJFormat.goalPercent(9000, 18000) -> 50     (support_goal_current / support_goal_target, 0-100)
// TJFormat.supportText(500, 3)  -> "สนับสนุนแล้ว ฿500 · 3 คน"   (people are left out when there are none)
// TJFormat.artisanLabel('visual') -> "ช่างฝีมือผู้บกพร่องทางการมองเห็น"
// ==============================================================================
const TJFormat = {
    number(value) {
        const n = Number(value);
        return (Number.isFinite(n) ? n : 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    },
    money(value) {
        return `฿${TJFormat.number(value)}`;
    },
    // Funding progress of a store goal. Same function on every page so the numbers always match.
    goalPercent(current, target) {
        const c = Number(current) || 0;
        const t = Number(target) || 0;
        if (t <= 0) return 0;
        return Math.max(0, Math.min(100, Math.round((c / t) * 100)));
    },
    // What a store goal has received so far: real money and the number of different supporters, no percentage
    supportText(amount, people) {
        const count = Number(people) || 0;
        return `สนับสนุนแล้ว ${TJFormat.money(amount)}${count > 0 ? ` · ${TJFormat.number(count)}\u00a0คน` : ''}`;
    },
    // Progress bar of a store goal. The fill is the exact share of the goal (2.5% stays 2.5%), and screen
    // readers hear the amounts instead of a bare percentage.
    goalMeter({ current, target, people, title }) {
        const goal = Number(target) || 0;
        const share = goal > 0 ? Math.max(0, Math.min(100, (Number(current) || 0) / goal * 100)) : 0;
        const exact = Number(share.toFixed(2));
        return `<div class="goal-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${exact}"
            aria-valuetext="${TJFormat.supportText(current, people)} จากเป้าหมาย ${TJFormat.money(goal)}" aria-label="ความคืบหน้าเป้าหมาย ${TJFormat.esc(title)}"><div class="goal-progress-fill" style="width:${exact}%;"></div></div>`;
    },
    // One wording for the artisan group on every page, person first.
    // Empty when the owner has not consented to show it (PDPA), then no label is drawn.
    artisanLabel(type) {
        return {
            visual: 'ช่างฝีมือผู้บกพร่องทางการมองเห็น',
            hearing: 'ช่างฝีมือผู้บกพร่องทางการได้ยิน',
            physical: 'ช่างฝีมือผู้บกพร่องทางร่างกาย',
            intellectual: 'ช่างฝีมือผู้บกพร่องทางสติปัญญาและการเรียนรู้',
            organization: 'องค์กรสำหรับผู้ที่มีความพิการ'
        }[type] || '';
    },
    // Text for HTML content and attributes (names may contain quotes)
    esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    },
    // Average score with one decimal: 5 -> "5.0". Below a perfect 5 it never rounds up to 5 (4.96 -> "4.9").
    // Always show the number of reviews next to it.
    rating(value) {
        const score = Number(value) || 0;
        return (score >= 5 ? 5 : Math.min(Math.round(score * 10) / 10, 4.9)).toFixed(1);
    },
    // Status badges never rely on color alone (WCAG 1.4.1): an icon goes before the text.
    // kind: 'success' | 'error' | 'warning' | 'info'
    statusIcon(kind) {
        const icon = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' }[kind] || 'ℹ';
        return `<span class="status-icon" aria-hidden="true">${icon}</span> `;
    },
    orderStatusKind(status) {
        if (['completed', 'delivered'].includes(status)) return 'success';
        if (status === 'cancelled') return 'error';
        if (['pending', 'pending_payment', 'processing', 'preparing'].includes(status)) return 'warning';
        return 'info';
    },
    sellerShippingLabel(status) {
        switch (status) {
            case 'pending': return 'รอดำเนินการ';
            case 'paid': return 'รอเตรียมสินค้า';
            case 'processing': return 'กำลังดำเนินการ';
            case 'preparing': return 'กำลังเตรียมสินค้า';
            case 'shipped': return 'กำลังขนส่ง';
            case 'delivered': return 'ผู้ซื้อได้รับสินค้าแล้ว';
            case 'completed': return 'จัดส่งสำเร็จ';
            case 'cancelled': return 'ยกเลิกแล้ว';
            default: return 'ไม่ทราบสถานะการจัดส่ง';
        }
    },
    sellerPaymentLabel(method, status) {
        const methodLabel = { cod: 'เก็บเงินปลายทาง', promptpay: 'พร้อมเพย์', credit_card: 'บัตรเครดิต' };
        const statusLabel = { paid: 'ชำระแล้ว', pending: 'รอชำระเงิน', cancelled: 'ยกเลิกแล้ว', refunded: 'คืนเงินแล้ว', failed: 'ชำระไม่สำเร็จ' };
        const payment = Object.hasOwn(statusLabel, status) ? statusLabel[status] : 'ยังไม่มีข้อมูลยืนยันการชำระเงิน';
        return Object.hasOwn(methodLabel, method) ? methodLabel[method] + ' · ' + payment : payment;
    }
};
window.TJFormat = TJFormat;
