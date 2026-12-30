// ==============================================================================
// ADMIN CONTENT (/admin-content.html) — FAQs for /help.html (table faqs) and the home page notice (site_announcements)
// ==============================================================================
const acnEsc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
let acnFaqs = [];
let acnEditing = null;   // faq_id being edited, null = new

function acnFlag(id, message) {
    const field = document.getElementById(id);
    document.getElementById(`${id}-error`).textContent = message;
    if (message) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid');
    return !message;
}

function renderFaqs() {
    const box = document.getElementById('faq-table');
    const published = acnFaqs.filter(f => f.is_published).length;
    document.getElementById('faq-status').textContent = acnFaqs.length
        ? `ทั้งหมด ${acnFaqs.length.toLocaleString('th-TH')} คำถาม เผยแพร่ ${published.toLocaleString('th-TH')} คำถาม`
        : 'ยังไม่มีคำถาม เพิ่มคำถามแรกจากฟอร์มด้านบน';
    document.getElementById('faq-category-list').innerHTML = [...new Set(acnFaqs.map(f => f.category))].map(c => `<option value="${acnEsc(c)}"></option>`).join('');
    if (!acnFaqs.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="admin-users-scroll" role="region" aria-label="ตารางคำถามที่พบบ่อย เลื่อนแนวนอนเพื่อดูข้อมูลเพิ่มเติม" tabindex="0"><table class="admin-users-table acn-table">
        <caption class="sr-only">คำถามที่พบบ่อย เรียงตามหมวดและลำดับ</caption>
        <thead><tr><th scope="col">คำถาม</th><th scope="col">สถานะ</th><th scope="col">จัดการ</th><th scope="col">หมวด</th><th scope="col">ลำดับ</th></tr></thead>
        <tbody>${acnFaqs.map(f => `<tr>
            <td class="acn-q">${acnEsc(f.question)}</td>
            <td><span class="acn-badge${f.is_published ? '' : ' is-draft'}">${f.is_published ? 'เผยแพร่' : 'ฉบับร่าง'}</span></td>
            <td><div class="acn-row-actions">
                <button type="button" class="btn btn-sm btn-outline-dark" data-faq-edit="${Number(f.faq_id)}" aria-label="แก้ไข คำถาม ${acnEsc(f.question)}">แก้ไข</button>
                <button type="button" class="btn btn-sm btn-outline-dark" data-faq-delete="${Number(f.faq_id)}" aria-label="ลบ คำถาม ${acnEsc(f.question)}">ลบ</button>
            </div></td>
            <td>${acnEsc(f.category)}</td>
            <td>${Number(f.sort_order)}</td></tr>`).join('')}</tbody></table></div>`;
}

async function loadFaqs() {
    try {
        acnFaqs = (await API.get('/content/faqs?all=1')).data || [];
        renderFaqs();
    } catch (err) {
        document.getElementById('faq-status').textContent = `โหลดคำถามไม่สำเร็จ: ${err.message}`;
    }
}

function setFaqForm(faq) {
    acnEditing = faq ? Number(faq.faq_id) : null;
    document.getElementById('faq-category').value = faq?.category || '';
    document.getElementById('faq-order').value = faq ? Number(faq.sort_order) : 0;
    document.getElementById('faq-question').value = faq?.question || '';
    document.getElementById('faq-answer').value = faq?.answer || '';
    document.getElementById('faq-published').checked = faq ? Boolean(faq.is_published) : true;
    document.getElementById('faq-form-title').textContent = faq ? 'แก้ไขคำถามที่พบบ่อย' : 'เพิ่มคำถามที่พบบ่อย';
    document.getElementById('faq-submit').textContent = faq ? 'บันทึกการแก้ไข' : 'เพิ่มคำถาม';
    document.getElementById('faq-cancel').hidden = !faq;
    ['faq-category', 'faq-question', 'faq-answer'].forEach(id => acnFlag(id, ''));
}

async function saveFaq(event) {
    event.preventDefault();
    const val = id => document.getElementById(id).value.trim();
    const okCat = acnFlag('faq-category', val('faq-category') ? '' : 'กรุณาใส่หมวด เช่น การสั่งซื้อ');
    const okQ = acnFlag('faq-question', val('faq-question').length >= 5 ? '' : 'คำถามต้องมีอย่างน้อย 5 ตัวอักษร');
    const okA = acnFlag('faq-answer', val('faq-answer').length >= 5 ? '' : 'คำตอบต้องมีอย่างน้อย 5 ตัวอักษร');
    if (!(okCat && okQ && okA)) {
        document.querySelector('#faq-form [aria-invalid="true"]').focus();
        return;
    }
    const body = { category: val('faq-category'), question: val('faq-question'), answer: val('faq-answer'), sort_order: Number(val('faq-order')) || 0, is_published: document.getElementById('faq-published').checked };
    const button = document.getElementById('faq-submit');
    button.disabled = true;
    try {
        const res = acnEditing ? await API.put(`/content/faqs/${acnEditing}`, body) : await API.post('/content/faqs', body);
        if (window.showToast) window.showToast(res.message, 'success');
        setFaqForm(null);
        await loadFaqs();
        document.getElementById('faq-status').textContent = `${res.message} ${document.getElementById('faq-status').textContent}`;
        document.getElementById('faq-category').focus();
    } catch (err) {
        acnFlag('faq-question', err.message);
        document.getElementById('faq-question').focus();
    } finally {
        button.disabled = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    if (!(window.Auth && Auth.isLoggedIn() && Auth.getUser()?.role === 'admin')) return;   // admin.js handles the redirect
    document.getElementById('faq-form').addEventListener('submit', saveFaq);
    document.getElementById('faq-cancel').addEventListener('click', () => { setFaqForm(null); document.getElementById('faq-form-title').focus(); });
    document.getElementById('faq-table').addEventListener('click', async e => {
        const edit = e.target.closest('[data-faq-edit]');
        const del = e.target.closest('[data-faq-delete]');
        if (edit) {
            setFaqForm(acnFaqs.find(f => Number(f.faq_id) === Number(edit.dataset.faqEdit)));
            document.getElementById('faq-form-title').focus();
        } else if (del) {
            const faq = acnFaqs.find(f => Number(f.faq_id) === Number(del.dataset.faqDelete));
            if (!faq || !confirm(`ลบคำถาม "${faq.question}" ใช่ไหม`)) return;
            try {
                const res = await API.delete(`/content/faqs/${faq.faq_id}`);
                if (acnEditing === Number(faq.faq_id)) setFaqForm(null);
                await loadFaqs();
                document.getElementById('faq-status').textContent = `${res.message} ${document.getElementById('faq-status').textContent}`;
                document.getElementById('faq-list-title').setAttribute('tabindex', '-1');
                document.getElementById('faq-list-title').focus();
            } catch (err) {
                document.getElementById('faq-status').textContent = `ลบไม่สำเร็จ: ${err.message}`;
            }
        }
    });
    loadFaqs();
    initAnnouncements();
});

// ---------- Home page notice (site_announcements) ----------
let annItems = [];
let annToday = '';
let annEditing = null;
const annDate = d => d ? new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function annState(a) {
    if (!a.is_active) return ['ปิดอยู่', ' is-draft'];
    if (a.starts_on > annToday) return ['รอเริ่ม', ' is-draft'];
    if (a.ends_on && a.ends_on < annToday) return ['หมดเวลา', ' is-draft'];
    return ['อยู่ในช่วงแสดง', ''];
}

function renderAnnouncements() {
    const box = document.getElementById('ann-table');
    const live = annItems.find(a => annState(a)[1] === '');
    document.getElementById('ann-status').textContent = annItems.length
        ? (live ? `หน้าแรกกำลังแสดง: "${live.message}"` : 'ตอนนี้หน้าแรกไม่มีประกาศแสดง')
        : 'ยังไม่มีประกาศ';
    if (!annItems.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="admin-users-scroll" role="region" aria-label="ตารางประกาศ เลื่อนแนวนอนเพื่อดูข้อมูลเพิ่มเติม" tabindex="0"><table class="admin-users-table acn-table">
        <caption class="sr-only">ประกาศหน้าแรก ล่าสุดอยู่บนสุด</caption>
        <thead><tr><th scope="col">ข้อความ</th><th scope="col">สถานะ</th><th scope="col">จัดการ</th><th scope="col">ช่วงวันที่</th><th scope="col">ลิงก์</th></tr></thead>
        <tbody>${annItems.map(a => {
            const [label, cls] = annState(a);
            const shown = a === live ? ' is-live' : cls;
            return `<tr>
            <td class="acn-q">${acnEsc(a.message)}</td>
            <td><span class="acn-badge${shown}">${a === live ? 'แสดงอยู่ตอนนี้' : label}</span></td>
            <td><div class="acn-row-actions">
                <button type="button" class="btn btn-sm btn-outline-dark" data-ann-edit="${Number(a.announcement_id)}" aria-label="แก้ไข ประกาศ ${acnEsc(a.message)}">แก้ไข</button>
                <button type="button" class="btn btn-sm btn-outline-dark" data-ann-delete="${Number(a.announcement_id)}" aria-label="ลบ ประกาศ ${acnEsc(a.message)}">ลบ</button>
            </div></td>
            <td>${acnEsc(annDate(a.starts_on))} – ${a.ends_on ? acnEsc(annDate(a.ends_on)) : 'ไม่มีกำหนด'}</td>
            <td>${a.link_url ? acnEsc(a.link_url) : '—'}</td></tr>`;
        }).join('')}</tbody></table></div>`;
}

async function loadAnnouncements() {
    try {
        const res = await API.get('/content/announcements');
        annItems = res.data || [];
        annToday = res.today || new Date().toLocaleDateString('en-CA');
        renderAnnouncements();
    } catch (err) {
        document.getElementById('ann-status').textContent = `โหลดประกาศไม่สำเร็จ: ${err.message}`;
    }
}

// Counter + phone-width preview, built with textContent like the home page bar
function updateAnnPreview() {
    const message = document.getElementById('ann-message').value.trim();
    const link = document.getElementById('ann-link').value.trim();
    const count = document.getElementById('ann-message-count');
    count.textContent = `(${message.length.toLocaleString('th-TH')} / 200 ตัวอักษร)`;
    count.classList.toggle('is-long', message.length > 100);
    const text = document.getElementById('ann-preview-text');
    text.textContent = message || 'ข้อความประกาศจะแสดงตรงนี้';
    if (link && /^(\/(?!\/)|https:\/\/)\S+$/.test(link)) {
        const fake = document.createElement('span');
        fake.className = 'site-notice-link';
        fake.textContent = link.startsWith('https://') ? 'ดูรายละเอียด (เปิดแท็บใหม่)' : 'ดูรายละเอียด';
        text.append(' ', fake);
    }
}

let annHeightTimer;
function announceAnnHeight() {   // spoken only after typing stops, so screen readers are not flooded
    clearTimeout(annHeightTimer);
    annHeightTimer = setTimeout(() => {
        const h = Math.round(document.querySelector('.acn-preview-bar').getBoundingClientRect().height);
        document.getElementById('ann-preview-height').textContent = h > 140
            ? `แถบสูงประมาณ ${h}px บนมือถือ ค่อนข้างสูง ลองย่อข้อความให้สั้นลง`
            : `แถบสูงประมาณ ${h}px บนมือถือ`;
    }, 600);
}

function setAnnForm(a) {
    annEditing = a ? Number(a.announcement_id) : null;
    document.getElementById('ann-message').value = a?.message || '';
    document.getElementById('ann-link').value = a?.link_url || '';
    document.getElementById('ann-start').value = a?.starts_on || annToday || new Date().toLocaleDateString('en-CA');
    document.getElementById('ann-end').value = a?.ends_on || '';
    document.getElementById('ann-active').checked = a ? Boolean(a.is_active) : true;
    document.getElementById('ann-form-title').textContent = a ? 'แก้ไขประกาศแถบบนหน้าแรก' : 'ประกาศแถบบนหน้าแรก';
    document.getElementById('ann-submit').textContent = a ? 'บันทึกการแก้ไข' : 'เพิ่มประกาศ';
    document.getElementById('ann-cancel').hidden = !a;
    ['ann-message', 'ann-link', 'ann-start', 'ann-end'].forEach(id => acnFlag(id, ''));
    updateAnnPreview();
    if (a) announceAnnHeight(); else document.getElementById('ann-preview-height').textContent = '';   // nothing spoken on page load
}

async function saveAnnouncement(event) {
    event.preventDefault();
    const val = id => document.getElementById(id).value.trim();
    const link = val('ann-link');
    const checks = [
        acnFlag('ann-message', val('ann-message').length >= 5 ? '' : 'ข้อความประกาศต้องมีอย่างน้อย 5 ตัวอักษร'),
        acnFlag('ann-link', !link || /^(\/(?!\/)|https:\/\/)\S+$/.test(link) ? '' : 'ลิงก์ต้องขึ้นต้นด้วย / (หน้าในเว็บนี้) หรือ https://'),
        acnFlag('ann-start', val('ann-start') ? '' : 'กรุณาเลือกวันเริ่ม'),
        acnFlag('ann-end', !val('ann-end') || val('ann-end') >= val('ann-start') ? '' : 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม')
    ];
    if (checks.includes(false)) { document.querySelector('#ann-form [aria-invalid="true"]').focus(); return; }
    const body = { message: val('ann-message'), link_url: link, starts_on: val('ann-start'), ends_on: val('ann-end') || null, is_active: document.getElementById('ann-active').checked };
    const button = document.getElementById('ann-submit');
    button.disabled = true;
    try {
        const res = annEditing ? await API.put(`/content/announcements/${annEditing}`, body) : await API.post('/content/announcements', body);
        if (window.showToast) window.showToast(res.message, 'success');
        setAnnForm(null);
        await loadAnnouncements();
        document.getElementById('ann-status').textContent = `${res.message} ${document.getElementById('ann-status').textContent}`;
        document.getElementById('ann-message').focus();
    } catch (err) {
        acnFlag('ann-message', err.message);
        document.getElementById('ann-message').focus();
    } finally {
        button.disabled = false;
    }
}

async function initAnnouncements() {
    document.getElementById('ann-form').addEventListener('submit', saveAnnouncement);
    ['ann-message', 'ann-link'].forEach(id => document.getElementById(id).addEventListener('input', () => { updateAnnPreview(); announceAnnHeight(); }));
    document.getElementById('ann-cancel').addEventListener('click', () => { setAnnForm(null); document.getElementById('ann-form-title').focus(); });
    document.getElementById('ann-table').addEventListener('click', async e => {
        const edit = e.target.closest('[data-ann-edit]');
        const del = e.target.closest('[data-ann-delete]');
        const find = id => annItems.find(a => Number(a.announcement_id) === Number(id));
        if (edit) {
            setAnnForm(find(edit.dataset.annEdit));
            document.getElementById('ann-form-title').focus();
        } else if (del) {
            const a = find(del.dataset.annDelete);
            if (!a || !confirm(`ลบประกาศ "${a.message}" ใช่ไหม`)) return;
            try {
                const res = await API.delete(`/content/announcements/${a.announcement_id}`);
                if (annEditing === Number(a.announcement_id)) setAnnForm(null);
                await loadAnnouncements();
                document.getElementById('ann-status').textContent = `${res.message} ${document.getElementById('ann-status').textContent}`;
                document.getElementById('ann-list-title').focus();
            } catch (err) {
                document.getElementById('ann-status').textContent = `ลบไม่สำเร็จ: ${err.message}`;
            }
        }
    });
    await loadAnnouncements();
    setAnnForm(null);
}
