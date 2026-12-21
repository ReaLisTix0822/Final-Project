// Home page notice bar (table site_announcements). Text only; the link is built as an element.
// "ปิดประกาศ" hides this notice for the rest of the visit (sessionStorage), a new notice shows again.
document.addEventListener('DOMContentLoaded', async () => {
    const box = document.getElementById('site-notice');
    if (!box || typeof API === 'undefined') return;
    let notice;
    try { notice = (await API.get('/content/announcement')).data; } catch (err) { return; }
    if (!notice || sessionStorage.getItem('site_notice_closed') === String(notice.announcement_id)) return;

    const text = document.getElementById('site-notice-text');
    text.textContent = notice.message;
    const href = String(notice.link_url || '');
    if (/^(\/(?!\/)|https:\/\/)/.test(href)) {
        const link = document.createElement('a');
        link.href = href;
        link.className = 'site-notice-link';
        link.textContent = 'ดูรายละเอียด';
        if (href.startsWith('https://')) {
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = 'ดูรายละเอียด (เปิดแท็บใหม่)';
        }
        text.append(' ', link);
    }
    box.hidden = false;
    document.getElementById('site-notice-close').addEventListener('click', () => {
        sessionStorage.setItem('site_notice_closed', String(notice.announcement_id));
        box.hidden = true;
        // Focus moves on to the first heading below, which shows the focus ring (the whole <main> would not)
        const next = document.getElementById('hero-title') || document.getElementById('main-content');
        if (next) { if (!next.hasAttribute('tabindex')) next.setAttribute('tabindex', '-1'); next.focus({ preventScroll: true }); }
    });
});
