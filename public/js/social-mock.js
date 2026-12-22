// The mock sign-in page (no keys for Google / Facebook / LINE in .env). Our own page, never made to look like the
// provider's. Sends the name (and optional e-mail) back to /api/auth/social/<provider>/callback with the same state.
(() => {
    const LABELS = { google: 'Google', facebook: 'Facebook', line: 'LINE' };
    const params = new URLSearchParams(window.location.search);
    const provider = params.get('provider');
    const state = params.get('state') || '';
    const form = document.getElementById('mock-form');
    const label = LABELS[provider];

    if (!label || !state) {
        form.hidden = true;
        document.getElementById('mock-bad').hidden = false;
        document.getElementById('mock-form-title').textContent = 'ลิงก์ไม่ถูกต้อง';
        return;
    }
    const callback = `/api/auth/social/${provider}/callback`;
    document.getElementById('mock-title').textContent = `โหมดจำลอง: เข้าสู่ระบบด้วย ${label}`;
    document.getElementById('mock-intro').textContent = `หน้านี้เป็นของตลาดใจเอง ยังไม่ได้เชื่อมต่อกับ ${label} จริง เพราะผู้ดูแลยังไม่ได้ใส่คีย์ของ ${label} กรอกชื่อที่จะใช้ทดลอง แล้วกด "ดำเนินการต่อ"`;
    document.title = `โหมดจำลอง: เข้าสู่ระบบด้วย ${label} | ตลาดใจ`;
    form.action = callback;
    document.getElementById('mock-state').value = state;

    const name = document.getElementById('mock-name');
    const email = document.getElementById('mock-email');
    form.addEventListener('submit', e => {
        const valid = FormErrors.validate('mock-error-summary', [
            { field: name, label: 'ชื่อที่จะแสดง', check: v => !v.trim() ? 'กรุณากรอกชื่อที่จะแสดง' : '' },
            { field: email, label: 'อีเมล', check: v => v.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? 'รูปแบบอีเมลไม่ถูกต้อง เช่น name@example.com' : '' }
        ]);
        if (!valid) {
            e.preventDefault();
            // One problem: go straight to the field; several: the summary keeps focus
            const invalid = form.querySelectorAll('[aria-invalid="true"]');
            if (invalid.length === 1) invalid[0].focus();
        }
    });
    document.getElementById('mock-cancel').addEventListener('click', () => {
        window.location.href = `${callback}?state=${encodeURIComponent(state)}&error=access_denied`;
    });
})();
