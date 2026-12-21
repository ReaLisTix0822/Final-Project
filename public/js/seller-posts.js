// Seller dashboard: posts of the seller's own store
//   goal  -> progress notes under the support goal (table support_goal_updates)
//   news  -> store announcements, followers are notified (table store_announcements)
// Everything the seller wrote is put on the page as text (textContent), never as HTML.
(function () {
    const KINDS = {
        goal: {
            url: '/stores/my-store/goal-updates', id: 'update_id', list: 'goal-updates-list', status: 'goal-updates-status',
            fields: ['message'], empty: 'ยังไม่ได้โพสต์ความคืบหน้า', saved: 'โพสต์ความคืบหน้าแล้ว', removed: 'ลบความคืบหน้าแล้ว', label: 'ความคืบหน้า'
        },
        news: {
            url: '/stores/my-store/announcements', id: 'announcement_id', list: 'news-list', status: 'news-status',
            fields: ['title', 'body'], empty: 'ยังไม่ได้โพสต์ประกาศ', saved: 'โพสต์ประกาศแล้ว', removed: 'ลบประกาศแล้ว', label: 'ประกาศ'
        }
    };
    const date = value => new Date(value).toLocaleDateString('th-TH', { dateStyle: 'medium' });

    function render(kind, rows) {
        const cfg = KINDS[kind];
        const list = document.getElementById(cfg.list);
        if (!list) return;
        list.replaceChildren(...rows.map(row => {
            const item = document.createElement('li');
            const text = document.createElement('div');
            const when = document.createElement('time');
            when.dateTime = String(row.created_at || '');
            when.textContent = date(row.created_at);
            if (row.title) { const title = document.createElement('strong'); title.textContent = row.title; text.append(title); }
            const body = document.createElement('p');
            body.textContent = row.body ?? row.message;
            text.append(body, when);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn btn-sm btn-outline-dark dash-post-delete';
            remove.textContent = 'ลบ';
            remove.setAttribute('aria-label', `ลบ${cfg.label} "${(row.title || row.message || '').slice(0, 40)}"`);
            remove.addEventListener('click', () => removePost(kind, row[cfg.id]));
            item.append(text, remove);
            return item;
        }));
        if (!rows.length) {
            const item = document.createElement('li');
            item.textContent = cfg.empty;
            list.append(item);
        }
    }

    async function load(kind) {
        const cfg = KINDS[kind];
        try {
            render(kind, (await API.get(cfg.url)).data || []);
        } catch (err) {
            document.getElementById(cfg.status).textContent = `โหลดข้อมูลไม่สำเร็จ: ${err.message}`;
        }
    }

    async function removePost(kind, id) {
        const cfg = KINDS[kind];
        if (!confirm(`ต้องการลบ${cfg.label}นี้ใช่ไหม`)) return;
        const status = document.getElementById(cfg.status);
        try {
            await API.delete(`${cfg.url}/${id}`);
            status.textContent = cfg.removed;
            await load(kind);
            document.querySelector(`form[data-post-kind="${kind}"] textarea, form[data-post-kind="${kind}"] input`)?.focus();
        } catch (err) {
            status.textContent = err.message;
        }
    }

    async function submit(event) {
        event.preventDefault();
        const form = event.target;
        const kind = form.dataset.postKind;
        const cfg = KINDS[kind];
        const error = form.querySelector('.field-error');
        const status = document.getElementById(cfg.status);
        const button = form.querySelector('button[type="submit"]');
        const body = Object.fromEntries(cfg.fields.map(name => [name, form.elements[name].value.trim()]));
        const firstEmpty = cfg.fields.find(name => !body[name]);
        error.textContent = '';
        form.querySelectorAll('[aria-invalid]').forEach(field => field.removeAttribute('aria-invalid'));
        if (firstEmpty) {
            const field = form.elements[firstEmpty];
            field.setAttribute('aria-invalid', 'true');
            error.textContent = `กรุณากรอก${field.labels?.[0]?.textContent.trim() || 'ข้อความ'}`;
            field.focus();
            return;
        }
        button.disabled = true;
        try {
            const res = await API.post(cfg.url, body);
            form.reset();
            form.querySelectorAll('[data-count]').forEach(updateCount);
            status.textContent = res.message || cfg.saved;
            await load(kind);
        } catch (err) {
            error.textContent = err.message;
            form.elements[cfg.fields[0]].focus();
        } finally {
            button.disabled = false;
        }
    }

    function updateCount(field) {
        const out = document.getElementById(field.dataset.count);
        if (out) out.textContent = `${field.value.length} / ${field.maxLength} ตัวอักษร`;
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (typeof API === 'undefined' || !API.getToken?.()) return;
        document.querySelectorAll('form[data-post-kind]').forEach(form => {
            if (!KINDS[form.dataset.postKind]) return;
            form.addEventListener('submit', submit);
            form.querySelectorAll('[data-count]').forEach(field => field.addEventListener('input', () => updateCount(field)));
            load(form.dataset.postKind);
        });
    });
    window.SellerPosts = { KINDS, load };
})();
