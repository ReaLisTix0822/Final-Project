// Sign-in with Google / Facebook / LINE on the login and profile pages (server: routes/socialAuth.js).
// Buttons are plain links, so they work without this file too. Without keys in .env a provider runs as a mock:
// it leads to our own page /social-mock.html, and the note under the buttons says so (read out with each button).
const SocialLogin = (() => {
    // Small brand marks only (the button itself keeps the site's own style). Hidden from screen readers: the text says it all.
    const ICONS = {
        google: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.4V7H2.1a11 11 0 0 0 0 10z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>',
        facebook: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="11" fill="#1877F2"/><path fill="#fff" d="M13.4 22.9v-7.7h2.6l.4-3h-3V10.3c0-.9.3-1.5 1.5-1.5h1.6V6.1c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.7v3h2.6v7.6z"/></svg>',
        line: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect width="24" height="24" rx="6" fill="#06C755"/><path fill="#fff" d="M12 4.8c-4.4 0-8 2.9-8 6.5 0 3.2 2.8 5.9 6.7 6.4.3.1.6.2.7.4.1.2.1.5 0 .8l-.1.7c0 .2-.2.8.7.4s4.7-2.8 6.4-4.8c1.1-1.3 1.6-2.6 1.6-3.9 0-3.6-3.6-6.5-8-6.5z"/></svg>'
    };
    let cache = null;

    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    async function providers() {
        if (!cache) {
            cache = fetch('/api/auth/social/providers').then(r => r.json()).then(d => (d && d.success ? d.data : [])).catch(() => []);
        }
        return cache;
    }

    // Short enough for one line on a phone; "mock" is said once, in the note under the buttons
    function buttonText(p, purpose) {
        const verb = purpose === 'register' ? 'สมัครด้วย' : purpose === 'link' ? 'เชื่อมบัญชี' : 'เข้าสู่ระบบด้วย';
        return `${verb} ${p.label}`;
    }

    // "ก", "ก และ ข", "ก, ข และ ค"
    const listThai = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} และ ${items[items.length - 1]}`);

    // container: an element holding a .social-btn-list; hidden as a whole when no provider is on
    async function renderButtons(container, { purpose = 'login' } = {}) {
        if (!container) return [];
        const list = await providers();
        const ul = container.querySelector('.social-btn-list');
        const note = container.querySelector('.social-btn-note');
        const mock = list.filter(p => p.mode === 'mock');
        if (note) {
            note.hidden = !mock.length;
            note.textContent = `โหมดจำลอง: ปุ่ม ${listThai(mock.map(p => p.label))} ยังไม่ได้เชื่อมต่อกับของจริง ใช้ทดลองระบบเท่านั้น`;
        }
        const described = p => (note && p.mode === 'mock' ? ` aria-describedby="${esc(note.id)}"` : '');
        ul.innerHTML = list.map(p => `<li><a class="social-btn" href="/api/auth/social/${encodeURIComponent(p.provider)}/start"${described(p)}>${ICONS[p.provider] || ''}<span>${esc(buttonText(p, purpose))}</span></a></li>`).join('');
        container.hidden = list.length === 0;
        return list;
    }

    // #key=value in the address: read it once and remove it at once, so a reload or a shared link never reuses it
    function readFragment(key) {
        const match = window.location.hash.match(new RegExp(`^#${key}=(.+)$`));
        if (!match) return null;
        history.replaceState(null, '', window.location.pathname + window.location.search);
        return decodeURIComponent(match[1]);
    }

    // The one-time code -> outcome ({ ok, status, data }); fetch directly so the e-mail in an error comes back too
    async function exchange(code) {
        try {
            const res = await fetch('/api/auth/social/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
            const data = await res.json().catch(() => ({}));
            return { ok: res.ok && data.success, status: res.status, data };
        } catch {
            return { ok: false, status: 0, data: { message: 'เชื่อมต่อไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต แล้วลองใหม่อีกครั้ง' } };
        }
    }

    return { ICONS, providers, renderButtons, readFragment, exchange, buttonText, esc, listThai };
})();
window.SocialLogin = SocialLogin;
