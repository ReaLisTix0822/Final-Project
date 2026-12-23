// ==============================================================================
// ADMIN 3D MODEL REQUESTS (/admin-3d-models.html)
// Sellers ask for a 3D model of a product; an admin generates it with Tripo AI (spends credits),
// checks the result by turning it around, then publishes it to the product page or rejects it.
// ==============================================================================

const M3A_FILTERS = {
    todo: ['pending', 'generating', 'ready', 'failed'],
    done: ['published', 'rejected', 'cancelled'],
    all: null
};
const M3A_VIEW_TEXT = { front: 'ด้านหน้า', left: 'ด้านซ้าย', back: 'ด้านหลัง', right: 'ด้านขวา' };
const m3a = { items: [], filter: 'todo', configured: true, busy: new Set(), watchers: new Map(), rejectId: null, rejectOpener: null };

function m3aDate(value) {
    const raw = String(value || '');
    const date = new Date(/[TZ]/.test(raw) ? raw : raw.replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function m3aEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function m3aButton(text, className, onClick) {
    const btn = m3aEl('button', `btn btn-sm ${className}`, text);
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    return btn;
}

async function loadM3aBalance() {
    const credits = document.getElementById('m3a-credits');
    try {
        const res = await API.get('/model3d/admin/balance');
        m3a.configured = !!res.data.configured;
        credits.textContent = res.data.credits === null || res.data.credits === undefined ? '—' : Number(res.data.credits).toLocaleString('th-TH');
    } catch (err) {
        credits.textContent = '—';
    }
    document.getElementById('m3a-config-note').hidden = m3a.configured;
}

async function loadM3aRequests() {
    const status = document.getElementById('m3a-status-text');
    status.textContent = 'กำลังโหลดคำขอ...';
    try {
        const res = await API.get('/model3d/admin/requests');
        m3a.items = res.data || [];
        renderM3a();
    } catch (err) {
        status.textContent = err.message || 'โหลดคำขอไม่สำเร็จ กรุณากดรีเฟรชข้อมูล';
    }
}

function renderM3aCounts() {
    for (const key of ['pending', 'generating', 'ready']) {
        document.getElementById(`m3a-count-${key}`).textContent = m3a.items.filter(r => r.status === key).length.toLocaleString('th-TH');
    }
}

function renderM3a() {
    renderM3aCounts();
    for (const watcher of m3a.watchers.values()) watcher.stop();
    m3a.watchers.clear();
    const wanted = M3A_FILTERS[m3a.filter];
    const rows = wanted ? m3a.items.filter(r => wanted.includes(r.status)) : m3a.items;
    const list = document.getElementById('m3a-list');
    list.replaceChildren(...rows.map(m3aCard));
    const label = { todo: 'ต้องจัดการ', done: 'จบแล้ว', all: 'ทั้งหมด' }[m3a.filter];
    document.getElementById('m3a-status-text').textContent = rows.length
        ? `แสดง ${rows.length.toLocaleString('th-TH')} คำขอ (${label})`
        : (m3a.filter === 'todo' ? 'ไม่มีคำขอที่ต้องจัดการ' : 'ไม่มีคำขอในหมวดนี้');
}

function m3aCard(r) {
    const item = m3aEl('li', 'm3a-item');
    item.dataset.id = r.id;
    const name = r.product_name || `สินค้า #${r.product_id}`;

    const thumb = m3aEl('a', 'm3a-thumb');
    thumb.href = `/product-detail.html?id=${Number(r.product_id)}`;
    thumb.target = '_blank';
    thumb.rel = 'noopener';
    thumb.tabIndex = -1;
    thumb.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.src = r.image_urls[0] || '/images/placeholders/product-pending.svg';
    img.alt = '';
    img.loading = 'lazy';
    thumb.append(img);

    const body = m3aEl('div', 'm3a-body');
    const head = m3aEl('div', 'm3a-head');
    const title = m3aEl('h3', 'm3a-title');
    const link = m3aEl('a', 'm3a-product-name', name);
    link.href = thumb.href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', `${name} (เปิดหน้าสินค้าในแท็บใหม่)`);
    title.append(link);
    head.append(title, m3aEl('p', 'm3a-meta', `${r.store_name || 'ร้านค้า'} · ขอโดย ${r.requester_name || 'ผู้ขาย'} · ${m3aDate(r.created_at)}`));
    body.append(head);

    const views = r.view_labels.map(v => M3A_VIEW_TEXT[v] || v).join(', ');
    body.append(m3aEl('p', 'm3a-meta', `รูปที่ใช้ ${r.image_urls.length} รูป: ${views}`));
    if (r.seller_note) body.append(m3aEl('p', 'm3a-note-text', `ข้อความจากผู้ขาย: ${r.seller_note}`));

    const status = m3aEl('div', 'm3a-status');
    window.Model3dStatus.renderStatus(status, r);
    body.append(status);
    // The full cause of a failure (the seller only sees a plain message)
    if (r.admin_note) body.append(m3aEl('p', 'm3a-note-text', `หมายเหตุสำหรับผู้ดูแล: ${r.admin_note}`));

    if (r.status === 'ready' && r.model_url) {
        const viewer = document.createElement('model-viewer');
        viewer.className = 'm3a-viewer';
        viewer.setAttribute('src', r.model_url);
        viewer.setAttribute('alt', `โมเดล 3 มิติของ ${name} รอตรวจ`);
        viewer.setAttribute('camera-controls', '');
        viewer.setAttribute('poster', r.image_urls[0] || '');
        body.append(viewer, m3aEl('p', 'm3a-meta', 'ลากเพื่อหมุนดูรอบชิ้นงาน หรือใช้ปุ่มลูกศรเมื่อเลือกโมเดลอยู่'));
    }

    const actions = m3aEl('div', 'm3a-actions');
    const busy = m3a.busy.has(r.id);
    if (r.status === 'pending' || r.status === 'failed' || r.status === 'ready') {
        const text = r.status === 'pending' ? 'สร้างด้วย Tripo' : (r.status === 'failed' ? 'ลองสร้างอีกครั้ง' : 'สร้างใหม่');
        const gen = m3aButton(text, r.status === 'ready' ? 'btn-outline-dark' : 'btn-primary', e => generateM3a(r, e.currentTarget));
        gen.setAttribute('aria-label', `${text}: ${name}`);
        if (!m3a.configured) {
            gen.setAttribute('aria-disabled', 'true');
            gen.setAttribute('aria-describedby', 'm3a-config-note');
        }
        if (r.status === 'ready') {
            const pub = m3aButton('เผยแพร่ไปหน้าสินค้า', 'btn-primary', e => publishM3a(r, e.currentTarget));
            pub.setAttribute('aria-label', `เผยแพร่โมเดล 3 มิติของ ${name} ไปหน้าสินค้า`);
            actions.append(pub);
        }
        actions.append(gen);
        const rej = m3aButton('ไม่อนุมัติ', 'admin-delete-user', e => openM3aReject(r, e.currentTarget));
        rej.setAttribute('aria-label', `ไม่อนุมัติคำขอของ ${name}`);
        actions.append(rej);
    }
    if (busy) actions.querySelectorAll('button').forEach(b => b.setAttribute('aria-disabled', 'true'));
    if (actions.childElementCount) body.append(actions);

    item.append(thumb, body);
    if (r.status === 'generating') {
        m3a.watchers.set(r.id, window.Model3dStatus.watch(status, () => fetchM3aOne(r.id), next => {
            if (next && next.status === 'generating') window.Model3dStatus.renderStatus(status, next);
            // A regenerate that fell back to 'ready' says why (otherwise a screen reader hears only "รอตรวจ")
            else loadM3aRequests().then(() => announceM3a(`${name}: ${window.Model3dStatus.statusText(next)}${next && next.admin_note ? ` (${next.admin_note})` : ''}`));
        }));
    }
    return item;
}

// Several generating cards share one request every few seconds
let m3aShared = null;
function fetchM3aOne(id) {
    if (!m3aShared || Date.now() - m3aShared.at > 2000) {
        m3aShared = { at: Date.now(), promise: API.get('/model3d/admin/requests?status=generating,ready,failed').then(res => res.data || []) };
    }
    return m3aShared.promise.then(rows => rows.find(r => r.id === id) || null);
}

function announceM3a(text) {
    const live = document.getElementById('m3a-live');
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 50);
}

function focusM3aCard(id) {
    const card = document.querySelector(`.m3a-item[data-id="${id}"]`);
    const target = card && (card.querySelector('.m3a-actions button') || card.querySelector('.m3a-product-name'));
    if (target) target.focus();
    else document.getElementById('m3a-status-text').focus();   // the card left this list: tabindex=-1 keeps focus on the page
}

async function runM3a(r, work, doneText) {
    if (m3a.busy.has(r.id)) return;
    m3a.busy.add(r.id);
    try {
        const res = await work();
        announceM3a(res.message || doneText);
    } catch (err) {
        announceM3a(err.message || 'ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
        m3a.busy.delete(r.id);
        await Promise.all([loadM3aRequests(), loadM3aBalance()]);
        focusM3aCard(r.id);
    }
}

function generateM3a(r, btn) {
    if (btn.getAttribute('aria-disabled') === 'true') {
        if (!m3a.configured) announceM3a('ยังไม่ได้ตั้งค่า TRIPO_API_KEY จึงยังสร้างโมเดลไม่ได้');
        return;
    }
    const name = r.product_name || `สินค้า #${r.product_id}`;
    if (!confirm(`สร้างโมเดล 3 มิติของ "${name}" ด้วย Tripo AI ใช่ไหม\nใช้เครดิตประมาณ 40 เครดิต (ถ้าสร้างไม่สำเร็จจะไม่เสียเครดิต)`)) return;
    runM3a(r, () => API.post(`/model3d/admin/requests/${r.id}/generate`, {}), 'ส่งงานให้ Tripo แล้ว');
}

function publishM3a(r, btn) {
    if (btn.getAttribute('aria-disabled') === 'true') return;
    const name = r.product_name || `สินค้า #${r.product_id}`;
    if (!confirm(`เผยแพร่โมเดล 3 มิติของ "${name}" ไปหน้าสินค้าใช่ไหม ผู้ซื้อจะเห็นโมเดลนี้ทันที`)) return;
    runM3a(r, () => API.put(`/model3d/admin/requests/${r.id}/publish`, {}), 'เผยแพร่แล้ว');
}

function openM3aReject(r, btn) {
    if (btn.getAttribute('aria-disabled') === 'true') return;
    m3a.rejectId = r.id;
    m3a.rejectOpener = r.id;
    document.getElementById('m3a-reject-product').textContent = `${r.product_name || 'สินค้า'} · ${r.store_name || ''}`;
    const reason = document.getElementById('m3a-reject-reason');
    reason.value = '';
    reason.removeAttribute('aria-invalid');
    document.getElementById('m3a-reject-count').textContent = '0 / 300';
    document.getElementById('m3a-reject-error').textContent = '';
    document.getElementById('m3a-reject-dialog').showModal();
    reason.focus();
}

function initM3aReject() {
    const dialog = document.getElementById('m3a-reject-dialog');
    const reason = document.getElementById('m3a-reject-reason');
    const count = () => { document.getElementById('m3a-reject-count').textContent = `${reason.value.length} / 300`; };
    reason.addEventListener('input', () => { count(); if (reason.value.trim()) reason.removeAttribute('aria-invalid'); });
    dialog.querySelectorAll('[data-reject-reason]').forEach(btn => btn.addEventListener('click', () => {
        reason.value = btn.dataset.rejectReason.slice(0, 300);
        reason.removeAttribute('aria-invalid');
        document.getElementById('m3a-reject-error').textContent = '';
        count();
        reason.focus();
    }));
    document.getElementById('m3a-reject-cancel').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        const id = m3a.rejectOpener;
        m3a.rejectOpener = null;
        if (id && m3a.rejectId) {
            const card = document.querySelector(`.m3a-item[data-id="${id}"] .admin-delete-user`);
            if (card) card.focus();
        }
        m3a.rejectId = null;
    });
    document.getElementById('m3a-reject-form').addEventListener('submit', event => {
        event.preventDefault();
        const text = reason.value.trim();
        const error = document.getElementById('m3a-reject-error');
        if (!text) {
            error.textContent = 'กรุณาระบุเหตุผลที่ไม่อนุมัติ เพื่อให้ผู้ขายรู้ว่าต้องแก้อะไร';
            reason.setAttribute('aria-invalid', 'true');
            reason.focus();
            return;
        }
        const r = m3a.items.find(x => x.id === m3a.rejectId);
        m3a.rejectId = null;
        m3a.rejectOpener = null;
        dialog.close();
        if (r) runM3a(r, () => API.put(`/model3d/admin/requests/${r.id}/reject`, { reason: text }), 'ปฏิเสธคำขอแล้ว');
    });
}

document.addEventListener('DOMContentLoaded', () => {
    if (!(window.Auth && Auth.isLoggedIn() && Auth.getUser()?.role === 'admin')) return; // admin.js handles the redirect
    document.querySelectorAll('.m3a-filter-btn').forEach(btn => btn.addEventListener('click', () => {
        m3a.filter = btn.dataset.filter;
        document.querySelectorAll('.m3a-filter-btn').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        renderM3a();
    }));
    document.getElementById('m3a-refresh').addEventListener('click', () => Promise.all([loadM3aRequests(), loadM3aBalance()]));
    initM3aReject();
    loadM3aBalance().then(loadM3aRequests);
});
