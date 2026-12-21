// /help.html - Frequently asked questions from the faqs table: an h2 per category, a <details> per question.
// Admins write the text; it is put on the page as text only.
document.addEventListener('DOMContentLoaded', async () => {
    const list = document.getElementById('help-list');
    const status = document.getElementById('help-status');
    try {
        const faqs = (await API.get('/content/faqs')).data || [];
        if (!faqs.length) {
            status.innerHTML = 'ยังไม่มีคำถาม ถ้ามีเรื่องที่อยากถาม <a href="/complaints.html">ติดต่อผู้ดูแลระบบ</a>';
            return;
        }
        const groups = new Map();
        faqs.forEach(f => { if (!groups.has(f.category)) groups.set(f.category, []); groups.get(f.category).push(f); });
        let n = 0;
        list.replaceChildren(...[...groups].map(([category, items]) => {
            const section = document.createElement('section');
            section.className = 'pv-section help-group';
            const h2 = document.createElement('h2');
            h2.id = `help-cat-${++n}`;
            h2.textContent = category;
            section.setAttribute('aria-labelledby', h2.id);
            section.append(h2, ...items.map(item => {
                const details = document.createElement('details');
                details.className = 'help-item';
                const summary = document.createElement('summary');
                summary.textContent = item.question;
                const answer = document.createElement('div');
                answer.className = 'help-answer';
                String(item.answer).split(/\n{2,}/).forEach(part => {
                    const p = document.createElement('p');
                    p.textContent = part.trim();
                    answer.append(p);
                });
                details.append(summary, answer);
                return details;
            }));
            return section;
        }));
        status.textContent = `${faqs.length.toLocaleString('th-TH')} คำถาม ใน ${groups.size.toLocaleString('th-TH')} หมวด`;
        status.classList.add('sr-only');
    } catch (err) {
        status.textContent = `โหลดคำถามไม่สำเร็จ: ${err.message}`;
    }
});
